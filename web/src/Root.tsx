import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Landing } from './landing/Landing';
import { loadStudio, onNavigate, resolveRoute } from './lib/nav';

const Studio = lazy(() => loadStudio().then((m) => ({ default: m.App })));

const reduced = () => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** `/`는 대문, `/studio`는 스튜디오. 라우터 없이 History API만 쓴다. */
export function Root() {
  const [route, setRoute] = useState(resolveRoute);
  const shown = useRef(route);
  /** 대문에 다녀와도 그리던 설계도가 남게 스튜디오가 여기에 맡긴다. 새로고침하면 사라진다. */
  const memory = useRef<unknown>(null);

  useEffect(() => {
    let last = 0;
    return onNavigate(() => {
      const next = resolveRoute();
      const turn = ++last;
      if (next === shown.current) return;
      const show = () => {
        // 스튜디오를 받는 사이 다른 곳으로 갔으면 버린다.
        if (turn !== last) return;
        shown.current = next;
        flushSync(() => setRoute(next));
        window.scrollTo(0, 0);
      };
      const go = () => ('startViewTransition' in document && !reduced() ? void document.startViewTransition(show) : show());
      if (next === 'studio') void loadStudio().then(go, go);
      else go();
    });
  }, []);

  useEffect(() => {
    document.documentElement.dataset.route = route;
  }, [route]);

  useEffect(() => {
    const sync = () => {
      document.documentElement.dataset.pageHidden = String(document.hidden);
    };
    sync();
    document.addEventListener('visibilitychange', sync);
    return () => document.removeEventListener('visibilitychange', sync);
  }, []);

  if (route === 'home') return <Landing />;
  return (
    <Suspense fallback={<p role="status" className="p-6 text-sm text-mute">스튜디오를 여는 중입니다.</p>}>
      <Studio memory={memory} />
    </Suspense>
  );
}
