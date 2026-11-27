#!/usr/bin/env node
// Dev mode: watch build + static server on port 5173.
// On the staging site run in the console:
//   localStorage.wflDev = 'http://localhost:5173/dist/wfl.js'
// and reload. Clear with: localStorage.removeItem('wflDev')
// Use another port with: npm run dev:serve -- --port 5180
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { startStaticServer } from './static-server.mjs';

const portArg = process.argv.indexOf('--port');
const PORT = portArg > -1 ? Number(process.argv[portArg + 1]) : 5173;

let watcher;
try {
  await startStaticServer(PORT);
} catch (err) {
  console.error(`dev:serve: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}

watcher = spawn(
  process.execPath,
  [fileURLToPath(new URL('./build.mjs', import.meta.url)), '--watch'],
  { stdio: 'inherit' },
);

console.log(`wfl dev server: http://localhost:${PORT}/dist/wfl.js (watching src/)`);

const stop = () => {
  watcher.kill();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
