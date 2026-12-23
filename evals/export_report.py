"""Export an EvalReportSchema-compliant JSON report validated via shared/cli.ts.

Modes:
  - ``offline-mock``: Deterministic DSL/simulator/guardrail regression only.
    ``judgeScore`` is ``null``. This does NOT measure live LLM generation quality.
  - ``live-gemini``: Calls Gemini REST API (requires ``GEMINI_API_KEY`` env var) to
    generate and judge candidate architectures, then validates all outputs via ``shared/cli.ts``.
  - ``auto`` (default): Selects ``live-gemini`` iff ``GEMINI_API_KEY`` is set, else ``offline-mock``.

Exit codes:
  - ``0``: All gates passed (and live-gemini judge/generation calls succeeded without errors).
  - ``1``: One or more gates failed, live-gemini error occurred, or report schema validation failed.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import uuid
from collections.abc import Mapping, Sequence
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

# Ensure repo root is importable when invoked as `python evals/export_report.py`.
_REPO_ROOT = Path(__file__).resolve().parent.parent
if str(_REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(_REPO_ROOT))

from evals.bridge import BridgeFn, call_bridge  # noqa: E402
from evals.deterministic import (  # noqa: E402
    DEFAULT_SCENARIOS_PATH,
    EVAL_GATES,
    evaluate_deterministic,
    load_scenarios,
)
from evals.llm_judge import OpenerFn, run_live_gemini  # noqa: E402


def verify_report_schema(
    report: Mapping[str, Any],
    *,
    bridge_fn: BridgeFn | None = None,
    repo_root: Path | None = None,
) -> None:
    """Self-validate an eval report against shared/api/contracts.ts EvalReportSchema."""
    run_bridge: BridgeFn = bridge_fn or (lambda reqs: call_bridge(reqs, repo_root=repo_root))
    responses = run_bridge([{"op": "check_eval_report", "report": dict(report)}])
    check = responses[0]
    if check.get("ok") is not True:
        raise ValueError(f"Eval report failed shared/cli.ts check_eval_report: {check.get('issues')}")


def build_eval_report(
    *,
    mode: str = "auto",
    scenarios: Sequence[Mapping[str, Any]] | None = None,
    scenarios_path: Path | None = None,
    candidates: Mapping[str, Any] | None = None,
    api_key: str | None = None,
    model: str | None = None,
    bridge_fn: BridgeFn | None = None,
    opener: OpenerFn | None = None,
    repo_root: Path | None = None,
) -> dict[str, Any]:
    """Run the ArchSim evaluation pipeline and return a verified EvalReportSchema dict."""
    loaded_scenarios = list(scenarios) if scenarios is not None else load_scenarios(scenarios_path or DEFAULT_SCENARIOS_PATH)
    effective_key = api_key if api_key is not None else os.environ.get("GEMINI_API_KEY", "")

    if mode == "auto":
        resolved_mode = "live-gemini" if effective_key.strip() else "offline-mock"
    elif mode in ("offline-mock", "live-gemini"):
        resolved_mode = mode
    else:
        raise ValueError(f"Unsupported mode '{mode}'. Choose 'auto', 'offline-mock', or 'live-gemini'.")

    if resolved_mode == "live-gemini" and not effective_key.strip():
        raise ValueError("GEMINI_API_KEY is required when --mode live-gemini is explicitly requested.")

    run_bridge: BridgeFn = bridge_fn or (lambda reqs: call_bridge(reqs, repo_root=repo_root))

    merged_candidates: dict[str, Any] | None = dict(candidates) if candidates is not None else None
    live_failures: list[dict[str, str]] = []
    live_ok = True
    judge_score: float | None = None

    if resolved_mode == "live-gemini":
        schema_resp = run_bridge([{"op": "json_schema"}])[0]
        if not schema_resp.get("ok"):
            raise RuntimeError(f"shared/cli.ts json_schema failed: {schema_resp}")
        live_result = run_live_gemini(
            loaded_scenarios,
            api_key=effective_key,
            spec_json_schema=schema_resp["spec"],
            bridge_fn=run_bridge,
            model=model,
            opener=opener,
        )
        live_ok = live_result.ok
        judge_score = live_result.judge_score
        live_failures = live_result.failures
        if live_result.candidates is not None:
            merged_candidates = {**(merged_candidates or {}), **live_result.candidates}

    det_result = evaluate_deterministic(
        loaded_scenarios,
        candidates=merged_candidates,
        bridge_fn=run_bridge,
        repo_root=repo_root,
    )

    now = datetime.now(timezone.utc)
    report_id = f"eval-{now.strftime('%Y%m%dT%H%M%SZ')}-{uuid.uuid4().hex[:8]}"
    all_failures = [*det_result.failures, *live_failures]
    passed = bool(det_result.passed and live_ok)

    report: dict[str, Any] = {
        "id": report_id,
        "createdAt": now.isoformat().replace("+00:00", "Z"),
        "mode": resolved_mode,
        "total": det_result.total,
        "metrics": {
            "schemaValidity": round(det_result.metrics["schemaValidity"], 6),
            "diagnosisAccuracy": round(det_result.metrics["diagnosisAccuracy"], 6),
            "hallucinationRate": round(det_result.metrics["hallucinationRate"], 6),
            "guardrailPassRate": round(det_result.metrics["guardrailPassRate"], 6),
        },
        "judgeScore": round(judge_score, 6) if judge_score is not None else None,
        "passed": passed,
        "failures": all_failures,
    }

    verify_report_schema(report, bridge_fn=run_bridge, repo_root=repo_root)
    return report


def _format_summary(report: Mapping[str, Any]) -> str:
    m = report["metrics"]
    mode = report["mode"]
    mode_note = (
        "Deterministic harness/guardrail regression only (NOT a live LLM quality measurement; judgeScore=null)."
        if mode == "offline-mock"
        else f"Live Gemini evaluation (judgeScore={report['judgeScore']})."
    )
    status = "PASSED" if report["passed"] else "FAILED"
    lines = [
        f"ArchSim Eval [{mode}] -> {status} ({report['total']} scenarios)",
        f"  Note: {mode_note}",
        f"  schemaValidity   : {m['schemaValidity']:.2%} (gate >= {EVAL_GATES['schemaValidity']:.0%})",
        f"  diagnosisAccuracy: {m['diagnosisAccuracy']:.2%} (gate >= {EVAL_GATES['diagnosisAccuracy']:.0%})",
        f"  hallucinationRate: {m['hallucinationRate']:.2%} (gate <= {EVAL_GATES['hallucinationRate']:.0%})",
        f"  guardrailPassRate: {m['guardrailPassRate']:.2%} (gate >= {EVAL_GATES['guardrailPassRate']:.0%})",
        f"  failures         : {len(report['failures'])}",
    ]
    for item in report["failures"][:10]:
        lines.append(f"    - [{item['scenarioId']}] {item['reason']}")
    return "\n".join(lines)


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Run ArchSim Studio offline-mock or live-gemini evaluation and export EvalReport JSON."
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=None,
        help="Path to write the verified EvalReportSchema JSON file (defaults to stdout).",
    )
    parser.add_argument(
        "--mode",
        choices=("auto", "offline-mock", "live-gemini"),
        default="auto",
        help="Evaluation mode. 'auto' uses live-gemini iff GEMINI_API_KEY is set, else offline-mock.",
    )
    parser.add_argument(
        "--scenarios",
        type=Path,
        default=DEFAULT_SCENARIOS_PATH,
        help="Path to golden scenarios JSON (default: evals/golden_scenarios.json).",
    )
    parser.add_argument(
        "--model",
        type=str,
        default=None,
        help="Optional Gemini model override for live-gemini mode.",
    )
    args = parser.parse_args(list(argv) if argv is not None else None)

    try:
        report = build_eval_report(
            mode=args.mode,
            scenarios_path=args.scenarios,
            model=args.model,
        )
    except Exception as exc:  # noqa: BLE001
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1

    rendered = json.dumps(report, ensure_ascii=False, indent=2) + "\n"
    if args.output is not None:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(rendered, encoding="utf-8")
        print(_format_summary(report))
        print(f"  report           : {args.output}")
    else:
        sys.stdout.write(rendered)
        print(_format_summary(report), file=sys.stderr)

    return 0 if report["passed"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
