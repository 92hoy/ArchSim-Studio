import { useCallback, useMemo, useRef, useState } from 'react';
import type { GenerateResponse, HarnessRun, Snapshot } from '@shared/api/contracts';
import { type ArchSpec, parseArchitecture, type PresetId, PRESETS, type Workload } from '@shared/dsl';
import { diagnose, simulate } from '@shared/simulator';
import {
  Cpu,
  Layers,
  Plug,
  Save,
  ShieldCheck,
  Sliders,
  Sparkles,
  Wrench,
} from 'lucide-react';
import { ArchCanvas } from './components/ArchCanvas';
import { ControlPanel } from './components/ControlPanel';
import { EvalTrustPanel } from './components/EvalTrustPanel';
import { HarnessPanel } from './components/HarnessPanel';
import { InspectorPanel } from './components/InspectorPanel';
import { KpiHud } from './components/KpiHud';
import { McpModal } from './components/McpModal';
import { SnapshotModal } from './components/SnapshotModal';
import { computeDagreLayout, type LayoutDirection, type LayoutPosition } from './lib/layout';

type RightTab = 'inspector' | 'harness' | 'eval';
type MobileView = 'canvas' | 'controls' | 'inspector' | 'harness' | 'eval';

const DEFAULT_PRESET: PresetId = 'commerce-500k';

function computeCanvasSignature(spec: ArchSpec, workload: Workload, killed: readonly string[]): string {
  return JSON.stringify({
    spec,
    workload,
    killed: [...killed].sort(),
  });
}

export function App() {
  const initialPreset = PRESETS[DEFAULT_PRESET];

  const [activePresetId, setActivePresetId] = useState<PresetId | null>(DEFAULT_PRESET);
  const [spec, setSpec] = useState<ArchSpec>(() => structuredClone(initialPreset.spec));
  const [workload, setWorkload] = useState<Workload>(() => ({ ...initialPreset.workload }));
  const [killed, setKilled] = useState<string[]>([]);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [layoutDirection, setLayoutDirection] = useState<LayoutDirection>('LR');
  const [positions, setPositions] = useState<Record<string, LayoutPosition>>(() =>
    computeDagreLayout(initialPreset.spec, 'LR'),
  );
  const [layoutVersion, setLayoutVersion] = useState(0);

  const [rightTab, setRightTab] = useState<RightTab>('inspector');
  const [mobileView, setMobileView] = useState<MobileView>('canvas');
  const [snapshotOpen, setSnapshotOpen] = useState(false);
  const [mcpOpen, setMcpOpen] = useState(false);

  // Agent Harness state (approvalToken stays strictly in React memory, never persisted or rendered).
  const [harnessRun, setHarnessRun] = useState<HarnessRun | null>(null);
  const [approvalToken, setApprovalToken] = useState<string | null>(null);
  const [harnessBaselineSig, setHarnessBaselineSig] = useState<string | null>(null);
  const [verifiedSkippedStale, setVerifiedSkippedStale] = useState(false);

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

  const handleUpdateHarnessState = useCallback(
    (nextRun: HarnessRun | null, nextToken: string | null, baselineSig?: string | null) => {
      setHarnessRun(nextRun);
      setApprovalToken(nextToken);
      if (baselineSig !== undefined) {
        setHarnessBaselineSig(baselineSig);
      }
      if (!nextRun || nextRun.state !== 'VERIFIED') {
        setVerifiedSkippedStale(false);
      }
    },
    [],
  );

  // All metrics are computed deterministically in the browser via @shared/simulator.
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
      setRightTab('inspector');
    }
  }, []);

  const handleUpdateNodePosition = useCallback((nodeId: string, pos: LayoutPosition) => {
    setPositions((prev) => ({ ...prev, [nodeId]: pos }));
  }, []);

  const handleAutoLayout = useCallback(() => {
    setPositions(computeDagreLayout(spec, layoutDirection));
    setLayoutVersion((v) => v + 1);
  }, [spec, layoutDirection]);

  const handleDirectionChange = useCallback(
    (nextDir: LayoutDirection) => {
      setLayoutDirection((prevDir) => {
        if (prevDir === nextDir) return prevDir;
        setPositions(computeDagreLayout(spec, nextDir));
        setLayoutVersion((v) => v + 1);
        return nextDir;
      });
    },
    [spec],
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

  const handleVerifiedSpec = useCallback(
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

  const selectedNodeLabel = selectedNodeId
    ? spec.nodes.find((n) => n.id === selectedNodeId)?.label ?? selectedNodeId
    : null;

  return (
    <div className="flex h-dvh w-full max-w-full flex-col overflow-hidden bg-[#090d13] text-slate-100">
      {/* Top Studio Header */}
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-800/90 bg-[#0b1018] px-3 py-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-sky-500/35 bg-sky-500/12 text-sky-300">
            <Layers className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="truncate text-sm font-bold tracking-tight text-slate-100">ArchSim Studio</h1>
              <span className="hidden sm:inline-flex rounded border border-slate-700 bg-slate-800/80 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                DSL v{spec.version}
              </span>
            </div>
            <p className="truncate text-[11px] text-slate-400">{spec.name}</p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            data-testid="open-snapshot-modal"
            onClick={() => setSnapshotOpen(true)}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-700/80 bg-[#111822] px-3 text-xs font-medium text-slate-200 transition-colors hover:border-sky-500/50 hover:bg-slate-800"
          >
            <Save className="h-4 w-4 text-sky-400" aria-hidden="true" />
            <span className="hidden sm:inline">스냅샷</span>
          </button>
          <button
            type="button"
            data-testid="open-mcp-modal"
            onClick={() => setMcpOpen(true)}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/12 px-3 text-xs font-semibold text-emerald-200 transition-colors hover:bg-emerald-500/20"
          >
            <Plug className="h-4 w-4 text-emerald-400" aria-hidden="true" />
            <span className="hidden sm:inline">MCP 연결</span>
          </button>
        </div>
      </header>

      {/* KPI HUD */}
      <KpiHud
        spec={spec}
        simResult={simResult}
        onSelectNode={(id) => {
          handleSelectNode(id);
          setMobileView('inspector');
        }}
      />

      {/* Main Responsive Workspace:
          Desktop / iPad Landscape (lg >= 1024px): 3-column layout
          iPad Portrait & Mobile (< 1024px): tabbed single-pane view with zero horizontal overflow */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left Sidebar: Controls */}
        <aside
          aria-label="시뮬레이션 제어 패널"
          className={`${
            mobileView === 'controls' ? 'flex w-full' : 'hidden'
          } lg:flex lg:w-[248px] xl:w-[296px] shrink-0 flex-col border-r border-slate-800/90 bg-[#0b1018]`}
        >
          <ControlPanel
            spec={spec}
            activePresetId={activePresetId}
            workload={workload}
            peakTps={simResult.peakTps}
            diagnoses={diagnoses}
            onSelectPreset={handleSelectPreset}
            onGeneratedSpec={handleGeneratedSpec}
            onChangeWorkload={setWorkload}
            onSelectNode={(id) => {
              handleSelectNode(id);
              setMobileView('inspector');
            }}
          />
        </aside>

        {/* Center Canvas */}
        <main
          aria-label="아키텍처 캔버스"
          className={`${
            mobileView === 'canvas' ? 'flex' : 'hidden'
          } relative min-w-0 flex-1 flex-col lg:flex`}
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
            onAutoLayout={handleAutoLayout}
            onDirectionChange={handleDirectionChange}
          />

          {/* Mobile/Tablet Quick Open Inspector pill when a node is selected */}
          {selectedNodeLabel && (
            <div className="pointer-events-none absolute inset-x-3 bottom-3 flex justify-center lg:hidden">
              <button
                type="button"
                onClick={() => setMobileView('inspector')}
                className="pointer-events-auto inline-flex min-h-[44px] items-center gap-2 rounded-full border border-sky-400/60 bg-[#0f1927]/95 px-4 text-xs font-semibold text-sky-100 shadow-lg backdrop-blur"
              >
                <Wrench className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
                <span>{selectedNodeLabel} 인스펙터 열기</span>
              </button>
            </div>
          )}
        </main>

        {/* Right Sidebar: Inspector / Harness / AI Trust & Eval */}
        <aside
          aria-label="인스펙터 및 AI 하네스 패널"
          className={`${
            mobileView === 'inspector' || mobileView === 'harness' || mobileView === 'eval'
              ? 'flex w-full'
              : 'hidden'
          } lg:flex lg:w-[304px] xl:w-[376px] shrink-0 flex-col border-l border-slate-800/90 bg-[#0b1018]`}
        >
          {/* Desktop Right Panel Tabs */}
          <div
            role="tablist"
            aria-label="우측 패널 탭"
            className="hidden lg:grid grid-cols-3 border-b border-slate-800/90 bg-[#0d131c] p-1.5 gap-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={rightTab === 'inspector'}
              data-testid="tab-inspector"
              onClick={() => setRightTab('inspector')}
              className={`inline-flex min-h-[40px] items-center justify-center gap-1 whitespace-nowrap rounded-lg px-1.5 text-[11px] font-semibold transition-colors xl:gap-1.5 xl:px-2 xl:text-xs ${
                rightTab === 'inspector'
                  ? 'bg-sky-500/18 text-sky-200 border border-sky-500/40'
                  : 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-200'
              }`}
            >
              <Wrench className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>인스펙터</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={rightTab === 'harness'}
              data-testid="tab-harness"
              onClick={() => setRightTab('harness')}
              className={`inline-flex min-h-[40px] items-center justify-center gap-1 whitespace-nowrap rounded-lg px-1.5 text-[11px] font-semibold transition-colors xl:gap-1.5 xl:px-2 xl:text-xs ${
                rightTab === 'harness'
                  ? 'bg-emerald-500/18 text-emerald-200 border border-emerald-500/40'
                  : 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-200'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>AI 하네스</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={rightTab === 'eval'}
              data-testid="tab-eval"
              onClick={() => setRightTab('eval')}
              className={`inline-flex min-h-[40px] items-center justify-center gap-1 whitespace-nowrap rounded-lg px-1.5 text-[11px] font-semibold transition-colors xl:gap-1.5 xl:px-2 xl:text-xs ${
                rightTab === 'eval'
                  ? 'bg-amber-500/18 text-amber-200 border border-amber-500/40'
                  : 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-200'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>AI 신뢰·Eval</span>
            </button>
          </div>

          <div className="min-h-0 flex-1 overflow-hidden">
            {rightTab === 'inspector' && (
              <InspectorPanel
                spec={spec}
                simResult={simResult}
                selectedNodeId={selectedNodeId}
                onSelectNode={(id) => handleSelectNode(id)}
                onToggleKill={handleToggleKill}
                onSpecChange={(nextSpec) => {
                  setActivePresetId(null);
                  applySpecWithLayout(nextSpec, true);
                }}
              />
            )}

            {rightTab === 'harness' && (
              <HarnessPanel
                spec={spec}
                workload={workload}
                killed={killed}
                run={harnessRun}
                approvalToken={approvalToken}
                canvasSignature={canvasSignature}
                harnessBaselineSig={harnessBaselineSig}
                isStale={isHarnessStale}
                verifiedSkippedStale={verifiedSkippedStale}
                getLatestCanvasSignature={() => latestCanvasSigRef.current}
                onUpdateHarnessState={handleUpdateHarnessState}
                onApplyVerifiedSpec={handleVerifiedSpec}
              />
            )}

            {rightTab === 'eval' && <EvalTrustPanel />}
          </div>
        </aside>
      </div>

      {/* Mobile / iPad Portrait Bottom Navigation (< 1024px) */}
      <nav
        aria-label="모바일 패널 전환"
        className="grid shrink-0 grid-cols-5 border-t border-slate-800/90 bg-[#0b1018] lg:hidden"
      >
        {(
          [
            { id: 'canvas', label: '캔버스', icon: Cpu },
            { id: 'controls', label: '제어', icon: Sliders },
            { id: 'inspector', label: '인스펙터', icon: Wrench },
            { id: 'harness', label: '하네스', icon: Sparkles },
            { id: 'eval', label: '신뢰·Eval', icon: ShieldCheck },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = mobileView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setMobileView(item.id);
                if (item.id === 'inspector' || item.id === 'harness' || item.id === 'eval') {
                  setRightTab(item.id);
                }
              }}
              aria-current={active ? 'page' : undefined}
              className={`flex min-h-[52px] flex-col items-center justify-center gap-0.5 px-1 text-[10px] font-medium transition-colors ${
                active ? 'bg-sky-500/12 text-sky-300' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Modals */}
      <SnapshotModal
        open={snapshotOpen}
        spec={spec}
        workload={workload}
        onClose={() => setSnapshotOpen(false)}
        onLoaded={handleLoadedSnapshot}
      />
      <McpModal open={mcpOpen} onClose={() => setMcpOpen(false)} />
    </div>
  );
}
