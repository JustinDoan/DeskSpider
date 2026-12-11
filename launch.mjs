import { spawn } from 'node:child_process';
import { openSync, closeSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const port = process.env.LDG_PORT || 4372;
const url = 'http://127.0.0.1:' + port;
const health = '/health';

async function running() {
  let response;
  try {
    response = await fetch(url + health, { signal: AbortSignal.timeout(450) });
  } catch {
    return false;
  }
  if (response.ok && (await response.json().catch(() => null))?.app === 'desktop-geometry') return true;
  throw new Error('Port ' + port + ' is already used by another app.');
}

if (await running()) {
  console.log(url);
} else {
  const log = openSync(join(root, 'labeler.log'), 'a');
  const processHandle = spawn(process.execPath, [join(root, 'server.mjs')], {
    cwd: root, detached: true, windowsHide: true, stdio: ['ignore', log, log],
  });
  closeSync(log);
  processHandle.unref();
  let ready = false;
  for (let attempt = 0; attempt < 35; attempt++) {
    await delay(120);
    if (await running()) { ready = true; break; }
  }
  if (!ready) throw new Error('The labeler did not start. See labeler.log in the project folder.');
  console.log(url);
}
