import { type RefObject, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { GenerateResponse, HarnessRun, Snapshot } from '@shared/api/contracts';
import { type ArchSpec, parseArchitecture, type PresetId, PRESETS, type Workload } from '@shared/dsl';
import { buildExperiments, diagnose, type Experiment, simulate } from '@shared/simulator';
import { ArrowLeftRight, BookOpen, Crosshair, Download, FileUp, FlaskConical, FolderOpen, GitFork, HelpCircle, Link2, Plug, Plus, Radio, Search, ShieldCheck, Shapes, Sparkles, Undo2, Wand2 } from 'lucide-react';
import { AddNodeSheet } from './components/AddNodeSheet';
import { ArchCanvas, type ArchCanvasHandle } from './components/ArchCanvas';
import { BottomControlBar } from './components/BottomControlBar';
import { CanvasToolbar } from './components/CanvasToolbar';
import { CommandSheet } from './components/CommandSheet';
import { EvalModal } from './components/EvalModal';
import { ExperimentBar } from './components/ExperimentBar';
import { GUIDE_BANNER_STORAGE_KEY, GuideBanner } from './components/GuideBanner';
import { HarnessPanel } from './components/HarnessPanel';
import { HowItWorksSheet } from './components/HowItWorksSheet';
import { InspectorPanel } from './components/InspectorPanel';
import { McpModal } from './components/McpModal';
import { type MetricId, MetricSheet } from './components/MetricSheet';
import { PatternSheet } from './components/PatternSheet';
import { SnapshotModal } from './components/SnapshotModal';
import { TopBar, type TopBarHandle } from './components/TopBar';
import { type DrawerTab, WorkspaceDrawer } from './components/WorkspaceDrawer';
import type { AppAction } from './lib/actions';
import { ApiClientError, apiApproveHarness, apiStartHarness, describeApiError } from './lib/api';
import { editSpec, makeEdge } from './lib/edit';
import type { PendingHarnessAction } from './lib/harnessStepper';
import { computeDagreLayout, type LayoutDirection, type LayoutPosition } from './lib/layout';
import { GITHUB_URL, KRR_PULSE_URL } from './lib/links';
import { PRESET_LABELS } from './lib/presets';
import { buildShareUrl, parseState, type ParseSharedResult, readShareHash, serializeState } from './lib/share';
import { safeStorageGet, safeStorageSet } from './lib/storage';
import { useViewportMode } from './lib/useViewport';

const DEFAULT_PRESET: PresetId = 'commerce-500k';
const HISTORY_LIMIT = 50;
/** 슬라이더처럼 이어지는 변경은 되돌리기 한 번으로 묶는다 */
const COALESCE_MS = 600;

interface ActiveExperiment {
  exp: Experiment;
  baseline: { workload: Workload; killed: string[] };
}

/** 되돌리기가 복원하는 화면 상태 */
interface DocState {
  spec: ArchSpec;
  workload: Workload;
  killed: string[];
  positions: Record<string, LayoutPosition>;
  direction: LayoutDirection;
  presetId: PresetId | null;
  experiment: ActiveExperiment | null;
}

type OpenSheet = 'eval' | 'mcp' | 'snapshot' | 'add' | 'how' | 'patterns' | 'command' | null;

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

export function App({ memory: _memory }: { memory?: StudioMemory } = {}) {
  const initialPreset = PRESETS[DEFAULT_PRESET];
  const viewportMode = useViewportMode();

  const [activePresetId, setActivePresetId] = useState<PresetId | null>(DEFAULT_PRESET);
  const [spec, setSpec] = useState<ArchSpec>(() => structuredClone(initialPreset.spec));
  const [workload, setWorkload] = useState<Workload>(() => ({ ...initialPreset.workload }));
  const [killed, setKilled] = useState<string[]>([]);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [layoutDirection, setLayoutDirection] = useState<LayoutDirection>('LR');
  const [manualDirection, setManualDirection] = useState(false);
  const [positions, setPositions] = useState<Record<string, LayoutPosition>>(() =>
    computeDagreLayout(initialPreset.spec, 'LR'),
  );
  const [layoutVersion, setLayoutVersion] = useState(0);

  // First-entry guide banner (persisted safely in localStorage)
  const [guideVisible, setGuideVisible] = useState<boolean>(
    () => safeStorageGet(GUIDE_BANNER_STORAGE_KEY) !== '1',
  );

  // Drawer / Sheet (closed by default so canvas occupies >=70% on desktop)
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>('inspector');

  // Modals
  const [sheet, setSheet] = useState<OpenSheet>(null);
  const [metric, setMetric] = useState<MetricId | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const closeSheet = useCallback(() => setSheet(null), []);
  const topBarRef = useRef<TopBarHandle | null>(null);
  const canvasRef = useRef<ArchCanvasHandle | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const [experiment, setExperiment] = useState<ActiveExperiment | null>(null);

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
  const beforeResult = useMemo(
    () => (experiment ? simulate(spec, experiment.baseline.workload, { killed: experiment.baseline.killed.filter((id) => spec.nodes.some((n) => n.id === id)) }) : null),
    [experiment, spec],
  );

  // 되돌리기: 설계도, 트래픽, 장애가 바뀔 때마다 직전 상태를 쌓는다
  const historyRef = useRef<DocState[]>([]);
  const [historySize, setHistorySize] = useState(0);
  const doc: DocState = { spec, workload, killed, positions, direction: layoutDirection, presetId: activePresetId, experiment };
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

  const handleUndo = useCallback(() => {
    const prev = historyRef.current.pop();
    if (!prev) return;
    restoringRef.current = true;
    lastChangeRef.current = 0;
    setHistorySize(historyRef.current.length);
    setSpec(prev.spec);
    setWorkload(prev.workload);
    setKilled(prev.killed);
    setPositions(prev.positions);
    setLayoutDirection(prev.direction);
    setActivePresetId(prev.presetId);
    setExperiment(prev.experiment);
    setSelectedNodeId((id) => (id && prev.spec.nodes.some((n) => n.id === id) ? id : null));
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 4500);
    return () => window.clearTimeout(t);
  }, [toast]);

  const applySpecWithLayout = useCallback(
    (nextSpec: ArchSpec, preservePositions = false, dirOverride?: LayoutDirection) => {
      const dir = dirOverride ?? layoutDirection;
      setSpec(nextSpec);
      setKilled((prev) => prev.filter((id) => nextSpec.nodes.some((n) => n.id === id)));
      setSelectedNodeId((prev) => (prev && nextSpec.nodes.some((n) => n.id === prev) ? prev : null));
      if (preservePositions) {
        const fresh = computeDagreLayout(nextSpec, dir);
        setPositions((prev) => {
          const merged: Record<string, LayoutPosition> = {};
          for (const n of nextSpec.nodes) {
            merged[n.id] = prev[n.id] ?? fresh[n.id] ?? { x: 0, y: 0 };
          }
          return merged;
        });
      } else {
        setPositions(computeDagreLayout(nextSpec, dir));
        setLayoutVersion((v) => v + 1);
      }
    },
    [layoutDirection],
  );

  const handleDismissGuide = useCallback(() => {
    setGuideVisible(false);
    safeStorageSet(GUIDE_BANNER_STORAGE_KEY, '1');
  }, []);

  const handleSelectPreset = useCallback(
    (id: PresetId) => {
      const preset = PRESETS[id];
      setActivePresetId(id);
      setExperiment(null);
      setWorkload({ ...preset.workload });
      setKilled([]);
      applySpecWithLayout(structuredClone(preset.spec), false);
    },
    [applySpecWithLayout],
  );

  const handleGeneratedSpec = useCallback(
    (res: GenerateResponse) => {
      const checked = parseArchitecture(res.spec);
      if (!checked.ok) return;
      setActivePresetId(null);
      setExperiment(null);
      setKilled([]);
      applySpecWithLayout(checked.spec, false);
    },
    [applySpecWithLayout],
  );

  const handleToggleKill = useCallback((nodeId: string) => {
    setExperiment(null);
    setKilled((prev) => (prev.includes(nodeId) ? prev.filter((id) => id !== nodeId) : [...prev, nodeId]));
  }, []);

  const handleResetKilled = useCallback(() => {
    setExperiment(null);
    setKilled([]);
  }, []);

  const handleSelectNode = useCallback((nodeId: string | null) => {
    setSelectedNodeId(nodeId);
    if (nodeId) {
      setDrawerTab('inspector');
      setDrawerOpen(true);
    }
  }, []);

  const handleUpdateNodePosition = useCallback((nodeId: string, pos: LayoutPosition) => {
    setPositions((prev) => ({ ...prev, [nodeId]: pos }));
  }, []);

  const handleDirectionChange = useCallback(
    (nextDir: LayoutDirection, manual = false) => {
      if (manual) {
        setManualDirection(true);
      } else if (manualDirection) {
        return;
      }
      setLayoutDirection((prevDir) => {
        if (prevDir === nextDir) return prevDir;
        setPositions(computeDagreLayout(spec, nextDir));
        setLayoutVersion((v) => v + 1);
        return nextDir;
      });
    },
    [spec, manualDirection],
  );

  const handleLoadedSnapshot = useCallback(
    (snapshot: Snapshot) => {
      setActivePresetId(null);
      setExperiment(null);
      setWorkload({ ...snapshot.workload });
      setKilled([]);
      applySpecWithLayout(snapshot.spec, false);
    },
    [applySpecWithLayout],
  );

  const handleWorkload = useCallback((next: Workload) => {
    setExperiment(null);
    setWorkload(next);
  }, []);

  const runExperiment = useCallback(
    (exp: Experiment) => {
      setExperiment((prev) => ({ exp, baseline: prev?.baseline ?? { workload, killed } }));
      setWorkload(exp.workload);
      setKilled(exp.killed);
    },
    [workload, killed],
  );

  const restoreExperiment = useCallback(() => {
    if (!experiment) return;
    setWorkload(experiment.baseline.workload);
    setKilled(experiment.baseline.killed.filter((id) => spec.nodes.some((n) => n.id === id)));
    setExperiment(null);
  }, [experiment, spec]);

  const handleEdit = useCallback(
    (next: ArchSpec) => {
      setActivePresetId(null);
      applySpecWithLayout(next, true);
    },
    [applySpecWithLayout],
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
      setActivePresetId(null);
      setExperiment(null);
      setWorkload(res.state.workload);
      applySpecWithLayout(res.state.spec, false);
      setKilled(res.state.killed);
      setToast(okMessage);
    },
    [applySpecWithLayout],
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
    const url = buildShareUrl({ spec, workload, killed }, window.location.href);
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
        setSheet((v) => (v === 'command' ? null : 'command'));
      } else if (key === 'z' && !(e.target as HTMLElement | null)?.closest?.('input:not([type="range"]), textarea, [aria-modal="true"]')) {
        e.preventDefault();
        handleUndo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleUndo]);

  const applyVerifiedIfNotStale = useCallback(
    (nextSpec: ArchSpec, expectedBaselineSig: string): boolean => {
      if (latestCanvasSigRef.current !== expectedBaselineSig) {
        setVerifiedSkippedStale(true);
        return false;
      }
      setVerifiedSkippedStale(false);
      setActivePresetId(null);
      applySpecWithLayout(nextSpec, false);
      return true;
    },
    [applySpecWithLayout],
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
  const actions: AppAction[] = [
    ...(Object.keys(PRESET_LABELS) as PresetId[]).map((id): AppAction => ({
      id: `preset-${id}`,
      group: 'preset',
      label: PRESET_LABELS[id].full,
      hint: PRESET_LABELS[id].hint,
      icon: Shapes,
      testId: `preset-${id}`,
      active: activePresetId === id,
      run: () => handleSelectPreset(id),
    })),
    { id: 'add-node', group: 'design', label: '부품 추가', hint: '서버, 캐시, 큐, DB 넣기', icon: Plus, testId: 'open-add-node', run: () => setSheet('add') },
    { id: 'relayout', group: 'design', label: '자동 정렬', hint: '겹친 부품을 다시 펼치기', icon: Wand2, run: () => applySpecWithLayout(spec, false) },
    { id: 'direction', group: 'design', label: layoutDirection === 'LR' ? '세로로 놓기' : '가로로 놓기', icon: ArrowLeftRight, run: () => handleDirectionChange(layoutDirection === 'LR' ? 'TB' : 'LR', true) },
    { id: 'undo', group: 'design', label: '되돌리기', icon: Undo2, disabled: historySize === 0, run: handleUndo },
    { id: 'share', group: 'file', label: '링크로 공유', hint: '설계도와 트래픽이 링크에 담깁니다', icon: Link2, run: () => void handleShare() },
    { id: 'snapshot', group: 'file', label: '저장과 불러오기', icon: FolderOpen, testId: 'open-snapshot-modal', run: () => setSheet('snapshot') },
    { id: 'export', group: 'file', label: 'JSON으로 내보내기', icon: Download, run: handleExport },
    { id: 'import', group: 'file', label: 'JSON 가져오기', icon: FileUp, run: () => fileRef.current?.click() },
    { id: 'prompt', group: 'ai', label: '말로 설계도 그리기', hint: '문장을 구조로 바꿉니다', icon: Sparkles, run: () => window.setTimeout(() => topBarRef.current?.openPrompt()) },
    { id: 'improve', group: 'ai', label: '약한 곳 자동으로 고치기', hint: '승인해야 적용됩니다', icon: Wand2, disabled: aiBusy, run: () => void handleStartHarness() },
    { id: 'patterns', group: 'ai', label: '설계 패턴 보기', hint: 'AI가 근거로 쓰는 자료', icon: BookOpen, testId: 'open-patterns', run: () => setSheet('patterns') },
    { id: 'eval', group: 'ai', label: 'AI 평가 결과', hint: '상황 28개로 채점', icon: ShieldCheck, testId: 'open-eval-modal', run: () => setSheet('eval') },
    { id: 'krr', group: 'link', label: 'KRR Pulse', hint: 'Kafka, Redis, RabbitMQ 비교 실험실', icon: Radio, href: KRR_PULSE_URL, testId: 'krr-pulse-menu' },
    { id: 'mcp', group: 'link', label: '내 AI 도구에 연결 (MCP)', hint: 'Claude Code, Cursor에서 호출', icon: Plug, testId: 'open-mcp-modal', run: () => setSheet('mcp') },
    { id: 'how', group: 'link', label: '작동 원리', hint: 'AI와 계산 엔진의 역할', icon: HelpCircle, testId: 'open-how', run: () => setSheet('how') },
    { id: 'github', group: 'link', label: 'GitHub 소스 코드', icon: GitFork, href: GITHUB_URL },
    ...(viewportMode === 'desktop' ? [] : [{ id: 'search', group: 'link' as const, label: '빠른 검색', hint: '기능과 부품 찾기', icon: Search, testId: 'open-search', run: () => setSheet('command') }]),
  ];
  const commandActions: AppAction[] = [
    ...experiments.map((e): AppAction => ({ id: `exp-${e.id}`, group: 'design', label: e.question, hint: '실험', icon: FlaskConical, run: () => runExperiment(e) })),
    ...actions.filter((a) => a.id !== 'search'),
    ...spec.nodes.map((n): AppAction => ({ id: `node-${n.id}`, group: 'design', label: n.label, hint: '이 부품 열기', icon: Crosshair, run: () => handleSelectNode(n.id) })),
  ];

  return (
    <div className="flex h-[100dvh] w-full max-w-full flex-col overflow-hidden bg-page text-slate-100">
      <TopBar
        ref={topBarRef}
        viewportMode={viewportMode}
        title={activePresetId ? PRESET_LABELS[activePresetId].full : spec.name}
        actions={actions}
        onGeneratedSpec={handleGeneratedSpec}
        onOpenSearch={() => setSheet('command')}
        onShare={() => void handleShare()}
      />

      <ExperimentBar
        spec={spec}
        experiments={experiments}
        active={experiment?.exp ?? null}
        before={beforeResult}
        result={simResult}
        aiBusy={aiBusy}
        onRun={runExperiment}
        onRestore={restoreExperiment}
        onFocusNode={handleSelectNode}
        onImprove={() => void handleStartHarness()}
      />

      <GuideBanner visible={guideVisible && !experiment} onDismiss={handleDismissGuide} onOpenHow={() => setSheet('how')} />

      {/* 3. Main Workspace: Rigid Flex with min-h-0 / min-w-0 & Zero Intrusion */}
      <div className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden">
        <main
          aria-label="아키텍처 캔버스"
          className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
        >
          <div className="min-h-0 flex-1">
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
          />
          </div>
          <CanvasToolbar
            direction={layoutDirection}
            killedCount={killed.length}
            canUndo={historySize > 0}
            onAddNode={() => setSheet('add')}
            onResetKilled={handleResetKilled}
            onUndo={handleUndo}
            onRelayout={() => applySpecWithLayout(spec, false)}
            onToggleDirection={() => handleDirectionChange(layoutDirection === 'LR' ? 'TB' : 'LR', true)}
            onZoomIn={() => canvasRef.current?.zoomIn()}
            onZoomOut={() => canvasRef.current?.zoomOut()}
            onFit={() => canvasRef.current?.fit()}
          />
        </main>

        {/* Responsive Drawer (Desktop Docked / Tablet Slide-Over / Mobile Bottom Sheet) */}
        <WorkspaceDrawer
          open={drawerOpen}
          viewportMode={viewportMode}
          activeTab={drawerTab}
          onChangeTab={setDrawerTab}
          onClose={() => setDrawerOpen(false)}
        >
          {drawerTab === 'inspector' ? (
            <InspectorPanel
              spec={spec}
              workload={workload}
              simResult={simResult}
              selectedNodeId={selectedNodeId}
              onSelectNode={(id) => handleSelectNode(id)}
              onToggleKill={handleToggleKill}
              onSpecChange={handleEdit}
              onChangeWorkload={handleWorkload}
            />
          ) : (
            <HarnessPanel
              run={harnessRun}
              hasApprovalToken={Boolean(approvalToken)}
              isStale={isHarnessStale}
              verifiedSkippedStale={verifiedSkippedStale}
              pendingAction={pendingHarnessAction}
              error={harnessError}
              onStart={handleStartHarness}
              onOpenPatterns={() => setSheet('patterns')}
              onDecision={handleHarnessDecision}
            />
          )}
        </WorkspaceDrawer>
      </div>

      {/* 4. Bottom Unified Control Bar */}
      <BottomControlBar
        viewportMode={viewportMode}
        spec={spec}
        workload={workload}
        simResult={simResult}
        diagnoses={diagnoses}
        harnessBusy={pendingHarnessAction !== null}
        onChangeWorkload={handleWorkload}
        onSelectNode={(id) => handleSelectNode(id)}
        onOpenMetric={setMetric}
        onStartAiImprove={handleStartHarness}
      />

      <EvalModal open={sheet === 'eval'} onClose={closeSheet} />
      <McpModal open={sheet === 'mcp'} spec={spec} workload={workload} killed={killed} onClose={closeSheet} />
      <SnapshotModal open={sheet === 'snapshot'} spec={spec} workload={workload} onClose={closeSheet} onLoaded={handleLoadedSnapshot} />
      <AddNodeSheet
        open={sheet === 'add'}
        spec={spec}
        onClose={closeSheet}
        onAdded={(next, nodeId) => {
          setActivePresetId(null);
          applySpecWithLayout(next, false);
          setSelectedNodeId(nodeId);
          setSheet(null);
        }}
      />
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
        <div className="pointer-events-none fixed inset-x-3 bottom-40 z-[60] flex justify-center">
          <p role="status" data-testid="toast" className="rounded-xl bg-paper px-4 py-3 text-sm text-ink shadow-2xl">
            {toast}
          </p>
        </div>
      )}
    </div>
  );
}
