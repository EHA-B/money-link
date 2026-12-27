const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const appRoot = path.resolve(__dirname, '..');
const mainEntry = path.join(appRoot, 'dist-electron', 'main', 'main.js');
const rendererEntry = path.join(appRoot, 'dist-renderer', 'index.html');

if (!fs.existsSync(mainEntry) || !fs.existsSync(rendererEntry)) {
  const missing = [];
  if (!fs.existsSync(mainEntry)) missing.push(mainEntry);
  if (!fs.existsSync(rendererEntry)) missing.push(rendererEntry);
  console.error(
    `[launch-electron] Missing build output:\n  - ${missing.join('\n  - ')}\nPlease run "npm run build" first.`
  );
  process.exit(1);
}

const rawArgs = process.argv.slice(2);
const allowDevUrl = rawArgs.includes('--dev-url');
const forwardedArgs = rawArgs.filter((arg) => arg !== '--dev-url');

const electronPath = require('electron');
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
if (!allowDevUrl) {
  delete env.VITE_DEV_SERVER_URL;
}

const child = spawn(electronPath, ['.', ...forwardedArgs], {
  cwd: appRoot,
  stdio: 'inherit',
  env
});

child.on('error', (err) => {
  console.error('[launch-electron] Failed to start Electron:', err);
  process.exit(1);
});

child.on('exit', (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 0);
});
