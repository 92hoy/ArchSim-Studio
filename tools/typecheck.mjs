// 세 tsconfig를 병렬로 검사한다.
import { spawn } from 'node:child_process';

const configs = ['tsconfig.json', 'tsconfig.worker.json', 'tsconfig.web.json'];
const codes = await Promise.all(
  configs.map(
    (c) =>
      new Promise((resolve) => {
        spawn(process.execPath, ['node_modules/typescript/bin/tsc', '-p', c], { stdio: 'inherit' }).on('close', (code) => resolve(code ?? 1));
      }),
  ),
);
process.exit(codes.some((c) => c !== 0) ? 1 : 0);
