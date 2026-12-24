import { followLink, preloadStudio, STUDIO_PATH } from '../lib/nav';

export function Landing() {
  return (
    <main data-testid="landing" className="p-10">
      <h1 className="text-4xl font-bold">ArchSim Studio</h1>
      <a className="btn btn-primary mt-6" href={STUDIO_PATH} onPointerEnter={preloadStudio} onFocus={preloadStudio} onClick={(e) => followLink(e, STUDIO_PATH)}>
        스튜디오 열기
      </a>
    </main>
  );
}
