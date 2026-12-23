import { forwardRef, useImperativeHandle, useRef, useState } from 'react';
import type { GenerateResponse } from '@shared/api/contracts';
import type { PresetId } from '@shared/dsl';
import { AlertCircle, CheckCircle2, ExternalLink, Layers, Loader2, Menu as MenuIcon, Search, Share2, Sparkles, X } from 'lucide-react';
import type { AppAction } from '../lib/actions';
import { apiGenerateArchitecture, describeApiError } from '../lib/api';
import { KRR_PULSE_URL } from '../lib/links';
import type { ViewportMode } from '../lib/useViewport';
import { ActionRow, Menu, type MenuSection, Sheet, Tip } from './ui';

export const PRESET_LABELS: Record<PresetId, { full: string; hint: string }> = {
  'commerce-500k': { full: '커머스 50만 DAU', hint: '조회는 캐시로, 주문은 Kafka로' },
  'realtime-chat': { full: '실시간 채팅', hint: 'Redis Streams로 메시지 전달' },
  'url-shortener': { full: 'URL 단축기', hint: '읽기가 대부분인 단순한 구조' },
};

const EXAMPLES = ['하루 100만 명이 쓰는 동영상 스트리밍', '선착순 티켓 예매, 순간 폭주를 큐로 흡수', '10만 DAU 단축 URL 서비스'];

export interface TopBarHandle {
  openPrompt: () => void;
}

interface TopBarProps {
  viewportMode: ViewportMode;
  title: string;
  actions: AppAction[];
  onGeneratedSpec: (res: GenerateResponse) => void;
  onOpenSearch: () => void;
  onShare: () => void;
}

const iconButton = 'inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-slate-100 hover:bg-raised';

export const TopBar = forwardRef<TopBarHandle, TopBarProps>(function TopBar({ viewportMode, title, actions, onGeneratedSpec, onOpenSearch, onShare }, ref) {
  const [prompt, setPrompt] = useState('');
  const [generating, setGenerating] = useState(false);
  const [genMeta, setGenMeta] = useState<Pick<GenerateResponse, 'cache' | 'corrections' | 'sources'> | null>(null);
  const [genError, setGenError] = useState<ReturnType<typeof describeApiError> | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [promptOpen, setPromptOpen] = useState(false);
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const isDesktop = viewportMode === 'desktop';
  const isMobile = viewportMode === 'mobile';

  useImperativeHandle(ref, () => ({
    openPrompt: () => (isDesktop ? inputRef.current?.focus() : setPromptOpen(true)),
  }), [isDesktop]);

  const pick = (group: AppAction['group']) => actions.filter((a) => a.group === group);
  const designSections: MenuSection[] = [
    { title: '예시 설계도', actions: pick('preset') },
    { title: '편집', actions: pick('design') },
    { title: '저장과 공유', actions: pick('file') },
  ];
  const aiSections: MenuSection[] = [{ actions: pick('ai') }];
  const linkSections: MenuSection[] = [{ actions: pick('link') }];

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = prompt.trim();
    if (trimmed.length < 5) {
      setGenError({ title: '설명을 조금 더 적어 주세요', detail: '어떤 서비스인지 5자 이상 적어 주세요.', issues: [] });
      return;
    }
    setGenerating(true);
    setGenError(null);
    setGenMeta(null);
    setSourcesOpen(false);
    try {
      const res = await apiGenerateArchitecture(trimmed);
      setGenMeta({ cache: res.cache, corrections: res.corrections, sources: res.sources });
      onGeneratedSpec(res);
      setPromptOpen(false);
    } catch (err) {
      setGenError(describeApiError(err));
      setPromptOpen(false);
    } finally {
      setGenerating(false);
    }
  };

  const input = (
    <input
      ref={inputRef}
      id="nl-prompt"
      type="text"
      value={prompt}
      onChange={(e) => setPrompt(e.target.value)}
      maxLength={2000}
      placeholder={isDesktop ? '만들 서비스를 말로 적어 보세요' : '예: 하루 100만 명이 쓰는 동영상 스트리밍'}
      className="h-11 w-full min-w-0 rounded-lg border border-slate-600 bg-page px-3 text-sm text-slate-50 placeholder:text-slate-500 lg:h-10"
    />
  );
  const submit = (
    <button type="submit" disabled={generating} data-testid="generate-submit" className="inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-chalk px-4 text-sm font-bold text-ink hover:bg-chalk-soft disabled:opacity-60 lg:h-10">
      {generating ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Sparkles className="h-4 w-4" aria-hidden="true" />}
      <span className="whitespace-nowrap">{generating ? '그리는 중' : '그리기'}</span>
    </button>
  );

  return (
    <header data-testid="top-bar" className="relative z-30 shrink-0 border-b border-slate-800 bg-chrome safe-pt">
      <div className="flex h-14 w-full min-w-0 items-center gap-1.5 px-2.5 lg:gap-2 lg:px-4">
        <div className="flex shrink-0 items-center gap-2 pr-0.5">
          <Layers className="h-6 w-6 text-chalk" aria-hidden="true" />
          <span className={`whitespace-nowrap text-base font-bold text-slate-50 ${isMobile ? 'sr-only' : isDesktop ? 'hidden xl:inline' : ''}`}>ArchSim Studio</span>
        </div>

        <Menu label={title} sections={designSections} testId="design-menu-trigger" triggerClassName={isMobile ? 'max-w-[42vw]' : 'max-w-[210px]'} />

        {isDesktop && (
          <form onSubmit={handleGenerate} className="flex min-w-0 max-w-xl flex-1 items-center gap-1.5">
            <label htmlFor="nl-prompt" className="sr-only">
              만들 서비스 설명
            </label>
            {input}
            {submit}
          </form>
        )}

        <div className="ml-auto flex shrink-0 items-center gap-0.5 lg:gap-1">
          {isDesktop && (
            <>
              <Menu label="AI" sections={aiSections} testId="ai-menu-trigger" />
              <Menu label="연결" sections={linkSections} testId="link-menu-trigger" />
            </>
          )}
          {!isDesktop && (
            <button type="button" data-testid="open-nl-popover" aria-label="말로 설계도 그리기" onClick={() => setPromptOpen(true)} className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg bg-chalk px-3 text-sm font-bold text-ink">
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              {!isMobile && '말로 그리기'}
            </button>
          )}
          {!isMobile && (
            <Tip text="자매 프로젝트. Kafka, Redis Streams, RabbitMQ를 실시간으로 비교하고 장애를 내볼 수 있습니다." align="end">
              <a href={KRR_PULSE_URL} target="_blank" rel="noopener noreferrer" data-testid="krr-pulse-header" className="inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-lg border border-orange-300/70 px-3 text-sm font-semibold text-orange-200 hover:bg-orange-300/15">
                KRR Pulse
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            </Tip>
          )}
          <Tip text="지금 화면을 링크로 복사" align="end">
            <button type="button" onClick={onShare} aria-label="설계도 링크 복사" data-testid="share-button" className={iconButton}>
              <Share2 className="h-5 w-5" aria-hidden="true" />
            </button>
          </Tip>
          {isDesktop && (
            <Tip text="모든 기능과 부품 검색 (Ctrl 또는 ⌘ + K)" align="end">
              <button type="button" onClick={onOpenSearch} aria-label="빠른 검색" data-testid="open-search" className={iconButton}>
                <Search className="h-5 w-5" aria-hidden="true" />
              </button>
            </Tip>
          )}
          {!isDesktop && (
            <button type="button" data-testid="mobile-menu-trigger" aria-haspopup="dialog" aria-expanded={menuOpen} aria-label="전체 메뉴" onClick={() => setMenuOpen(true)} className={iconButton}>
              <MenuIcon className="h-5 w-5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      <Sheet open={!isDesktop && menuOpen} title="메뉴" onClose={() => setMenuOpen(false)} testId="app-menu-sheet">
        {(
          [
            ['연결', 'link'],
            ['AI', 'ai'],
            ['편집', 'design'],
            ['저장과 공유', 'file'],
          ] as const
        ).map(([heading, group]) => (
          <section key={group} className="border-t border-slate-800 py-2 first:border-t-0 first:pt-0">
            <h3 className="px-3 py-1 text-xs text-slate-400">{heading}</h3>
            <div className="grid sm:grid-cols-2">
              {pick(group).map((a) => (
                <ActionRow key={a.id} action={a} onDone={() => setMenuOpen(false)} />
              ))}
            </div>
          </section>
        ))}
      </Sheet>

      <Sheet open={!isDesktop && promptOpen} title="말로 설계도 그리기" description="서비스와 규모를 적으면 AI가 구조를 그리고, 숫자는 계산 엔진이 채웁니다." onClose={() => setPromptOpen(false)} testId="prompt-sheet">
        <form onSubmit={handleGenerate} className="flex gap-2">
          <label htmlFor="nl-prompt" className="sr-only">
            만들 서비스 설명
          </label>
          {input}
          {submit}
        </form>
        <ul className="mt-3 space-y-1.5">
          {EXAMPLES.map((ex) => (
            <li key={ex}>
              <button type="button" onClick={() => setPrompt(ex)} className="min-h-[44px] w-full rounded-lg border border-slate-700 px-3 text-left text-sm text-slate-200 hover:bg-raised">
                {ex}
              </button>
            </li>
          ))}
        </ul>
      </Sheet>

      {(genMeta || genError) && (
        <div className="pointer-events-none absolute inset-x-3 top-full z-40 mt-2 flex justify-center">
          {genMeta && !genError && (
            <div role="status" data-testid="generate-meta" className="pointer-events-auto w-full max-w-lg rounded-xl bg-paper px-4 py-3 text-ink shadow-2xl">
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-700" aria-hidden="true" />
                <p className="min-w-0 flex-1 text-sm">
                  <strong>설계도를 그렸습니다.</strong>{' '}
                  {genMeta.corrections > 0 ? `규칙에 어긋난 부분을 ${genMeta.corrections}번 스스로 고쳤습니다.` : '구조 검사를 한 번에 통과했습니다.'}
                </p>
                <button type="button" aria-label="생성 결과 알림 닫기" onClick={() => setGenMeta(null)} className="flex h-9 w-9 items-center justify-center rounded-lg hover:bg-ink/10">
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              {genMeta.sources.length > 0 && (
                <>
                  <button type="button" aria-expanded={sourcesOpen} onClick={() => setSourcesOpen((v) => !v)} className="ml-7 min-h-[36px] text-xs font-bold underline underline-offset-2">
                    참고한 설계 패턴 {genMeta.sources.length}개 {sourcesOpen ? '접기' : '보기'}
                  </button>
                  {sourcesOpen && (
                    <ul className="ml-7 max-h-48 space-y-1.5 overflow-y-auto pb-1 text-xs">
                      {genMeta.sources.map((s) => (
                        <li key={s.id}>
                          <strong>{s.title}</strong> <span className="tabular-nums">유사도 {(s.score * 100).toFixed(0)}%</span>
                          <span className="block opacity-80">{s.snippet}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </div>
          )}

          {genError && (
            <div role="alert" data-testid="generate-error" className="pointer-events-auto flex w-full max-w-lg items-start gap-2.5 rounded-xl bg-paper px-4 py-3 text-ink shadow-2xl">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-700" aria-hidden="true" />
              <div className="min-w-0 flex-1 text-sm">
                <strong>{genError.title}</strong>
                <p className="mt-0.5 text-xs">{genError.detail}</p>
                {genError.issues.length > 0 && (
                  <ul className="mt-1 list-disc space-y-0.5 pl-4 text-2xs">
                    {genError.issues.map((iss, idx) => (
                      <li key={`${iss.code}-${idx}`}>
                        [{iss.code}] {iss.message}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <button type="button" aria-label="오류 알림 닫기" onClick={() => setGenError(null)} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg hover:bg-ink/10">
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      )}
    </header>
  );
});
