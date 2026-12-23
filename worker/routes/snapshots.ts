import { type Snapshot, SnapshotCreateRequestSchema, SnapshotListResponseSchema, SnapshotSchema } from '@shared/api/contracts';
import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { ApiFailure } from '../errors';
import { rateLimit, readBody, requireDb, requireSpec } from '../http';

const LIST_LIMIT = 50;

export const snapshotRoutes = new Hono<AppEnv>()
  .post('/', rateLimit, async (c) => {
    const { name, spec, workload } = await readBody(c, SnapshotCreateRequestSchema);
    const snapshot: Snapshot = { id: crypto.randomUUID(), name, spec: requireSpec(spec), workload, createdAt: new Date().toISOString() };
    await requireDb(c)
      .prepare('INSERT INTO snapshots (id, name, spec_json, workload_json, created_at) VALUES (?, ?, ?, ?, ?)')
      .bind(snapshot.id, name, JSON.stringify(snapshot.spec), JSON.stringify(workload), snapshot.createdAt)
      .run();
    return c.json(snapshot, 201);
  })
  .get('/', async (c) => {
    const { results } = await requireDb(c).prepare('SELECT id, name, created_at AS createdAt FROM snapshots ORDER BY created_at DESC LIMIT ?').bind(LIST_LIMIT).all();
    return c.json(SnapshotListResponseSchema.parse({ snapshots: results }));
  })
  .get('/:id', async (c) => {
    const row = await requireDb(c)
      .prepare('SELECT id, name, spec_json, workload_json, created_at FROM snapshots WHERE id = ?')
      .bind(c.req.param('id'))
      .first<{ id: string; name: string; spec_json: string; workload_json: string; created_at: string }>();
    if (!row) throw new ApiFailure('NOT_FOUND', '스냅샷을 찾을 수 없습니다');
    return c.json(SnapshotSchema.parse({ id: row.id, name: row.name, spec: JSON.parse(row.spec_json), workload: JSON.parse(row.workload_json), createdAt: row.created_at }));
  });
