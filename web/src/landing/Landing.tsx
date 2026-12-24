import { type AnchorHTMLAttributes, useEffect, useRef, useState } from 'react';
import { PRESET_IDS, PRESETS } from '@shared/dsl';
import { answerExperiment, buildExperiments, type Experiment, simulate } from '@shared/simulator';
import { Copy, Layers, Menu as MenuIcon, Radio, X } from 'lucide-react';
import { PATTERNS } from '../../../scripts/patterns';
import { FlowLegend } from '../components/FlowPath';
import { NodeTypeIcon } from '../components/NodeTypeIcon';
import { Button, ButtonLink, type ButtonState } from '../components/ui';
import { hopsFrom, VERDICT_TONE, WAVE_MS } from '../lib/flow';
import { NODE_TONE } from '../lib/lanes';
import { GITHUB_URL, KRR_PULSE_URL, sourceUrl } from '../lib/links';
import { followLink, preloadStudio, studioUrl } from '../lib/nav';
import { PRESET_LABELS } from '../lib/presets';
import { previewExperiment } from '../lib/preview';
import { Blueprint } from './Blueprint';
import './landing.css';

const { spec, workload } = PRESETS['commerce-500k'];
const CLIENT_ID = spec.nodes.find((n) => n.type === 'client')!.id;
const SHOWN: readonly Experiment['id'][] = ['cache-down', 'traffic-10x', 'db-down'];
const QUESTIONS = buildExperiments(spec, workload)
  .filter((e) => SHOWN.includes(e.id))
  .map((e) => previewExperiment(spec, e));

const SECTIONS = [
  { id: 'do', label: '하는 일' },
  { id: 'ex', label: '예시 설계도' },
  { id: 'mcp', label: 'AI 도구 연결' },
] as const;

const WORKS = [
  { title: '그립니다', text: '만들 서비스를 문장으로 쓰면 AI가 구조를 짭니다. 부품을 직접 넣고 이어도 됩니다.' },
  { title: '꺼봅니다', text: '서버를 끄고 사용자를 늘려 봅니다. 응답 속도, 가용성, 비용은 AI가 아니라 계산 엔진이 냅니다.' },
  { title: '고칩니다', text: 'AI가 설계 패턴을 근거로 개선안을 냅니다. 승인해야 적용되고, 결과가 나빠지면 되돌립니다.' },
];

const external = { target: '_blank', rel: 'noopener noreferrer' } as const;

/** 스튜디오로 가는 진짜 링크. 마우스나 초점이 오면 미리 받는다. */
const toStudio = (url: string): AnchorHTMLAttributes<HTMLAnchorElement> => ({
  href: url,
  onPointerEnter: preloadStudio,
  onFocus: preloadStudio,
  onClick: (e) => followLink(e, url),
});

/** 지금 보고 있는 구역. 맨 아래에서는 마지막 구역이다. */
function useCurrentSection(): string | null {
  const [current, setCurrent] = useState<string | null>(null);
  useEffect(() => {
    const read = () => {
      const page = document.documentElement;
      const atEnd = window.scrollY > 0 && window.innerHeight + window.scrollY >= page.scrollHeight - 2;
      const line = Math.max(80, window.innerHeight * 0.15);
      const passed = SECTIONS.filter((s) => window.scrollY > 0 && document.getElementById(s.id)!.getBoundingClientRect().top < line);
      setCurrent((atEnd ? SECTIONS.at(-1) : passed.at(-1))?.id ?? null);
    };
    read();
    window.addEventListener('scroll', read, { passive: true });
    return () => window.removeEventListener('scroll', read);
  }, []);
  return current;
}

function Brand() {
  return (
    <a className="ld-brand" href="/" onClick={(e) => { followLink(e, '/'); window.scrollTo(0, 0); }}>
      <Layers aria-hidden="true" />
      ArchSim Studio
    </a>
  );
}

function TopNav({ studio }: { studio: string }) {
  const [open, setOpen] = useState(false);
  const headerRef = useRef<HTMLElement | null>(null);
  const navRef = useRef<HTMLElement | null>(null);
  const toggleRef = useRef<HTMLButtonElement | null>(null);
  const current = useCurrentSection();

  const close = () => {
    if (!open) return;
    toggleRef.current?.focus({ preventScroll: true });
    setOpen(false);
  };

  useEffect(() => {
    if (!open) return;
    navRef.current?.querySelector('a')?.focus({ preventScroll: true });
    const shut = () => {
      toggleRef.current?.focus({ preventScroll: true });
      setOpen(false);
    };
    const onPointer = (e: PointerEvent) => {
      if (!navRef.current?.contains(e.target as Node) && !toggleRef.current?.contains(e.target as Node)) shut();
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && shut();
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <header ref={headerRef} className="ld-top" onBlur={(e) => open && e.relatedTarget && !headerRef.current?.contains(e.relatedTarget) && setOpen(false)}>
      <Brand />
      <nav ref={navRef} id="landing-menu" aria-label="대문 메뉴" data-open={open}>
        {SECTIONS.map((s) => (
          <a key={s.id} href={`#${s.id}`} aria-current={current === s.id ? 'location' : undefined} onClick={close}>
            {s.label}
          </a>
        ))}
        <a className="ld-krr-text" href={KRR_PULSE_URL} {...external} onClick={close}>
          KRR Pulse
        </a>
        <a href={GITHUB_URL} {...external} onClick={close}>
          GitHub
        </a>
      </nav>
      <ButtonLink variant="primary" className="ld-top-go" {...toStudio(studio)}>
        스튜디오 열기
      </ButtonLink>
      <Button ref={toggleRef} size="icon" icon={open ? X : MenuIcon} className="ld-toggle" aria-label={open ? '메뉴 닫기' : '메뉴 열기'} aria-expanded={open} aria-controls="landing-menu" onClick={() => setOpen((v) => !v)} />
    </header>
  );
}

function McpCommand() {
  const [state, setState] = useState<ButtonState>('idle');
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const command = `claude mcp add --transport http archsim-studio ${window.location.origin}/mcp`;
  const copy = async () => {
    window.clearTimeout(timer.current);
    try {
      await navigator.clipboard.writeText(command);
      setState('done');
    } catch {
      setState('failed');
    }
    timer.current = window.setTimeout(() => setState('idle'), 4000);
  };
  return (
    <>
      <div className="ld-cmd">
        <code>{command}</code>
        <Button icon={Copy} state={state} data-testid="landing-copy-mcp" onClick={copy}>
          {state === 'done' ? '복사됨' : '복사'}
        </Button>
      </div>
      <p aria-live="polite" className={state === 'failed' ? 'ld-copy-failed fg-bad' : 'sr-only'}>
        {state === 'done' ? '명령어를 복사했습니다.' : state === 'failed' ? '복사하지 못했습니다. 명령어를 눌러 선택한 뒤 직접 복사해 주세요.' : ''}
      </p>
    </>
  );
}

export function Landing() {
  const [tried, setTried] = useState<Experiment['id'] | null>(null);
  const [killed, setKilled] = useState<string[]>([]);
  /** 상태가 번지기 시작하는 부품. 다 번지면 비운다. */
  const [origins, setOrigins] = useState<string[]>([]);

  const question = QUESTIONS.find((q) => q.experiment.id === tried);
  const result = question?.result ?? simulate(spec, workload, { killed });
  const answer = question?.answer ?? answerExperiment(spec, result);
  const touched = tried !== null || killed.length > 0;
  const studio = studioUrl(tried ? { try: tried } : {});

  useEffect(() => {
    if (origins.length === 0) return;
    const t = window.setTimeout(() => setOrigins([]), spec.nodes.length * WAVE_MS + 600);
    return () => window.clearTimeout(t);
  }, [origins]);

  // `/#ex`처럼 구역이 적힌 주소로 바로 들어온 때
  useEffect(() => {
    const target = SECTIONS.find((s) => `#${s.id}` === window.location.hash);
    if (target) document.getElementById(target.id)?.scrollIntoView?.({ behavior: 'instant' });
  }, []);

  const ask = (e: Experiment) => {
    const off = tried === e.id;
    setTried(off ? null : e.id);
    setKilled(off ? [] : e.killed);
    setOrigins(e.killed.length ? e.killed : [CLIENT_ID]);
  };
  /** 부품을 직접 누르면 질문에서 벗어나 원래 사용자 수로 계산한다. */
  const toggle = (id: string) => {
    setTried(null);
    setKilled((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]));
    setOrigins([id]);
  };

  return (
    <div data-testid="landing" className="ld">
      <TopNav studio={studio} />
      <main>
        <div className="ld-hero">
          <div className="ld-intro">
            <h1>ArchSim Studio</h1>
            <p className="ld-purpose">서버를 꺼보기 전에, 설계도에서 먼저 꺼보세요.</p>
            <p className="ld-about">말로 시스템 설계도를 그리고, 트래픽을 올리거나 서버를 꺼서 어디가 먼저 무너지는지와 월 비용을 확인하는 시뮬레이터입니다.</p>
            <div className="ld-go">
              <ButtonLink variant="primary" size="lg" data-testid="landing-open-studio" {...toStudio(studio)}>
                스튜디오 열기
              </ButtonLink>
              <ButtonLink size="lg" href="#ex">
                예시로 시작하기
              </ButtonLink>
            </div>
            <div className="ld-lab">
              <h2>만약에</h2>
              {QUESTIONS.map(({ experiment, short, tone }) => (
                <button key={experiment.id} type="button" className="ld-q" data-testid={`landing-try-${experiment.id}`} aria-pressed={tried === experiment.id} onClick={() => ask(experiment)}>
                  <span>{experiment.question}</span>
                  <span className="badge" data-tone={tone}>
                    {short}
                  </span>
                </button>
              ))}
              <div role="status" data-testid="landing-answer" className="ld-answer">
                <strong className={touched ? `fg-${VERDICT_TONE[answer.verdict]}` : undefined}>{touched ? answer.headline : `지금은 ${answer.headline}`}</strong>
                <span>{answer.reason}</span>
              </div>
            </div>
          </div>
          <div className="ld-live">
            <Blueprint spec={spec} result={result} hops={hopsFrom(spec, origins)} onToggle={toggle} />
            <FlowLegend className="ld-legend" />
          </div>
        </div>

        <section id="do" className="ld-section ld-panel" aria-labelledby="ld-do">
          <h2 id="ld-do">하는 일</h2>
          <ul className="ld-works">
            {WORKS.map((w) => (
              <li key={w.title}>
                <h3>{w.title}</h3>
                <p>{w.text}</p>
              </li>
            ))}
          </ul>
        </section>

        <section id="ex" className="ld-section" aria-labelledby="ld-ex">
          <h2 id="ld-ex">예시 설계도</h2>
          <div className="ld-examples">
            {PRESET_IDS.map((id) => (
              <a key={id} data-testid={`landing-preset-${id}`} {...toStudio(studioUrl({ preset: id }))}>
                <span className="ld-parts" aria-hidden="true">
                  {PRESETS[id].spec.nodes.map((n) => (
                    <span key={n.id} className={`type-chip tone-${NODE_TONE[n.type]}`}>
                      <NodeTypeIcon type={n.type} />
                    </span>
                  ))}
                </span>
                <h3>{PRESET_LABELS[id].full}</h3>
                <span className="ld-hint">{PRESET_LABELS[id].hint}</span>
                <span className="ld-open">스튜디오에서 열기</span>
              </a>
            ))}
          </div>
        </section>

        <section id="mcp" className="ld-section ld-panel ld-two" aria-labelledby="ld-mcp">
          <div>
            <h2 id="ld-mcp">AI 도구에서 바로 부르기</h2>
            <p>Claude Code와 Cursor에서 MCP로 연결하면 대화하면서 설계도를 시험할 수 있습니다.</p>
            <McpCommand />
          </div>
          <div>
            <h2>큐는 KRR Pulse에서 더 깊이</h2>
            <p>Kafka, Redis Streams, RabbitMQ를 나란히 놓고 비교하는 실험실입니다. 설계도의 큐 카드에서도 바로 이어집니다.</p>
            <ButtonLink variant="krr" icon={Radio} external href={KRR_PULSE_URL}>
              KRR Pulse 열기
            </ButtonLink>
          </div>
        </section>
      </main>

      <footer className="ld-foot">
        <div className="ld-foot-brand">
          <Brand />
          <p>서버를 꺼보기 전에, 설계도에서 먼저 꺼보는 시뮬레이터입니다.</p>
        </div>
        <nav aria-label="스튜디오">
          <h2>스튜디오</h2>
          <a {...toStudio(studio)}>스튜디오 열기</a>
          <a href="#ex">예시 설계도</a>
          <a {...toStudio(studioUrl({ open: 'patterns' }))}>설계 패턴 {PATTERNS.length}개</a>
          <a {...toStudio(studioUrl({ open: 'how' }))}>작동 원리</a>
        </nav>
        <nav aria-label="연결">
          <h2>연결</h2>
          <a {...toStudio(studioUrl({ open: 'mcp' }))}>MCP 연결</a>
          <a href={KRR_PULSE_URL} {...external}>
            KRR Pulse
          </a>
        </nav>
        <nav aria-label="프로젝트">
          <h2>프로젝트</h2>
          <a href={GITHUB_URL} {...external}>
            GitHub 소스 코드
          </a>
          <a href={sourceUrl('docs/architecture.md')} {...external}>
            아키텍처 문서
          </a>
          <a href={sourceUrl('docs/specs/simulator-math.md')} {...external}>
            계산 방식
          </a>
        </nav>
        <p className="ld-fine">성능과 비용 수치는 설계를 비교하기 위한 근사값이며 벤더 견적이 아닙니다. 공유한 설계도는 링크 안에만 담기고 서버에 저장되지 않습니다.</p>
      </footer>
    </div>
  );
}
