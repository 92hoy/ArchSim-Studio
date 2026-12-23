import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// UI 테스트는 파일 상단에 `// @vitest-environment jsdom`을 선언한다.
export default defineConfig({
  resolve: { alias: { '@shared': fileURLToPath(new URL('./shared', import.meta.url)) } },
  test: { include: ['{shared,worker,mcp,harness,scripts,web}/**/*.test.{ts,tsx}'] },
});
