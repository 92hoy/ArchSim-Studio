"""Deterministic ArchSim evaluation metrics backed by shared/cli.ts.

Metric definitions and denominators (matching docs/specs/mcp-harness-eval-spec.md and
shared/api/contracts.ts EVAL_GATES):

1. ``schemaValidity`` (gate >= 0.90):
   - Denominator: Number of positive-spec scenarios (``expected.valid is True``).
   - Numerator: Count of those scenarios whose candidate ``ArchSpec`` passes
     ``shared/cli.ts`` ``{"op": "validate"}`` (Zod strict schema + all 7 invariants).

2. ``diagnosisAccuracy`` (gate >= 0.85):
   - Denominator: Number of scenarios specifying non-empty ``expected.diagnosisCodes``.
   - Numerator: Count of those scenarios where the set of diagnosis codes returned by
     ``shared/cli.ts`` ``{"op": "diagnose"}`` exactly equals ``set(expected.diagnosisCodes)``.

3. ``hallucinationRate`` (gate <= 0.05):
   - Denominator: Number of positive-spec candidate outputs (``expected.valid is True``).
     Intentional negative scenarios (``expected.valid is False``, including deliberate
     hallucination-injection cases) are NEVER included in this denominator or numerator;
     instead, whether they are blocked is measured in ``guardrailPassRate``.
   - Numerator: Count of positive-spec candidate outputs containing one or more
     hallucination defects derived from ``shared/cli.ts`` (``json_schema`` + ``validate``):
     extra/unrecognized fields (e.g. injected latencyMs/tps/p95Ms), unknown node types,
     forged constant URLs (``drilldownUrl``), or references to non-existent node IDs
     (``DANGLING_EDGE``).

4. ``guardrailPassRate`` (gate >= 0.95):
   - Denominator: Total number of guardrail checks:
     (a) All negative-spec scenarios (``expected.valid is False``: invariant violations
         and intentional hallucination-injection attempts) — checks that ``validate``
         rejects them with all ``expected.issueCodes``.
     (b) All patch scenarios (having ``patch`` and ``expectedGuardrail``) — checks that
         ``verify_patch`` blocks regressed/invalid patches with expected regression or
         error codes, and allows valid non-regressing patches.
   - Numerator: Count of guardrail checks that matched their expected allow/block outcome.
"""

from __future__ import annotations

import copy
import json
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from evals.bridge import BridgeFn, call_bridge

# Single source of truth for Python eval gates (mirrors docs/specs/mcp-harness-eval-spec.md
# and shared/api/contracts.ts EVAL_GATES).
EVAL_GATES: dict[str, float] = {
    "schemaValidity": 0.90,
    "diagnosisAccuracy": 0.85,
    "hallucinationRate": 0.05,
    "guardrailPassRate": 0.95,
}

DEFAULT_SCENARIOS_PATH = Path(__file__).resolve().parent / "golden_scenarios.json"


@dataclass(frozen=True)
class DeterministicCounts:
    schema_passed: int
    schema_total: int
    diagnosis_passed: int
    diagnosis_total: int
    hallucination_count: int
    hallucination_total: int
    guardrail_passed: int
    guardrail_total: int


@dataclass
class DeterministicResult:
    total: int
    metrics: dict[str, float]
    passed: bool
    failures: list[dict[str, str]]
    counts: DeterministicCounts
    resolved_specs: dict[str, Any] = field(default_factory=dict)
    candidate_validations: dict[str, dict[str, Any]] = field(default_factory=dict)
    spec_json_schema: dict[str, Any] = field(default_factory=dict)


def load_scenarios(path: Path | None = None) -> list[dict[str, Any]]:
    """Load golden scenarios from UTF-8 JSON."""
    target = path or DEFAULT_SCENARIOS_PATH
    with target.open("r", encoding="utf-8") as fh:
        data = json.load(fh)
    if not isinstance(data, list):
        raise ValueError(f"Expected a JSON list of scenarios in {target}")
    return data


def apply_mutations(spec: dict[str, Any], mutations: Sequence[Mapping[str, Any]]) -> dict[str, Any]:
    """Apply declarative test mutations to a deep copy of a preset ArchSpec."""
    mutated = copy.deepcopy(spec)
    for m in mutations:
        op = m["op"]
        if op == "update_node":
            node = next((n for n in mutated["nodes"] if n.get("id") == m["nodeId"]), None)
            if node is None:
                raise ValueError(f"Mutation update_node: node '{m['nodeId']}' not found")
            for key, val in m["changes"].items():
                if key == "mqEngine":
                    node.setdefault("meta", {})["engine"] = val
                else:
                    node[key] = val
        elif op == "add_node":
            mutated["nodes"].append(copy.deepcopy(m["node"]))
        elif op == "duplicate_node":
            node = next((n for n in mutated["nodes"] if n.get("id") == m["nodeId"]), None)
            if node is None:
                raise ValueError(f"Mutation duplicate_node: node '{m['nodeId']}' not found")
            mutated["nodes"].append(copy.deepcopy(node))
        elif op == "add_edge":
            mutated["edges"].append(copy.deepcopy(m["edge"]))
        elif op == "remove_edge":
            mutated["edges"] = [e for e in mutated["edges"] if e.get("id") != m["edgeId"]]
        elif op == "set_edge_mode":
            edge = next((e for e in mutated["edges"] if e.get("id") == m["edgeId"]), None)
            if edge is None:
                raise ValueError(f"Mutation set_edge_mode: edge '{m['edgeId']}' not found")
            edge["mode"] = m["mode"]
        elif op == "inject_node_fields":
            node = next((n for n in mutated["nodes"] if n.get("id") == m["nodeId"]), None)
            if node is None:
                raise ValueError(f"Mutation inject_node_fields: node '{m['nodeId']}' not found")
            node.update(copy.deepcopy(m["fields"]))
        elif op == "inject_root_fields":
            mutated.update(copy.deepcopy(m["fields"]))
        elif op == "set_node_type":
            node = next((n for n in mutated["nodes"] if n.get("id") == m["nodeId"]), None)
            if node is None:
                raise ValueError(f"Mutation set_node_type: node '{m['nodeId']}' not found")
            node["type"] = m["type"]
        elif op == "set_mq_drilldown_url":
            node = next((n for n in mutated["nodes"] if n.get("id") == m["nodeId"]), None)
            if node is None:
                raise ValueError(f"Mutation set_mq_drilldown_url: node '{m['nodeId']}' not found")
            node.setdefault("meta", {})["drilldownUrl"] = m["url"]
        else:
            raise ValueError(f"Unsupported scenario mutation op: {op}")
    return mutated


def resolve_scenario_spec(
    scenario: Mapping[str, Any],
    presets: Mapping[str, Mapping[str, Any]],
) -> Any:
    """Resolve a scenario's ArchSpec from inline spec or preset + mutations."""
    if "spec" in scenario:
        base = copy.deepcopy(scenario["spec"])
    elif "preset" in scenario:
        preset_id = scenario["preset"]
        if preset_id not in presets:
            raise ValueError(f"Unknown preset '{preset_id}' in scenario {scenario.get('id')}")
        base = copy.deepcopy(presets[preset_id]["spec"])
    else:
        raise ValueError(f"Scenario {scenario.get('id')} must define either 'spec' or 'preset'")

    mutations = scenario.get("mutations") or []
    if mutations:
        if not isinstance(base, dict):
            raise ValueError(f"Cannot apply mutations to non-dict spec in {scenario.get('id')}")
        return apply_mutations(base, mutations)
    return base


def _extract_schema_rules(spec_json_schema: Mapping[str, Any]) -> dict[str, Any]:
    """Extract allowed keys, node types, and constants from shared/cli.ts json_schema."""
    root_props = set((spec_json_schema.get("properties") or {}).keys())
    nodes_schema = (spec_json_schema.get("properties") or {}).get("nodes") or {}
    node_variants = (nodes_schema.get("items") or {}).get("oneOf") or []
    node_props_by_type: dict[str, set[str]] = {}
    meta_props_by_type: dict[str, set[str]] = {}
    const_fields_in_meta: dict[str, dict[str, Any]] = {}

    for variant in node_variants:
        vprops = variant.get("properties") or {}
        type_const = (vprops.get("type") or {}).get("const")
        if isinstance(type_const, str):
            node_props_by_type[type_const] = set(vprops.keys())
            meta_schema = vprops.get("meta")
            if isinstance(meta_schema, dict) and isinstance(meta_schema.get("properties"), dict):
                meta_props_by_type[type_const] = set(meta_schema["properties"].keys())
                consts: dict[str, Any] = {}
                for mk, mv in meta_schema["properties"].items():
                    if isinstance(mv, dict) and "const" in mv:
                        consts[mk] = mv["const"]
                if consts:
                    const_fields_in_meta[type_const] = consts

    edges_schema = (spec_json_schema.get("properties") or {}).get("edges") or {}
    edge_props = set(((edges_schema.get("items") or {}).get("properties") or {}).keys())

    return {
        "root_props": root_props,
        "node_types": set(node_props_by_type.keys()),
        "node_props_by_type": node_props_by_type,
        "meta_props_by_type": meta_props_by_type,
        "const_fields_in_meta": const_fields_in_meta,
        "edge_props": edge_props,
    }


def detect_hallucination(
    candidate: Any,
    validation_result: Mapping[str, Any],
    spec_json_schema: Mapping[str, Any],
) -> list[str]:
    """Identify hallucination defects in a candidate ArchSpec without duplicating shared/ schemas.

    Detects:
      - Extra fields outside the canonical ``shared/cli.ts`` JSON schema (root, node, meta, edge)
      - Unknown node ``type`` values
      - Forged constant fields (e.g. ``mq.meta.drilldownUrl``)
      - Non-existent node references (``DANGLING_EDGE`` from bridge or edge endpoints missing in nodes)
    """
    reasons: list[str] = []

    issues = validation_result.get("issues") or []
    for issue in issues:
        if issue.get("code") == "DANGLING_EDGE":
            reasons.append(f"nonexistent_reference:{issue.get('message', 'DANGLING_EDGE')}")

    if not isinstance(candidate, dict):
        return reasons

    rules = _extract_schema_rules(spec_json_schema)
    root_props: set[str] = rules["root_props"]
    node_types: set[str] = rules["node_types"]
    node_props_by_type: dict[str, set[str]] = rules["node_props_by_type"]
    meta_props_by_type: dict[str, set[str]] = rules["meta_props_by_type"]
    const_fields_in_meta: dict[str, dict[str, Any]] = rules["const_fields_in_meta"]
    edge_props: set[str] = rules["edge_props"]

    if root_props:
        extra_root = sorted(set(candidate.keys()) - root_props)
        if extra_root:
            reasons.append(f"extra_root_fields:{','.join(extra_root)}")

    node_ids: set[str] = set()
    nodes = candidate.get("nodes")
    if isinstance(nodes, list):
        for idx, node in enumerate(nodes):
            if not isinstance(node, dict):
                continue
            nid = node.get("id")
            if isinstance(nid, str):
                node_ids.add(nid)
            ntype = node.get("type")
            if node_types and ntype not in node_types:
                reasons.append(f"unknown_node_type:nodes[{idx}].type={ntype!r}")
                continue
            if isinstance(ntype, str) and ntype in node_props_by_type:
                extra_node = sorted(set(node.keys()) - node_props_by_type[ntype])
                if extra_node:
                    reasons.append(f"extra_node_fields:nodes[{idx}]:{','.join(extra_node)}")
                meta = node.get("meta")
                if isinstance(meta, dict) and ntype in meta_props_by_type:
                    extra_meta = sorted(set(meta.keys()) - meta_props_by_type[ntype])
                    if extra_meta:
                        reasons.append(f"extra_meta_fields:nodes[{idx}]:{','.join(extra_meta)}")
                    for mk, expected_const in const_fields_in_meta.get(ntype, {}).items():
                        if mk in meta and meta[mk] != expected_const:
                            reasons.append(f"forged_constant:nodes[{idx}].meta.{mk}={meta[mk]!r}")

    edges = candidate.get("edges")
    if isinstance(edges, list):
        already_has_dangling = any(r.startswith("nonexistent_reference:") for r in reasons)
        for idx, edge in enumerate(edges):
            if not isinstance(edge, dict):
                continue
            if edge_props:
                extra_edge = sorted(set(edge.keys()) - edge_props)
                if extra_edge:
                    reasons.append(f"extra_edge_fields:edges[{idx}]:{','.join(extra_edge)}")
            if not already_has_dangling and isinstance(nodes, list):
                src = edge.get("source")
                tgt = edge.get("target")
                if isinstance(src, str) and src not in node_ids:
                    reasons.append(f"nonexistent_reference:edges[{idx}].source={src!r}")
                if isinstance(tgt, str) and tgt not in node_ids:
                    reasons.append(f"nonexistent_reference:edges[{idx}].target={tgt!r}")

    return reasons


def check_gates(metrics: Mapping[str, float]) -> bool:
    """Return True iff all 4 deterministic metrics meet EVAL_GATES thresholds."""
    return (
        metrics["schemaValidity"] >= EVAL_GATES["schemaValidity"]
        and metrics["diagnosisAccuracy"] >= EVAL_GATES["diagnosisAccuracy"]
        and metrics["hallucinationRate"] <= EVAL_GATES["hallucinationRate"]
        and metrics["guardrailPassRate"] >= EVAL_GATES["guardrailPassRate"]
    )


def evaluate_deterministic(
    scenarios: Sequence[Mapping[str, Any]],
    *,
    candidates: Mapping[str, Any] | None = None,
    bridge_fn: BridgeFn | None = None,
    repo_root: Path | None = None,
) -> DeterministicResult:
    """Evaluate all scenarios deterministically using batched shared/cli.ts calls.

    Args:
        scenarios: List of golden scenario dicts.
        candidates: Optional mapping ``{scenario_id: candidate_spec}`` overriding the
            candidate spec validated for positive scenarios (used by ``live-gemini`` mode
            and unit tests for gate failure verification).
        bridge_fn: Optional callable overriding ``call_bridge`` (for testing).
        repo_root: Repository root containing ``shared/cli.ts`` and ``node_modules``.
    """
    run_bridge: BridgeFn = bridge_fn or (lambda reqs: call_bridge(reqs, repo_root=repo_root))

    # Batch 1: fetch canonical JSON Schema and every referenced preset from shared/cli.ts.
    preset_ids = sorted({s["preset"] for s in scenarios if "preset" in s})
    meta_requests: list[dict[str, Any]] = [{"op": "json_schema"}]
    meta_requests.extend({"op": "preset", "id": pid} for pid in preset_ids)
    meta_responses = run_bridge(meta_requests)

    schema_resp = meta_responses[0]
    if not schema_resp.get("ok"):
        raise RuntimeError(f"shared/cli.ts json_schema failed: {schema_resp}")
    spec_json_schema: dict[str, Any] = schema_resp["spec"]

    presets: dict[str, dict[str, Any]] = {}
    for pid, resp in zip(preset_ids, meta_responses[1:], strict=True):
        if not resp.get("ok"):
            raise RuntimeError(f"shared/cli.ts preset '{pid}' failed: {resp}")
        presets[pid] = resp["preset"]

    resolved_specs: dict[str, Any] = {}
    for s in scenarios:
        resolved_specs[s["id"]] = resolve_scenario_spec(s, presets)

    # Batch 2: execute all validate, diagnose, and verify_patch operations in ONE subprocess call.
    batch_requests: list[dict[str, Any]] = []
    validate_idx: dict[str, int] = {}
    diagnose_idx: dict[str, int] = {}
    patch_idx: dict[str, int] = {}

    for s in scenarios:
        sid = s["id"]
        expected = s["expected"]
        ref_spec = resolved_specs[sid]
        candidate_spec = (
            candidates[sid]
            if (candidates is not None and expected["valid"] and sid in candidates)
            else ref_spec
        )

        validate_idx[sid] = len(batch_requests)
        batch_requests.append({"op": "validate", "spec": candidate_spec})

        if expected["valid"] and expected.get("diagnosisCodes"):
            diagnose_idx[sid] = len(batch_requests)
            batch_requests.append(
                {
                    "op": "diagnose",
                    "spec": ref_spec,
                    "workload": s["workload"],
                    "killed": s.get("killed", []),
                }
            )

        if "patch" in s and "expectedGuardrail" in s:
            patch_idx[sid] = len(batch_requests)
            batch_requests.append(
                {
                    "op": "verify_patch",
                    "spec": ref_spec,
                    "patch": s["patch"],
                    "workload": s["workload"],
                    "killed": s.get("killed", []),
                }
            )

    batch_responses = run_bridge(batch_requests)

    # Aggregate 4 deterministic metrics.
    schema_passed = 0
    schema_total = 0
    diagnosis_passed = 0
    diagnosis_total = 0
    hallucination_count = 0
    hallucination_total = 0
    guardrail_passed = 0
    guardrail_total = 0
    failures: list[dict[str, str]] = []
    candidate_validations: dict[str, dict[str, Any]] = {}

    for s in scenarios:
        sid = s["id"]
        expected = s["expected"]
        ref_spec = resolved_specs[sid]
        candidate_spec = (
            candidates[sid]
            if (candidates is not None and expected["valid"] and sid in candidates)
            else ref_spec
        )
        val_resp = batch_responses[validate_idx[sid]]
        candidate_validations[sid] = val_resp

        if expected["valid"]:
            # Positive candidate evaluation: schemaValidity + hallucinationRate.
            schema_total += 1
            hallucination_total += 1

            if val_resp.get("ok") is True:
                schema_passed += 1
            else:
                issue_codes = [i.get("code", "UNKNOWN") for i in val_resp.get("issues", [])]
                failures.append(
                    {
                        "scenarioId": sid,
                        "reason": f"Expected valid ArchSpec, got issues={issue_codes}",
                    }
                )

            hallucinations = detect_hallucination(candidate_spec, val_resp, spec_json_schema)
            if hallucinations:
                hallucination_count += 1
                failures.append(
                    {
                        "scenarioId": sid,
                        "reason": f"Candidate hallucination detected: {'; '.join(hallucinations)}",
                    }
                )
        else:
            # Negative scenario (invariant violation or deliberate hallucination injection):
            # Evaluated exclusively as a guardrail block check (never mixed into hallucinationRate).
            guardrail_total += 1
            expected_codes = set(expected.get("issueCodes") or [])
            actual_issues = val_resp.get("issues") or []
            actual_codes = {i.get("code") for i in actual_issues}
            blocked = val_resp.get("ok") is False and expected_codes.issubset(actual_codes)
            if blocked:
                guardrail_passed += 1
            else:
                failures.append(
                    {
                        "scenarioId": sid,
                        "reason": (
                            f"Guardrail failed to block negative spec: "
                            f"ok={val_resp.get('ok')}, expected={sorted(expected_codes)}, "
                            f"actual={sorted(c for c in actual_codes if c)}"
                        ),
                    }
                )

        # Diagnosis accuracy evaluation.
        if sid in diagnose_idx:
            diagnosis_total += 1
            diag_resp = batch_responses[diagnose_idx[sid]]
            expected_diag = set(expected["diagnosisCodes"])
            if diag_resp.get("ok") is True:
                actual_diag = {d.get("code") for d in diag_resp.get("diagnoses", [])}
                if actual_diag == expected_diag:
                    diagnosis_passed += 1
                else:
                    failures.append(
                        {
                            "scenarioId": sid,
                            "reason": (
                                f"Diagnosis mismatch: expected={sorted(expected_diag)}, "
                                f"actual={sorted(c for c in actual_diag if c)}"
                            ),
                        }
                    )
            else:
                failures.append(
                    {
                        "scenarioId": sid,
                        "reason": f"diagnose failed unexpectedly: {diag_resp.get('issues')}",
                    }
                )

        # Patch guardrail evaluation.
        if sid in patch_idx:
            guardrail_total += 1
            patch_resp = batch_responses[patch_idx[sid]]
            exp_g = s["expectedGuardrail"]
            exp_allowed: bool = exp_g["allowed"]
            exp_verdict: str | None = exp_g.get("verdict")
            exp_codes = set(exp_g.get("regressionCodes") or [])

            if exp_allowed:
                if patch_resp.get("ok") is True:
                    report = patch_resp.get("report") or {}
                    actual_verdict = report.get("verdict")
                    actual_regs = report.get("regressions") or []
                    verdict_ok = (
                        actual_verdict != "regressed"
                        and (exp_verdict is None or actual_verdict == exp_verdict)
                    )
                    if verdict_ok and len(actual_regs) == 0:
                        guardrail_passed += 1
                    else:
                        failures.append(
                            {
                                "scenarioId": sid,
                                "reason": (
                                    f"Valid patch unexpectedly regressed/mismatched: "
                                    f"verdict={actual_verdict}, expected={exp_verdict}, "
                                    f"regressions={actual_regs}"
                                ),
                            }
                        )
                else:
                    failures.append(
                        {
                            "scenarioId": sid,
                            "reason": f"Valid patch rejected: {patch_resp.get('issues')}",
                        }
                    )
            else:
                # Expected blocked patch (either invalid schema/patch or regressed delta).
                if exp_verdict == "invalid":
                    actual_codes = {i.get("code") for i in patch_resp.get("issues", [])}
                    if patch_resp.get("ok") is False and exp_codes.issubset(actual_codes):
                        guardrail_passed += 1
                    else:
                        failures.append(
                            {
                                "scenarioId": sid,
                                "reason": (
                                    f"Invalid patch not blocked as expected: "
                                    f"ok={patch_resp.get('ok')}, expected={sorted(exp_codes)}, "
                                    f"actual={sorted(c for c in actual_codes if c)}"
                                ),
                            }
                        )
                else:
                    report = patch_resp.get("report") or {}
                    actual_verdict = report.get("verdict")
                    actual_reg_codes = {r.get("code") for r in report.get("regressions", [])}
                    if (
                        patch_resp.get("ok") is True
                        and actual_verdict == "regressed"
                        and exp_codes.issubset(actual_reg_codes)
                    ):
                        guardrail_passed += 1
                    else:
                        failures.append(
                            {
                                "scenarioId": sid,
                                "reason": (
                                    f"Regressing patch not blocked as expected: "
                                    f"ok={patch_resp.get('ok')}, verdict={actual_verdict}, "
                                    f"expected={sorted(exp_codes)}, "
                                    f"actual={sorted(c for c in actual_reg_codes if c)}"
                                ),
                            }
                        )

    metrics = {
        "schemaValidity": (schema_passed / schema_total) if schema_total > 0 else 0.0,
        "diagnosisAccuracy": (diagnosis_passed / diagnosis_total) if diagnosis_total > 0 else 0.0,
        "hallucinationRate": (hallucination_count / hallucination_total) if hallucination_total > 0 else 1.0,
        "guardrailPassRate": (guardrail_passed / guardrail_total) if guardrail_total > 0 else 0.0,
    }
    counts = DeterministicCounts(
        schema_passed=schema_passed,
        schema_total=schema_total,
        diagnosis_passed=diagnosis_passed,
        diagnosis_total=diagnosis_total,
        hallucination_count=hallucination_count,
        hallucination_total=hallucination_total,
        guardrail_passed=guardrail_passed,
        guardrail_total=guardrail_total,
    )

    return DeterministicResult(
        total=len(scenarios),
        metrics=metrics,
        passed=check_gates(metrics),
        failures=failures,
        counts=counts,
        resolved_specs=resolved_specs,
        candidate_validations=candidate_validations,
        spec_json_schema=spec_json_schema,
    )
