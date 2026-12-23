/** 테스트 전용. Worker 번들에서 import하지 않는다. */
import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import type { ArchPatch } from '@shared/dsl';

/** 실제 마이그레이션을 적용한 SQLite로 D1의 사용 범위만 흉내 낸다. */
export function fakeD1() {
  const sqlite = new DatabaseSync(':memory:');
  const dir = new URL('../../db/migrations/', import.meta.url);
  for (const file of readdirSync(dir).sort()) sqlite.exec(readFileSync(new URL(file, dir), 'utf8'));

  const statement = (sql: string, params: SQLInputValue[] = []) => {
    const execute = () => {
      const prepared = sqlite.prepare(sql);
      if (/^\s*select/i.test(sql)) return { success: true, results: prepared.all(...params), meta: { changes: 0 } };
      return { success: true, results: [], meta: { changes: Number(prepared.run(...params).changes) } };
    };
    return {
      execute,
      bind: (...values: SQLInputValue[]) => statement(sql, values),
      run: async () => execute(),
      all: async () => execute(),
      first: async () => execute().results[0] ?? null,
    };
  };
  const db = {
    prepare: (sql: string) => statement(sql),
    async batch(statements: ReturnType<typeof statement>[]) {
      sqlite.exec('BEGIN');
      try {
        const results = statements.map((s) => s.execute());
        sqlite.exec('COMMIT');
        return results;
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    },
  };
  return { db: db as unknown as D1Database, sqlite };
}

export function fakeKv() {
  const data = new Map<string, string>();
  const calls = { puts: 0 };
  const kv = {
    get: async (key: string) => JSON.parse(data.get(key) ?? 'null') as unknown,
    put: async (key: string, value: string) => {
      calls.puts++;
      data.set(key, value);
    },
  };
  return { kv: kv as unknown as KVNamespace, data, calls };
}

export function fakeCaches() {
  const data = new Map<string, Response>();
  const cache = {
    match: async (url: string) => data.get(url)?.clone(),
    put: async (url: string, response: Response) => void data.set(url, response),
  };
  return { caches: { default: cache }, data };
}

export const fakeVectorize = (...scores: number[]) =>
  ({
    query: async () => ({
      count: scores.length,
      matches: scores.map((score, i) => ({ id: `p${i}`, score, metadata: { title: `패턴 ${i}`, snippet: '데이터베이스를 이중화한다' } })),
    }),
  }) as unknown as Vectorize;

const patch = (title: string, ...ops: ArchPatch['ops']): ArchPatch => ({ title, rationale: '패턴 0', ops });
export const GOOD_PATCH = patch('DB 이중화', { op: 'update_node', nodeId: 'order-db', changes: { replicas: 2 } });
export const BAD_PATCH = patch('API 축소', { op: 'update_node', nodeId: 'order-api', changes: { tier: 'small', replicas: 1 } });
export const BROKEN_PATCH = patch('LB 제거', { op: 'remove_node', nodeId: 'lb' });
