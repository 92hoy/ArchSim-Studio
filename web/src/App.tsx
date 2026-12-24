import { type ReactNode, type RefObject, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { GenerateResponse, HarnessRun, Snapshot } from '@shared/api/contracts';
import { type ArchSpec, parseArchitecture, type PresetId, PRESETS, type Workload } from '@shared/dsl';
import { answerExperiment, buildExperiments, diagnose, type Experiment, simulate } from '@shared/simulator';
import { ArrowLeftRight, BookOpen, CircleQuestionMark, Copy, Crosshair, Download, FileCode, FileUp, FlaskConical, FolderOpen, GitFork, Link2, Maximize, Minus, Plug, Plus, Power, Radio, Search, ShieldCheck, Shapes, Sparkles, Undo2, Wand2, WandSparkles } from 'lucide-react';
import { AddNodeForm } from './components/AddNodeForm';
import { AnswerPanel } from './components/AnswerPanel';
import { ArchCanvas, type ArchCanvasHandle } from './components/ArchCanvas';
import { CanvasToolbar } from './components/CanvasToolbar';
import { CommandSheet } from './components/CommandSheet';
import { EvalModal } from './components/EvalModal';
import { FlyList, Flyout } from './components/Flyout';
import { GUIDE_BANNER_STORAGE_KEY, GuideBanner } from './components/GuideBanner';
import { HarnessPanel } from './components/HarnessPanel';
import { HowItWorksSheet } from './components/HowItWorksSheet';
import { InspectorPanel, PartList } from './components/InspectorPanel';
import { KpiHud } from './components/KpiHud';
import { McpModal, mcpSetup } from './components/McpModal';
import { type MetricId, MetricSheet } from './components/MetricSheet';
import { PatternSheet } from './components/PatternSheet';
import { QuestionList } from './components/QuestionList';
import { SideRail } from './components/SideRail';
import { SnapshotModal } from './components/SnapshotModal';
import { TopBar, type TopBarHandle } from './components/TopBar';
import { TrafficPanel } from './components/TrafficPanel';
import { Button } from './components/ui';
import { type DrawerTab, WorkspaceDrawer } from './components/WorkspaceDrawer';
import './components/studio.css';
import type { AppAction, FlyId } from './lib/actions';
import { ApiClientError, apiApproveHarness, apiStartHarness, describeApiError } from './lib/api';
import { editSpec, makeEdge } from './lib/edit';
import { hopsFrom, WAVE_MS } from './lib/flow';
import type { PendingHarnessAction } from './lib/harnessStepper';
import { computeLanePositions, keepPositions, type LaneDirection, type Point } from './lib/lanes';
import { GITHUB_URL, KRR_PULSE_URL } from './lib/links';
import { clearStudioIntent, readStudioIntent, STUDIO_PATH, type StudioScreen } from './lib/nav';
import { PRESET_LABELS } from './lib/presets';
import { previewExperiment } from './lib/preview';
import { buildShareUrl, parseState, type ParseSharedResult, readShareHash, serializeState } from './lib/share';
import { safeStorageGet, safeStorageSet } from './lib/storage';
import { useViewportMode } from './lib/useViewport';

const DEFAULT_PRESET: PresetId = 'commerce-500k';
const HISTORY_LIMIT = 50;
/** 슬라이더처럼 이어지는 변경은 되돌리기 한 번으로 묶는다 */
const COALESCE_MS = 600;
const FLASH_MS = 1_200;
const NO_WAVE: Readonly<Record<string, number>> = {};
const NO_IDS: readonly string[] = [];

interface ActiveExperiment {
  exp: Experiment;
  baseline: { workload: Workload; killed: string[] };
}

/** 되돌리기가 복원하는 화면 상태 */
interface DocState {
  spec: ArchSpec;
  workload: Workload;
  killed: string[];
  positions: Record<string, Point>;
  direction: LaneDirection;
  presetId: PresetId | null;
  experiment: ActiveExperiment | null;
  /** 처음 연 상태. 지표의 이전 값으로 쓴다. */
  origin: { spec: ArchSpec; workload: Workload };
}

type OpenSheet = 'eval' | 'mcp' | 'snapshot' | 'how' | 'patterns' | 'command' | null;

function computeCanvasSignature(spec: ArchSpec, workload: Workload, killed: readonly string[]): string {
  return JSON.stringify({
    spec,
    workload,
    killed: [...killed].sort(),
  });
}

function shouldDiscardTokenOnError(err: unknown): boolean {
  if (!(err instanceof ApiClientError)) return false;
  return (
    err.status === 401 ||
    err.status === 409 ||
    err.status === 404 ||
    err.code === 'UNAUTHORIZED' ||
    err.code === 'CONFLICT' ||
    err.code === 'NOT_FOUND'
  );
}

/** 대문에 다녀오는 동안 화면 상태를 맡겨 두는 곳. Root가 들고 있다. */
export type StudioMemory = RefObject<unknown>;

interface StudioSession {
  doc: DocState;
  history: DocState[];
  manualDirection: boolean;
}

function presetDoc(id: PresetId, direction: LaneDirection): DocState {
  const preset = PRESETS[id];
  const spec = structuredClone(preset.spec);
  const workload = { ...preset.workload };
  return { spec, workload, killed: [], positions: computeLanePositions(spec, direction), direction, presetId: id, experiment: null, origin: { spec, workload } };
}

/**
 * 처음 화면을 정한다. 주소의 try와 preset이 우선이고, 없으면 대문에 가기 전 상태를 잇는다.
 * 읽기만 하므로 StrictMode에서 두 번 불려도 같다. 주소를 지우는 일은 effect가 한다.
 */
function openSession(memory: StudioMemory | undefined): StudioSession & { open: StudioScreen | null } {
  const intent = readStudioIntent();
  const kept = (memory?.current ?? null) as StudioSession | null;
  const open = intent.open ?? null;
  if (kept && !intent.try && !intent.preset) return { ...kept, open };

  const base = presetDoc(intent.preset ?? DEFAULT_PRESET, kept?.doc.direction ?? 'LR');
  const history = kept ? [...kept.history, kept.doc] : [];
  const exp = intent.try && buildExperiments(base.spec, base.workload).find((e) => e.id === intent.try);
  const doc = exp ? { ...base, workload: exp.workload, killed: exp.killed, experiment: { exp, baseline: { workload: base.workload, killed: [] } } } : base;
  return { doc, history: (exp ? [...history, base] : history).slice(-HISTORY_LIMIT), manualDirection: kept?.manualDirection ?? false, open };
}

const sameWorkload = (a: Workload, b: Workload) => a === b || JSON.stringify(a) === JSON.stringify(b);

export function App({ memory }: { memory?: StudioMemory } = {}) {
  const viewportMode = useViewportMode();
  const wide = viewportMode === 'desktop';

  const [boot] = useState(() => openSession(memory));
  const [activePresetId, setActivePresetId] = useState<PresetId | null>(boot.doc.presetId);
  const [spec, setSpec] = useState<ArchSpec>(boot.doc.spec);
  const [workload, setWorkload] = useState<Workload>(boot.doc.workload);
  const [killed, setKilled] = useState<string[]>(boot.doc.killed);
  const [origin, setOrigin] = useState(boot.doc.origin);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [layoutDirection, setLayoutDirection] = useState<LaneDirection>(boot.doc.direction);
  const [positions, setPositions] = useState<Record<string, Point>>(boot.doc.positions);
  const [layoutVersion, setLayoutVersion] = useState(0);
  const layoutRef = useRef({ spec, direction: layoutDirection, manual: boot.manualDirection });
  layoutRef.current.spec = spec;
  layoutRef.current.direction = layoutDirection;

  // 상태가 번지는 순서와 숫자의 움직임. 트래픽을 바꿀 때는 둘 다 끈다.
  const [motion, setMotion] = useState<{ delays: Readonly<Record<string, number>>; tween: boolean }>({ delays: NO_WAVE, tween: false });
  const [flashNodeIds, setFlashNodeIds] = useState<readonly string[]>(NO_IDS);
  const wave = useCallback((origins: readonly string[]) => {
    const hops = hopsFrom(layoutRef.current.spec, origins);
    setMotion({ delays: Object.fromEntries(Object.entries(hops).map(([id, n]) => [id, n * WAVE_MS])), tween: true });
  }, []);
  const still = useCallback(() => setMotion((m) => (m.delays === NO_WAVE && !m.tween ? m : { delays: NO_WAVE, tween: false })), []);

  // 번짐이 끝나면 지연을 지운다. 남겨 두면 그 뒤의 마우스 반응까지 늦어진다.
  useEffect(() => {
    if (motion.delays === NO_WAVE) return;
    const t = window.setTimeout(() => setMotion((m) => (m === motion ? { ...m, delays: NO_WAVE } : m)), Math.max(0, ...Object.values(motion.delays)) + 600);
    return () => window.clearTimeout(t);
  }, [motion]);

  // First-entry guide banner (persisted safely in localStorage)
  const [guideVisible, setGuideVisible] = useState<boolean>(
    () => safeStorageGet(GUIDE_BANNER_STORAGE_KEY) !== '1',
  );

  // PC에서는 오른쪽 패널이 언제나 열려 있고, 좁은 화면에서는 drawerOpen일 때만 창이 뜬다.
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>('inspector');

  const [fly, setFly] = useState<FlyId | null>(null);
  const [sheet, setSheet] = useState<OpenSheet>(boot.open);
  useEffect(clearStudioIntent, []);
  const [metric, setMetric] = useState<MetricId | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const closeSheet = useCallback(() => setSheet(null), []);
  const closeFly = useCallback(() => setFly(null), []);
  const openSheet = useCallback((id: OpenSheet) => {
    setFly(null);
    setMetric(null);
    setSheet(id);
  }, []);
  const toggleFly = useCallback((id: FlyId) => setFly((now) => (now === id ? null : id)), []);
  const topBarRef = useRef<TopBarHandle | null>(null);
  const canvasRef = useRef<ArchCanvasHandle | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const inspectorRef = useRef<HTMLDivElement | null>(null);
  const ctaRef = useRef<HTMLButtonElement | null>(null);

  const [experiment, setExperiment] = useState<ActiveExperiment | null>(boot.doc.experiment);

  // Agent Harness state (approvalToken lives strictly in React memory only)
  const [harnessRun, setHarnessRun] = useState<HarnessRun | null>(null);
  const [approvalToken, setApprovalToken] = useState<string | null>(null);
  const [harnessBaselineSig, setHarnessBaselineSig] = useState<string | null>(null);
  const [verifiedSkippedStale, setVerifiedSkippedStale] = useState(false);
  const [pendingHarnessAction, setPendingHarnessAction] = useState<PendingHarnessAction>(null);
  const [harnessError, setHarnessError] = useState<ReturnType<typeof describeApiError> | null>(null);

  const canvasSignature = useMemo(
    () => computeCanvasSignature(spec, workload, killed),
    [spec, workload, killed],
  );
  const latestCanvasSigRef = useRef(canvasSignature);
  latestCanvasSigRef.current = canvasSignature;

  const isHarnessStale = Boolean(
    harnessRun &&
      harnessRun.state === 'AWAITING_APPROVAL' &&
      harnessBaselineSig !== null &&
      canvasSignature !== harnessBaselineSig,
  );

  // Deterministic browser-side simulation via @shared/simulator SSOT
  const simResult = useMemo(() => simulate(spec, workload, { killed }), [spec, workload, killed]);
  const diagnoses = useMemo(() => diagnose(spec, workload, { killed }), [spec, workload, killed]);

  const baseWorkload = experiment?.baseline.workload ?? workload;
  const experiments = useMemo(() => buildExperiments(spec, baseWorkload), [spec, baseWorkload]);
  const previews = useMemo(() => experiments.map((e) => previewExperiment(spec, e)), [spec, experiments]);
  const answer = useMemo(() => answerExperiment(spec, simResult), [spec, simResult]);
  const touched = killed.length > 0 || spec !== origin.spec || !sameWorkload(workload, origin.workload);
  const originResult = useMemo(() => simulate(origin.spec, origin.workload), [origin]);
  const beforeResult = useMemo(
    () => (experiment ? simulate(spec, experiment.baseline.workload, { killed: experiment.baseline.killed.filter((id) => spec.nodes.some((n) => n.id === id)) }) : null),
    [experiment, spec],
  );

  // 되돌리기: 설계도, 트래픽, 장애가 바뀔 때마다 직전 상태를 쌓는다
  const historyRef = useRef<DocState[]>(boot.history);
  const [historySize, setHistorySize] = useState(boot.history.length);
  const doc: DocState = { spec, workload, killed, positions, direction: layoutDirection, presetId: activePresetId, experiment, origin };
  const prevDocRef = useRef(doc);
  const lastChangeRef = useRef(0);
  const restoringRef = useRef(false);
  useEffect(() => {
    const prev = prevDocRef.current;
    prevDocRef.current = doc;
    if (prev.spec === spec && prev.workload === workload && prev.killed === killed) return;
    if (restoringRef.current) {
      restoringRef.current = false;
      return;
    }
    const now = Date.now();
    const sliding = prev.spec === spec && prev.killed === killed && now - lastChangeRef.current < COALESCE_MS;
    lastChangeRef.current = now;
    if (sliding) return;
    historyRef.current = [...historyRef.current, prev].slice(-HISTORY_LIMIT);
    setHistorySize(historyRef.current.length);
  });
  useEffect(() => {
    if (memory) memory.current = { doc, history: historyRef.current, manualDirection: layoutRef.current.manual } satisfies StudioSession;
  });

  const handleUndo = useCallback(() => {
    const prev = historyRef.current.pop();
    if (!prev) return;
    restoringRef.current = true;
    lastChangeRef.current = 0;
    setHistorySize(historyRef.current.length);
    const now = prevDocRef.current;
    layoutRef.current.spec = prev.spec;
    const flipped = [...now.killed.filter((id) => !prev.killed.includes(id)), ...prev.killed.filter((id) => !now.killed.includes(id))];
    if (flipped.length > 0) wave(flipped);
    else setMotion({ delays: NO_WAVE, tween: true });
    setSpec(prev.spec);
    setOrigin(prev.origin);
    setWorkload(prev.workload);
    setKilled(prev.killed);
    setPositions(prev.positions);
    setLayoutDirection(prev.direction);
    setActivePresetId(prev.presetId);
    setExperiment(prev.experiment);
    setSelectedNodeId((id) => (id && prev.spec.nodes.some((n) => n.id === id) ? id : null));
    // 다른 설계도나 배치로 돌아갈 때만 화면을 다시 맞춘다.
    if (now.direction !== prev.direction || now.spec.nodes.map((n) => n.id).join() !== prev.spec.nodes.map((n) => n.id).join()) setLayoutVersion((v) => v + 1);
  }, [wave]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 4500);
    return () => window.clearTimeout(t);
  }, [toast]);
  useEffect(() => {
    if (flashNodeIds.length === 0) return;
    const t = window.setTimeout(() => setFlashNodeIds(NO_IDS), FLASH_MS);
    return () => window.clearTimeout(t);
  }, [flashNodeIds]);

  /** 새 배치로 놓거나(relayout), 편집일 때는 옮겨 둔 자리를 지킨다(keep). */
  const placeSpec = useCallback((next: ArchSpec, mode: 'relayout' | 'keep') => {
    const { spec: prevSpec, direction } = layoutRef.current;
    layoutRef.current.spec = next;
    const has = (id: string) => next.nodes.some((n) => n.id === id);
    setSpec(next);
    setKilled((prev) => (prev.every(has) ? prev : prev.filter(has)));
    setSelectedNodeId((prev) => (prev && has(prev) ? prev : null));
    setPositions((prev) => (mode === 'keep' ? keepPositions(prev, prevSpec, next, direction) : computeLanePositions(next, direction)));
    if (mode === 'relayout' || next.nodes.some((n) => !prevSpec.nodes.some((p) => p.id === n.id))) setLayoutVersion((v) => v + 1);
  }, []);

  /** 예시, AI, 저장본, 링크처럼 설계도를 통째로 바꾼다 */
  const openDesign = useCallback(
    (next: ArchSpec, nextWorkload: Workload, presetId: PresetId | null = null, nextKilled: string[] = []) => {
      setActivePresetId(presetId);
      setExperiment(null);
      setWorkload(nextWorkload);
      setOrigin({ spec: next, workload: nextWorkload });
      placeSpec(next, 'relayout');
      setKilled(nextKilled);
      setSelectedNodeId(null);
      // 처리 중인 AI 요청이 있으면 그 결과(이전 설계도의 것이라는 안내)를 볼 수 있게 남긴다.
      if (pendingHarnessAction === null) {
        setDrawerTab('inspector');
        setDrawerOpen(false);
      }
      still();
    },
    [placeSpec, still, pendingHarnessAction],
  );

  const handleDismissGuide = useCallback(() => {
    setGuideVisible(false);
    safeStorageSet(GUIDE_BANNER_STORAGE_KEY, '1');
  }, []);

  const handleSelectPreset = useCallback((id: PresetId) => openDesign(structuredClone(PRESETS[id].spec), { ...PRESETS[id].workload }, id), [openDesign]);

  const handleGeneratedSpec = useCallback(
    (res: GenerateResponse) => {
      const checked = parseArchitecture(res.spec);
      if (checked.ok) openDesign(checked.spec, workload);
    },
    [openDesign, workload],
  );

  const handleToggleKill = useCallback(
    (nodeId: string) => {
      wave([nodeId]);
      setExperiment(null);
      setKilled((prev) => (prev.includes(nodeId) ? prev.filter((id) => id !== nodeId) : [...prev, nodeId]));
    },
    [wave],
  );

  const handleResetKilled = useCallback(() => {
    wave(killed);
    setExperiment(null);
    setKilled([]);
  }, [killed, wave]);

  const handleSelectNode = useCallback((nodeId: string | null) => {
    setSelectedNodeId(nodeId);
    if (nodeId) {
      setDrawerTab('inspector');
      setDrawerOpen(true);
    }
  }, []);

  const handleUpdateNodePosition = useCallback((nodeId: string, pos: Point) => {
    setPositions((prev) => ({ ...prev, [nodeId]: pos }));
  }, []);

  // 캔버스가 크기를 잴 때마다 부르므로 함수가 바뀌지 않게 ref를 읽는다.
  const handleDirectionChange = useCallback((next: LaneDirection, manual = false) => {
    const at = layoutRef.current;
    if (manual) at.manual = true;
    else if (at.manual) return;
    if (at.direction === next) return;
    at.direction = next;
    setLayoutDirection(next);
    setPositions(computeLanePositions(at.spec, next));
    setLayoutVersion((v) => v + 1);
  }, []);

  const handleLoadedSnapshot = useCallback((snapshot: Snapshot) => openDesign(snapshot.spec, { ...snapshot.workload }), [openDesign]);

  const handleWorkload = useCallback(
    (next: Workload) => {
      still();
      setExperiment(null);
      setWorkload(next);
    },
    [still],
  );

  const runExperiment = useCallback(
    (exp: Experiment) => {
      // 끄는 부품이 없는 질문은 요청이 들어오는 곳부터 번진다.
      wave(exp.killed.length > 0 ? exp.killed : spec.nodes.filter((n) => n.type === 'client').map((n) => n.id));
      setExperiment((prev) => ({ exp, baseline: prev?.baseline ?? { workload, killed } }));
      setWorkload(exp.workload);
      setKilled(exp.killed);
    },
    [workload, killed, spec, wave],
  );

  const restoreExperiment = useCallback(() => {
    if (!experiment) return;
    wave(experiment.exp.killed.length > 0 ? experiment.exp.killed : spec.nodes.filter((n) => n.type === 'client').map((n) => n.id));
    setWorkload(experiment.baseline.workload);
    setKilled(experiment.baseline.killed.filter((id) => spec.nodes.some((n) => n.id === id)));
    setExperiment(null);
  }, [experiment, spec, wave]);

  const handleEdit = useCallback(
    (next: ArchSpec) => {
      setMotion({ delays: NO_WAVE, tween: true });
      setActivePresetId(null);
      placeSpec(next, 'keep');
    },
    [placeSpec],
  );

  const handleConnect = useCallback(
    (sourceId: string, targetId: string) => {
      const from = spec.nodes.find((n) => n.id === sourceId);
      const to = spec.nodes.find((n) => n.id === targetId);
      if (!from || !to) return;
      const res = editSpec(spec, '연결 추가', [{ op: 'add_edge', edge: makeEdge(spec, from, to) }]);
      if (res.ok) handleEdit(res.spec);
      else setToast(res.issues[0]?.message ?? '연결할 수 없습니다.');
    },
    [spec, handleEdit],
  );

  const openState = useCallback(
    (res: ParseSharedResult | null, okMessage: string) => {
      if (!res) return;
      if (!res.ok) {
        setToast(`열지 못했습니다. ${res.message}`);
        return;
      }
      openDesign(res.state.spec, res.state.workload, null, res.state.killed);
      setToast(okMessage);
    },
    [openDesign],
  );

  const openStateRef = useRef(openState);
  openStateRef.current = openState;
  useEffect(() => {
    const load = () => void readShareHash(window.location.hash).then((r) => openStateRef.current(r, '공유받은 설계도를 열었습니다.'));
    load();
    window.addEventListener('hashchange', load);
    return () => window.removeEventListener('hashchange', load);
  }, []);

  const handleShare = useCallback(async () => {
    const url = buildShareUrl({ spec, workload, killed }, window.location.origin + STUDIO_PATH);
    try {
      // Safari는 클릭 직후에만 복사를 허용하므로, 기다리지 않고 Promise를 그대로 넘긴다
      if (typeof ClipboardItem !== 'undefined' && 'write' in navigator.clipboard) {
        await navigator.clipboard.write([new ClipboardItem({ 'text/plain': url.then((u) => new Blob([u], { type: 'text/plain' })) })]);
      } else {
        await navigator.clipboard.writeText(await url);
      }
      setToast('링크를 복사했습니다. 받은 사람도 같은 설계도와 트래픽을 봅니다.');
    } catch {
      try {
        window.history.replaceState(null, '', await url);
        setToast('자동 복사가 막혀 있습니다. 주소창의 주소를 복사해 주세요.');
      } catch {
        setToast('이 브라우저에서는 링크를 만들 수 없습니다. JSON으로 내보내 주세요.');
      }
    }
  }, [spec, workload, killed]);

  const copyText = useCallback(async (text: string, okMessage: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setToast(okMessage);
    } catch {
      setToast('복사하지 못했습니다. 브라우저의 복사 권한을 확인해 주세요.');
    }
  }, []);

  const handleExport = useCallback(() => {
    const url = URL.createObjectURL(new Blob([serializeState({ spec, workload, killed })], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${spec.name.replace(/[\\/:*?"<>|]/g, '_')}.json`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, [spec, workload, killed]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === 'k') {
        e.preventDefault();
        setFly(null);
        setMetric(null);
        setSheet((v) => (v === 'command' ? null : 'command'));
      } else if (key === 'z' && !(e.target as HTMLElement | null)?.closest?.('input:not([type="range"]), textarea, [aria-modal="true"]')) {
        e.preventDefault();
        handleUndo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleUndo]);

  const closeAi = useCallback(() => {
    setDrawerTab('inspector');
    window.setTimeout(() => ctaRef.current?.focus({ preventScroll: true }));
  }, []);
  // 열린 창이 없을 때 Esc는 패널을 한 단계 되돌린다. 창이 먼저 닫히고 나서 또 반응하지 않게 캡처 단계에서 본다.
  useEffect(() => {
    if (!wide) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || document.querySelector('[role="dialog"]')) return;
      if ((e.target as HTMLElement | null)?.closest?.('input:not([type="range"]), textarea, select')) return;
      if (drawerTab === 'harness') closeAi();
      else setSelectedNodeId(null);
    };
    window.addEventListener('keydown', onEsc, true);
    return () => window.removeEventListener('keydown', onEsc, true);
  }, [wide, drawerTab, closeAi]);

  useEffect(() => {
    if (wide && selectedNodeId) inspectorRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [wide, selectedNodeId]);

  const applyVerifiedIfNotStale = useCallback(
    (nextSpec: ArchSpec, expectedBaselineSig: string): boolean => {
      if (latestCanvasSigRef.current !== expectedBaselineSig) {
        setVerifiedSkippedStale(true);
        return false;
      }
      setVerifiedSkippedStale(false);
      setActivePresetId(null);
      const before = new Map(layoutRef.current.spec.nodes.map((n) => [n.id, JSON.stringify(n)]));
      setFlashNodeIds(nextSpec.nodes.filter((n) => before.get(n.id) !== JSON.stringify(n)).map((n) => n.id));
      setMotion({ delays: NO_WAVE, tween: true });
      placeSpec(nextSpec, 'keep');
      return true;
    },
    [placeSpec],
  );

  const handleStartHarness = useCallback(async () => {
    if (pendingHarnessAction !== null) return;
    const startedSig = latestCanvasSigRef.current;
    setDrawerTab('harness');
    setDrawerOpen(true);
    setPendingHarnessAction('starting');
    setHarnessError(null);
    setVerifiedSkippedStale(false);

    try {
      const res = await apiStartHarness(spec, workload, killed);
      const nextToken = res.run.state === 'AWAITING_APPROVAL' ? res.approvalToken : null;
      setHarnessRun(res.run);
      setApprovalToken(nextToken);
      setHarnessBaselineSig(startedSig);
      if (res.run.state === 'VERIFIED' && res.run.resultSpec) {
        applyVerifiedIfNotStale(res.run.resultSpec, startedSig);
      }
    } catch (err) {
      setHarnessError(describeApiError(err));
    } finally {
      setPendingHarnessAction(null);
    }
  }, [pendingHarnessAction, spec, workload, killed, applyVerifiedIfNotStale]);

  const handleHarnessDecision = useCallback(
    async (decision: 'approve' | 'reject') => {
      if (!harnessRun || !approvalToken || pendingHarnessAction !== null) return;
      const expectedBaselineSig = harnessBaselineSig ?? canvasSignature;
      if (decision === 'approve' && latestCanvasSigRef.current !== expectedBaselineSig) {
        return;
      }

      const tokenToSend = approvalToken;
      setPendingHarnessAction(decision === 'approve' ? 'approving' : 'rejecting');
      setHarnessError(null);

      try {
        const res = await apiApproveHarness({
          runId: harnessRun.id,
          approvalToken: tokenToSend,
          decision,
        });
        const nextToken = res.run.state === 'AWAITING_APPROVAL' && res.approvalToken ? res.approvalToken : null;
        setHarnessRun(res.run);
        setApprovalToken(nextToken);
        if (res.run.state !== 'VERIFIED') {
          setVerifiedSkippedStale(false);
        }
        if (res.run.state === 'VERIFIED' && res.run.resultSpec) {
          applyVerifiedIfNotStale(res.run.resultSpec, expectedBaselineSig);
        }
      } catch (err) {
        if (shouldDiscardTokenOnError(err)) {
          setApprovalToken(null);
        }
        setHarnessError(describeApiError(err));
      } finally {
        setPendingHarnessAction(null);
      }
    },
    [harnessRun, approvalToken, pendingHarnessAction, harnessBaselineSig, canvasSignature, applyVerifiedIfNotStale],
  );

  const aiBusy = pendingHarnessAction !== null;
  const awaitingApproval = harnessRun?.state === 'AWAITING_APPROVAL' && approvalToken !== null;
  /** 진행 중이거나 승인을 기다리는 제안이 있으면 새로 시작하지 않고 그 화면을 다시 연다. */
  const openAi = () => {
    if (!aiBusy && !awaitingApproval) return void handleStartHarness();
    setDrawerTab('harness');
    setDrawerOpen(true);
  };
  const relayout = () => placeSpec(spec, 'relayout');
  const toggleDirection = () => handleDirectionChange(layoutDirection === 'LR' ? 'TB' : 'LR', true);

  const actions: AppAction[] = [
    ...(Object.keys(PRESET_LABELS) as PresetId[]).map((id): AppAction => ({
      id: `preset-${id}`,
      place: 'design',
      label: PRESET_LABELS[id].full,
      hint: PRESET_LABELS[id].hint,
      icon: Shapes,
      tone: 'svc',
      testId: `preset-${id}`,
      active: activePresetId === id,
      run: () => handleSelectPreset(id),
    })),
    { id: 'prompt', place: 'design', label: '말로 설계도 그리기', hint: '문장을 구조로 바꿉니다', icon: Sparkles, tone: 'async', run: () => window.setTimeout(() => topBarRef.current?.openPrompt()) },
    { id: 'search', place: 'design', label: '빠른 검색', hint: '기능과 부품을 이름으로 찾습니다', icon: Search, testId: wide ? undefined : 'open-search', run: () => openSheet('command') },
    { id: 'add-node', place: 'rail', label: '부품 추가', hint: '서버, 캐시, 큐, DB 넣기', icon: Plus, run: () => setFly('add') },
    { id: 'improve', place: 'ai', label: '약한 곳 자동으로 고치기', hint: '승인해야 적용됩니다', icon: WandSparkles, tone: 'async', run: openAi },
    { id: 'patterns', place: 'ai', label: '설계 패턴 보기', hint: 'AI가 근거로 쓰는 자료', icon: BookOpen, tone: 'async', testId: 'open-patterns', run: () => openSheet('patterns') },
    { id: 'eval', place: 'ai', label: 'AI 평가 결과', hint: '상황 28개로 채점', icon: ShieldCheck, tone: 'async', testId: 'open-eval-modal', run: () => openSheet('eval') },
    { id: 'snapshot', place: 'save', label: '저장과 불러오기', hint: '이름을 붙여 저장하고 다시 엽니다', icon: FolderOpen, tone: 'svc', testId: 'open-snapshot-modal', run: () => openSheet('snapshot') },
    { id: 'export', place: 'save', label: 'JSON으로 내보내기', hint: '파일로 내려받습니다', icon: Download, testId: 'export-json', run: handleExport },
    { id: 'import', place: 'save', label: 'JSON 가져오기', hint: '파일에서 설계도를 엽니다', icon: FileUp, testId: 'import-json', run: () => fileRef.current?.click() },
    { id: 'share', place: 'share', label: '링크 복사', hint: '받은 사람도 같은 설계도와 트래픽을 봅니다', icon: Link2, tone: 'svc', testId: 'share-button', run: () => void handleShare() },
    { id: 'mcp-copy', place: 'mcp', label: '연결 명령어 복사', hint: 'Claude Code를 쓰는 터미널에 붙여 넣으세요', icon: Copy, tone: 'store', testId: 'mcp-copy-command', run: () => void copyText(mcpSetup().claude, '명령어를 복사했습니다. 터미널에 붙여 넣으세요.') },
    { id: 'mcp-cursor', place: 'mcp', label: 'Cursor 설정 복사', hint: '.cursor/mcp.json에 붙여 넣으세요', icon: FileCode, tone: 'store', testId: 'mcp-copy-cursor', run: () => void copyText(mcpSetup().cursor, 'Cursor 설정을 복사했습니다. .cursor/mcp.json에 붙여 넣으세요.') },
    { id: 'mcp', place: 'mcp', label: '지금 설계도로 시험 호출', hint: '서버 주소와 도구 4개도 볼 수 있습니다', icon: Plug, tone: 'store', testId: 'open-mcp-modal', run: () => openSheet('mcp') },
    { id: 'krr', place: 'rail', label: 'KRR Pulse', hint: 'Kafka, Redis, RabbitMQ 비교 실험실', icon: Radio, tone: 'krr', href: KRR_PULSE_URL },
    { id: 'how', place: 'rail', label: '작동 원리', hint: 'AI와 계산 엔진의 역할', icon: CircleQuestionMark, run: () => openSheet('how') },
    { id: 'github', place: 'rail', label: 'GitHub 소스 코드', icon: GitFork, href: GITHUB_URL },
    { id: 'reset', place: 'tools', label: '모두 켜기', hint: '꺼 둔 부품을 모두 켭니다', icon: Power, disabled: killed.length === 0, run: handleResetKilled },
    { id: 'undo', place: 'tools', label: '되돌리기', icon: Undo2, disabled: historySize === 0, run: handleUndo },
    { id: 'relayout', place: 'tools', label: '자동 정렬', hint: '옮긴 부품을 칸에 맞춰 다시 놓기', icon: Wand2, run: relayout },
    { id: 'direction', place: 'tools', label: layoutDirection === 'LR' ? '세로로 놓기' : '가로로 놓기', icon: ArrowLeftRight, run: toggleDirection },
    { id: 'zoom-out', place: 'tools', label: '축소', icon: Minus, run: () => canvasRef.current?.zoomOut() },
    { id: 'zoom-in', place: 'tools', label: '확대', icon: Plus, run: () => canvasRef.current?.zoomIn() },
    { id: 'fit', place: 'tools', label: '화면 맞춤', icon: Maximize, run: () => canvasRef.current?.fit() },
  ];
  const commandActions: AppAction[] = [
    ...experiments.map((e): AppAction => ({ id: `exp-${e.id}`, place: 'command', label: e.question, hint: '실험', icon: FlaskConical, run: () => runExperiment(e) })),
    ...actions.filter((a) => a.id !== 'search'),
    ...spec.nodes.map((n): AppAction => ({ id: `node-${n.id}`, place: 'command', label: n.label, hint: '이 부품 열기', icon: Crosshair, run: () => handleSelectNode(n.id) })),
  ];

  const issueCount = diagnoses.filter((d) => d.code !== 'HEALTHY').length;
  const urgent = issueCount > 0 || simResult.spofIds.length > 0 || simResult.maxUtilization >= 0.85 || !simResult.syncAlive;
  const aiOpen = drawerTab === 'harness';

  const list = (place: AppAction['place']) => <FlyList actions={actions.filter((a) => a.place === place)} onDone={closeFly} />;
  const note = (text: string) => <p className="pb-3 text-xs text-mute lg:px-4">{text}</p>;
  const flyouts: Record<FlyId, { title: string; body: ReactNode }> = {
    design: { title: '설계도', body: list('design') },
    add: {
      title: '부품 추가',
      body: (
        <AddNodeForm
          spec={spec}
          onAdded={(next, nodeId) => {
            handleEdit(next);
            setSelectedNodeId(nodeId);
            // 좁은 화면에서는 설계도에 놓인 모습이 먼저 보이게 설정 창을 띄우지 않는다.
            setDrawerTab('inspector');
            setDrawerOpen(false);
            setFlashNodeIds([nodeId]);
            setFly(null);
          }}
        />
      ),
    },
    ai: { title: 'AI 도구', body: list('ai') },
    save: { title: '저장', body: list('save') },
    share: {
      title: '공유',
      body: (
        <>
          {list('share')}
          {note('설계도는 링크 안에 담기고 서버에는 저장되지 않습니다.')}
        </>
      ),
    },
    mcp: {
      title: '내 AI 도구에 연결 (MCP)',
      body: (
        <>
          {note('Claude Code나 Cursor에서 이 시뮬레이터를 바로 부를 수 있습니다.')}
          <code className="mb-2 block break-all rounded-[7px] border border-line bg-bg px-3 py-2.5 text-2xs lg:mx-4">{mcpSetup().claude}</code>
          {list('mcp')}
        </>
      ),
    },
  };

  const guide = <GuideBanner visible={guideVisible} onDismiss={handleDismissGuide} onOpenHow={() => openSheet('how')} />;
  const questions = <QuestionList previews={previews} activeId={experiment?.exp.id ?? null} row={!wide} onRun={runExperiment} onRestore={restoreExperiment} />;
  const verdict = (
    <AnswerPanel answer={answer} active={experiment !== null} touched={touched} aiBusy={aiBusy} onRestore={restoreExperiment} onFocusNode={handleSelectNode} onImprove={openAi}>
      <KpiHud spec={spec} simResult={simResult} before={beforeResult ?? (touched ? originResult : null)} animate={motion.tween} viewportMode={viewportMode} onSelectNode={handleSelectNode} onOpenMetric={setMetric} />
    </AnswerPanel>
  );
  const traffic = <TrafficPanel spec={spec} workload={workload} simResult={simResult} onChangeWorkload={handleWorkload} />;
  const parts = <PartList spec={spec} simResult={simResult} selectedNodeId={selectedNodeId} onSelectNode={handleSelectNode} />;
  const inspector = selectedNodeId && <InspectorPanel spec={spec} simResult={simResult} nodeId={selectedNodeId} onToggleKill={handleToggleKill} onSpecChange={handleEdit} />;
  const harness = (
    <HarnessPanel
      run={harnessRun}
      hasApprovalToken={Boolean(approvalToken)}
      isStale={isHarnessStale}
      verifiedSkippedStale={verifiedSkippedStale}
      pendingAction={pendingHarnessAction}
      error={harnessError}
      onStart={handleStartHarness}
      onOpenPatterns={() => openSheet('patterns')}
      onDecision={handleHarnessDecision}
      onBack={wide ? closeAi : undefined}
    />
  );
  const cta = (
    <div className="studio-cta safe-pb">
      <Button ref={ctaRef} variant="primary" icon={WandSparkles} data-testid="ai-improve-cta" data-emphasized={urgent} onClick={openAi} className="min-h-[44px] w-full">
        {aiBusy ? 'AI가 고칠 방법을 찾는 중' : awaitingApproval ? '승인 기다리는 개선안 보기' : 'AI 자동 개선'}
        {!aiBusy && !awaitingApproval && issueCount > 0 && <span className="text-2xs font-medium">고칠 곳 {issueCount}개</span>}
      </Button>
    </div>
  );

  return (
    <div className="studio" data-wide={wide}>
      <h1 className="sr-only">ArchSim Studio 스튜디오</h1>
      <TopBar
        ref={topBarRef}
        viewportMode={viewportMode}
        title={activePresetId ? PRESET_LABELS[activePresetId].full : spec.name}
        designOpen={fly === 'design'}
        onOpenDesign={() => toggleFly('design')}
        onGeneratedSpec={handleGeneratedSpec}
        onOpenSearch={() => openSheet('command')}
      />
      <SideRail horizontal={!wide} open={fly} howOpen={sheet === 'how'} onOpen={toggleFly} onOpenHow={() => openSheet('how')} />

      {fly && (
        <Flyout key={fly} title={flyouts[fly].title} testId={fly === 'add' ? 'add-node-sheet' : `fly-${fly}`} asSheet={!wide} wide={fly === 'add'} onClose={closeFly}>
          {flyouts[fly].body}
        </Flyout>
      )}

      {/* 좁은 화면은 질문, 답, 설계도, 부품, 트래픽 순서다. main의 자리는 그대로라 폭이 바뀌어도 캔버스를 다시 만들지 않는다. */}
      {!wide && (
        <div>
          {guide}
          {questions}
          {verdict}
        </div>
      )}

      <main aria-label="아키텍처 캔버스" className="flex min-h-0 min-w-0 flex-col">
        <div className="studio-canvas min-h-0 flex-1">
          <ArchCanvas
            ref={canvasRef}
            spec={spec}
            simResult={simResult}
            positions={positions}
            layoutDirection={layoutDirection}
            selectedNodeId={selectedNodeId}
            layoutVersion={layoutVersion}
            onSelectNode={handleSelectNode}
            onToggleKill={handleToggleKill}
            onUpdateNodePosition={handleUpdateNodePosition}
            onDirectionChange={handleDirectionChange}
            onConnectNodes={handleConnect}
            waveDelays={motion.delays}
            flashNodeIds={flashNodeIds}
          />
        </div>
        <CanvasToolbar
          direction={layoutDirection}
          killedCount={killed.length}
          canUndo={historySize > 0}
          addOpen={fly === 'add'}
          onAddNode={() => toggleFly('add')}
          onResetKilled={handleResetKilled}
          onUndo={handleUndo}
          onRelayout={relayout}
          onToggleDirection={toggleDirection}
          onZoomIn={() => canvasRef.current?.zoomIn()}
          onZoomOut={() => canvasRef.current?.zoomOut()}
          onFit={() => canvasRef.current?.fit()}
        />
      </main>

      {wide ? (
        <aside aria-label="질문과 설정" data-testid="workspace-drawer" data-drawer-mode="docked" className="relative min-h-0 border-l border-line bg-panel">
          <div className={`flex h-full flex-col ${aiOpen ? 'invisible' : ''}`}>
            <div className="min-h-0 flex-1 overflow-y-auto">
              {guide}
              {questions}
              {verdict}
              {traffic}
              <div ref={inspectorRef}>{inspector || parts}</div>
            </div>
            {cta}
          </div>
          {aiOpen && (
            <section aria-label="AI 자동 개선" className="absolute inset-0 overflow-y-auto bg-panel">
              {harness}
            </section>
          )}
        </aside>
      ) : (
        <>
          {parts}
          {traffic}
          {cta}
          <WorkspaceDrawer open={drawerOpen && (aiOpen || selectedNodeId !== null)} viewportMode={viewportMode} activeTab={drawerTab} onClose={() => setDrawerOpen(false)}>
            {aiOpen ? harness : inspector}
          </WorkspaceDrawer>
        </>
      )}

      <EvalModal open={sheet === 'eval'} onClose={closeSheet} />
      <McpModal open={sheet === 'mcp'} spec={spec} workload={workload} killed={killed} onClose={closeSheet} />
      <SnapshotModal open={sheet === 'snapshot'} spec={spec} workload={workload} onClose={closeSheet} onLoaded={handleLoadedSnapshot} />
      <HowItWorksSheet open={sheet === 'how'} onClose={closeSheet} onOpenEval={() => setSheet('eval')} onOpenMcp={() => setSheet('mcp')} />
      <PatternSheet open={sheet === 'patterns'} onClose={closeSheet} />
      <CommandSheet open={sheet === 'command'} actions={commandActions} onClose={closeSheet} />
      <MetricSheet
        metric={metric}
        spec={spec}
        result={simResult}
        onClose={() => setMetric(null)}
        onSelectNode={(id) => {
          setMetric(null);
          handleSelectNode(id);
        }}
      />

      <input
        ref={fileRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        aria-label="설계도 JSON 파일"
        data-testid="import-input"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          file
            .text()
            .then((text) => openState(parseState(text), `${file.name} 파일을 열었습니다.`))
            .catch(() => setToast('파일을 읽지 못했습니다.'));
        }}
      />

      {toast && (
        <div className="pointer-events-none fixed inset-x-4 bottom-20 z-[60] flex justify-center">
          <p role="status" data-testid="toast" className="rounded-lg border border-line-strong bg-btn px-4 py-3 text-sm font-semibold text-fg shadow-2xl">
            {toast}
          </p>
        </div>
      )}
    </div>
  );
}
