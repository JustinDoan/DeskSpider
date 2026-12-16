// Paired autonomous desktop simulations. Retain the original source and weights
// in a separate directory for comparison. No forced destinations or webs.
import {readFileSync,writeFileSync} from 'node:fs';
import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads';
import {measure,pages} from './eval_sites.mjs';
import {synthetic,families} from './dense_layouts.mjs';
import {clearSpan} from '../dist/open-space.js';

if(isMainThread){
  const [file,output,seconds='240',seed='39173',workers='5']=process.argv.slice(2);
  const screens=JSON.parse(readFileSync(file));
  const generated=families.flatMap((f,i)=>[0,1].map(j=>synthetic(+seed+127*i+j*997,f)));
  const extra=Object.entries(pages).map(([name,labels])=>({name,source:'reference',labels,width:960,height:540}));
  const scenes=process.argv.includes('--screens-only')?screens:[...screens,...generated,...extra];
  const list=scenes.map((scene,i)=>({scene,seed:+seed+4099*i,seconds:+seconds}));
  if(!Number.isInteger(+workers) || +workers<1 || +seconds<5 || +seconds%5)throw Error('Use positive workers and a duration in five-second increments');
  const all=await Promise.all(Array.from({length:+workers},(_,k)=>new Promise((resolve,reject)=>{
    const w=new Worker(new URL(import.meta.url),{workerData:list.filter((_,i)=>i%workers===k)});
    w.once('message',rows=>{console.log('Finished group',k);resolve(rows);});w.once('error',reject);
  })));
  const rows=all.flat().sort((a,b)=>a.seed-b.seed);
  writeFileSync(output,JSON.stringify(rows,null,2));
  for(const source of new Set(rows.map(r=>r.source))){
    const g=rows.filter(r=>r.source===source);
    console.log(source,g.length,'successful scenes',g.filter(r=>r.completed).length,
      'completed',g.reduce((s,r)=>s+r.completed,0),'blocked orbs',g.filter(r=>r.invalid).length);
  }
}else{
  parentPort.postMessage(workerData.map(({scene,seed,seconds})=>{
    const {labels,name,width,height,source}=scene;
    let first=null,stats,invalid=0;
    const row=measure(labels,seed,seconds,(w,b,web,t)=>{
      if(t%5)return;
      stats=web.quietStats;
      if(stats.completedOrbs && !first)first=t;
      for(const s of web.paths())if(s.orb){
        for(let i=1;i<s.nodes.length;i++){
          const p=s.nodes[i];
          if(!Number.isFinite(p.x+p.y) || !clearSpan(w,s.nodes[i-1],p,false,false) ||
            w.solids.some(([l,y,r,z])=>p.x>l&&p.x<r&&p.y>y&&p.y<z))invalid++;
        }
      }
    },width,height,144);
    return {source,name,labels:labels.length,first,completed:stats.completedOrbs,stitches:stats.stitches,
      invalid,...row};
  }));
}
