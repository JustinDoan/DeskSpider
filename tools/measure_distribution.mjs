// Run each profile in its own fresh worker. File order and sampling are identical across builds.
import {readdirSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
const [root,out,profile]=process.argv.slice(2);
if(!profile){
  const report={};
  for(const key of ['desktop','web','detail','context','dense','motion']){
    const child=spawnSync(process.execPath,[process.argv[1],root,out,key],{encoding:'utf8',maxBuffer:8e6});
    if(child.status!==0)throw Error(child.stderr||'benchmark child failed');
    report[key]=JSON.parse(child.stdout);
  }
  writeFileSync(out,JSON.stringify(report));process.exit(0);
}
const {predictor,profileSensitivity}=await import(pathToFileURL(resolve(root,'runtime.mjs')));
const infer=predictor(resolve(root),0);
const dir=resolve('corpus/public-final/validation');
const paths=readdirSync(dir).sort().map(n=>join(dir,n,'screenshot.png'));
const times=[],labels={};
const model=profile==='motion'?'desktop':profile;
const sample=async path=>infer(path,profileSensitivity(model).balanced,model,true);
if(profile==='motion'){
  const root=resolve('corpus/motion-v1/validation');
  const byAction={};
  for(const folder of readdirSync(root).sort().filter(s=>s.includes('-site-'))){
    const local=join(root,folder);
    for(const file of readdirSync(local).filter(s=>s.endsWith('.png')).sort()){
      const result=await sample(join(local,file));
      if(file==='00.png')continue; // First frame opens the page.
      const action=folder.split('-')[0];
      (byAction[action]??=[]).push(result.ms);times.push(result.ms);
    }
  }
  const median=v=>v.toSorted((a,b)=>a-b)[Math.floor(v.length/2)];
  const report={count:times.length,medianMs:median(times),p95Ms:times.toSorted((a,b)=>a-b)[Math.ceil(times.length*.95)-1],
    byAction:Object.fromEntries(Object.entries(byAction).map(([k,v])=>[k,median(v)]))};
  await new Promise(resolve=>process.stdout.write(JSON.stringify(report),resolve));
  process.exit(0);
}
const start=performance.now();
await sample(paths[0]);
const coldMs=performance.now()-start;
for(let repeat=0;repeat<3;repeat++)for(const path of paths){
  const result=await sample(path);times.push(result.ms);
  labels[path]=result.labels.map(({id,confidence,appearance,...shape})=>shape);
}
times.sort((a,b)=>a-b);
process.stdout.write(JSON.stringify({coldMs,medianMs:times[Math.floor(times.length/2)],p95Ms:times[Math.ceil(times.length*.95)-1],labels}),()=>process.exit(0));
