import {steppedExample} from './tools/stepped_example.mjs';
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { readFile, writeFile, mkdir, readdir, rename, rm } from 'node:fs/promises';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { predictor, capturePrimaryDisplay, launchDesktop, profileSensitivity } from './runtime.mjs';

import {creatures} from './dist/creatures.js';
import {validOutline} from "./dist/geometry.js";
import {readWeights,standardWeights} from './dist/spider-brain.js';

const root = dirname(fileURLToPath(import.meta.url));
const data = resolve(process.env.LDG_DATA_DIR || join(root, 'dataset'));
const port = Number(process.env.LDG_PORT || 4372);
let origin = 'http://127.0.0.1:' + port;
const infer = predictor(root);
const paths = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/play': ['play.html', 'text/html; charset=utf-8'],
  '/mica-32.png': ['mica-32.png','image/png'],
  '/mica-64.png': ['mica-64.png','image/png'],
  '/mica-rig.png': ['mica-rig.png','image/png'],
  '/mica.png': ['mica.png', 'image/png'],
  '/cat.png': ['cat.png', 'image/png'],
  ...Object.fromEntries([...Object.keys(creatures),'mica-rig','creatures','spider-brain','spider-coin-route','spider-recovery','spider-recovery-weights','silk-web','silk-network','silk-policy','silk-weights','junction-weights','web-design','gap-web','silk-docking','quiet-web','quiet-policy','quiet-weights','forage-weights','persistent-hunt','persistent-weights','weave-policy','weave-weights','weave-frame','frame-weights','corner-weights','desktop-layout','design-weights','fly-route','hunt-weights','hunt-motor','fly','pixels','controls','exploration','plan-channel'].map(name=>
    ['/'+name+'.js',[name+'.js','text/javascript; charset=utf-8']])),
  '/cat.js': ['cat.js', 'text/javascript; charset=utf-8'],
  '/pip.png': ['pip.png', 'image/png'],
  '/pip-pose.js': ['pip-pose.js', 'text/javascript; charset=utf-8'],
  '/play.css': ['play.css', 'text/css; charset=utf-8'],
  '/play.js': ['play.js', 'text/javascript; charset=utf-8'],
  '/coin-policy.js': ['coin-policy.js', 'text/javascript; charset=utf-8'],
  '/coin-policy-weights.js': ['coin-policy-weights.js', 'text/javascript; charset=utf-8'],
  '/coin-ppo-weights.js': ['coin-ppo-weights.js', 'text/javascript; charset=utf-8'],
  '/coin-detour-weights.js': ['coin-detour-weights.js', 'text/javascript; charset=utf-8'],
  '/coin-wall-weights.js': ['coin-wall-weights.js', 'text/javascript; charset=utf-8'],
  '/coin-runway-weights.js': ['coin-runway-weights.js', 'text/javascript; charset=utf-8'],
  '/detours.js': ['detours.js', 'text/javascript; charset=utf-8'],
  '/precision.js': ['precision.js', 'text/javascript; charset=utf-8'],
  '/navigation.js': ['navigation.js', 'text/javascript; charset=utf-8'],
  '/coin-planner.js': ['coin-planner.js', 'text/javascript; charset=utf-8'],
  '/coin-navigation-weights.js': ['coin-navigation-weights.js', 'text/javascript; charset=utf-8'],
  '/coins.js': ['coins.js', 'text/javascript; charset=utf-8'],
  '/runner.js': ['runner.js', 'text/javascript; charset=utf-8'],
  '/route-worker.js': ['route-worker.js', 'text/javascript; charset=utf-8'],
  '/window-seat.js': ['window-seat.js', 'text/javascript; charset=utf-8'],
  '/playground.js': ['playground.js', 'text/javascript; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/geometry.js': ['geometry.js', 'text/javascript; charset=utf-8'],
};
const sides = ['top', 'right', 'bottom', 'left'];
const ids = /^[a-f0-9-]{36}$/;
const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const writes = new Map();
await mkdir(data, { recursive: true });

function problem(status, message) {
  return Object.assign(new Error(message), { status });
}

function send(response, value, status = 200, type = 'application/json') {
  response.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  response.end(type === 'application/json' ? JSON.stringify(value) : value);
}

async function body(request, limit) {
  if (Number(request.headers['content-length']) > limit) {
    throw problem(413, 'This file is too large.');
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > limit) throw problem(413, 'This file is too large.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function sample(id) {
  try {
    return JSON.parse(await readFile(join(data, id, 'labels.json'), 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') throw problem(404, 'Screenshot not found.');
    throw error;
  }
}

function cleanLabels(labels, width, height) {
  if (!Array.isArray(labels) || labels.length > 3000) throw problem(400, 'Invalid labels.');
  const used = new Set();
  return labels.map(label => {
    if (!label || !ids.test(label.id) || used.has(label.id) || !['floor', 'wall', 'box'].includes(label.type)) {
      throw problem(400, 'Invalid label.');
    }
    used.add(label.id);
    const { id, type, x1, y1, x2, y2 } = label;
    const inside = (value, limit) => Number.isInteger(value) && value >= 0 && value <= limit;
    if (!inside(x1, width) || !inside(x2, width) || !inside(y1, height) || !inside(y2, height) ||
        x1 > x2 || y1 > y2 ||
        (type === 'floor' && (x1 === x2 || y1 !== y2)) ||
        (type === 'wall' && (y1 === y2 || x1 !== x2)) ||
        (type === 'box' && (x1 === x2 || y1 === y2))) {
      throw problem(400, 'Label coordinates are outside the image or do not match the tool.');
    }
    const result = { id, type, x1, y1, x2, y2 };
    if (type === 'box') {
      if (!['solid', 'enterable'].includes(label.mode) ||
          !Array.isArray(label.sides) || label.sides.some(side => !sides.includes(side))) {
        throw problem(400, 'Invalid box behavior.');
      }
      if(label.outline!==undefined){
        if(label.mode!=='solid' || !validOutline(label.outline))throw problem(400,'Invalid stepped outline.');
        result.outline=label.outline;
      }
      result.mode = label.mode;
      result.sides = sides.filter(side => label.sides.includes(side));
    }
    return result;
  });
}

async function createSample(request, url) {
  if (request.headers['content-type'] !== 'image/png') throw problem(415, 'Expected a PNG screenshot.');
  const image = await body(request, 48 * 1024 * 1024);
  return storeSample(image,url.searchParams.get('name'));
}

async function storeSample(image,name) {
  if (image.length < 33 || !image.subarray(0, 8).equals(pngSignature) || image.toString('ascii', 12, 16) !== 'IHDR') {
    throw problem(400, 'Could not read the screenshot.');
  }
  const width = image.readUInt32BE(16);
  const height = image.readUInt32BE(20);
  if (!width || !height || width > 10000 || height > 10000 || width * height > 36_000_000) {
    throw problem(400, 'Image dimensions exceed the supported size.');
  }
  const id = randomUUID();
  const timestamp = new Date().toISOString();
  const item = {
    schemaVersion: 1, id, filename: (name || 'Screenshot.png').slice(0, 180),
    width, height, app: '', reviewed: false, revision: 0, createdAt: timestamp, updatedAt: timestamp, labels: [],
  };
  const staged = join(data, '.' + id);
  await mkdir(staged);
  try {
    await writeFile(join(staged, 'screenshot.png'), image);
    await writeFile(join(staged, 'labels.json'), JSON.stringify(item, null, 2) + '\n');
    await rename(staged, join(data, id));
  } finally {
    await rm(staged, { recursive: true, force: true });
  }
  return item;
}

function writeSample(id, changes) {
  const queued = writes.get(id) ?? Promise.resolve();
  const pending = queued.catch(() => {}).then(async () => {
    const item = await sample(id);
    if (changes?.revision !== item.revision) {
      throw problem(409, 'This screenshot changed in another tab. Reload to get its latest labels.');
    }
    if (typeof changes.app !== 'string' || typeof changes.reviewed !== 'boolean') {
      throw problem(400, 'Invalid screenshot metadata.');
    }
    item.app = changes.app.trim().slice(0, 120);
    item.reviewed = changes.reviewed;
    item.labels = cleanLabels(changes.labels, item.width, item.height);
    item.revision++;
    item.updatedAt = new Date().toISOString();
    const staged = join(data, id, 'labels.tmp');
    await writeFile(staged, JSON.stringify(item, null, 2) + '\n');
    await rename(staged, join(data, id, 'labels.json'));
    return item;
  });
  writes.set(id, pending);
  return pending.finally(() => {
    if (writes.get(id) === pending) writes.delete(id);
  });
}

// Public screenshots are a read-only playground library, separate from editable samples.
const examples = new Map();
for (const [corpus,split] of [['public-web','train'],['public-web','validation'],['public-final','validation'],
    ['detail-v1','train'],['detail-v1','validation'],['detail-v1','test'],
    ['robust-v1','test'],['robust-v1','confirmation'],['robust-dense','test']]) {
  const dir = join(root,'corpus',corpus,split);
  let entries;
  try { entries = await readdir(dir,{withFileTypes:true}); }
  catch (error) { if (error.code === 'ENOENT') continue; throw error; }
  for (const entry of entries) {
    if (!entry.isDirectory() || !/^[a-z0-9-]+$/.test(entry.name)) continue;
    const folder = join(dir,entry.name);
    const item = JSON.parse((await readFile(join(folder,'labels.json'),'utf8')).replace(/^\uFEFF/,''));
    const host = new URL(item.final_url || item.url || item.source_url || item.origin_url).hostname.replace(/^www\./,'');
    const id = corpus==='robust-dense'?'dense-'+entry.name:corpus==='robust-v1'?'robust-'+split+'-'+entry.name:'web-'+entry.name;
    examples.set(id,{path:join(folder,'screenshot.png'), item:{id,filename:host,width:item.width,
      height:item.height,labels:item.labels.map((label,i)=>({...label,id:label.id??id+'-'+i})),example:true}});
  }
}

// A generated, pixel-labeled scene for replaying stepped contacts in the playground.
const steppedFolder=join(root,'runs','stepped-geometry');
if(existsSync(join(steppedFolder,'replay.json'))){
  const {reference}=JSON.parse(await readFile(join(steppedFolder,'replay.json'),'utf8'));
  examples.set('stepped-workspace',{path:join(steppedFolder,'screenshot.png'),item:steppedExample(reference)});
}

const server = createServer(async (request, response) => {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' blob:; frame-ancestors 'none'; object-src 'none'");
  try {
    if (request.headers.host !== '127.0.0.1:' + server.address().port) throw problem(403, 'Open the local address shown in the launcher.');
    if (request.headers.origin && request.headers.origin !== origin) throw problem(403, 'Request must come from the local labeler.');
    const url = new URL(request.url, origin);
    const method = request.method;
    if (method === 'GET' && url.pathname === '/health') {
      return send(response, { app: 'desktop-geometry' });
    }
    if (method === 'GET' && Object.hasOwn(paths, url.pathname)) {
      const [name, type] = paths[url.pathname];
      return send(response, await readFile(join(root, 'dist', name)), 200, type);
    }
    if (url.pathname === '/api/spider-weights') {
      const file=join(data,'spider-weights.json');
      if(method==='GET'){
        try { return send(response,readWeights(JSON.parse(await readFile(file,'utf8')))??standardWeights); }
        catch(error){if(error.code==='ENOENT')return send(response,standardWeights);throw error;}
      }
      if(method==='PUT'){
        let weights;
        try {weights=JSON.parse(await body(request,1024));}
        catch {throw problem(400,'Invalid weight document.');}
        weights=readWeights(weights);
        if(!weights)throw problem(400,'Invalid Mica weights.');
        const temp=file+'.'+randomUUID()+'.tmp';
        try {await writeFile(temp,JSON.stringify(weights));await rename(temp,file);}
        finally {await rm(temp,{force:true});}
        return send(response,weights);
      }
    }
    if (url.pathname === '/api/overlay' && method === 'POST') {
      try {
        await launchDesktop(root,url.searchParams.get('character'));
        return send(response, { started: true });
      } catch (error) {
        throw problem(503,error.message);
      }
    }
    if (url.pathname === '/api/capture' && method === 'POST') {
      try {
        const image = await capturePrimaryDisplay();
        const name = 'Desktop ' + new Date().toISOString().slice(0,19).replace('T',' ') + '.png';
        return send(response, await storeSample(image,name), 201);
      } catch (error) {
        throw problem(error.status || 503, error.message);
      }
    }
    if (url.pathname === '/api/examples' && method === 'GET') {
      return send(response,Array.from(examples.values(),entry=>entry.item));
    }
    const exampleImage = /^\/api\/examples\/([a-z0-9-]+)\/image$/.exec(url.pathname);
    if (exampleImage && method === 'GET' && examples.has(exampleImage[1]))
      return send(response,await readFile(examples.get(exampleImage[1]).path),200,'image/png');
    const prediction = /^\/api\/(screenshots|examples)\/([a-z0-9-]+)\/predict$/.exec(url.pathname);
    if (prediction && method === 'POST') {
      const [,library,id] = prediction;
      let path;
      if (library === 'examples') {
        path = examples.get(id)?.path;
        if (!path) throw problem(404,'Unknown public example.');
      } else {
        if (!ids.test(id)) throw problem(404,'Unknown screenshot.');
        await sample(id);
        path = join(data,id,'screenshot.png');
      }
      const choice = url.searchParams.get('sensitivity');
      const profile = url.searchParams.get('profile') || (library === 'examples' ? 'context' : 'desktop');
      const preset = profileSensitivity(profile);
      const threshold = preset[Object.hasOwn(preset,choice) ? choice : 'balanced'];
      try {
        return send(response, await infer(path,threshold,profile));
      } catch (error) {
        throw problem(503,error.message);
      }
    }
    if (url.pathname === '/api/screenshots') {
      if (method === 'POST') return send(response, await createSample(request, url), 201);
      if (method === 'GET') {
        const entries = await readdir(data, { withFileTypes: true });
        const items = await Promise.all(entries.filter(entry => entry.isDirectory() && ids.test(entry.name))
          .map(entry => sample(entry.name)));
        return send(response, items.sort((a, b) => a.createdAt.localeCompare(b.createdAt)));
      }
    }
    const route = /^\/api\/screenshots\/([a-f0-9-]{36})(\/image)?$/.exec(url.pathname);
    if (route) {
      const [, id, image] = route;
      if (method === 'GET' && image) {
        await sample(id);
        return send(response, await readFile(join(data, id, 'screenshot.png')), 200, 'image/png');
      }
      if (method === 'PUT' && !image && request.headers['content-type'] === 'application/json') {
        const bytes = await body(request, 1024 * 1024);
        let changes;
        try { changes = JSON.parse(bytes.toString('utf8')); }
        catch { throw problem(400, 'Could not read the labels.'); }
        return send(response, await writeSample(id, changes));
      }
    }
    throw problem(404, 'Page not found.');
  } catch (error) {
    if (!error.status) console.error(error);
    if (!response.destroyed) send(response, { error: error.status ? error.message : 'Could not access the local dataset.' }, error.status ?? 500);
  }
});

server.listen(port, '127.0.0.1', () => {
  origin='http://127.0.0.1:'+server.address().port;
  console.log(origin);
});
