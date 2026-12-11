import { spawn, execFile } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { join } from 'node:path';
import { characterNames } from './dist/creatures.js';

export const sensitivities = Object.freeze({ wide: .70, balanced: .86, strict: .92 });

export const webSensitivities = Object.freeze({ wide: .50, balanced: .65, strict: .84 });

const detailSensitivities = Object.freeze({ wide: .44, balanced: .56, strict: .72 });
const contextSensitivities = Object.freeze({ wide: .38, balanced: .53, strict: .75 });
export function profileSensitivity(profile) {
  if (profile === 'context' || profile === 'dense') return contextSensitivities;
  return profile === 'detail' ? detailSensitivities : profile === 'web' ? webSensitivities : sensitivities;
}

export function predictor(root, cacheSize = 24) {
  const local = process.platform === 'win32'
    ? join(root,'.venv','Scripts','python.exe')
    : join(root,'.venv','bin','python');
  const bundled = join(root,'runtime','python','python.exe');
  const python = process.env.LDG_PYTHON || (existsSync(bundled)?bundled:existsSync(local)?local:'python');
  const checkpoint = process.env.LDG_MODEL || join(root, 'runs', 'geometry-v6', 'selector.pt');
  let processHandle, nextId = 0;
  const pending = new Map();
  const cache = new Map();

  function dispose(child, message) {
    if (processHandle !== child) return;
    processHandle = null;
    for (const item of pending.values()) {
      clearTimeout(item.timeout);
      item.reject(new Error(message));
    }
    pending.clear();
  }

  function workerArgs() {
    const compact=join(root,'runs','compact');
    const profiles={desktop:checkpoint,web:join(root,'runs','geometry-v7','selector.pt'),
      detail:join(root,'runs','detail-labels','fit','selector.pt'),context:join(root,'runs','context-selector','selector.pt')};
    if(!process.env.LDG_MODEL && Object.entries(profiles).every(([name,source])=>{
      const file=join(compact,name+'.npz');
      return existsSync(file) && (!existsSync(source) || statSync(file).mtimeMs>=statSync(source).mtimeMs);
    }))return ['-B',join(root,'tools','compact_model.py'),compact];
    if (!existsSync(checkpoint)) throw new Error('The screenshot model checkpoint is missing.');
    const args = ['-B', join(root, 'tools', 'visual_model.py'), 'worker', '--model', checkpoint];
    const webModel = join(root,'runs','geometry-v7','selector.pt');
    if (!process.env.LDG_MODEL && existsSync(webModel)) args.push('--web-model',webModel);
    const detailModel = join(root,'runs','detail-labels','fit','selector.pt');
    if (!process.env.LDG_MODEL && existsSync(detailModel)) args.push('--detail-model',detailModel);
    const contextModel = join(root,'runs','context-selector','selector.pt');
    if (!process.env.LDG_MODEL && existsSync(contextModel)) {
      args.push('--context-model',contextModel);
      const config=join(root,'runs','context-selector','dense','selection.json');
      if(existsSync(config))args.push('--dense-config',config);
    }
    return args;
  }

  function start() {
    const child = spawn(python, workerArgs(), {
      cwd: root, windowsHide: true, stdio: ['pipe','pipe','pipe'],
      env:{...process.env,OPENBLAS_NUM_THREADS:'1',MKL_NUM_THREADS:'1'},
    });
    processHandle = child;
    let lastError = '';
    child.stderr.on('data', data => { lastError = (lastError + data.toString()).slice(-1500); });
    child.on('error', () => dispose(child, 'Could not start the local model Python runtime.'));
    child.stdin.on('error', () => dispose(child, 'The local model process stopped.'));
    child.on('exit', () => {
      if (lastError) console.error(lastError.trim());
      dispose(child, 'The local screenshot model stopped.');
    });
    createInterface({ input: child.stdout }).on('line', line => {
      let response;
      try { response = JSON.parse(line); }
      catch { return; }
      const request = pending.get(response.id);
      if (!request) return;
      pending.delete(response.id);
      clearTimeout(request.timeout);
      if (response.error) request.reject(new Error(response.error));
      else request.resolve(response.result);
    });
    return child;
  }

  return async function predict(path, threshold, profile='desktop', appearance=false, frameKey=undefined, refresh=false) {
    // A desktop scratch path is reused. Cache it only under a key derived from its pixels.
    const key = appearance + ':' + profile + ':' + (frameKey ?? path) + '@' + threshold;
    if (frameKey!==null && !refresh && cache.has(key)) {
      const hit=cache.get(key);
      cache.delete(key);cache.set(key,hit);
      return frameKey===undefined ? hit : {...await hit,cached:true,ms:0};
    }
    const child = processHandle ?? start();
    const id = ++nextId;
    const flight = new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        dispose(child, 'The screenshot model timed out.');
        child.kill();
      }, 35000);
      pending.set(id, { resolve, reject, timeout });
      child.stdin.write(JSON.stringify({ id, path, threshold, profile, appearance }) + '\n');
    });
    if (cacheSize && frameKey!==null) cache.set(key, flight);
    if (cache.size > cacheSize) cache.delete(cache.keys().next().value);
    try {
      return await flight;
    } catch (error) {
      if (cache.get(key) === flight) cache.delete(key);
      throw error;
    }
  };
}

export function capturePrimaryDisplay() {
  const script = [
    "$ErrorActionPreference = 'Stop'",
    'Add-Type -AssemblyName System.Drawing',
    'Add-Type -AssemblyName System.Windows.Forms',
    'Add-Type -Namespace Ldg -Name Dpi -MemberDefinition \'[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool SetProcessDPIAware();\'',
    '[void][Ldg.Dpi]::SetProcessDPIAware()',
    '$bounds = [Windows.Forms.Screen]::PrimaryScreen.Bounds',
    '$bitmap = [Drawing.Bitmap]::new($bounds.Width,$bounds.Height)',
    '$graphics = [Drawing.Graphics]::FromImage($bitmap)',
    '$buffer = [IO.MemoryStream]::new()',
    'try {',
    '  $graphics.CopyFromScreen($bounds.X,$bounds.Y,0,0,$bounds.Size)',
    '  $bitmap.Save($buffer,[Drawing.Imaging.ImageFormat]::Png)',
    '  $buffer.WriteTo([Console]::OpenStandardOutput())',
    '} finally { $buffer.Dispose(); $graphics.Dispose(); $bitmap.Dispose() }',
  ].join('\n');
  const encoded = Buffer.from(script,'utf16le').toString('base64');
  return new Promise((resolve,reject) => {
    execFile('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',encoded],
      { windowsHide: true, encoding: 'buffer', maxBuffer: 48 * 1024 * 1024, timeout: 12000 },
      (error,stdout) => {
        if (error || !stdout.length) reject(new Error('Could not capture the primary Windows display.'));
        else resolve(stdout);
      });
  });
}


export function launchDesktop(root, character) {
  const bundled=join(root,'desktop','DeskPip.exe');
  const binary = existsSync(bundled)?bundled:join(root,'native','bin','Release','net10.0-windows','DeskPip.exe');
  if (!existsSync(binary)) throw new Error('Run Open Desktop Pip.cmd once to build the Windows companion.');
  return new Promise((resolve,reject) => {
    const processHandle = spawn(binary,Object.hasOwn(characterNames,character)?['--character='+character]:[],{cwd:root,detached:true,windowsHide:true,stdio:'ignore'});
    processHandle.once('error',() => reject(new Error('Could not start the Windows companion.')));
    processHandle.once('spawn',() => {
      processHandle.unref();
      resolve();
    });
  });
}