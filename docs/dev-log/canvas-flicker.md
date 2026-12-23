# 캔버스 드래그 깜빡임 제거

## 원인
- 드래그 프레임마다 노드 객체를 `measured` 없이 새로 만들었다. React Flow는 크기를 모르는 노드에 `visibility: hidden`을 걸고 연결된 엣지를 언마운트한 뒤, 다시 측정되면 복구한다.
- 노드 경계만으로 만든 `translateExtent`가 현재 화면보다 좁아, 팬 첫 프레임에 d3-zoom이 화면을 25~30px 끌어당겼다.

## 수정
- 고정 크기 `measured` 지정, `createFlowGraphBuilder`로 움직이지 않은 노드와 엣지의 객체를 재사용.
- `nodeTypes`·`edgeTypes`·`proOptions`를 모듈 상수로 고정.
- 자동 맞춤을 effect 하나로 통합(그래프 전환, 방향 변경, 캔버스 크기 변경). 제스처 중 크기 변경은 끝난 뒤 처리.
- `translateExtent`에 현재 화면을 포함하고 제스처 중에는 갱신하지 않음.
- 캔버스 패널·드로어의 `backdrop-blur`, 카드의 `transition-colors`와 반투명 배경 제거. 제스처 중 점선 애니메이션 일시정지. `transition-all`과 `will-change`는 원래 없었음.

## 측정 (Chrome, 노드 1회 드래그 40스텝, 1440x900 / 820x1180 터치 / 390x844 터치)
| 항목 | 전 | 후 |
|---|---|---|
| 노드 hidden 전환 | 359 / 305 / 305 | 0 / 0 / 0 |
| 엣지 추가·제거 | 640 / 544 / 544 | 0 / 0 / 0 |
| 팬 시작 시 최대 이동(px) | 30 / 25.1 / 25.5 | 0 / 0 / 6.1 |

실제 iPad Safari에서는 측정하지 않았다.
