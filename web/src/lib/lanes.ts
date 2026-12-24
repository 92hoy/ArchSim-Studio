import type { ArchEdge, ArchNode, ArchSpec, NodeType } from '@shared/dsl';

/**
 * 계층 칸 배치. 대문과 스튜디오가 함께 쓴다(React Flow에 기대지 않는다).
 * LR: 칸이 왼쪽에서 오른쪽, 부품은 칸 안에서 세로로 쌓인다. TB: 칸이 위에서 아래, 부품은 가로로 놓인다.
 */
export type LaneDirection = 'LR' | 'TB';
export interface Point {
  x: number;
  y: number;
}

export const CARD_W = 168;
export const CARD_H = 74;
const LANE_W = 218;
const LANE_PAD = 25;
const ROW_LR = 116;
/** 칸 제목이 놓이는 높이. 카드는 이 아래에서 시작한다. */
export const LANE_HEAD_LR = 96;
const COL_TB = CARD_W + 40;
const LANE_H = 140;
export const LANE_HEAD_TB = 40;
const EDGE_PAD_TB = 12;
/** 부품이 없는 칸의 두께 */
const EMPTY_LR = 76;
const EMPTY_TB = 40;
/** 끌 때 칸 경계와 카드 사이에 남기는 틈 */
const DRAG_GAP = 8;

export type LaneTone = 'in' | 'svc' | 'store' | 'async';

export interface LaneDef {
  id: string;
  title: string;
  description: string;
  tone: LaneTone;
  types: readonly NodeType[];
}

export const LANES: readonly LaneDef[] = [
  { id: 'entry', title: '진입', description: '요청이 들어오는 곳', tone: 'in', types: ['client', 'cdn', 'lb'] },
  { id: 'service', title: '처리', description: '요청에 답하는 곳', tone: 'svc', types: ['api'] },
  { id: 'buffer', title: '캐시와 큐', description: '빨리 읽고, 맡겨 두는 곳', tone: 'async', types: ['cache', 'mq'] },
  { id: 'work', title: '작업', description: '나중에 처리하는 곳', tone: 'async', types: ['worker'] },
  { id: 'data', title: '데이터', description: '저장하는 곳', tone: 'store', types: ['db', 'storage'] },
];

/** 카드와 아이콘의 역할 색. `index.css`의 `.tone-*`가 색을 정한다. */
export const NODE_TONE: Record<NodeType, LaneTone> = {
  client: 'in',
  cdn: 'in',
  lb: 'in',
  api: 'svc',
  cache: 'store',
  mq: 'async',
  worker: 'async',
  db: 'store',
  storage: 'store',
};

export const laneIndexOf = (type: NodeType): number => LANES.findIndex((l) => l.types.includes(type));

export interface LaneFrame {
  id: string;
  /** LR이면 x축, TB이면 y축에서 칸이 시작하는 곳과 두께 */
  start: number;
  size: number;
  empty: boolean;
}
export interface LaneLayout {
  direction: LaneDirection;
  positions: Record<string, Point>;
  lanes: LaneFrame[];
  width: number;
  height: number;
}

/** 칸 안에서의 순번(LR이면 행, TB이면 열)을 정한다. 같은 입력이면 항상 같은 결과다. */
function assignSlots(spec: ArchSpec, groups: ArchNode[][], direction: LaneDirection): Map<string, number> {
  const slot = new Map<string, number>();
  const lane = new Map(groups.flatMap((g, i) => g.map((n) => [n.id, i] as const)));
  const incoming = (id: string) => spec.edges.filter((e) => e.target === id);

  // 진입 칸: client → cdn → lb 순서로 늘어놓는다.
  const order: NodeType[] = ['client', 'cdn', 'lb'];
  const entry = [...groups[0]!].sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type));
  entry.forEach((n, i) => slot.set(n.id, i));
  const middle = Math.floor(Math.max(0, entry.length - 1) / 2);

  for (let li = 1; li < groups.length; li++) {
    const group = groups[li]!;
    if (group.length === 0) continue;

    // 이 칸을 건너뛰는 동기 선이 곧게 지나갈 자리를 비워 둔다. 많으면 비우지 않고 카드 사이 통로로 돌린다.
    const passing = new Set<number>();
    for (const e of spec.edges) {
      const s = lane.get(e.source);
      const t = lane.get(e.target);
      const at = slot.get(e.source);
      if (e.mode === 'sync' && s !== undefined && t !== undefined && s > 0 && s < li && t > li && at !== undefined) passing.add(at);
    }
    const taken = passing.size <= 2 ? new Set(passing) : new Set<number>();

    const wanted = group.map((n, i) => {
      const from = incoming(n.id)
        .filter((e) => (lane.get(e.source) ?? li) < li && slot.has(e.source))
        .map((e) => (direction === 'TB' && lane.get(e.source) === 0 ? middle : slot.get(e.source)!))
        .sort((a, b) => a - b);
      const want = from[Math.floor((from.length - 1) / 2)] ?? middle;
      return { n, i, want, down: n.type === 'mq' || n.type === 'worker' };
    });
    // 연결된 부품과 가까운 순서. 같으면 동기 부품이 먼저(위쪽) 자리를 잡는다.
    wanted.sort((a, b) => a.want - b.want || Number(a.down) - Number(b.down) || a.i - b.i);

    for (const w of wanted) {
      for (let d = 0; ; d++) {
        const tries = w.down ? [w.want + d, w.want - d] : [w.want - d, w.want + d];
        const free = tries.find((s) => !taken.has(s));
        if (free === undefined) continue;
        taken.add(free);
        slot.set(w.n.id, free);
        break;
      }
    }
  }

  const min = Math.min(0, ...slot.values());
  for (const [id, s] of slot) slot.set(id, s - min);
  return slot;
}

export function computeLaneLayout(spec: ArchSpec, direction: LaneDirection = 'LR'): LaneLayout {
  const groups = LANES.map((l) => spec.nodes.filter((n) => l.types.includes(n.type)));
  const slots = assignSlots(spec, groups, direction);
  const lr = direction === 'LR';

  const lanes: LaneFrame[] = [];
  let at = 0;
  LANES.forEach((l, i) => {
    const empty = groups[i]!.length === 0;
    const size = empty ? (lr ? EMPTY_LR : EMPTY_TB) : lr ? LANE_W : LANE_H;
    lanes.push({ id: l.id, start: at, size, empty });
    at += size;
  });

  const positions: Record<string, Point> = {};
  for (const n of spec.nodes) {
    const start = lanes[laneIndexOf(n.type)]!.start;
    const s = slots.get(n.id) ?? 0;
    positions[n.id] = lr ? { x: start + LANE_PAD, y: LANE_HEAD_LR + s * ROW_LR } : { x: EDGE_PAD_TB + s * COL_TB, y: start + LANE_HEAD_TB };
  }
  const count = Math.max(0, ...slots.values()) + 1;
  return {
    direction,
    positions,
    lanes,
    width: lr ? at : EDGE_PAD_TB * 2 + count * COL_TB - 40,
    height: lr ? LANE_HEAD_LR + (count - 1) * ROW_LR + CARD_H + 42 : at,
  };
}

export const computeLanePositions = (spec: ArchSpec, direction: LaneDirection = 'LR') => computeLaneLayout(spec, direction).positions;

/** 부품의 칸 구성이 그대로면 옮겨 둔 자리를 지키고, 칸이 생기거나 사라지면 새로 배치한다. */
export function keepPositions(prev: Record<string, Point>, prevSpec: ArchSpec, next: ArchSpec, direction: LaneDirection): Record<string, Point> {
  const fresh = computeLaneLayout(next, direction);
  const used = (s: ArchSpec) => LANES.map((l) => s.nodes.some((n) => l.types.includes(n.type))).join();
  const sameNodes = next.nodes.every((n) => prev[n.id]);
  if (!sameNodes || used(prevSpec) !== used(next)) return fresh.positions;
  return Object.fromEntries(next.nodes.map((n) => [n.id, prev[n.id]!]));
}

/** 끄는 부품을 자기 칸 안에 가둔다. */
export function clampToLane(layout: Pick<LaneLayout, 'lanes' | 'direction'>, type: NodeType, p: Point): Point {
  const frame = layout.lanes[laneIndexOf(type)]!;
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  return layout.direction === 'LR'
    ? { x: clamp(p.x, frame.start + DRAG_GAP, frame.start + frame.size - CARD_W - DRAG_GAP), y: Math.max(56, p.y) }
    : { x: p.x, y: clamp(p.y, frame.start + 30, frame.start + frame.size - CARD_H - DRAG_GAP) };
}

export interface EdgeRoute {
  points: Point[];
  /** 꺾이는 곳이 한 번(세로 또는 가로 한 토막)일 때 그 축의 좌표. `getSmoothStepPath`의 centerX/centerY로 쓴다. */
  bend: number | null;
}

/** 카드(살짝 줄인 사각형)를 지나는지 검사한다. 선분은 가로 아니면 세로다. */
function hits(a: Point, b: Point, card: Point): boolean {
  const x0 = Math.min(a.x, b.x);
  const x1 = Math.max(a.x, b.x);
  const y0 = Math.min(a.y, b.y);
  const y1 = Math.max(a.y, b.y);
  return x1 > card.x + 1 && x0 < card.x + CARD_W - 1 && y1 > card.y + 1 && y0 < card.y + CARD_H - 1;
}

/**
 * 카드를 뚫지 않는 직각 경로를 고른다. 곧은 선, 칸 경계에서 한 번 꺾는 선, 카드 사이 통로 순서로 시도한다.
 * 계산은 LR 좌표로 하고 TB는 축을 바꿔 같은 코드를 쓴다.
 */
export function routeEdge(layout: Pick<LaneLayout, 'lanes' | 'direction'>, positions: Record<string, Point>, spec: Pick<ArchSpec, 'nodes'>, edge: Pick<ArchEdge, 'source' | 'target'>): EdgeRoute {
  const lr = layout.direction === 'LR';
  const W = lr ? CARD_W : CARD_H;
  const H = lr ? CARD_H : CARD_W;
  const turn = (p: Point): Point => (lr ? p : { x: p.y, y: p.x });
  const s = positions[edge.source];
  const t = positions[edge.target];
  const sType = spec.nodes.find((n) => n.id === edge.source)?.type;
  const tType = spec.nodes.find((n) => n.id === edge.target)?.type;
  if (!s || !t || !sType || !tType) return { points: [], bend: null };
  const a = turn(s);
  const b = turn(t);
  const la = laneIndexOf(sType);
  const lb = laneIndexOf(tType);
  const others = spec.nodes.filter((n) => n.id !== edge.source && n.id !== edge.target && positions[n.id]).map((n) => positions[n.id]!);
  const clear = (pts: Point[]) => {
    const real = pts.map(turn);
    return others.every((c) => real.every((p, i) => i === 0 || !hits(real[i - 1]!, p, c)));
  };
  const done = (pts: Point[], bend: number | null): EdgeRoute => ({ points: tidy(pts.map(turn)), bend });
  /** 칸과 칸 사이 경계. TB에서는 아래 칸 제목을 가리지 않게 윗칸 바닥으로 당긴다. */
  const border = (left: number) => layout.lanes[left]!.start + layout.lanes[left]!.size - (lr ? 0 : 13);

  // 카드 줄 사이의 빈 통로 후보. 두 부품에 가까운 것부터 본다.
  const channels = (y1: number, y2: number) => {
    const edges = [a, b, ...others.map(turn)].flatMap((c) => [c.y - 20, c.y + H + 20]);
    return [...new Set(edges)].sort((p, q) => Math.abs(p - y1) + Math.abs(p - y2) - Math.abs(q - y1) - Math.abs(q - y2) || p - q);
  };

  if (la === lb) {
    // 같은 칸: 마주 보는 면끼리 잇고, 사이에 다른 카드가 있으면 칸 옆으로 돌아간다.
    const down = b.y >= a.y;
    const ax = a.x + W / 2;
    const bx = b.x + W / 2;
    const y1 = down ? a.y + H : a.y;
    const y2 = down ? b.y : b.y + H;
    const mid = (y1 + y2) / 2;
    const straight = ax === bx ? [{ x: ax, y: y1 }, { x: bx, y: y2 }] : [{ x: ax, y: y1 }, { x: ax, y: mid }, { x: bx, y: mid }, { x: bx, y: y2 }];
    if (clear(straight)) return done(straight, null);
    const side = Math.min(a.x, b.x) - 12;
    return done([{ x: a.x, y: a.y + H / 2 }, { x: side, y: a.y + H / 2 }, { x: side, y: b.y + H / 2 }, { x: b.x, y: b.y + H / 2 }], null);
  }

  const forward = lb > la;
  const x1 = forward ? a.x + W : a.x;
  const x2 = forward ? b.x : b.x + W;
  const y1 = a.y + H / 2;
  const y2 = b.y + H / 2;
  const nearA = border(forward ? la : la - 1);
  const nearB = border(forward ? lb - 1 : lb);
  if (y1 === y2) {
    const line = [{ x: x1, y: y1 }, { x: x2, y: y2 }];
    if (clear(line)) return done(line, null);
  }
  for (const m of new Set([nearB, nearA])) {
    const line = [{ x: x1, y: y1 }, { x: m, y: y1 }, { x: m, y: y2 }, { x: x2, y: y2 }];
    if (y1 !== y2 && clear(line)) return done(line, m);
  }
  const via = (c: number) => [{ x: x1, y: y1 }, { x: nearA, y: y1 }, { x: nearA, y: c }, { x: nearB, y: c }, { x: nearB, y: y2 }, { x: x2, y: y2 }];
  const lane = channels(y1, y2).find((c) => clear(via(c)));
  return done(via(lane ?? y1), null);
}

/** 길이가 0인 토막과 일직선 위의 점을 없앤다. */
function tidy(pts: Point[]): Point[] {
  const out: Point[] = [];
  for (const p of pts) {
    const prev = out.at(-1);
    if (prev && prev.x === p.x && prev.y === p.y) continue;
    const before = out.at(-2);
    if (prev && before && ((before.x === prev.x && prev.x === p.x) || (before.y === prev.y && prev.y === p.y))) out.pop();
    out.push(p);
  }
  return out;
}

export const routeLength = (pts: readonly Point[]) => pts.reduce((sum, p, i) => (i === 0 ? 0 : sum + Math.abs(p.x - pts[i - 1]!.x) + Math.abs(p.y - pts[i - 1]!.y)), 0);

export function routeMiddle(pts: readonly Point[]): Point {
  let left = routeLength(pts) / 2;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    const len = Math.abs(b.x - a.x) + Math.abs(b.y - a.y);
    if (left <= len && len > 0) return { x: a.x + ((b.x - a.x) * left) / len, y: a.y + ((b.y - a.y) * left) / len };
    left -= len;
  }
  return pts[0] ?? { x: 0, y: 0 };
}

/** 모서리를 둥글린 SVG 경로 */
export function roundedPath(pts: readonly Point[], radius = 10): string {
  if (pts.length === 0) return '';
  let d = `M${pts[0]!.x} ${pts[0]!.y}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [p, c, n] = [pts[i - 1]!, pts[i]!, pts[i + 1]!];
    const inLen = Math.abs(c.x - p.x) + Math.abs(c.y - p.y);
    const outLen = Math.abs(n.x - c.x) + Math.abs(n.y - c.y);
    const r = Math.min(radius, inLen / 2, outLen / 2);
    const toward = (q: Point, len: number) => `${c.x + ((q.x - c.x) * r) / len} ${c.y + ((q.y - c.y) * r) / len}`;
    d += `L${toward(p, inLen)}Q${c.x} ${c.y} ${toward(n, outLen)}`;
  }
  const last = pts.at(-1)!;
  return `${d}L${last.x} ${last.y}`;
}
