/**
 * Python Eval용 JSON 브리지. stdin: Request[] → stdout: Response[] (순서 유지).
 *   { op:'validate', spec } | { op:'simulate'|'diagnose', spec, workload, killed? }
 *   { op:'verify_patch', spec, patch, workload, killed? } | { op:'preset', id }
 *   { op:'check_eval_report', report } | { op:'json_schema' }
 */
import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { EvalReportSchema, KilledSchema, PresetIdSchema } from './api/contracts';
import { ArchPatchSchema, ArchSpecSchema, PRESETS, parseArchitecture, WorkloadSchema } from './dsl';
import { diagnose, simulate, verifyPatch } from './simulator';

const RequestSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('validate'), spec: z.unknown() }),
  z.object({ op: z.literal('simulate'), spec: z.unknown(), workload: WorkloadSchema, killed: KilledSchema }),
  z.object({ op: z.literal('diagnose'), spec: z.unknown(), workload: WorkloadSchema, killed: KilledSchema }),
  z.object({ op: z.literal('verify_patch'), spec: z.unknown(), patch: z.unknown(), workload: WorkloadSchema, killed: KilledSchema }),
  z.object({ op: z.literal('preset'), id: PresetIdSchema }),
  z.object({ op: z.literal('check_eval_report'), report: z.unknown() }),
  z.object({ op: z.literal('json_schema') }),
]);

const schemaError = (e: z.ZodError) => ({
  ok: false as const,
  issues: e.issues.map((i) => ({ code: 'SCHEMA_ERROR' as const, message: `${i.path.join('.') || '(root)'}: ${i.message}`, refs: [i.path.join('.')] })),
});

export function handle(raw: unknown): unknown {
  const parsed = RequestSchema.safeParse(raw);
  if (!parsed.success) return schemaError(parsed.error);
  const req = parsed.data;
  switch (req.op) {
    case 'json_schema':
      return { ok: true, spec: z.toJSONSchema(ArchSpecSchema, { io: 'input' }), patch: z.toJSONSchema(ArchPatchSchema, { io: 'input' }) };
    case 'preset':
      return { ok: true, preset: PRESETS[req.id] };
    case 'check_eval_report': {
      const r = EvalReportSchema.safeParse(req.report);
      return r.success ? { ok: true } : schemaError(r.error);
    }
  }
  const arch = parseArchitecture(req.spec);
  if (!arch.ok || req.op === 'validate') return arch;
  const options = { killed: req.killed };
  if (req.op === 'simulate') return { ok: true, result: simulate(arch.spec, req.workload, options) };
  if (req.op === 'diagnose') return { ok: true, diagnoses: diagnose(arch.spec, req.workload, options) };
  const patch = ArchPatchSchema.safeParse(req.patch);
  return patch.success ? verifyPatch(arch.spec, patch.data, req.workload, options) : schemaError(patch.error);
}

if (process.argv[1]?.replaceAll('\\', '/').endsWith('shared/cli.ts')) {
  const requests = z.array(z.unknown()).parse(JSON.parse(readFileSync(0, 'utf8')));
  process.stdout.write(JSON.stringify(requests.map(handle)));
}
