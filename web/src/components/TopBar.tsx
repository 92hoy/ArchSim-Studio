import { type FormEvent, type Ref, useImperativeHandle, useRef, useState } from 'react';
import type { GenerateResponse } from '@shared/api/contracts';
import { AlertCircle, CheckCircle2, ChevronDown, Layers, Radio, Search, Sparkles, X } from 'lucide-react';
import { apiGenerateArchitecture, describeApiError } from '../lib/api';
import { KRR_PULSE_URL } from '../lib/links';
import { followLink } from '../lib/nav';
import type { ViewportMode } from '../lib/useViewport';
import { Button, ButtonLink, Sheet, Tip } from './ui';

const EXAMPLES = ['하루 100만 명이 쓰는 동영상 스트리밍', '선착순 티켓 예매, 순간 폭주를 큐로 흡수', '10만 DAU 단축 URL 서비스'];

export interface TopBarHandle {
  openPrompt: () => void;
}

interface TopBarProps {
  ref?: Ref<TopBarHandle>;
  viewportMode: ViewportMode;
  title: string;
  designOpen: boolean;
  onOpenDesign: () => void;
  onGeneratedSpec: (res: GenerateResponse) => void;
  onOpenSearch: () => void;
}

const popover = 'pointer-events-auto w-full max-w-lg rounded-[10px] border border-line-strong bg-card px-4 py-3 shadow-2xl';
const closeButton = '-mr-2 grid h-10 w-10 shrink-0 place-items-center rounded-btn text-mute hover:bg-btn-hover hover:text-fg';

export function TopBar({ ref, viewportMode, title, designOpen, onOpenDesign, onGeneratedSpec, onOpenSearch }: TopBarProps) {
  const [prompt, setPrompt] = useState('');
  const [generating, setGenerating] = useState(false);
  const [genMeta, setGenMeta] = useState<Pick<GenerateResponse, 'cache' | 'corrections' | 'sources'> | null>(null);
  const [genError, setGenError] = useState<ReturnType<typeof describeApiError> | null>(null);
  const [promptOpen, setPromptOpen] = useState(false);
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const isDesktop = viewportMode === 'desktop';

  useImperativeHandle(ref, () => ({ openPrompt: () => (isDesktop ? inputRef.current?.focus() : setPromptOpen(true)) }), [isDesktop]);

  const handleGenerate = async (e: FormEvent) => {
    e.preventDefault();
    if (generating) return;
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
    } catch (err) {
      setGenError(describeApiError(err));
    } finally {
      setPromptOpen(false);
      setGenerating(false);
    }
  };

  const form = (
    <form onSubmit={handleGenerate} className="flex min-w-0 max-w-[540px] lg:max-w-[464px] flex-1 items-center gap-2.5">
      <label htmlFor="nl-prompt" className="sr-only">
        만들 서비스 설명
      </label>
      <input ref={inputRef} id="nl-prompt" type="text" value={prompt} onChange={(e) => setPrompt(e.target.value)} maxLength={2000} placeholder="만들 서비스를 말로 적어 보세요" className="field flex-1 font-normal" />
      <Button type="submit" icon={Sparkles} state={generating ? 'busy' : 'idle'} data-testid="generate-submit" className="shrink-0">
        {generating ? '그리는 중' : '그리기'}
      </Button>
    </form>
  );

  const inSheet = !isDesktop && promptOpen;
  const errorNote = genError && (
    <div role="alert" data-testid="generate-error" className={`${popover} flex items-start gap-2.5 border-bad`}>
      <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-bad-fg" aria-hidden="true" />
      <div className="min-w-0 flex-1 text-sm">
        <strong>{genError.title}</strong>
        <p className="mt-0.5 text-xs text-mute">{genError.detail}</p>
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
      <button type="button" aria-label="오류 알림 닫기" onClick={() => setGenError(null)} className={closeButton}>
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );

  return (
    <header data-testid="top-bar" className="relative z-30 border-b border-line bg-rail safe-pt">
      <div className="flex h-[55px] min-w-0 items-center gap-2.5 px-3 lg:pl-4">
        <a href="/" onClick={(e) => followLink(e, '/')} aria-label="ArchSim Studio 대문으로" data-testid="home-link" className="flex min-h-10 shrink-0 items-center gap-2 whitespace-nowrap text-[15px] font-bold tracking-tight text-fg">
          <Layers className="h-4 w-4" aria-hidden="true" />
          ArchSim Studio
        </a>

        <button
          type="button"
          data-testid="preset-menu-trigger"
          data-fly-trigger="design"
          aria-haspopup="dialog"
          aria-expanded={designOpen}
          onClick={(e) => {
            e.currentTarget.focus({ preventScroll: true });
            onOpenDesign();
          }}
          className="btn min-w-0 max-w-[220px]"
        >
          <span className="truncate">{title}</span>
          <ChevronDown aria-hidden="true" />
        </button>

        {isDesktop && form}

        <div className="ml-auto flex shrink-0 items-center gap-2.5">
          {isDesktop ? (
            <>
              <Tip text="기능, 질문, 부품을 이름으로 찾습니다" align="end">
                <Button icon={Search} onClick={onOpenSearch} data-testid="open-search" data-action="search">
                  검색
                  <kbd className="hidden xl:inline">Ctrl K</kbd>
                </Button>
              </Tip>
              <Tip text="Kafka, Redis Streams, RabbitMQ를 나란히 비교하는 실험실입니다. 새 탭으로 엽니다." align="end">
                <ButtonLink variant="krr" external icon={Radio} href={KRR_PULSE_URL} data-testid="krr-pulse-header" data-action="krr">
                  KRR Pulse
                </ButtonLink>
              </Tip>
            </>
          ) : (
            <Button icon={Sparkles} size={viewportMode === 'mobile' ? 'icon' : 'md'} aria-label={viewportMode === 'mobile' ? '말로 설계도 그리기' : undefined} onClick={() => setPromptOpen(true)} data-testid="open-nl-popover">
              {viewportMode === 'tablet' && '말로 그리기'}
            </Button>
          )}
        </div>
      </div>

      <Sheet open={inSheet} title="말로 설계도 그리기" description="서비스와 규모를 적으면 AI가 구조를 그리고, 숫자는 계산 엔진이 채웁니다." onClose={() => setPromptOpen(false)} testId="prompt-sheet">
        <div className="flex">{form}</div>
        {errorNote && <div className="mt-3">{errorNote}</div>}
        <ul className="mt-3 space-y-1.5">
          {EXAMPLES.map((ex) => (
            <li key={ex}>
              <button type="button" onClick={() => setPrompt(ex)} className="pick-row text-sm">
                {ex}
              </button>
            </li>
          ))}
        </ul>
      </Sheet>

      {(genMeta || genError) && !inSheet && (
        <div className="pointer-events-none absolute inset-x-3 top-full z-40 mt-2 flex justify-center">
          {genMeta && !genError && (
            <div role="status" data-testid="generate-meta" className={popover}>
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="h-5 w-5 shrink-0 text-ok-fg" aria-hidden="true" />
                <p className="min-w-0 flex-1 text-sm">
                  <strong>설계도를 그렸습니다.</strong> {genMeta.corrections > 0 ? `규칙에 어긋난 부분을 ${genMeta.corrections}번 스스로 고쳤습니다.` : '구조 검사를 한 번에 통과했습니다.'}
                </p>
                <button type="button" aria-label="생성 결과 알림 닫기" onClick={() => setGenMeta(null)} className={closeButton}>
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              {genMeta.sources.length > 0 && (
                <>
                  <button type="button" data-testid="generate-sources" aria-expanded={sourcesOpen} onClick={() => setSourcesOpen((v) => !v)} className="ml-7 min-h-10 text-xs font-semibold underline underline-offset-4">
                    참고한 설계 패턴 {genMeta.sources.length}개 {sourcesOpen ? '접기' : '보기'}
                  </button>
                  {sourcesOpen && (
                    <ul className="ml-7 max-h-48 space-y-1.5 overflow-y-auto pb-1 text-xs">
                      {genMeta.sources.map((s) => (
                        <li key={s.id}>
                          <strong>{s.title}</strong> <span className="text-mute">유사도 {(s.score * 100).toFixed(0)}%</span>
                          <span className="block text-mute">{s.snippet}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </div>
          )}

          {errorNote}
        </div>
      )}
    </header>
  );
}
