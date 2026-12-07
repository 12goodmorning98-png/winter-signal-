import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
const url = 'http://127.0.0.1:5180/';
const localData = process.env.LOCALAPPDATA;
const candidates = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, localData].filter(Boolean);
const edge = candidates.map(path => join(path, 'Microsoft', 'Edge', 'Application', 'msedge.exe')).find(existsSync);

async function checkServer() {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(800) });
    if (response.ok && (await response.text()).includes('<title>冬夜放映室 · Winter Signal</title>')) return true;
    throw new Error('Port 5180 is occupied by another local service.');
  } catch (error) {
    if (error.name === 'TimeoutError' || error instanceof TypeError) return false;
    throw error;
  }
}

function startDetached(command, args, windowsHide) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd: root, detached: true, stdio: 'ignore', windowsHide });
    child.once('error', reject);
    child.once('spawn', () => {
      child.unref();
      resolve();
    });
  });
}

try {
  if (!edge || !localData) throw new Error('Microsoft Edge could not be found.');
  if (!(await checkServer())) {
    const vite = join(root, 'node_modules', 'vite', 'bin', 'vite.js');
    if (!existsSync(vite) || !existsSync(join(root, 'dist', 'index.html'))) {
      throw new Error('Build Winter Signal before opening it: pnpm install && pnpm build');
    }
    await startDetached(process.execPath, [vite, 'preview', '--configLoader', 'native', '--host', '127.0.0.1', '--port', '5180', '--strictPort'], true);
    const deadline = Date.now() + 12000;
    while (!(await checkServer())) {
      if (Date.now() > deadline) throw new Error('Winter Signal did not start on port 5180.');
      await setTimeout(250);
    }
  }
  await startDetached(edge, [url], false);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
