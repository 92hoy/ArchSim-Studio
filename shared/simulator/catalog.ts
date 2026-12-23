import type { NodeType, Tier } from '../dsl/schema';

/** 비교용 근사치. 벤더 견적이 아니다. */
interface TierProfile {
  tps: number;
  usdMonth: number;
}
const tiers = (small: number, medium: number, large: number, xlarge: number, managed: number, usd: [number, number, number, number, number]): Record<Tier, TierProfile> => ({
  small: { tps: small, usdMonth: usd[0] },
  medium: { tps: medium, usdMonth: usd[1] },
  large: { tps: large, usdMonth: usd[2] },
  xlarge: { tps: xlarge, usdMonth: usd[3] },
  managed: { tps: managed, usdMonth: usd[4] },
});

export const CATALOG: Record<NodeType, Record<Tier, TierProfile>> = {
  client: tiers(1e9, 1e9, 1e9, 1e9, 1e9, [0, 0, 0, 0, 0]),
  cdn: tiers(5_000, 20_000, 50_000, 100_000, 200_000, [10, 20, 50, 100, 20]),
  lb: tiers(2_000, 8_000, 20_000, 50_000, 50_000, [15, 30, 60, 120, 25]),
  api: tiers(200, 600, 1_500, 3_500, 1_000, [15, 45, 110, 230, 60]),
  cache: tiers(8_000, 25_000, 60_000, 120_000, 50_000, [15, 50, 130, 280, 90]),
  mq: tiers(2_000, 8_000, 25_000, 60_000, 30_000, [30, 90, 220, 480, 150]),
  worker: tiers(150, 450, 1_100, 2_500, 800, [15, 45, 110, 230, 60]),
  db: tiers(300, 900, 2_500, 6_000, 3_000, [30, 110, 290, 640, 200]),
  storage: tiers(500, 1_500, 4_000, 10_000, 10_000, [5, 10, 20, 40, 5]),
};

export const BASE_LATENCY_MS: Record<NodeType, number> = {
  client: 0,
  cdn: 5,
  lb: 1,
  api: 8,
  cache: 0.8,
  mq: 4,
  worker: 20,
  db: 5,
  storage: 15,
};

export const LATENCY_CAP_MS = 10_000;
/** M/M/1 체류시간은 지수분포이므로 p95 = 평균 × ln(20). */
export const P95_FACTOR = Math.log(20);
export const CDN_HIT_RATE = 0.6;
export const REPLICA_AVAILABILITY = 0.995;
export const MANAGED_AVAILABILITY = 0.9999;
export const REQUESTS_PER_USER_DAY = 30;
export const STORAGE_GB_PER_USER = 0.001;
export const STORAGE_USD_PER_GB: Partial<Record<NodeType, number>> = { db: 0.115, storage: 0.023, mq: 0.1 };
export const EGRESS_USD_PER_GB = 0.09;
export const CDN_EGRESS_USD_PER_GB = 0.03;
