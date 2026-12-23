"""Subprocess JSON batch bridge to shared/cli.ts (single Zod + simulator SSOT)."""

from __future__ import annotations

import json
import os
import subprocess
from collections.abc import Callable, Mapping, Sequence
from pathlib import Path
from typing import Any

DEFAULT_REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_TIMEOUT_SECONDS = 30.0
BridgeFn = Callable[[Sequence[Mapping[str, Any]]], list[dict[str, Any]]]


class BridgeError(RuntimeError):
    """Raised when the Node/tsx shared/cli.ts bridge fails or returns invalid output."""


def call_bridge(
    requests: Sequence[Mapping[str, Any]],
    *,
    repo_root: Path | None = None,
    timeout: float = DEFAULT_TIMEOUT_SECONDS,
    node_executable: str = "node",
) -> list[dict[str, Any]]:
    """Send a JSON array of requests to shared/cli.ts in a single batch subprocess call.

    Always encodes stdin and decodes stdout/stderr as UTF-8 (without BOM) and enforces
    an explicit timeout so CI never hangs.
    """
    request_list = list(requests)
    if not request_list:
        return []

    root = (repo_root or DEFAULT_REPO_ROOT).resolve()
    tsx_cli = root / "node_modules" / "tsx" / "dist" / "cli.mjs"
    shared_cli = root / "shared" / "cli.ts"

    if not tsx_cli.is_file():
        raise BridgeError(f"tsx CLI not found at {tsx_cli}. Run 'npm ci' in {root}.")
    if not shared_cli.is_file():
        raise BridgeError(f"shared/cli.ts not found at {shared_cli}.")

    payload = json.dumps(request_list, ensure_ascii=False).encode("utf-8")
    env = {**os.environ, "CI": "true"}

    try:
        completed = subprocess.run(
            [node_executable, str(tsx_cli), str(shared_cli)],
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
            f"shared/cli.ts batch call timed out after {timeout:.1f}s ({len(request_list)} requests)."
        ) from exc

    stdout_text = completed.stdout.decode("utf-8", errors="replace").strip()
    stderr_text = completed.stderr.decode("utf-8", errors="replace").strip()

    if completed.returncode != 0:
        detail = stderr_text[:500] if stderr_text else stdout_text[:500]
        raise BridgeError(
            f"shared/cli.ts exited with code {completed.returncode}: {detail}"
        )

    try:
        parsed = json.loads(stdout_text)
    except json.JSONDecodeError as exc:
        raise BridgeError(
            f"shared/cli.ts returned non-JSON stdout: {stdout_text[:300]}"
        ) from exc

    if not isinstance(parsed, list):
        raise BridgeError(
            f"shared/cli.ts expected JSON list response, got {type(parsed).__name__}."
        )
    if len(parsed) != len(request_list):
        raise BridgeError(
            f"shared/cli.ts response length mismatch: sent {len(request_list)}, got {len(parsed)}."
        )

    for idx, item in enumerate(parsed):
        if not isinstance(item, dict):
            raise BridgeError(
                f"shared/cli.ts response[{idx}] expected object, got {type(item).__name__}."
            )

    return parsed
