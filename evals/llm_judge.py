"""Production-aligned live-gemini candidate runner + Gemini REST (stdlib urllib) judge.

- Candidate generation in ``live-gemini`` mode delegates to ``evals/generate_bridge.ts``,
  which imports production ``worker/gemini.ts`` (``GEMINI.generationModel``, Interactions API,
  ``thinking_level: low``, ``max_output_tokens: 16384``), ``worker/prompts.ts``
  (``GENERATE_SYSTEM``, ``ALLOWED_LINKS``), ``worker/model-schema.ts`` (``toModelSchema``),
  ``shared/dsl`` (``withSelfCorrection``, ``parseArchitecture``), and ``scripts/patterns.ts``
  as fixed CI evidence (since CI cannot query Cloudflare Vectorize).
- Judging uses a SEPARATE model constant (``DEFAULT_JUDGE_MODEL = "gemini-4-hydrogen"``,
  overrideable via ``GEMINI_JUDGE_MODEL`` env var) to avoid self-judging bias against the
  production generator model.
- Sends ``GEMINI_API_KEY`` strictly in environment variables (for TS bridge) or the
  ``x-goog-api-key`` HTTP header (for REST judge) — never in URLs, stdin JSON, or logs.
- HTTP 429 rate limits, network errors, invalid JSON, or out-of-range scores are ALWAYS
  treated as explicit failures (never defaulted to passing).
- When ``GEMINI_API_KEY`` is absent, runs in ``offline-mock`` mode with ``judgeScore = None``.
"""

from __future__ import annotations

import json
import math
import os
import time
import urllib.error
import urllib.request
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from evals.bridge import BridgeError, BridgeFn, call_bridge, call_generate_bridge

# Separate free-tier judge model (distinct from production generator GEMINI.generationModel
# in worker/gemini.ts to avoid self-judging bias). Verified free tier in Dec 2026 docs.
DEFAULT_JUDGE_MODEL = "gemini-4-hydrogen"
GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models"
DEFAULT_HTTP_TIMEOUT_SECONDS = 60.0
# Transient 5xx only, matching worker/gemini.ts. 429 is never retried.
RETRY_DELAYS_SECONDS = (1.0, 3.0)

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
    candidate_scope_ids: list[str] | None = None
    failures: list[dict[str, str]] = field(default_factory=list)
    generation_model: str | None = None
    judge_model: str | None = None
    evidence_source: str | None = None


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

    resolved_model = model or os.environ.get("GEMINI_JUDGE_MODEL") or DEFAULT_JUDGE_MODEL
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

    def send() -> bytes:
        for delay in RETRY_DELAYS_SECONDS:
            try:
                with open_fn(request, timeout=timeout) as resp:
                    return resp.read()
            except urllib.error.HTTPError as exc:
                if exc.code < 500:
                    raise
                time.sleep(delay)
        with open_fn(request, timeout=timeout) as resp:
            return resp.read()

    try:
        raw_bytes = send()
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

    Uses ``DEFAULT_JUDGE_MODEL`` (separate from the production generator model).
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
    bridge_fn: BridgeFn | None = None,
    generate_bridge_fn: BridgeFn | None = None,
    judge_model: str | None = None,
    timeout: float = DEFAULT_HTTP_TIMEOUT_SECONDS,
    opener: OpenerFn | None = None,
    repo_root: Path | None = None,
) -> LiveGeminiResult:
    """Run production-aligned Gemini generation + separate-model judging when ``api_key`` is set.

    In ``offline-mock`` mode (no API key), no bridge generation or HTTP calls are made and
    ``judge_score`` is ``None``.

    In ``live-gemini`` mode:
      1. Invokes ``evals/generate_bridge.ts`` (which calls production ``worker/prompts.ts``
         ``generateSpec`` + ``worker/gemini.ts`` Interactions API + ``worker/model-schema.ts``
         + ``shared/dsl`` ``withSelfCorrection`` with fixed ``scripts/patterns.ts`` evidence).
      2. Validates generated candidates via ``shared/cli.ts``.
      3. Grades each generated candidate with the separate ``judge_model`` (``DEFAULT_JUDGE_MODEL``).
      4. Returns ``candidate_scope_ids`` so deterministic ``schemaValidity`` and
         ``hallucinationRate`` measure ONLY the LLM-generated scenarios without preset dilution.
    """
    if not api_key or not api_key.strip():
        return LiveGeminiResult(
            mode="offline-mock",
            ok=True,
            judge_score=None,
            candidates=None,
            candidate_scope_ids=None,
            failures=[],
        )

    resolved_judge_model = judge_model or os.environ.get("GEMINI_JUDGE_MODEL") or DEFAULT_JUDGE_MODEL
    run_bridge: BridgeFn = bridge_fn or (lambda reqs: call_bridge(reqs, repo_root=repo_root))
    run_generate_bridge: BridgeFn = generate_bridge_fn or (
        lambda reqs: call_generate_bridge(reqs, api_key=api_key, repo_root=repo_root)
    )

    target_scenarios = [
        s for s in scenarios if s.get("expected", {}).get("valid") is True and s.get("category") == "diagnosis"
    ]
    if not target_scenarios:
        return LiveGeminiResult(
            mode="live-gemini",
            ok=False,
            judge_score=0.0,
            candidates={},
            candidate_scope_ids=[],
            failures=[{"scenarioId": "live-gemini", "reason": "No positive diagnosis scenarios found for live eval."}],
            judge_model=resolved_judge_model,
        )

    scope_ids = [s["id"] for s in target_scenarios]
    gen_requests = [{"op": "generate", "prompt": s["prompt"]} for s in target_scenarios]

    try:
        gen_responses = run_generate_bridge(gen_requests)
    except BridgeError as exc:
        return LiveGeminiResult(
            mode="live-gemini",
            ok=False,
            judge_score=0.0,
            candidates={sid: None for sid in scope_ids},
            candidate_scope_ids=scope_ids,
            failures=[{"scenarioId": "live-gemini", "reason": f"Production generation bridge failed: {exc}"}],
            judge_model=resolved_judge_model,
            evidence_source="static-patterns",
        )

    candidates: dict[str, Any] = {}
    failures: list[dict[str, str]] = []
    all_ok = True
    generation_model: str | None = None
    evidence_source: str | None = "static-patterns"

    for s, gen_resp in zip(target_scenarios, gen_responses, strict=True):
        sid = s["id"]
        if isinstance(gen_resp.get("model"), str):
            generation_model = gen_resp["model"]
        if isinstance(gen_resp.get("evidenceSource"), str):
            evidence_source = gen_resp["evidenceSource"]

        if gen_resp.get("ok") is True:
            candidates[sid] = gen_resp.get("spec")
        elif gen_resp.get("errorCode") == "VALIDATION_FAILED":
            # Self-correction exhausted: keep raw candidate so deterministic metrics
            # score schemaValidity & hallucinationRate accurately.
            candidates[sid] = gen_resp.get("raw")
        else:
            # Infrastructure / 429 / missing key / internal errors always fail closed.
            all_ok = False
            candidates[sid] = None
            err_code = gen_resp.get("errorCode", "UNAVAILABLE")
            err_msg = _sanitize_error_text(str(gen_resp.get("message", "Generation failed")), api_key)
            failures.append(
                {
                    "scenarioId": sid,
                    "reason": f"Live Gemini generation failed ({err_code}): {err_msg}",
                }
            )

    # Batch-validate generated candidates via shared/cli.ts before judging.
    val_requests = [{"op": "validate", "spec": candidates[sid]} for sid in scope_ids]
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
            model=resolved_judge_model,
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
        candidate_scope_ids=scope_ids,
        failures=failures,
        generation_model=generation_model,
        judge_model=resolved_judge_model,
        evidence_source=evidence_source,
    )
