import { useCallback, useMemo, useRef, useState } from 'react';
import type { GenerateResponse, HarnessRun, Snapshot } from '@shared/api/contracts';
import { type ArchSpec, parseArchitecture, type PresetId, PRESETS, type Workload } from '@shared/dsl';
import { diagnose, simulate } from '@shared/simulator';
import { ArchCanvas } from './components/ArchCanvas';
import { BottomControlBar } from './components/BottomControlBar';
import { EvalModal } from './components/EvalModal';
import { GUIDE_BANNER_STORAGE_KEY, GuideBanner } from './components/GuideBanner';
import { HarnessPanel } from './components/HarnessPanel';
import { InspectorPanel } from './components/InspectorPanel';
import { McpModal } from './components/McpModal';
import { SnapshotModal } from './components/SnapshotModal';
import { TopBar } from './components/TopBar';
import { type DrawerTab, WorkspaceDrawer } from './components/WorkspaceDrawer';
import { ApiClientError, apiApproveHarness, apiStartHarness, describeApiError } from './lib/api';
import type { PendingHarnessAction } from './lib/harnessStepper';
import { computeDagreLayout, type LayoutDirection, type LayoutPosition } from './lib/layout';
import { safeStorageGet, safeStorageSet } from './lib/storage';
import { useViewportMode } from './lib/useViewport';

const DEFAULT_PRESET: PresetId = 'commerce-500k';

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

export function App() {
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
  const [evalOpen, setEvalOpen] = useState(false);
  const [mcpOpen, setMcpOpen] = useState(false);
  const [snapshotOpen, setSnapshotOpen] = useState(false);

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
      setKilled([]);
      applySpecWithLayout(checked.spec, false);
    },
    [applySpecWithLayout],
  );

  const handleToggleKill = useCallback((nodeId: string) => {
    setKilled((prev) => (prev.includes(nodeId) ? prev.filter((id) => id !== nodeId) : [...prev, nodeId]));
  }, []);

  const handleResetKilled = useCallback(() => {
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
      setWorkload({ ...snapshot.workload });
      setKilled([]);
      applySpecWithLayout(snapshot.spec, false);
    },
    [applySpecWithLayout],
  );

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

  return (
    <div className="flex h-[100dvh] w-full max-w-full flex-col overflow-hidden bg-[#080c12] text-slate-100">
      {/* 1. Top Single-Row Slim Bar */}
      <TopBar
        viewportMode={viewportMode}
        activePresetId={activePresetId}
        specName={spec.name}
        onSelectPreset={handleSelectPreset}
        onGeneratedSpec={handleGeneratedSpec}
        onOpenEval={() => setEvalOpen(true)}
        onOpenMcp={() => setMcpOpen(true)}
        onOpenSnapshot={() => setSnapshotOpen(true)}
      />

      {/* 2. First-Entry Single-Line Guide Banner */}
      <GuideBanner visible={guideVisible} onDismiss={handleDismissGuide} />

      {/* 3. Main Workspace: Rigid Flex with min-h-0 / min-w-0 & Zero Intrusion */}
      <div className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden">
        <main
          aria-label="아키텍처 캔버스"
          className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
        >
          <ArchCanvas
            spec={spec}
            simResult={simResult}
            positions={positions}
            layoutDirection={layoutDirection}
            selectedNodeId={selectedNodeId}
            killedCount={killed.length}
            layoutVersion={layoutVersion}
            onSelectNode={handleSelectNode}
            onToggleKill={handleToggleKill}
            onResetKilled={handleResetKilled}
            onUpdateNodePosition={handleUpdateNodePosition}
            onDirectionChange={handleDirectionChange}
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
              onSpecChange={(nextSpec) => {
                setActivePresetId(null);
                applySpecWithLayout(nextSpec, true);
              }}
              onChangeWorkload={setWorkload}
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
        onChangeWorkload={setWorkload}
        onSelectNode={(id) => handleSelectNode(id)}
        onStartAiImprove={handleStartHarness}
      />

      {/* Modals */}
      <EvalModal open={evalOpen} onClose={() => setEvalOpen(false)} />
      <McpModal open={mcpOpen} onClose={() => setMcpOpen(false)} />
      <SnapshotModal
        open={snapshotOpen}
        spec={spec}
        workload={workload}
        onClose={() => setSnapshotOpen(false)}
        onLoaded={handleLoadedSnapshot}
      />
    </div>
  );
}
