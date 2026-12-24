import { memo, useMemo } from 'react';
import { type EdgeProps, getSmoothStepPath, Position } from '@xyflow/react';
import { type EdgeRoute, type Point, roundedPath, routeEdge, routeLength, routeMiddle } from '../lib/lanes';
import type { ArchFlowEdge } from '../lib/layout';
import { useCanvasScene, useSceneValue } from './canvasScene';
import { FlowPath } from './FlowPath';

const RADIUS = 10;

/** 한 번 꺾이는 선은 React Flow의 `getSmoothStepPath`로, 나머지는 `roundedPath`로 그린다. */
export function edgePath({ points, bend }: EdgeRoute, lr: boolean): string {
  const s = points[0];
  const t = points.at(-1);
  if (!s || !t || bend === null) return roundedPath(points, RADIUS);
  const [from, to] = lr ? [s.x, t.x] : [s.y, t.y];
  const forward = to > from;
  return getSmoothStepPath({
    sourceX: s.x,
    sourceY: s.y,
    targetX: t.x,
    targetY: t.y,
    sourcePosition: lr ? (forward ? Position.Right : Position.Left) : forward ? Position.Bottom : Position.Top,
    targetPosition: lr ? (forward ? Position.Left : Position.Right) : forward ? Position.Top : Position.Bottom,
    ...(lr ? { centerX: bend } : { centerY: bend }),
    borderRadius: RADIUS,
    // 꺾이는 곳이 카드에 가까우면 선이 되돌아오지 않게 곧은 구간을 줄인다
    offset: Math.min(20, Math.abs(bend - from), Math.abs(to - bend)),
  })[0];
}

/**
 * 스튜디오의 선. 이어진 부품이 움직이면 React Flow가 새 좌표로 다시 부르고, 그때 경로를 다시 구한다.
 * 다른 선은 끌기가 끝난 뒤 한 번에 다시 이어진다(scene.reroute).
 */
function FlowEdgeInner({ source, target, sourceX, sourceY, targetX, targetY, data }: EdgeProps<ArchFlowEdge>) {
  const scene = useCanvasScene();
  const routes = useSceneValue((s) => s.routes());
  const faded = useSceneValue((s) => s.edgeFaded(source, target));

  const { d, length, x, y } = useMemo(() => {
    const { spec, layout, positions } = scene.current;
    const route = routeEdge(layout, positions, spec, { source, target });
    const middle = routeMiddle(route.points);
    return { d: edgePath(route, layout.direction === 'LR'), length: routeLength(route.points), x: middle.x, y: middle.y };
    // 좌표와 routes는 경로를 다시 구할 때를 알려 준다
  }, [scene, source, target, sourceX, sourceY, targetX, targetY, routes]);
  const middle = useMemo<Point>(() => ({ x, y }), [x, y]);

  if (!data || d === '') return null;
  return (
    <g className={faded ? 'fade-target faded' : 'fade-target'}>
      <FlowPath flow={data.flow} d={d} length={length} middle={middle} delayMs={data.delayMs} />
    </g>
  );
}

export const FlowEdge = memo(FlowEdgeInner);
