import { memo } from 'react';
import { ViewportPortal } from '@xyflow/react';
import { LANE_HEAD_TB, LANES, type LaneLayout, type Point } from '../lib/lanes';

/** 화면을 어디까지 밀어도 칸 색이 끊기지 않게 하는 길이 */
const FAR = 6000;
const TITLE_PX = 14;
const DESC_PX = 12;

/**
 * 칸 배경과 제목. 뷰포트 안에 그려서 함께 움직이고 확대된다.
 * 축소하면 제목을 배율만큼 키워 화면에서 같은 크기로 읽히게 한다.
 * origin은 화면 맞춤을 했을 때 캔버스 왼쪽 위 모서리의 좌표다. 제목을 그 가장자리에 붙인다.
 */
export const LaneBackdrop = memo(function LaneBackdrop({ layout, origin, zoom }: { layout: LaneLayout; origin: Point; zoom: number }) {
  const lr = layout.direction === 'LR';
  const grow = 1 / Math.min(1, zoom);
  const desc = DESC_PX * grow;
  const last = layout.lanes.length - 1;

  return (
    <ViewportPortal>
      <div className="lane-layer">
        {layout.lanes.map((lane, i) => {
          const def = LANES[i]!;
          // 양 끝 칸은 바깥으로 계속 이어진다
          const from = i === 0 ? -FAR : lane.start;
          const to = i === last ? lane.start + lane.size + FAR : lane.start + lane.size;
          const pad = lane.empty ? 8 : 16;
          // 제목이 칸(가로 배치는 폭, 세로 배치는 제목 줄 높이)을 넘지 않는 크기까지만 키운다
          const fit = lr ? (lane.size - pad) / (def.title.length * 0.95) : (LANE_HEAD_TB - 4) / 1.12;
          const title = Math.min(TITLE_PX * grow, fit);
          const band = lr ? { left: from, width: to - from, top: -FAR, height: FAR * 2 } : { top: from, height: to - from, left: -FAR, width: FAR * 2 };
          const head = lr
            ? { left: lane.start - from + pad, top: FAR + origin.y + 14 }
            : { left: FAR + origin.x + 14, top: lane.start - from + Math.max(2, Math.min(8, (LANE_HEAD_TB - title * 1.45) / 2)) };
          return (
            <div key={def.id} data-testid={`lane-${def.id}`} data-even={i % 2 === 1} data-axis={layout.direction} className={`lane lane-band tone-${def.tone}`} style={band}>
              <div className="lane-head" style={head}>
                {title * zoom >= 10 && (
                  <h2 className="lane-title" style={{ fontSize: title, lineHeight: lr ? 1.45 : 1.12 }}>
                    {def.title}
                  </h2>
                )}
                {lr && !lane.empty && desc <= 19 && (
                  <p className="lane-desc" style={{ fontSize: desc }}>
                    {def.description}
                  </p>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </ViewportPortal>
  );
});
