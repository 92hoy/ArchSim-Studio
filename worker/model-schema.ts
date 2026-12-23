import { z } from 'zod';

type Json = Record<string, unknown>;
type ObjectSchema = Json & { properties: Record<string, Json>; required: string[] };

/**
 * shared Zod 스키마를 Gemini Structured Output이 받는 부분집합으로 축약한다.
 * 복잡한 union·범위·패턴은 상류가 거부하거나 무시하므로 평탄화한다. 엄격한 검증은 항상 shared가 한다.
 */
export const toModelSchema = (schema: z.ZodType): Json => simplify(z.toJSONSchema(schema, { io: 'input' }) as Json);

function simplify(node: Json): Json {
  const branches = (node.oneOf ?? node.anyOf) as Json[] | undefined;
  if (branches) return mergeObjects(branches.map(simplify) as ObjectSchema[]);
  if ('const' in node) return { type: node.type, enum: [node.const] };
  if (node.type === 'object') {
    // default가 있는 필드는 서버가 채우므로 모델에게 요구하지 않는다(예: drilldownUrl).
    const entries = Object.entries((node.properties ?? {}) as Record<string, Json>).filter(([, v]) => !('default' in v));
    return { type: 'object', properties: Object.fromEntries(entries.map(([k, v]) => [k, simplify(v)])), required: node.required ?? [], additionalProperties: false };
  }
  if (node.type === 'array') return { type: 'array', items: simplify(node.items as Json) };
  return { type: node.type, ...(node.enum ? { enum: node.enum } : {}) };
}

/** 판별 유니온을 한 객체로 합친다. 공통 필드만 required로 남긴다. */
function mergeObjects(branches: ObjectSchema[]): Json {
  const properties: Record<string, Json> = {};
  for (const branch of branches) {
    for (const [key, value] of Object.entries(branch.properties)) {
      const known = properties[key];
      properties[key] = known?.enum && value.enum ? { ...known, enum: [...new Set([...(known.enum as unknown[]), ...(value.enum as unknown[])])] } : (known ?? value);
    }
  }
  const required = Object.keys(properties).filter((key) => branches.every((b) => b.required.includes(key)));
  return { type: 'object', properties, required, additionalProperties: false };
}
