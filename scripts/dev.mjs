// Lance le serveur de tables (Worker local, port 8787) et le site (Vite, port 5173) ensemble.
import { spawn } from 'node:child_process';

const procs = [
  spawn('npm', ['run', 'dev', '-w', 'server'], { stdio: 'inherit', env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } }),
  spawn('npm', ['run', 'dev', '-w', 'app'], { stdio: 'inherit' }),
];
const stop = () => procs.forEach((p) => p.kill('SIGTERM'));
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
procs.forEach((p) => p.on('exit', (code) => { if (code) { stop(); process.exit(code); } }));
