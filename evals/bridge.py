"""Subprocess JSON batch bridges to shared/cli.ts and evals/generate_bridge.ts."""

from __future__ import annotations

import functools
import json
import os
import subprocess
from collections.abc import Callable, Mapping, Sequence
from pathlib import Path
from typing import Any

DEFAULT_REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_TIMEOUT_SECONDS = 30.0
# One batch runs 10 live generations in sequence; each can take 60s or more on the free tier.
DEFAULT_GENERATE_TIMEOUT_SECONDS = 1200.0
BridgeFn = Callable[[Sequence[Mapping[str, Any]]], list[dict[str, Any]]]


class BridgeError(RuntimeError):
    """Raised when a Node/tsx bridge fails or returns invalid output."""


def _run_tsx_bridge(
    script_rel_path: str,
    requests: Sequence[Mapping[str, Any]],
    *,
    repo_root: Path | None = None,
    timeout: float = DEFAULT_TIMEOUT_SECONDS,
    node_executable: str = "node",
    env_overrides: Mapping[str, str] | None = None,
) -> list[dict[str, Any]]:
    """Send a JSON array of requests to a TS CLI bridge in a single batch subprocess call.

    Always encodes stdin and decodes stdout/stderr as UTF-8 (without BOM) and enforces
    an explicit timeout so CI never hangs. Any secret passed via ``env_overrides`` is
    redacted from error text.
    """
    request_list = list(requests)
    if not request_list:
        return []

    root = (repo_root or DEFAULT_REPO_ROOT).resolve()
    tsx_cli = root / "node_modules" / "tsx" / "dist" / "cli.mjs"
    target_script = root / script_rel_path

    if not tsx_cli.is_file():
        raise BridgeError(f"tsx CLI not found at {tsx_cli}. Run 'npm ci' in {root}.")
    if not target_script.is_file():
        raise BridgeError(f"{script_rel_path} not found at {target_script}.")

    payload = json.dumps(request_list, ensure_ascii=False).encode("utf-8")
    env = {**os.environ, "CI": "true"}
    if env_overrides:
        env.update(env_overrides)

    secret_values = [
        v for k, v in env.items() if v and ("KEY" in k.upper() or "TOKEN" in k.upper())
    ]

    def _redact(text: str) -> str:
        out = text
        for secret in secret_values:
            out = out.replace(secret, "[REDACTED]")
        return out

    try:
        completed = subprocess.run(
            [node_executable, str(tsx_cli), str(target_script)],
            input=payload,
            capture_output=True,
            cwd=str(root),
            env=env,
            timeout=timeout,
            check=False,
        )
    except FileNotFoundError as exc:
        raise BridgeError(f"Node executable '{node_executable}' not found in PATH.") from exc
    except subprocess.TimeoutExpired as exc:
        raise BridgeError(
            f"{script_rel_path} batch call timed out after {timeout:.1f}s ({len(request_list)} requests)."
        ) from exc

    stdout_text = completed.stdout.decode("utf-8", errors="replace").strip()
    stderr_text = completed.stderr.decode("utf-8", errors="replace").strip()

    if completed.returncode != 0:
        detail = _redact(stderr_text[:500] if stderr_text else stdout_text[:500])
        raise BridgeError(
            f"{script_rel_path} exited with code {completed.returncode}: {detail}"
        )

    try:
        parsed = json.loads(stdout_text)
    except json.JSONDecodeError as exc:
        raise BridgeError(
            f"{script_rel_path} returned non-JSON stdout: {_redact(stdout_text[:300])}"
        ) from exc

    if not isinstance(parsed, list):
        raise BridgeError(
            f"{script_rel_path} expected JSON list response, got {type(parsed).__name__}."
        )
    if len(parsed) != len(request_list):
        raise BridgeError(
            f"{script_rel_path} response length mismatch: sent {len(request_list)}, got {len(parsed)}."
        )

    for idx, item in enumerate(parsed):
        if not isinstance(item, dict):
            raise BridgeError(
                f"{script_rel_path} response[{idx}] expected object, got {type(item).__name__}."
            )

    return parsed


def call_bridge(
    requests: Sequence[Mapping[str, Any]],
    *,
    repo_root: Path | None = None,
    timeout: float = DEFAULT_TIMEOUT_SECONDS,
    node_executable: str = "node",
) -> list[dict[str, Any]]:
    """Invoke shared/cli.ts in a single UTF-8 batch call."""
    return _run_tsx_bridge(
        "shared/cli.ts",
        requests,
        repo_root=repo_root,
        timeout=timeout,
        node_executable=node_executable,
    )


def call_generate_bridge(
    requests: Sequence[Mapping[str, Any]],
    *,
    api_key: str | None = None,
    repo_root: Path | None = None,
    timeout: float = DEFAULT_GENERATE_TIMEOUT_SECONDS,
    node_executable: str = "node",
) -> list[dict[str, Any]]:
    """Invoke evals/generate_bridge.ts (production prompts/model/withSelfCorrection + EVAL_GATES).

    API keys are passed exclusively through the child process environment (GEMINI_API_KEY),
    never via stdin JSON or CLI arguments.
    """
    env_overrides: dict[str, str] | None = None
    if api_key is not None:
        env_overrides = {"GEMINI_API_KEY": api_key}
    return _run_tsx_bridge(
        "evals/generate_bridge.ts",
        requests,
        repo_root=repo_root,
        timeout=timeout,
        node_executable=node_executable,
        env_overrides=env_overrides,
    )


@functools.lru_cache(maxsize=4)
def _cached_bridge_meta(resolved_root: str) -> dict[str, Any]:
    resp = call_generate_bridge([{"op": "meta"}], repo_root=Path(resolved_root), timeout=DEFAULT_TIMEOUT_SECONDS)[0]
    if resp.get("ok") is not True or not isinstance(resp.get("evalGates"), dict):
        raise BridgeError(f"evals/generate_bridge.ts meta failed: {resp}")
    return resp


def load_bridge_meta(
    *,
    meta_bridge_fn: BridgeFn | None = None,
    repo_root: Path | None = None,
) -> dict[str, Any]:
    """Load canonical EVAL_GATES and production generation metadata from TS SSOT.

    Results for the default bridge are cached in-process to avoid redundant tsx startups.
    """
    if meta_bridge_fn is not None:
        resp = meta_bridge_fn([{"op": "meta"}])[0]
        if resp.get("ok") is not True or not isinstance(resp.get("evalGates"), dict):
            raise BridgeError(f"generate_bridge meta failed: {resp}")
        return dict(resp)
    root = str((repo_root or DEFAULT_REPO_ROOT).resolve())
    return dict(_cached_bridge_meta(root))
