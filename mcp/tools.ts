import { KilledSchema, PresetIdSchema } from '@shared/api/contracts';
import { ArchPatchSchema, ArchSpecSchema, parseArchitecture, PRESETS, type ValidationIssue, WorkloadSchema } from '@shared/dsl';
import { diagnose, simulate, verifyPatch } from '@shared/simulator';
import { z } from 'zod';
import { zodIssues } from '../harness/issues';

export interface ToolResult {
  content: { type: 'text'; text: string }[];
  structuredContent: Record<string, unknown>;
  isError: boolean;
}

const result = (value: Record<string, unknown>, isError = false): ToolResult => ({ content: [{ type: 'text', text: JSON.stringify(value) }], structuredContent: value, isError });
const invalid = (issues: ValidationIssue[]) => result({ ok: false, issues }, true);

/** spec은 불변식 오류까지 한 형식으로 알려주기 위해 실행 시 parseArchitecture가 검증한다. */
const looseSpec = { spec: z.unknown() };

function defineTool<S extends z.ZodType>(tool: { name: string; title: string; description: string; published: z.ZodType; runtime: S; run: (args: z.output<S>) => ToolResult }) {
  let inputSchema: unknown;
  return {
    name: tool.name,
    describe: () => ({
      name: tool.name,
      title: tool.title,
      description: tool.description,
      inputSchema: (inputSchema ??= z.toJSONSchema(tool.published, { io: 'input' })),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    }),
    call(args: unknown): ToolResult {
      const parsed = tool.runtime.safeParse(args);
      return parsed.success ? tool.run(parsed.data) : invalid(zodIssues(parsed.error));
    },
  };
}

const ParseInput = z.strictObject({ spec: ArchSpecSchema });
const SimulateInput = z.strictObject({ spec: ArchSpecSchema, workload: WorkloadSchema, killed: KilledSchema });
const VerifyInput = SimulateInput.extend({ patch: ArchPatchSchema });
const PresetInput = z.strictObject({ id: PresetIdSchema });

export const TOOLS = [
  defineTool({
    name: 'parse_and_validate_architecture',
    title: '아키텍처 검증',
    description: 'Validate an ArchSpec against the schema and the 7 topology invariants. Returns { ok, spec } or { ok: false, issues }.',
    published: ParseInput,
    runtime: ParseInput.extend(looseSpec),
    run: ({ spec }) => result({ ...parseArchitecture(spec) }),
  }),
  defineTool({
    name: 'simulate_architecture',
    title: '아키텍처 시뮬레이션',
    description: 'Deterministically simulate throughput, latency, availability, SPOFs and approximate monthly cost, optionally with killed nodes. Also returns diagnoses.',
    published: SimulateInput,
    runtime: SimulateInput.extend(looseSpec),
    run: ({ spec, workload, killed }) => {
      const parsed = parseArchitecture(spec);
      if (!parsed.ok) return invalid(parsed.issues);
      const simulated = simulate(parsed.spec, workload, { killed });
      return result({ ok: true, result: simulated, diagnoses: diagnose(parsed.spec, workload, { killed }, simulated) });
    },
  }),
  defineTool({
    name: 'verify_architecture_patch',
    title: '패치 회귀 검증',
    description: 'Apply an ArchPatch to a copy of the spec and compare before/after KPIs. Verdict is improved, neutral or regressed. The original is never modified.',
    published: VerifyInput,
    runtime: VerifyInput.extend(looseSpec),
    run: ({ spec, patch, workload, killed }) => {
      const parsed = parseArchitecture(spec);
      if (!parsed.ok) return invalid(parsed.issues);
      const verified = verifyPatch(parsed.spec, patch, workload, { killed });
      return verified.ok ? result({ ...verified }) : invalid(verified.issues);
    },
  }),
  defineTool({
    name: 'get_preset_architecture',
    title: '프리셋 조회',
    description: 'Return a ready-made valid ArchSpec and workload to start from.',
    published: PresetInput,
    runtime: PresetInput,
    run: ({ id }) => result({ ok: true, preset: PRESETS[id] }),
  }),
];
