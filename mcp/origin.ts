const PRODUCTION_ORIGIN = 'https://archsim-studio.hoy9209.workers.dev';
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

export function isLocalOrigin(origin: string): boolean {
  try {
    const { protocol, hostname } = new URL(origin);
    return (protocol === 'http:' || protocol === 'https:') && LOCAL_HOSTS.has(hostname);
  } catch {
    return false;
  }
}

/** DNS rebinding 방어. 요청 Host는 공격자가 정할 수 있어 비교 기준으로 쓰지 않는다. */
export const isAllowedMcpOrigin = (origin: string) => origin === PRODUCTION_ORIGIN || isLocalOrigin(origin);
