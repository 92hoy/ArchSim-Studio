import { describe, expect, it } from 'vitest';
import { PRESET_IDS, PRESETS } from '../dsl';
import { answerExperiment, buildExperiments, saturationDau, simulate, withJosa } from './index';

const run = (presetId: (typeof PRESET_IDS)[number], id: string) => {
  const { spec, workload } = PRESETS[presetId];
  const e = buildExperiments(spec, workload).find((x) => x.id === id)!;
  return answerExperiment(spec, simulate(spec, e.workload, { killed: e.killed }));
};

describe('실험 질문', () => {
  it('한계 DAU 바로 아래에서는 버티고 바로 위에서는 포화된다', () => {
    for (const id of PRESET_IDS) {
      const { spec, workload } = PRESETS[id];
      const limit = saturationDau(workload, simulate(spec, workload))!;
      expect(simulate(spec, { ...workload, dau: Math.floor(limit * 0.99) }).maxUtilization).toBeLessThan(1);
      expect(simulate(spec, { ...workload, dau: Math.ceil(limit * 1.01) }).maxUtilization).toBeGreaterThan(1);
    }
  });
  it('답은 시뮬레이션 결과를 따른다', () => {
    expect(run('commerce-500k', 'db-down')).toMatchObject({ verdict: 'down', focusNodeId: 'order-db' });
    expect(run('commerce-500k', 'traffic-10x').verdict).toBe('overload');
    expect(run('commerce-500k', 'worker-down').verdict).toBe('backlog');
    expect(run('commerce-500k', 'find-limit').verdict).toBe('overload');
    expect(run('commerce-500k', 'cache-down').verdict).toBe('holds');
  });
  it('해당 부품이 없으면 질문을 만들지 않는다', () => {
    const { spec, workload } = PRESETS['url-shortener'];
    expect(buildExperiments(spec, workload).map((e) => e.id)).not.toContain('worker-down');
    expect(buildExperiments(spec, { ...workload, dau: 100_000_000 }).map((e) => e.id)).not.toContain('traffic-10x');
  });
  it('조사를 받침에 맞춘다', () => {
    expect(['주문 DB', '워커', 'CDN', '캐시 서버', '저장'].map((w) => withJosa(w, '이', '가'))).toEqual(['주문 DB가', '워커가', 'CDN이', '캐시 서버가', '저장이']);
  });
});
