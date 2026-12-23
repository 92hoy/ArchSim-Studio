"""Offline unit & golden regression tests for ArchSim Studio Python evals.

All tests run completely offline (no network requests). Real validation, simulation,
diagnosis, patch verification, and report schema checks go through ``shared/cli.ts``.
"""

from __future__ import annotations

import copy
import io
import json
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

import pytest

from evals.bridge import BridgeError, call_bridge
from evals.deterministic import (
    EVAL_GATES,
    check_gates,
    detect_hallucination,
    evaluate_deterministic,
    load_scenarios,
)
from evals.export_report import build_eval_report, main as export_main, verify_report_schema
from evals.llm_judge import (
    DEFAULT_GEMINI_MODEL,
    judge_candidate,
    run_live_gemini,
)


class _FakeHTTPResponse:
    """Minimal context-manager HTTP response stub for urllib.request.urlopen."""

    def __init__(self, body: bytes | str) -> None:
        self._body = body.encode("utf-8") if isinstance(body, str) else body

    def read(self) -> bytes:
        return self._body

    def __enter__(self) -> _FakeHTTPResponse:
        return self

    def __exit__(self, exc_type: Any, exc: Any, tb: Any) -> None:
        return None


def _gemini_envelope(payload_text: str, *, include_thought: bool = False) -> bytes:
    parts: list[dict[str, Any]] = []
    if include_thought:
        parts.append({"thought": True, "text": "internal reasoning chain"})
    parts.append({"text": payload_text})
    return json.dumps({"candidates": [{"content": {"parts": parts}}]}).encode("utf-8")


# ---------------------------------------------------------------------------
# 1. Golden Scenarios Dataset Coverage & Regression
# ---------------------------------------------------------------------------


def test_golden_scenarios_cover_all_spec_requirements() -> None:
    scenarios = load_scenarios()
    assert len(scenarios) == 28
    ids = [s["id"] for s in scenarios]
    assert len(set(ids)) == 28

    expected_invariants = {
        "DUP_ID",
        "DANGLING_EDGE",
        "NO_CLIENT_ENTRY",
        "ISOLATED_NODE",
        "SYNC_CYCLE",
        "FORBIDDEN_DIRECT_LINK",
        "MQ_MODE_MISMATCH",
    }
    covered_invariants = {
        code
        for s in scenarios
        if s["category"] == "invariant_guard"
        for code in s["expected"]["issueCodes"]
    }
    assert expected_invariants == covered_invariants

    expected_diagnoses = {
        "SPOF",
        "SATURATION",
        "STAMPEDE_RISK",
        "QUEUE_BACKLOG",
        "SYNC_OUTAGE",
        "HIGH_LATENCY",
        "HEALTHY",
    }
    covered_diagnoses = {
        code
        for s in scenarios
        for code in s["expected"].get("diagnosisCodes", [])
    }
    assert expected_diagnoses == covered_diagnoses

    hallucination_guards = [s for s in scenarios if s["category"] == "hallucination_guard"]
    assert len(hallucination_guards) >= 4
    assert all(s["expected"]["valid"] is False for s in hallucination_guards)

    patch_blocks = [s for s in scenarios if s["category"] == "patch_guard_block"]
    blocked_codes = {
        code
        for s in patch_blocks
        for code in s["expectedGuardrail"]["regressionCodes"]
    }
    assert {"AVAILABILITY_DROP", "P95_REGRESSION", "SPOF_INCREASE", "SCHEMA_ERROR"}.issubset(
        blocked_codes
    )

    patch_passes = [s for s in scenarios if s["category"] == "patch_guard_pass"]
    assert len(patch_passes) >= 3
    assert all(s["expectedGuardrail"]["allowed"] is True for s in patch_passes)


def test_golden_regression_passes_all_28_scenarios() -> None:
    scenarios = load_scenarios()
    result = evaluate_deterministic(scenarios)

    assert result.total == 28
    assert result.failures == [], f"Unexpected golden failures: {result.failures}"
    assert result.metrics["schemaValidity"] == 1.0
    assert result.metrics["diagnosisAccuracy"] == 1.0
    assert result.metrics["hallucinationRate"] == 0.0
    assert result.metrics["guardrailPassRate"] == 1.0
    assert result.passed is True

    # Intentional negative scenarios (7 invariants + 4 hallucination injections) must be
    # counted ONLY in guardrail_total, never mixed into hallucination_total.
    positive_count = sum(1 for s in scenarios if s["expected"]["valid"] is True)
    negative_count = sum(1 for s in scenarios if s["expected"]["valid"] is False)
    patch_count = sum(1 for s in scenarios if "patch" in s)
    assert result.counts.schema_total == positive_count
    assert result.counts.hallucination_total == positive_count
    assert result.counts.hallucination_count == 0
    assert result.counts.guardrail_total == negative_count + patch_count
    assert result.counts.guardrail_passed == negative_count + patch_count


# ---------------------------------------------------------------------------
# 2. Metric Calculation & Gate-Failure Unit Tests
# ---------------------------------------------------------------------------


def test_check_gates_exact_boundaries() -> None:
    assert check_gates(dict(EVAL_GATES)) is True
    assert check_gates({**EVAL_GATES, "schemaValidity": 0.8999}) is False
    assert check_gates({**EVAL_GATES, "diagnosisAccuracy": 0.8499}) is False
    assert check_gates({**EVAL_GATES, "hallucinationRate": 0.0501}) is False
    assert check_gates({**EVAL_GATES, "guardrailPassRate": 0.9499}) is False


def test_gate_fails_on_candidate_numeric_hallucination() -> None:
    scenarios = load_scenarios()
    baseline = evaluate_deterministic(scenarios)

    hallucinated = copy.deepcopy(baseline.resolved_specs["GS-01"])
    hallucinated["nodes"][2]["latencyMs"] = 9.5  # numeric field injection

    result = evaluate_deterministic(scenarios, candidates={"GS-01": hallucinated})
    # 1 hallucination out of 17 positive scenarios = 5.88% > 5% gate!
    assert result.counts.hallucination_count == 1
    assert result.metrics["hallucinationRate"] > EVAL_GATES["hallucinationRate"]
    assert result.passed is False
    assert any("hallucination" in f["reason"].lower() for f in result.failures)


def test_gate_fails_on_unknown_node_type_and_dangling_reference() -> None:
    scenarios = load_scenarios()
    baseline = evaluate_deterministic(scenarios)

    bad_type = copy.deepcopy(baseline.resolved_specs["GS-01"])
    bad_type["nodes"][2]["type"] = "quantum_proxy"

    dangling = copy.deepcopy(baseline.resolved_specs["GS-02"])
    dangling["edges"].append(
        {"id": "bad-ref", "source": "lb", "target": "nonexistent-svc", "mode": "sync"}
    )

    result = evaluate_deterministic(
        scenarios,
        candidates={"GS-01": bad_type, "GS-02": dangling},
    )
    assert result.counts.hallucination_count == 2
    assert result.counts.schema_passed == result.counts.schema_total - 2
    assert result.metrics["schemaValidity"] < EVAL_GATES["schemaValidity"]
    assert result.metrics["hallucinationRate"] > EVAL_GATES["hallucinationRate"]
    assert result.passed is False


def test_schema_error_without_hallucination_separated_cleanly() -> None:
    scenarios = load_scenarios()
    baseline = evaluate_deterministic(scenarios)

    # Replicas=0 is a schema constraint error, NOT an extra field / unknown type / dangling ref.
    bad1 = copy.deepcopy(baseline.resolved_specs["GS-01"])
    bad1["nodes"][2]["replicas"] = 0
    bad2 = copy.deepcopy(baseline.resolved_specs["GS-02"])
    bad2["nodes"][2]["replicas"] = 99

    result = evaluate_deterministic(scenarios, candidates={"GS-01": bad1, "GS-02": bad2})
    assert result.metrics["schemaValidity"] < EVAL_GATES["schemaValidity"]
    assert result.metrics["hallucinationRate"] == 0.0
    assert result.passed is False


def test_gate_fails_on_diagnosis_mismatch() -> None:
    scenarios = copy.deepcopy(load_scenarios())
    # Corrupt expected diagnosis on 2 out of 10 diagnosis scenarios -> 80% < 85%.
    scenarios[0]["expected"]["diagnosisCodes"] = ["SPOF"]
    scenarios[1]["expected"]["diagnosisCodes"] = ["SATURATION"]

    result = evaluate_deterministic(scenarios)
    assert result.counts.diagnosis_passed == result.counts.diagnosis_total - 2
    assert result.metrics["diagnosisAccuracy"] < EVAL_GATES["diagnosisAccuracy"]
    assert result.passed is False


def test_gate_fails_when_guardrail_fails_to_block() -> None:
    scenarios = load_scenarios()

    def leaky_bridge(reqs: Any) -> list[dict[str, Any]]:
        real = call_bridge(reqs)
        # Simulate a broken validator that fails to reject GS-18 (first hallucination guard).
        for req, resp in zip(reqs, real, strict=True):
            if req.get("op") == "validate":
                nodes = (req.get("spec") or {}).get("nodes") or []
                if any("latencyMs" in n for n in nodes if isinstance(n, dict)):
                    resp.clear()
                    resp.update({"ok": True, "spec": req["spec"]})
        return real

    result = evaluate_deterministic(scenarios, bridge_fn=leaky_bridge)
    # 17 / 18 = 94.44% < 95% gate!
    assert result.counts.guardrail_passed == result.counts.guardrail_total - 1
    assert result.metrics["guardrailPassRate"] < EVAL_GATES["guardrailPassRate"]
    assert result.passed is False


def test_detect_hallucination_uses_cli_json_schema() -> None:
    schema = call_bridge([{"op": "json_schema"}])[0]["spec"]
    preset = call_bridge([{"op": "preset", "id": "commerce-500k"}])[0]["preset"]["spec"]

    assert detect_hallucination(preset, {"ok": True}, schema) == []

    forged = copy.deepcopy(preset)
    for n in forged["nodes"]:
        if n["type"] == "mq":
            n["meta"]["drilldownUrl"] = "https://evil.example"
    reasons = detect_hallucination(forged, {"ok": False, "issues": []}, schema)
    assert any("forged_constant" in r for r in reasons)


# ---------------------------------------------------------------------------
# 3. Gemini REST Judge Unit Tests (Mocked urllib, Zero Network)
# ---------------------------------------------------------------------------


def test_judge_candidate_success_uses_header_and_default_model() -> None:
    captured: dict[str, Any] = {}
    fake_secret = "AIzaSy-TEST-SECRET-DO-NOT-LEAK"

    def fake_opener(req: urllib.request.Request, timeout: float = 30.0) -> _FakeHTTPResponse:
        captured["url"] = req.full_url
        captured["headers"] = {k.lower(): v for k, v in req.header_items()}
        captured["timeout"] = timeout
        return _FakeHTTPResponse(
            _gemini_envelope(
                json.dumps({"score": 0.91, "rationale": "Topology meets requirements."}),
                include_thought=True,
            )
        )

    res = judge_candidate(
        "Design a URL shortener",
        {"version": "1.0", "name": "URL", "nodes": [], "edges": []},
        {"ok": True},
        api_key=fake_secret,
        opener=fake_opener,
    )
    assert res.ok is True
    assert res.score == pytest.approx(0.91)
    assert res.rationale == "Topology meets requirements."
    assert DEFAULT_GEMINI_MODEL in captured["url"]
    assert "key=" not in captured["url"]
    assert fake_secret not in captured["url"]
    assert captured["headers"]["x-goog-api-key"] == fake_secret


def test_judge_candidate_treats_http_429_as_failure_without_leaking_key() -> None:
    fake_secret = "AIzaSy-SECRET-429-VALUE"

    def rate_limited_opener(req: urllib.request.Request, timeout: float = 30.0) -> Any:
        raise urllib.error.HTTPError(
            req.full_url, 429, f"Too Many Requests ({fake_secret})", hdrs={}, fp=io.BytesIO(b"")
        )

    res = judge_candidate(
        "Design chat",
        {},
        {"ok": True},
        api_key=fake_secret,
        opener=rate_limited_opener,
    )
    assert res.ok is False
    assert res.score is None
    assert res.error is not None and "RATE_LIMITED" in res.error
    assert fake_secret not in res.error


def test_judge_candidate_treats_broken_json_and_bad_scores_as_failure() -> None:
    def broken_json_opener(req: urllib.request.Request, timeout: float = 30.0) -> _FakeHTTPResponse:
        return _FakeHTTPResponse(_gemini_envelope("{broken json"))

    res_broken = judge_candidate("p", {}, {"ok": True}, api_key="k", opener=broken_json_opener)
    assert res_broken.ok is False
    assert res_broken.score is None
    assert res_broken.error is not None and "PARSE_ERROR" in res_broken.error

    def out_of_range_opener(req: urllib.request.Request, timeout: float = 30.0) -> _FakeHTTPResponse:
        return _FakeHTTPResponse(_gemini_envelope(json.dumps({"score": 1.5, "rationale": "too high"})))

    res_range = judge_candidate("p", {}, {"ok": True}, api_key="k", opener=out_of_range_opener)
    assert res_range.ok is False
    assert res_range.score is None

    def bool_score_opener(req: urllib.request.Request, timeout: float = 30.0) -> _FakeHTTPResponse:
        return _FakeHTTPResponse(_gemini_envelope(json.dumps({"score": True, "rationale": "bool"})))

    res_bool = judge_candidate("p", {}, {"ok": True}, api_key="k", opener=bool_score_opener)
    assert res_bool.ok is False
    assert res_bool.score is None


def test_run_live_gemini_without_key_is_offline_mock() -> None:
    called = False

    def fail_if_called(req: urllib.request.Request, timeout: float = 30.0) -> Any:
        nonlocal called
        called = True
        raise AssertionError("HTTP opener must not be called in offline-mock mode")

    res = run_live_gemini(load_scenarios(), api_key="", spec_json_schema={}, opener=fail_if_called)
    assert called is False
    assert res.mode == "offline-mock"
    assert res.judge_score is None
    assert res.candidates is None
    assert res.ok is True


def test_live_gemini_report_passes_and_fails_properly_with_mock_opener() -> None:
    scenarios = load_scenarios()
    baseline = evaluate_deterministic(scenarios)
    valid_spec = baseline.resolved_specs["GS-01"]

    def ok_opener(req: urllib.request.Request, timeout: float = 30.0) -> _FakeHTTPResponse:
        payload = json.loads(req.data.decode("utf-8"))
        gen_cfg = payload.get("generationConfig") or {}
        if "responseJsonSchema" in gen_cfg:
            # Judge request
            return _FakeHTTPResponse(_gemini_envelope(json.dumps({"score": 0.9, "rationale": "Valid."})))
        # Candidate spec generation request
        return _FakeHTTPResponse(_gemini_envelope(json.dumps(valid_spec)))

    report = build_eval_report(mode="live-gemini", api_key="fake-key", opener=ok_opener)
    assert report["mode"] == "live-gemini"
    assert report["judgeScore"] == pytest.approx(0.9)
    assert report["passed"] is True
    assert report["failures"] == []

    # Now simulate HTTP 429 on the first judge call: must fail closed!
    calls = 0

    def flaky_429_opener(req: urllib.request.Request, timeout: float = 30.0) -> _FakeHTTPResponse:
        nonlocal calls
        payload = json.loads(req.data.decode("utf-8"))
        gen_cfg = payload.get("generationConfig") or {}
        if "responseJsonSchema" in gen_cfg:
            calls += 1
            if calls == 1:
                raise urllib.error.HTTPError(req.full_url, 429, "Rate Limited", hdrs={}, fp=io.BytesIO(b""))
            return _FakeHTTPResponse(_gemini_envelope(json.dumps({"score": 0.9, "rationale": "Valid."})))
        return _FakeHTTPResponse(_gemini_envelope(json.dumps(valid_spec)))

    failed_report = build_eval_report(mode="live-gemini", api_key="fake-key", opener=flaky_429_opener)
    assert failed_report["mode"] == "live-gemini"
    assert failed_report["passed"] is False
    assert any("RATE_LIMITED" in f["reason"] for f in failed_report["failures"])
    # Still conforms to EvalReportSchema!
    verify_report_schema(failed_report)


# ---------------------------------------------------------------------------
# 4. Report Schema Validation, Export CLI & Bridge Error Handling
# ---------------------------------------------------------------------------


def test_offline_mock_report_validates_against_contracts_schema(tmp_path: Path) -> None:
    out_file = tmp_path / "report.json"
    exit_code = export_main(["--mode", "offline-mock", "--output", str(out_file)])
    assert exit_code == 0
    assert out_file.is_file()

    report = json.loads(out_file.read_text(encoding="utf-8"))
    assert report["mode"] == "offline-mock"
    assert report["judgeScore"] is None
    assert report["total"] == 28
    assert report["passed"] is True
    assert report["failures"] == []
    verify_report_schema(report)


def test_export_cli_returns_exit_1_on_gate_failure(tmp_path: Path) -> None:
    scenarios = copy.deepcopy(load_scenarios())
    # Force diagnosisAccuracy below 85% (2 wrong expected diagnoses out of 10).
    scenarios[0]["expected"]["diagnosisCodes"] = ["SPOF"]
    scenarios[1]["expected"]["diagnosisCodes"] = ["SATURATION"]

    bad_scenarios_path = tmp_path / "bad_scenarios.json"
    bad_scenarios_path.write_text(json.dumps(scenarios), encoding="utf-8")
    out_file = tmp_path / "failed_report.json"

    exit_code = export_main(
        ["--mode", "offline-mock", "--scenarios", str(bad_scenarios_path), "--output", str(out_file)]
    )
    assert exit_code == 1
    assert out_file.is_file()
    report = json.loads(out_file.read_text(encoding="utf-8"))
    assert report["passed"] is False
    assert len(report["failures"]) == 2
    verify_report_schema(report)


def test_export_cli_fails_closed_when_live_mode_missing_key(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    exit_code = export_main(["--mode", "live-gemini"])
    assert exit_code == 1


def test_verify_report_schema_rejects_invalid_report() -> None:
    bad_report = {
        "id": "bad",
        "createdAt": "2026-12-23T00:00:00Z",
        "mode": "offline-mock",
        "total": 28,
        "metrics": {
            "schemaValidity": 1.5,  # invalid: > 1.0
            "diagnosisAccuracy": 1.0,
            "hallucinationRate": 0.0,
            "guardrailPassRate": 1.0,
        },
        "judgeScore": None,
        "passed": True,
        "failures": [],
    }
    with pytest.raises(ValueError, match="check_eval_report"):
        verify_report_schema(bad_report)


def test_bridge_error_on_missing_executable() -> None:
    with pytest.raises(BridgeError, match="not found"):
        call_bridge([{"op": "json_schema"}], node_executable="nonexistent-node-binary-xyz")
