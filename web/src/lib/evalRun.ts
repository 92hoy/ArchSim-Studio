export interface EvalRun {
  ok: boolean;
  finished: boolean;
  createdAt: string;
  url: string;
}

const RUNS_API = 'https://api.github.com/repos/92hoy/ArchSim-Studio/actions/workflows/offline-eval.yml/runs?per_page=1&branch=main';

/** 공개 저장소의 최근 평가 실행. 외부 응답이므로 필요한 값만 확인해서 쓴다. */
export async function fetchLatestEvalRun(signal?: AbortSignal): Promise<EvalRun | null> {
  try {
    const res = await fetch(RUNS_API, { signal });
    if (!res.ok) return null;
    const run = ((await res.json()) as { workflow_runs?: Record<string, unknown>[] }).workflow_runs?.[0];
    if (!run || typeof run.html_url !== 'string' || typeof run.created_at !== 'string') return null;
    if (!run.html_url.startsWith('https://github.com/')) return null;
    return { ok: run.conclusion === 'success', finished: run.status === 'completed', createdAt: run.created_at, url: run.html_url };
  } catch {
    return null;
  }
}
