/**
 * Production-aligned TS bridge for Python Evals (executed via tsx).
 *
 * Imports production model constants, prompts, flattened model schema, Interactions API
 * generator, withSelfCorrection, static RAG patterns, and EVAL_GATES directly from
 * worker/, scripts/, and shared/ without duplicating them in Python.
 *
 * stdin:  Request[]
 *   - { op: 'meta' }
 *   - { op: 'generate', prompt: string }
 * stdout: Response[] (order preserved)
 *
 * Security: GEMINI_API_KEY is read strictly from process.env and NEVER printed or logged.
 */
import { readFileSync } from 'node:fs';
import { EVAL_GATES, type RagSource } from '@shared/api/contracts';
import { parseArchitecture, withSelfCorrection } from '@shared/dsl';
import { z } from 'zod';
import { PATTERNS } from '../scripts/patterns';
import { GEMINI, GeminiError } from '../worker/gemini';
import { generateSpec } from '../worker/prompts';

/**
 * CI cannot query Cloudflare Vectorize directly, so scripts/patterns.ts is supplied as
 * fixed evidence. This difference from production Vectorize retrieval is disclosed in
 * eval report summaries and docs/dev-log/wt-c.md.
 */
const STATIC_EVIDENCE: RagSource[] = PATTERNS.map((p) => ({
  id: p.id,
  title: p.title,
  score: 1,
  snippet: p.snippet,
}));

const RequestSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('meta') }),
  z.object({ op: z.literal('generate'), prompt: z.string().trim().min(1).max(2000) }),
]);

export async function handle(raw: unknown): Promise<unknown> {
  const parsed = RequestSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      errorCode: 'INVALID_REQUEST',
      message: parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; '),
    };
  }

  const req = parsed.data;
  if (req.op === 'meta') {
    return {
      ok: true,
      evalGates: EVAL_GATES,
      generationModel: GEMINI.generationModel,
      fallbackModel: GEMINI.fallbackModel,
      apiRevision: GEMINI.apiRevision,
      thinkingLevel: GEMINI.thinkingLevel,
      maxOutputTokens: GEMINI.maxOutputTokens,
      evidenceSource: 'static-patterns',
      patternCount: STATIC_EVIDENCE.length,
    };
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim() ?? '';
  if (!apiKey) {
    return { ok: false, errorCode: 'MISSING_API_KEY', message: 'GEMINI_API_KEY is not set' };
  }

  let lastRaw: unknown = null;
  try {
    const result = await withSelfCorrection(
      async (issues) => {
        const out = await generateSpec(apiKey, req.prompt, STATIC_EVIDENCE, issues);
        lastRaw = out;
        return out;
      },
      (candidate) => {
        const checked = parseArchitecture(candidate);
        return checked.ok ? { ok: true as const, value: checked.spec } : checked;
      },
    );

    if (result.ok) {
      return {
        ok: true,
        spec: result.value,
        corrections: result.corrections,
        model: GEMINI.generationModel,
        evidenceSource: 'static-patterns',
      };
    }

    return {
      ok: false,
      errorCode: 'VALIDATION_FAILED',
      raw: lastRaw,
      corrections: result.corrections,
      issues: result.issues,
      model: GEMINI.generationModel,
      evidenceSource: 'static-patterns',
    };
  } catch (error) {
    if (error instanceof GeminiError) {
      return {
        ok: false,
        errorCode: error.kind,
        message: error.message,
        model: GEMINI.generationModel,
      };
    }
    return {
      ok: false,
      errorCode: 'INTERNAL',
      message: 'Unexpected error during production generation bridge execution',
    };
  }
}

if (process.argv[1]?.replaceAll('\\', '/').endsWith('evals/generate_bridge.ts')) {
  const requests = z.array(z.unknown()).parse(JSON.parse(readFileSync(0, 'utf8')));
  const responses: unknown[] = [];
  for (const req of requests) {
    responses.push(await handle(req));
  }
  process.stdout.write(JSON.stringify(responses));
}
