#!/usr/bin/env node
/**
 * Watch frontend source files and regenerate UI screenshots after changes settle.
 * Debounced so a batch of edits produces one capture run, not many.
 */
import { spawn } from 'node:child_process';
import { watch } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const frontendRoot = path.resolve(scriptDir, '..');
const captureScript = path.join(scriptDir, 'capture-ui-screenshots.mjs');
const watchTargets = [path.join(frontendRoot, 'src'), path.join(frontendRoot, 'index.html')];
const DEBOUNCE_MS = 1800;

let timer = null;
let running = false;
let pending = false;

function runCapture() {
  if (running) {
    pending = true;
    return;
  }
  running = true;
  pending = false;
  console.log('\nUI change detected. Regenerating screenshots...');
  const child = spawn(process.execPath, [captureScript], {
    cwd: frontendRoot,
    stdio: 'inherit',
    env: process.env,
  });
  child.on('exit', (code) => {
    running = false;
    if (code === 0) {
      console.log('Screenshots updated. Watching for the next UI change...');
    } else {
      console.error(`Screenshot capture exited with code ${code}.`);
    }
    if (pending) {
      pending = false;
      runCapture();
    }
  });
  child.on('error', (error) => {
    running = false;
    console.error(`Could not start screenshot capture: ${error.message}`);
  });
}

function scheduleCapture() {
  clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    runCapture();
  }, DEBOUNCE_MS);
}

const watchers = [];
for (const target of watchTargets) {
  try {
    const watcher = watch(target, { recursive: true }, (_event, filename) => {
      if (filename && /\.(png|jpg|jpeg|gif|ico)$/i.test(String(filename))) return;
      scheduleCapture();
    });
    watcher.on('error', (error) => console.error(`Watcher error: ${error.message}`));
    watchers.push(watcher);
  } catch (error) {
    console.error(`Cannot watch ${target}: ${error.message}`);
  }
}

if (!watchers.length) {
  console.error('No watch targets are available.');
  process.exitCode = 1;
} else {
  console.log('Watching frontend UI files for changes.');
  console.log('Press Ctrl+C to stop. Run "npm run ui:screenshots" for a one-time capture.');
  runCapture();
  process.on('SIGINT', () => {
    clearTimeout(timer);
    watchers.forEach((watcher) => watcher.close());
    console.log('\nStopped watching.');
    process.exit(0);
  });
}
