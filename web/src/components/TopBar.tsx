import { useEffect, useRef, useState } from 'react';
import type { GenerateResponse } from '@shared/api/contracts';
import { PRESET_IDS, type PresetId } from '@shared/dsl';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  Layers,
  Loader2,
  Menu,
  Plug,
  Save,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { apiGenerateArchitecture, describeApiError } from '../lib/api';
import type { ViewportMode } from '../lib/useViewport';

interface TopBarProps {
  viewportMode: ViewportMode;
  activePresetId: PresetId | null;
  specName: string;
  onSelectPreset: (id: PresetId) => void;
  onGeneratedSpec: (res: GenerateResponse) => void;
  onOpenEval: () => void;
  onOpenMcp: () => void;
  onOpenSnapshot: () => void;
}

export const PRESET_LABELS: Record<PresetId, { full: string; short: string }> = {
  'commerce-500k': { full: '커머스 50만 DAU', short: '커머스 50만' },
  'realtime-chat': { full: '실시간 채팅', short: '실시간 채팅' },
  'url-shortener': { full: 'URL 단축기', short: 'URL 단축기' },
};

export function TopBar({
  viewportMode,
  activePresetId,
  specName,
  onSelectPreset,
  onGeneratedSpec,
  onOpenEval,
  onOpenMcp,
  onOpenSnapshot,
}: TopBarProps) {
  const [prompt, setPrompt] = useState('');
  const [generating, setGenerating] = useState(false);
  const [genMeta, setGenMeta] = useState<Pick<GenerateResponse, 'cache' | 'corrections' | 'sources'> | null>(null);
  const [genError, setGenError] = useState<ReturnType<typeof describeApiError> | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [presetMenuOpen, setPresetMenuOpen] = useState(false);
  const [promptPopoverOpen, setPromptPopoverOpen] = useState(false);

  const headerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const closePopovers = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileMenuOpen(false);
        setPresetMenuOpen(false);
        setPromptPopoverOpen(false);
      }
    };
    window.addEventListener('keydown', closePopovers);
    return () => window.removeEventListener('keydown', closePopovers);
  }, []);

  useEffect(() => {
    const onOutsideClick = (e: MouseEvent) => {
      if (headerRef.current && !headerRef.current.contains(e.target as Node)) {
        setMobileMenuOpen(false);
        setPresetMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutsideClick);
    return () => document.removeEventListener('mousedown', onOutsideClick);
  }, []);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = prompt.trim();
    if (trimmed.length < 5) {
      setGenError({
        title: '설명을 조금 더 적어 주세요',
        detail: '원하는 서비스 구조를 5자 이상 입력해 주세요.',
        issues: [],
      });
      return;
    }
    setGenerating(true);
    setGenError(null);
    setGenMeta(null);
    try {
      const res = await apiGenerateArchitecture(trimmed);
      setGenMeta({ cache: res.cache, corrections: res.corrections, sources: res.sources });
      onGeneratedSpec(res);
      setPromptPopoverOpen(false);
    } catch (err) {
      setGenError(describeApiError(err));
    } finally {
      setGenerating(false);
    }
  };

  const handleSelectPresetClick = (id: PresetId) => {
    setGenMeta(null);
    setGenError(null);
    setPresetMenuOpen(false);
    onSelectPreset(id);
  };

  const activePresetText = activePresetId ? PRESET_LABELS[activePresetId].short : specName;
  const isDesktop = viewportMode === 'desktop';
  const isTablet = viewportMode === 'tablet';
  const isMobile = viewportMode === 'mobile';

  return (
    <header
      ref={headerRef}
      data-testid="top-bar"
      className="relative z-30 shrink-0 border-b border-slate-800/90 bg-[#0c121b] safe-pt"
    >
      <div className={`flex w-full min-w-0 items-center gap-2 px-2.5 lg:px-3.5 ${isMobile ? 'h-[48px]' : 'h-[54px]'}`}>
        {/* Logo */}
        <div className="flex shrink-0 items-center gap-2">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-sky-500/35 bg-sky-500/12 text-sky-300">
            <Layers className="h-4 w-4" aria-hidden="true" />
          </div>
          <span className="text-sm font-bold tracking-tight text-slate-100 whitespace-nowrap">
            {isMobile ? 'ArchSim' : 'ArchSim Studio'}
          </span>
        </div>

        {/* Desktop Natural Language Inline Input */}
        {isDesktop && (
          <form onSubmit={handleGenerate} className="flex min-w-0 flex-1 max-w-md items-center gap-1.5">
            <label htmlFor="nl-prompt" className="sr-only">
              아키텍처 설명 프롬프트
            </label>
            <div className="relative flex min-w-0 flex-1 items-center">
              <Sparkles className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
              <input
                id="nl-prompt"
                type="text"
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                maxLength={2000}
                placeholder="자연어로 아키텍처 생성 (예: 100만 DAU 스트리밍)"
                className="h-9 w-full min-w-0 rounded-lg border border-slate-700/80 bg-[#080c12] pl-8 pr-2.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-500/70 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={generating}
              data-testid="generate-submit"
              className="inline-flex h-9 shrink-0 items-center justify-center gap-1 rounded-lg bg-sky-500 px-3 text-xs font-semibold text-slate-950 transition-colors hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {generating ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <span>생성</span>}
            </button>
          </form>
        )}

        {/* Preset Chips (Desktop & Tablet inline, Mobile dropdown) */}
        {!isMobile ? (
          <div
            role="group"
            aria-label="아키텍처 프리셋"
            className="flex min-w-0 shrink-0 items-center gap-1"
          >
            {PRESET_IDS.map((id) => {
              const active = activePresetId === id;
              return (
                <button
                  key={id}
                  type="button"
                  data-testid={`preset-${id}`}
                  aria-pressed={active}
                  onClick={() => handleSelectPresetClick(id)}
                  className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-lg border px-2.5 text-xs font-medium transition-colors ${
                    isTablet ? 'min-h-[40px]' : 'h-9'
                  } ${
                    active
                      ? 'border-sky-400/70 bg-sky-500/16 text-sky-100'
                      : 'border-slate-800 bg-[#111824] text-slate-300 hover:border-slate-700 hover:text-slate-100'
                  }`}
                >
                  {isTablet ? PRESET_LABELS[id].short : PRESET_LABELS[id].full}
                </button>
              );
            })}
          </div>
        ) : (
          <div className="relative min-w-0 flex-1">
            <button
              type="button"
              data-testid="mobile-preset-trigger"
              aria-expanded={presetMenuOpen}
              aria-haspopup="menu"
              onClick={() => {
                setPresetMenuOpen((v) => !v);
                setMobileMenuOpen(false);
                setPromptPopoverOpen(false);
              }}
              className="inline-flex min-h-[40px] w-full max-w-[168px] items-center justify-between gap-1 rounded-lg border border-slate-700/80 bg-[#111824] px-2.5 text-xs font-semibold text-slate-100"
            >
              <span className="truncate">{activePresetText}</span>
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
            </button>
            {presetMenuOpen && (
              <div
                role="menu"
                className="absolute left-0 top-full mt-1.5 w-52 rounded-xl border border-slate-700 bg-[#0e1520] p-1.5 shadow-2xl"
              >
                {PRESET_IDS.map((id) => {
                  const active = activePresetId === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      role="menuitem"
                      data-testid={`preset-${id}`}
                      aria-pressed={active}
                      onClick={() => handleSelectPresetClick(id)}
                      className={`flex min-h-[44px] w-full items-center justify-between rounded-lg px-3 text-left text-xs font-medium transition-colors ${
                        active ? 'bg-sky-500/18 text-sky-200' : 'text-slate-200 hover:bg-slate-800'
                      }`}
                    >
                      <span>{PRESET_LABELS[id].full}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Right Actions */}
        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          {/* Tablet & Mobile NL Generate Trigger */}
          {!isDesktop && (
            <button
              type="button"
              data-testid="open-nl-popover"
              aria-expanded={promptPopoverOpen}
              aria-label="자연어 아키텍처 생성 입력 열기"
              onClick={() => {
                setPromptPopoverOpen((v) => !v);
                setMobileMenuOpen(false);
                setPresetMenuOpen(false);
              }}
              className={`inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1 rounded-lg border px-2 text-xs font-medium transition-colors ${
                promptPopoverOpen
                  ? 'border-sky-400/70 bg-sky-500/18 text-sky-200'
                  : 'border-slate-700/80 bg-[#111824] text-slate-200 hover:border-sky-500/50'
              }`}
            >
              <Sparkles className="h-4 w-4 text-sky-400" aria-hidden="true" />
              {isTablet && <span>AI 생성</span>}
            </button>
          )}

          {/* Desktop & Tablet Modal Buttons */}
          {!isMobile ? (
            <>
              <button
                type="button"
                data-testid="open-snapshot-modal"
                onClick={onOpenSnapshot}
                title="스냅샷 저장·불러오기"
                aria-label="스냅샷 저장 및 불러오기"
                className={`inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-700/80 bg-[#111824] px-2.5 text-xs font-medium text-slate-200 transition-colors hover:border-sky-500/50 hover:bg-slate-800 ${
                  isTablet ? 'min-h-[40px] min-w-[40px]' : 'h-9'
                }`}
              >
                <Save className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
                <span className="hidden xl:inline">스냅샷</span>
              </button>

              <button
                type="button"
                data-testid="open-eval-modal"
                onClick={onOpenEval}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-700/80 bg-[#111824] px-2.5 text-xs font-medium text-slate-200 transition-colors hover:border-amber-500/50 hover:bg-slate-800 ${
                  isTablet ? 'min-h-[40px]' : 'h-9'
                }`}
              >
                <ShieldCheck className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
                <span>AI Eval</span>
              </button>

              <button
                type="button"
                data-testid="open-mcp-modal"
                onClick={onOpenMcp}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-emerald-500/40 bg-emerald-500/12 px-2.5 text-xs font-semibold text-emerald-200 transition-colors hover:bg-emerald-500/20 ${
                  isTablet ? 'min-h-[40px]' : 'h-9'
                }`}
              >
                <Plug className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                <span>MCP 연동</span>
              </button>
            </>
          ) : (
            <div className="relative">
              <button
                type="button"
                data-testid="mobile-menu-trigger"
                aria-expanded={mobileMenuOpen}
                aria-haspopup="menu"
                aria-label="도구 메뉴 열기"
                onClick={() => {
                  setMobileMenuOpen((v) => !v);
                  setPresetMenuOpen(false);
                  setPromptPopoverOpen(false);
                }}
                className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg border border-slate-700/80 bg-[#111824] text-slate-200"
              >
                <Menu className="h-4 w-4" aria-hidden="true" />
              </button>

              {mobileMenuOpen && (
                <div
                  role="menu"
                  className="absolute right-0 top-full mt-1.5 w-48 rounded-xl border border-slate-700 bg-[#0e1520] p-1.5 shadow-2xl"
                >
                  <button
                    type="button"
                    role="menuitem"
                    data-testid="open-eval-modal"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      onOpenEval();
                    }}
                    className="flex min-h-[44px] w-full items-center gap-2 rounded-lg px-3 text-xs font-medium text-slate-200 hover:bg-slate-800"
                  >
                    <ShieldCheck className="h-4 w-4 text-amber-400" aria-hidden="true" />
                    <span>AI Eval</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    data-testid="open-mcp-modal"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      onOpenMcp();
                    }}
                    className="flex min-h-[44px] w-full items-center gap-2 rounded-lg px-3 text-xs font-medium text-emerald-200 hover:bg-slate-800"
                  >
                    <Plug className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                    <span>MCP 연동</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    data-testid="open-snapshot-modal"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      onOpenSnapshot();
                    }}
                    className="flex min-h-[44px] w-full items-center gap-2 rounded-lg px-3 text-xs font-medium text-slate-200 hover:bg-slate-800"
                  >
                    <Save className="h-4 w-4 text-sky-400" aria-hidden="true" />
                    <span>스냅샷 저장·불러오기</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Tablet / Mobile Collapsible NL Generate Popover */}
      {!isDesktop && promptPopoverOpen && (
        <div className="border-t border-slate-800 bg-[#0d141f] px-3 py-2.5">
          <form onSubmit={handleGenerate} className="flex items-center gap-2">
            <label htmlFor="nl-prompt" className="sr-only">
              아키텍처 설명 프롬프트
            </label>
            <input
              id="nl-prompt"
              type="text"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              maxLength={2000}
              placeholder="예: 100만 DAU 동영상 스트리밍 아키텍처"
              className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-slate-700 bg-[#080c12] px-3 text-xs text-slate-100 placeholder:text-slate-500"
            />
            <button
              type="submit"
              disabled={generating}
              data-testid="generate-submit"
              className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl bg-sky-500 px-3.5 text-xs font-bold text-slate-950 hover:bg-sky-400 disabled:opacity-60"
            >
              {generating ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Sparkles className="h-4 w-4" aria-hidden="true" />}
              <span>생성</span>
            </button>
          </form>
        </div>
      )}

      {/* Floating Feedback Toast for NL Generate (does not steal canvas layout space) */}
      {(genMeta || genError) && (
        <div className="pointer-events-none absolute inset-x-3 top-full z-40 mt-2 flex justify-center">
          {genMeta && !genError && (
            <div
              data-testid="generate-meta"
              className="pointer-events-auto flex max-w-lg items-center gap-2.5 rounded-xl border border-emerald-500/40 bg-[#0d1c19]/95 px-3 py-2 text-xs text-emerald-100 shadow-xl backdrop-blur"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <span className="font-semibold">아키텍처 생성 및 검증 완료</span>
                <span className="ml-2 font-mono text-[10px] text-emerald-300">
                  캐시 {genMeta.cache} · 교정 {genMeta.corrections}회
                </span>
              </div>
              <button
                type="button"
                aria-label="생성 결과 알림 닫기"
                onClick={() => setGenMeta(null)}
                className="flex h-7 w-7 items-center justify-center rounded-lg text-emerald-300 hover:bg-emerald-500/20"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          {genError && (
            <div
              role="alert"
              data-testid="generate-error"
              className="pointer-events-auto flex max-w-lg items-start gap-2.5 rounded-xl border border-rose-500/45 bg-[#1d0f14]/95 px-3 py-2.5 text-xs text-rose-100 shadow-xl backdrop-blur"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <div className="font-semibold">{genError.title}</div>
                <p className="mt-0.5 text-[11px] text-rose-200/90">{genError.detail}</p>
                {genError.issues.length > 0 && (
                  <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[10px] text-rose-300">
                    {genError.issues.map((iss, idx) => (
                      <li key={`${iss.code}-${idx}`}>
                        [{iss.code}] {iss.message}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <button
                type="button"
                aria-label="오류 알림 닫기"
                onClick={() => setGenError(null)}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-rose-300 hover:bg-rose-500/20"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      )}
    </header>
  );
}
