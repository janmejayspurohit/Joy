// Runs Joy from source with its own data folder, so it can sit beside an installed Joy.
import { spawn } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import electron from 'electron';
import { createServer } from 'vite';
import { APP_DIR, buildApp } from './build.mjs';

const [server] = await Promise.all([
  createServer({ configFile: fileURLToPath(new URL('../web/vite.config.ts', import.meta.url)) }).then((vite) => vite.listen()),
  buildApp({ web: false }),
]);
const joy = spawn(electron, [APP_DIR], {
  stdio: 'inherit', env: { ...process.env, JOY_HOME: join(homedir(), '.joy-dev'), JOY_UI_URL: 'http://127.0.0.1:4778/' },
});
joy.once('close', () => server.close());
