"""Gemini REST (stdlib urllib) candidate generator & LLM judge for live-gemini evals.

- Uses official Gemini Developer API Free Tier model ``gemini-4-hydrogen`` by default
  (overrideable via ``GEMINI_MODEL`` env var).
- Sends ``GEMINI_API_KEY`` strictly in the ``x-goog-api-key`` HTTP header (never in URL
  query parameters, never logged or included in error strings).
- HTTP 429 rate limits, network errors, invalid JSON, or out-of-range scores are ALWAYS
  treated as explicit failures (never defaulted to passing).
- When ``GEMINI_API_KEY`` is absent, runs in ``offline-mock`` mode with ``judgeScore = None``.
"""

from __future__ import annotations

import json
import math
import os
import urllib.error
import urllib.request
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any

from evals.bridge import BridgeFn, call_bridge

# Verified current Gemini Developer API Free Tier general-purpose model (Dec 2026 docs).
# Legacy gemini-2.5-flash and gemini-3.5-flash are deprecated.
DEFAULT_GEMINI_MODEL = "gemini-4-hydrogen"
GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models"
DEFAULT_HTTP_TIMEOUT_SECONDS = 30.0

JUDGE_RESPONSE_JSON_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "score": {"type": "number", "minimum": 0.0, "maximum": 1.0},
        "rationale": {"type": "string", "minLength": 1},
    },
    "required": ["score", "rationale"],
    "additionalProperties": False,
}


class GeminiCallError(RuntimeError):
    """Raised when a Gemini REST API request fails or returns unparseable content."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


@dataclass(frozen=True)
class JudgeItemResult:
    ok: bool
    score: float | None
    rationale: str = ""
    error: str | None = None


@dataclass
class LiveGeminiResult:
    mode: str
    ok: bool
    judge_score: float | None
    candidates: dict[str, Any] | None = None
    failures: list[dict[str, str]] = field(default_factory=list)


OpenerFn = Callable[..., Any]


def _sanitize_error_text(text: str, api_key: str) -> str:
    """Ensure an API key can never leak into error messages or logs."""
    if api_key:
        return text.replace(api_key, "[REDACTED]")
    return text


def _extract_candidate_text(response_body: Mapping[str, Any]) -> str:
    """Extract non-thought text payload from a Gemini generateContent response."""
    candidates = response_body.get("candidates")
    if not isinstance(candidates, list) or not candidates:
        raise GeminiCallError("PARSE_ERROR", "Gemini response contained no candidates.")
    first = candidates[0]
    if not isinstance(first, dict):
        raise GeminiCallError("PARSE_ERROR", "Gemini candidate[0] is not an object.")
    content = first.get("content")
    if not isinstance(content, dict):
        raise GeminiCallError("PARSE_ERROR", "Gemini candidate[0] missing content object.")
    parts = content.get("parts")
    if not isinstance(parts, list) or not parts:
        raise GeminiCallError("PARSE_ERROR", "Gemini candidate[0].content missing parts.")

    text_parts: list[str] = []
    for part in parts:
        if not isinstance(part, dict):
            continue
        if part.get("thought") is True:
            continue
        text = part.get("text")
        if isinstance(text, str):
            text_parts.append(text)

    combined = "".join(text_parts).strip()
    if not combined:
        raise GeminiCallError("PARSE_ERROR", "Gemini response text was empty.")
    return combined


def call_gemini_json(
    user_prompt: str,
    *,
    api_key: str,
    system_instruction: str,
    model: str | None = None,
    response_json_schema: Mapping[str, Any] | None = None,
    timeout: float = DEFAULT_HTTP_TIMEOUT_SECONDS,
    opener: OpenerFn | None = None,
) -> Any:
    """Call Gemini REST generateContent with JSON output and return parsed JSON.

    Passes ``api_key`` exclusively via the ``x-goog-api-key`` header.
    """
    if not api_key or not api_key.strip():
        raise GeminiCallError("MISSING_API_KEY", "GEMINI_API_KEY is required for live-gemini calls.")

    resolved_model = model or os.environ.get("GEMINI_MODEL") or DEFAULT_GEMINI_MODEL
    url = f"{GEMINI_API_BASE}/{resolved_model}:generateContent"

    generation_config: dict[str, Any] = {
        "responseMimeType": "application/json",
    }
    if response_json_schema is not None:
        generation_config["responseJsonSchema"] = dict(response_json_schema)

    body: dict[str, Any] = {
        "systemInstruction": {"parts": [{"text": system_instruction}]},
        "contents": [{"role": "user", "parts": [{"text": user_prompt}]}],
        "generationConfig": generation_config,
    }
    data = json.dumps(body, ensure_ascii=False).encode("utf-8")

    request = urllib.request.Request(
        url=url,
        data=data,
        headers={
            "Content-Type": "application/json; charset=utf-8",
            "x-goog-api-key": api_key,
        },
        method="POST",
    )

    open_fn = opener or urllib.request.urlopen
    try:
        with open_fn(request, timeout=timeout) as resp:
            raw_bytes = resp.read()
    except urllib.error.HTTPError as exc:
        if exc.code == 429:
            raise GeminiCallError(
                "RATE_LIMITED",
                "Gemini API returned HTTP 429 (rate limited); failing closed.",
            ) from exc
        raise GeminiCallError(
            f"HTTP_{exc.code}",
            _sanitize_error_text(f"Gemini API returned HTTP {exc.code}: {exc.reason}", api_key),
        ) from exc
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        raise GeminiCallError(
            "NETWORK_ERROR",
            _sanitize_error_text(f"Gemini API request failed: {exc}", api_key),
        ) from exc

    try:
        envelope = json.loads(raw_bytes.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise GeminiCallError("PARSE_ERROR", f"Gemini HTTP body was not valid JSON: {exc}") from exc

    if not isinstance(envelope, dict):
        raise GeminiCallError("PARSE_ERROR", "Gemini HTTP JSON envelope must be an object.")

    text = _extract_candidate_text(envelope)
    try:
        return json.loads(text)
    except json.JSONDecodeError as exc:
        raise GeminiCallError("PARSE_ERROR", f"Gemini model output was not valid JSON: {exc}") from exc


def generate_candidate_spec(
    prompt: str,
    *,
    api_key: str,
    spec_json_schema: Mapping[str, Any],
    model: str | None = None,
    timeout: float = DEFAULT_HTTP_TIMEOUT_SECONDS,
    opener: OpenerFn | None = None,
) -> dict[str, Any]:
    """Ask Gemini to generate an ArchSpec v1.0 topology JSON for a scenario prompt."""
    system_instruction = (
        "You are an architecture topology generator for ArchSim Studio. "
        "Output ONLY a single JSON object conforming strictly to ArchSpec v1.0. "
        "Do NOT include performance numbers (latencyMs, tps, p95Ms, availability, monthlyUsd) "
        "or any keys outside the schema. Allowed node types, tiers, edges, and mq meta rules "
        "are defined by this JSON Schema:\n"
        f"{json.dumps(spec_json_schema, ensure_ascii=False)}"
    )
    parsed = call_gemini_json(
        prompt,
        api_key=api_key,
        system_instruction=system_instruction,
        model=model,
        timeout=timeout,
        opener=opener,
    )
    if not isinstance(parsed, dict):
        raise GeminiCallError(
            "PARSE_ERROR",
            f"Generated candidate ArchSpec must be a JSON object, got {type(parsed).__name__}.",
        )
    return parsed


def judge_candidate(
    prompt: str,
    candidate_spec: Any,
    validation_result: Mapping[str, Any],
    *,
    api_key: str,
    model: str | None = None,
    timeout: float = DEFAULT_HTTP_TIMEOUT_SECONDS,
    opener: OpenerFn | None = None,
) -> JudgeItemResult:
    """Score a candidate ArchSpec against the user prompt and deterministic validation result.

    Returns ``JudgeItemResult(ok=False, score=None, error=...)`` on HTTP 429, network error,
    broken JSON, or out-of-range score. Never defaults errors to a passing score.
    """
    system_instruction = (
        "You are a strict architecture quality judge for ArchSim Studio. "
        "Evaluate how well the candidate ArchSpec satisfies the prompt's topology requirements "
        "given the deterministic validation result. "
        "Return JSON: {\"score\": <float 0.0..1.0>, \"rationale\": <concise string>}."
    )
    user_payload = json.dumps(
        {
            "prompt": prompt,
            "candidateSpec": candidate_spec,
            "validationResult": validation_result,
        },
        ensure_ascii=False,
    )

    try:
        parsed = call_gemini_json(
            user_payload,
            api_key=api_key,
            system_instruction=system_instruction,
            model=model,
            response_json_schema=JUDGE_RESPONSE_JSON_SCHEMA,
            timeout=timeout,
            opener=opener,
        )
    except GeminiCallError as exc:
        return JudgeItemResult(ok=False, score=None, error=f"{exc.code}: {exc.message}")

    if not isinstance(parsed, dict):
        return JudgeItemResult(ok=False, score=None, error="PARSE_ERROR: Judge output is not a JSON object.")

    raw_score = parsed.get("score")
    rationale = parsed.get("rationale")
    if (
        isinstance(raw_score, bool)
        or not isinstance(raw_score, (int, float))
        or not math.isfinite(float(raw_score))
        or not (0.0 <= float(raw_score) <= 1.0)
    ):
        return JudgeItemResult(
            ok=False,
            score=None,
            error=f"PARSE_ERROR: Judge score must be finite number in [0, 1], got {raw_score!r}.",
        )
    if not isinstance(rationale, str) or not rationale.strip():
        return JudgeItemResult(
            ok=False,
            score=None,
            error="PARSE_ERROR: Judge rationale must be a non-empty string.",
        )

    return JudgeItemResult(ok=True, score=float(raw_score), rationale=rationale.strip())


def run_live_gemini(
    scenarios: Sequence[Mapping[str, Any]],
    *,
    api_key: str | None,
    spec_json_schema: Mapping[str, Any],
    bridge_fn: BridgeFn | None = None,
    model: str | None = None,
    timeout: float = DEFAULT_HTTP_TIMEOUT_SECONDS,
    opener: OpenerFn | None = None,
) -> LiveGeminiResult:
    """Run live Gemini generation + judging when ``api_key`` is set; otherwise offline-mock.

    In ``offline-mock`` mode (no API key), no HTTP requests are made and ``judge_score`` is ``None``.
    In ``live-gemini`` mode, generates candidate specs for positive diagnosis scenarios, validates
    them via ``shared/cli.ts``, and grades them with Gemini. Any HTTP 429 or parse error fails
    the run (``ok=False``) and records the failure explicitly.
    """
    if not api_key or not api_key.strip():
        return LiveGeminiResult(mode="offline-mock", ok=True, judge_score=None, candidates=None, failures=[])

    run_bridge: BridgeFn = bridge_fn or call_bridge
    target_scenarios = [
        s for s in scenarios if s.get("expected", {}).get("valid") is True and s.get("category") == "diagnosis"
    ]
    if not target_scenarios:
        return LiveGeminiResult(
            mode="live-gemini",
            ok=False,
            judge_score=0.0,
            candidates={},
            failures=[{"scenarioId": "live-gemini", "reason": "No positive diagnosis scenarios found for live eval."}],
        )

    candidates: dict[str, Any] = {}
    failures: list[dict[str, str]] = []
    all_ok = True

    for s in target_scenarios:
        sid = s["id"]
        try:
            candidates[sid] = generate_candidate_spec(
                s["prompt"],
                api_key=api_key,
                spec_json_schema=spec_json_schema,
                model=model,
                timeout=timeout,
                opener=opener,
            )
        except GeminiCallError as exc:
            all_ok = False
            candidates[sid] = None
            failures.append(
                {
                    "scenarioId": sid,
                    "reason": f"Live Gemini generation failed ({exc.code}): {exc.message}",
                }
            )

    # Batch-validate generated candidates via shared/cli.ts before judging.
    val_requests = [{"op": "validate", "spec": candidates[s["id"]]} for s in target_scenarios]
    val_responses = run_bridge(val_requests)

    scores: list[float] = []
    for s, val_resp in zip(target_scenarios, val_responses, strict=True):
        sid = s["id"]
        if candidates[sid] is None:
            scores.append(0.0)
            continue
        judged = judge_candidate(
            s["prompt"],
            candidates[sid],
            val_resp,
            api_key=api_key,
            model=model,
            timeout=timeout,
            opener=opener,
        )
        if judged.ok and judged.score is not None:
            scores.append(judged.score)
        else:
            all_ok = False
            scores.append(0.0)
            failures.append(
                {
                    "scenarioId": sid,
                    "reason": f"Live Gemini judge failed: {judged.error}",
                }
            )

    mean_score = (sum(scores) / len(scores)) if scores else 0.0
    return LiveGeminiResult(
        mode="live-gemini",
        ok=all_ok,
        judge_score=mean_score,
        candidates=candidates,
        failures=failures,
    )
