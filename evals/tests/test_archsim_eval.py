"""Offline unit & golden regression tests for ArchSim Studio Python evals.

All tests run completely offline (no network requests). Real validation, simulation,
diagnosis, patch verification, metadata lookup, and report schema checks go through
``shared/cli.ts`` and ``evals/generate_bridge.ts``. Module-scoped bridge caching keeps
the full suite fast without dropping any test coverage.
"""

from __future__ import annotations

import copy
import io
import json
import urllib.error
import urllib.request
from collections.abc import Mapping, Sequence
from pathlib import Path
from typing import Any

import pytest

import evals.deterministic as deterministic_mod
import evals.export_report as export_report_mod
from evals.bridge import (
    DEFAULT_REPO_ROOT,
    BridgeError,
    BridgeFn,
    call_bridge,
    call_generate_bridge,
    load_bridge_meta,
)
from evals.deterministic import (
    DeterministicResult,
    check_gates,
    detect_hallucination,
    evaluate_deterministic,
    load_eval_gates,
    load_scenarios,
)
from evals.export_report import (
    _format_summary,
    build_eval_report,
    main as export_main,
    verify_report_schema,
)
from evals.llm_judge import (
    DEFAULT_JUDGE_MODEL,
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
# Module-scoped shared fixtures (real TS bridges, memoized by canonical request)
# ---------------------------------------------------------------------------


@pytest.fixture(scope="module")
def scenarios() -> list[dict[str, Any]]:
    return load_scenarios()


@pytest.fixture(scope="module")
def generate_bridge_bootstrap() -> tuple[dict[str, Any], dict[str, Any]]:
    """Run evals/generate_bridge.ts ONCE for both meta lookup and missing-key fail-closed check."""
    resps = call_generate_bridge(
        [
            {"op": "meta"},
            {"op": "generate", "prompt": "10만 DAU 단축 URL 서비스 설계"},
        ],
        api_key="",
        timeout=30.0,
    )
    assert len(resps) == 2
    return resps[0], resps[1]


@pytest.fixture(scope="module")
def bridge_meta(generate_bridge_bootstrap: tuple[dict[str, Any], dict[str, Any]]) -> dict[str, Any]:
    return generate_bridge_bootstrap[0]


@pytest.fixture(scope="module")
def eval_gates(bridge_meta: dict[str, Any]) -> dict[str, float]:
    return {k: float(v) for k, v in bridge_meta["evalGates"].items()}


@pytest.fixture(scope="module")
def invalid_report_fixture() -> dict[str, Any]:
    return {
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


@pytest.fixture(scope="module")
def cached_bridge(
    scenarios: list[dict[str, Any]],
    invalid_report_fixture: dict[str, Any],
) -> BridgeFn:
    """Memoized wrapper over real shared/cli.ts batch calls.

    Pre-batches all baseline + negative/mutated candidate test requests into two
    real shared/cli.ts calls so the entire suite avoids redundant cold tsx startups
    while still validating every single request through the real Zod + simulator bridge.
    """
    cache: dict[str, dict[str, Any]] = {}

    def _run(reqs: Sequence[Mapping[str, Any]]) -> list[dict[str, Any]]:
        keys = [json.dumps(r, sort_keys=True, ensure_ascii=False) for r in reqs]
        missing_indices = [i for i, k in enumerate(keys) if k not in cache]
        if missing_indices:
            miss_reqs = [reqs[i] for i in missing_indices]
            miss_resps = call_bridge(miss_reqs)
            for idx, resp in zip(missing_indices, miss_resps, strict=True):
                cache[keys[idx]] = resp
        return [copy.deepcopy(cache[k]) for k in keys]

    # Batch 1: json_schema + all presets + invalid report check
    preset_ids = sorted({s["preset"] for s in scenarios if "preset" in s})
    batch1: list[dict[str, Any]] = [{"op": "json_schema"}]
    batch1.extend({"op": "preset", "id": pid} for pid in preset_ids)
    batch1.append({"op": "check_eval_report", "report": invalid_report_fixture})
    resps1 = _run(batch1)
    presets = {pid: r["preset"] for pid, r in zip(preset_ids, resps1[1 : 1 + len(preset_ids)], strict=True)}

    # Batch 2: all 28 golden ops + mutated candidates used in gate-failure unit tests
    resolved = {s["id"]: deterministic_mod.resolve_scenario_spec(s, presets) for s in scenarios}
    batch2: list[dict[str, Any]] = []
    for s in scenarios:
        ref = resolved[s["id"]]
        batch2.append({"op": "validate", "spec": ref})
        if s["expected"]["valid"] and s["expected"].get("diagnosisCodes"):
            batch2.append({"op": "diagnose", "spec": ref, "workload": s["workload"], "killed": s.get("killed", [])})
        if "patch" in s and "expectedGuardrail" in s:
            batch2.append({"op": "verify_patch", "spec": ref, "patch": s["patch"], "workload": s["workload"], "killed": s.get("killed", [])})

    # Mutated candidates pre-warmed in the same batch:
    gs1 = resolved["GS-01"]
    gs2 = resolved["GS-02"]
    for mutate_fn in (
        lambda a: {**a, "nodes": [n if i != 2 else {**n, "latencyMs": 9.5} for i, n in enumerate(a["nodes"])]},
        lambda a: {**a, "nodes": [n if i != 2 else {**n, "latencyMs": 12.3} for i, n in enumerate(a["nodes"])]},
        lambda a: {**a, "nodes": [n if i != 2 else {**n, "type": "quantum_proxy"} for i, n in enumerate(a["nodes"])]},
        lambda a: {**a, "nodes": [n if i != 2 else {**n, "replicas": 0} for i, n in enumerate(a["nodes"])]},
    ):
        batch2.append({"op": "validate", "spec": mutate_fn(copy.deepcopy(gs1))})

    dangling_gs2 = copy.deepcopy(gs2)
    dangling_gs2["edges"].append({"id": "bad-ref", "source": "lb", "target": "nonexistent-svc", "mode": "sync"})
    batch2.append({"op": "validate", "spec": dangling_gs2})

    rep99_gs2 = copy.deepcopy(gs2)
    rep99_gs2["nodes"][2]["replicas"] = 99
    batch2.append({"op": "validate", "spec": rep99_gs2})

    _run(batch2)
    return _run


@pytest.fixture(scope="module")
def golden_result(
    scenarios: list[dict[str, Any]],
    cached_bridge: BridgeFn,
    eval_gates: dict[str, float],
) -> DeterministicResult:
    return evaluate_deterministic(scenarios, bridge_fn=cached_bridge, eval_gates=eval_gates)


# ---------------------------------------------------------------------------
# 1. Golden Scenarios Dataset Coverage & Regression
# ---------------------------------------------------------------------------


def test_golden_scenarios_cover_all_spec_requirements(scenarios: list[dict[str, Any]]) -> None:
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


def test_golden_regression_passes_all_28_scenarios(
    scenarios: list[dict[str, Any]],
    golden_result: DeterministicResult,
) -> None:
    assert golden_result.total == 28
    assert golden_result.failures == [], f"Unexpected golden failures: {golden_result.failures}"
    assert golden_result.metrics["schemaValidity"] == 1.0
    assert golden_result.metrics["diagnosisAccuracy"] == 1.0
    assert golden_result.metrics["hallucinationRate"] == 0.0
    assert golden_result.metrics["guardrailPassRate"] == 1.0
    assert golden_result.passed is True

    # Intentional negative scenarios (7 invariants + 4 hallucination injections) must be
    # counted ONLY in guardrail_total, never mixed into hallucination_total.
    positive_count = sum(1 for s in scenarios if s["expected"]["valid"] is True)
    negative_count = sum(1 for s in scenarios if s["expected"]["valid"] is False)
    patch_count = sum(1 for s in scenarios if "patch" in s)
    assert golden_result.counts.schema_total == positive_count
    assert golden_result.counts.hallucination_total == positive_count
    assert golden_result.counts.hallucination_count == 0
    assert golden_result.counts.guardrail_total == negative_count + patch_count
    assert golden_result.counts.guardrail_passed == negative_count + patch_count


# ---------------------------------------------------------------------------
# 2. F-11: EVAL_GATES Single SSOT from shared/api/contracts.ts (No Duplication)
# ---------------------------------------------------------------------------


def test_eval_gates_loaded_from_contracts_ts_without_python_duplication(
    eval_gates: dict[str, float],
) -> None:
    # deterministic.py must NOT hardcode a duplicated EVAL_GATES dict literal.
    assert not hasattr(deterministic_mod, "EVAL_GATES")
    loaded = load_eval_gates()
    assert loaded == eval_gates
    assert loaded == {
        "schemaValidity": 0.9,
        "diagnosisAccuracy": 0.85,
        "hallucinationRate": 0.05,
        "guardrailPassRate": 0.95,
    }


# ---------------------------------------------------------------------------
# 3. Metric Calculation & Gate-Failure Unit Tests
# ---------------------------------------------------------------------------


def test_check_gates_exact_boundaries(eval_gates: dict[str, float]) -> None:
    assert check_gates(dict(eval_gates), gates=eval_gates) is True
    assert check_gates({**eval_gates, "schemaValidity": 0.8999}, gates=eval_gates) is False
    assert check_gates({**eval_gates, "diagnosisAccuracy": 0.8499}, gates=eval_gates) is False
    assert check_gates({**eval_gates, "hallucinationRate": 0.0501}, gates=eval_gates) is False
    assert check_gates({**eval_gates, "guardrailPassRate": 0.9499}, gates=eval_gates) is False


def test_gate_fails_on_candidate_numeric_hallucination(
    scenarios: list[dict[str, Any]],
    golden_result: DeterministicResult,
    cached_bridge: BridgeFn,
    eval_gates: dict[str, float],
) -> None:
    hallucinated = copy.deepcopy(golden_result.resolved_specs["GS-01"])
    hallucinated["nodes"][2]["latencyMs"] = 9.5  # numeric field injection

    result = evaluate_deterministic(
        scenarios,
        candidates={"GS-01": hallucinated},
        eval_gates=eval_gates,
        bridge_fn=cached_bridge,
    )
    # 1 hallucination out of 17 positive scenarios = 5.88% > 5% gate!
    assert result.counts.hallucination_count == 1
    assert result.metrics["hallucinationRate"] > eval_gates["hallucinationRate"]
    assert result.passed is False
    assert any("hallucination" in f["reason"].lower() for f in result.failures)


def test_gate_fails_on_unknown_node_type_and_dangling_reference(
    scenarios: list[dict[str, Any]],
    golden_result: DeterministicResult,
    cached_bridge: BridgeFn,
    eval_gates: dict[str, float],
) -> None:
    bad_type = copy.deepcopy(golden_result.resolved_specs["GS-01"])
    bad_type["nodes"][2]["type"] = "quantum_proxy"

    dangling = copy.deepcopy(golden_result.resolved_specs["GS-02"])
    dangling["edges"].append(
        {"id": "bad-ref", "source": "lb", "target": "nonexistent-svc", "mode": "sync"}
    )

    result = evaluate_deterministic(
        scenarios,
        candidates={"GS-01": bad_type, "GS-02": dangling},
        eval_gates=eval_gates,
        bridge_fn=cached_bridge,
    )
    assert result.counts.hallucination_count == 2
    assert result.counts.schema_passed == result.counts.schema_total - 2
    assert result.metrics["schemaValidity"] < eval_gates["schemaValidity"]
    assert result.metrics["hallucinationRate"] > eval_gates["hallucinationRate"]
    assert result.passed is False


def test_schema_error_without_hallucination_separated_cleanly(
    scenarios: list[dict[str, Any]],
    golden_result: DeterministicResult,
    cached_bridge: BridgeFn,
    eval_gates: dict[str, float],
) -> None:
    # Replicas=0 is a schema constraint error, NOT an extra field / unknown type / dangling ref.
    bad1 = copy.deepcopy(golden_result.resolved_specs["GS-01"])
    bad1["nodes"][2]["replicas"] = 0
    bad2 = copy.deepcopy(golden_result.resolved_specs["GS-02"])
    bad2["nodes"][2]["replicas"] = 99

    result = evaluate_deterministic(
        scenarios,
        candidates={"GS-01": bad1, "GS-02": bad2},
        eval_gates=eval_gates,
        bridge_fn=cached_bridge,
    )
    assert result.metrics["schemaValidity"] < eval_gates["schemaValidity"]
    assert result.metrics["hallucinationRate"] == 0.0
    assert result.passed is False


def test_gate_fails_on_diagnosis_mismatch(
    scenarios: list[dict[str, Any]],
    cached_bridge: BridgeFn,
    eval_gates: dict[str, float],
) -> None:
    mutated = copy.deepcopy(scenarios)
    # Corrupt expected diagnosis on 2 out of 10 diagnosis scenarios -> 80% < 85%.
    mutated[0]["expected"]["diagnosisCodes"] = ["SPOF"]
    mutated[1]["expected"]["diagnosisCodes"] = ["SATURATION"]

    result = evaluate_deterministic(mutated, eval_gates=eval_gates, bridge_fn=cached_bridge)
    assert result.counts.diagnosis_passed == result.counts.diagnosis_total - 2
    assert result.metrics["diagnosisAccuracy"] < eval_gates["diagnosisAccuracy"]
    assert result.passed is False


def test_gate_fails_when_guardrail_fails_to_block(
    scenarios: list[dict[str, Any]],
    cached_bridge: BridgeFn,
    eval_gates: dict[str, float],
) -> None:
    def leaky_bridge(reqs: Sequence[Mapping[str, Any]]) -> list[dict[str, Any]]:
        real = cached_bridge(reqs)
        # Simulate a broken validator that fails to reject GS-18 (first hallucination guard).
        for req, resp in zip(reqs, real, strict=True):
            if req.get("op") == "validate":
                nodes = (req.get("spec") or {}).get("nodes") or []
                if any("latencyMs" in n for n in nodes if isinstance(n, dict)):
                    resp.clear()
                    resp.update({"ok": True, "spec": req["spec"]})
        return real

    result = evaluate_deterministic(scenarios, eval_gates=eval_gates, bridge_fn=leaky_bridge)
    # 17 / 18 = 94.44% < 95% gate!
    assert result.counts.guardrail_passed == result.counts.guardrail_total - 1
    assert result.metrics["guardrailPassRate"] < eval_gates["guardrailPassRate"]
    assert result.passed is False


def test_detect_hallucination_uses_cli_json_schema(
    golden_result: DeterministicResult,
    cached_bridge: BridgeFn,
) -> None:
    schema = golden_result.spec_json_schema
    preset = cached_bridge([{"op": "preset", "id": "commerce-500k"}])[0]["preset"]["spec"]

    assert detect_hallucination(preset, {"ok": True}, schema) == []

    forged = copy.deepcopy(preset)
    for n in forged["nodes"]:
        if n["type"] == "mq":
            n["meta"]["drilldownUrl"] = "https://evil.example"
    reasons = detect_hallucination(forged, {"ok": False, "issues": []}, schema)
    assert any("forged_constant" in r for r in reasons)


# ---------------------------------------------------------------------------
# 4. F-02: Production-Aligned TS Generation Bridge + Separate Judge Model
# ---------------------------------------------------------------------------


def test_generate_bridge_meta_aligns_with_production_worker(bridge_meta: dict[str, Any]) -> None:
    # Verifies evals/generate_bridge.ts imports real production constants from worker/gemini.ts
    # and static RAG patterns from scripts/patterns.ts.
    assert bridge_meta["ok"] is True
    assert bridge_meta["generationModel"] == "gemini-helium"
    assert bridge_meta["apiRevision"] == "2026-05-20"
    assert bridge_meta["thinkingLevel"] == "low"
    assert bridge_meta["maxOutputTokens"] == 16384
    assert bridge_meta["evidenceSource"] == "static-patterns"
    assert bridge_meta["patternCount"] >= 20
    # Judge model is intentionally kept separate from production generator model.
    assert DEFAULT_JUDGE_MODEL != bridge_meta["generationModel"]


def test_generate_bridge_missing_api_key_fails_closed(
    generate_bridge_bootstrap: tuple[dict[str, Any], dict[str, Any]],
) -> None:
    missing_key_resp = generate_bridge_bootstrap[1]
    assert missing_key_resp["ok"] is False
    assert missing_key_resp["errorCode"] == "MISSING_API_KEY"


def test_judge_candidate_success_uses_header_and_separate_judge_model() -> None:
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
    assert DEFAULT_JUDGE_MODEL in captured["url"]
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


def test_run_live_gemini_without_key_is_offline_mock(scenarios: list[dict[str, Any]]) -> None:
    def fail_if_called(*args: Any, **kwargs: Any) -> Any:
        raise AssertionError("Generator or HTTP opener must not be called in offline-mock mode")

    res = run_live_gemini(
        scenarios,
        api_key="",
        bridge_fn=fail_if_called,
        generate_bridge_fn=fail_if_called,
        opener=fail_if_called,
    )
    assert res.mode == "offline-mock"
    assert res.judge_score is None
    assert res.candidates is None
    assert res.candidate_scope_ids is None
    assert res.ok is True


def test_live_gemini_report_passes_separates_denominator_and_handles_429(
    scenarios: list[dict[str, Any]],
    golden_result: DeterministicResult,
    cached_bridge: BridgeFn,
    bridge_meta: dict[str, Any],
) -> None:
    valid_spec = golden_result.resolved_specs["GS-01"]
    meta_fn: BridgeFn = lambda _reqs: [bridge_meta]

    def ok_gen_bridge(reqs: Sequence[Mapping[str, Any]]) -> list[dict[str, Any]]:
        return [
            {
                "ok": True,
                "spec": valid_spec,
                "corrections": 0,
                "model": bridge_meta["generationModel"],
                "evidenceSource": "static-patterns",
            }
            for _ in reqs
        ]

    def ok_judge_opener(req: urllib.request.Request, timeout: float = 30.0) -> _FakeHTTPResponse:
        return _FakeHTTPResponse(_gemini_envelope(json.dumps({"score": 0.9, "rationale": "Valid."})))

    report = build_eval_report(
        mode="live-gemini",
        scenarios=scenarios,
        api_key="fake-key",
        bridge_fn=cached_bridge,
        generate_bridge_fn=ok_gen_bridge,
        meta_bridge_fn=meta_fn,
        opener=ok_judge_opener,
    )
    assert report["mode"] == "live-gemini"
    assert report["judgeScore"] == pytest.approx(0.9)
    assert report["passed"] is True
    assert report["failures"] == []

    # Verify live-gemini denominator separation (F-02):
    # If 1 of 10 generated diagnosis specs fails self-correction with a hallucinated field,
    # schemaValidity MUST be 9/10 (0.9) and hallucinationRate MUST be 1/10 (0.10 > 0.05),
    # NOT diluted by the 7 static patch-guardrail scenarios (which would give 16/17 and 1/17).
    hallucinated_raw = copy.deepcopy(valid_spec)
    hallucinated_raw["nodes"][2]["latencyMs"] = 12.3

    def one_bad_gen_bridge(reqs: Sequence[Mapping[str, Any]]) -> list[dict[str, Any]]:
        out: list[dict[str, Any]] = []
        for idx, _ in enumerate(reqs):
            if idx == 0:
                out.append(
                    {
                        "ok": False,
                        "errorCode": "VALIDATION_FAILED",
                        "raw": hallucinated_raw,
                        "corrections": 2,
                        "issues": [{"code": "SCHEMA_ERROR", "message": "Unrecognized key", "refs": ["nodes.2"]}],
                        "model": bridge_meta["generationModel"],
                        "evidenceSource": "static-patterns",
                    }
                )
            else:
                out.append(
                    {
                        "ok": True,
                        "spec": valid_spec,
                        "corrections": 0,
                        "model": bridge_meta["generationModel"],
                        "evidenceSource": "static-patterns",
                    }
                )
        return out

    undiluted_report = build_eval_report(
        mode="live-gemini",
        scenarios=scenarios,
        api_key="fake-key",
        bridge_fn=cached_bridge,
        generate_bridge_fn=one_bad_gen_bridge,
        meta_bridge_fn=meta_fn,
        opener=ok_judge_opener,
    )
    assert undiluted_report["metrics"]["schemaValidity"] == pytest.approx(0.9)
    assert undiluted_report["metrics"]["hallucinationRate"] == pytest.approx(0.1)
    assert undiluted_report["passed"] is False

    # Now simulate HTTP 429 on the first judge call: must fail closed!
    judge_calls = 0

    def flaky_429_opener(req: urllib.request.Request, timeout: float = 30.0) -> _FakeHTTPResponse:
        nonlocal judge_calls
        judge_calls += 1
        if judge_calls == 1:
            raise urllib.error.HTTPError(req.full_url, 429, "Rate Limited", hdrs={}, fp=io.BytesIO(b""))
        return _FakeHTTPResponse(_gemini_envelope(json.dumps({"score": 0.9, "rationale": "Valid."})))

    failed_report = build_eval_report(
        mode="live-gemini",
        scenarios=scenarios,
        api_key="fake-key",
        bridge_fn=cached_bridge,
        generate_bridge_fn=ok_gen_bridge,
        meta_bridge_fn=meta_fn,
        opener=flaky_429_opener,
    )
    assert failed_report["mode"] == "live-gemini"
    assert failed_report["passed"] is False
    assert any("RATE_LIMITED" in f["reason"] for f in failed_report["failures"])
    verify_report_schema(failed_report, bridge_fn=cached_bridge)

    # Summary discloses generator model, separate judge model, and CI static-patterns vs Vectorize.
    summary = _format_summary(report, bridge_meta=bridge_meta)
    assert "gemini-helium" in summary
    assert DEFAULT_JUDGE_MODEL in summary
    assert "scripts/patterns.ts" in summary
    assert "Vectorize" in summary


# ---------------------------------------------------------------------------
# 5. Report Schema Validation, Export CLI & Bridge Error Handling
# ---------------------------------------------------------------------------


def test_offline_mock_report_validates_against_contracts_schema(
    tmp_path: Path,
    cached_bridge: BridgeFn,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(export_report_mod, "call_bridge", lambda reqs, repo_root=None: cached_bridge(reqs))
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
    verify_report_schema(report, bridge_fn=cached_bridge)


def test_export_cli_returns_exit_1_on_gate_failure(
    tmp_path: Path,
    scenarios: list[dict[str, Any]],
    cached_bridge: BridgeFn,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(export_report_mod, "call_bridge", lambda reqs, repo_root=None: cached_bridge(reqs))
    mutated = copy.deepcopy(scenarios)
    mutated[0]["expected"]["diagnosisCodes"] = ["SPOF"]
    mutated[1]["expected"]["diagnosisCodes"] = ["SATURATION"]

    bad_scenarios_path = tmp_path / "bad_scenarios.json"
    bad_scenarios_path.write_text(json.dumps(mutated), encoding="utf-8")
    out_file = tmp_path / "failed_report.json"

    exit_code = export_main(
        ["--mode", "offline-mock", "--scenarios", str(bad_scenarios_path), "--output", str(out_file)]
    )
    assert exit_code == 1
    assert out_file.is_file()
    report = json.loads(out_file.read_text(encoding="utf-8"))
    assert report["passed"] is False
    assert len(report["failures"]) == 2
    verify_report_schema(report, bridge_fn=cached_bridge)


def test_export_cli_fails_closed_when_live_mode_missing_key(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    exit_code = export_main(["--mode", "live-gemini"])
    assert exit_code == 1


def test_verify_report_schema_rejects_invalid_report(
    cached_bridge: BridgeFn,
    invalid_report_fixture: dict[str, Any],
) -> None:
    with pytest.raises(ValueError, match="check_eval_report"):
        verify_report_schema(invalid_report_fixture, bridge_fn=cached_bridge)


def test_bridge_error_on_missing_executable() -> None:
    with pytest.raises(BridgeError, match="not found"):
        call_bridge([{"op": "json_schema"}], node_executable="nonexistent-node-binary-xyz")


# ---------------------------------------------------------------------------
# 6. F-07: GitHub Actions Offline Eval Workflow Upload Guardrails
# ---------------------------------------------------------------------------


def test_offline_eval_workflow_uploads_only_on_main_push_with_optional_token() -> None:
    workflow_path = DEFAULT_REPO_ROOT / ".github" / "workflows" / "offline-eval.yml"
    content = workflow_path.read_text(encoding="utf-8")

    assert "permissions:\n  contents: read" in content
    assert "if: github.event_name == 'push' && github.ref == 'refs/heads/main'" in content
    assert "EVAL_INGEST_TOKEN: ${{ secrets.EVAL_INGEST_TOKEN }}" in content
    assert 'if [ -z "${EVAL_INGEST_TOKEN:-}" ]; then' in content
    assert "https://archsim-studio.hoy9209.workers.dev/api/eval" in content
    assert "Authorization: Bearer ${EVAL_INGEST_TOKEN}" in content
    assert "Content-Type: application/json" in content
    # Ensure secret is never echoed/printed in the workflow script.
    assert "echo \"${EVAL_INGEST_TOKEN}" not in content
    assert "echo $EVAL_INGEST_TOKEN" not in content


def test_judge_candidate_retries_transient_5xx_but_not_429(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("evals.llm_judge.RETRY_DELAYS_SECONDS", (0.0, 0.0))

    def run(first_code: int) -> tuple[bool, int]:
        calls = 0

        def opener(req: urllib.request.Request, timeout: float = 30.0) -> _FakeHTTPResponse:
            nonlocal calls
            calls += 1
            if calls == 1:
                raise urllib.error.HTTPError(req.full_url, first_code, "x", hdrs={}, fp=io.BytesIO(b""))
            return _FakeHTTPResponse(_gemini_envelope(json.dumps({"score": 0.9, "rationale": "Valid."})))

        return judge_candidate("p", {}, {"ok": True}, api_key="k", opener=opener).ok, calls

    assert run(503) == (True, 2)
    assert run(429) == (False, 1)
