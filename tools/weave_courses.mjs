import {oldPattern} from './weave_baseline.mjs';
import {mkdirSync,writeFileSync} from 'node:fs';
import {generator} from './spider_courses.mjs';
import {candidates,weaveScore,threadDistance} from '../dist/weave-policy.js';

const dir='runs/mica-weave';
mkdirSync(dir,{recursive:true});
const training=process.argv[2]==='train';
const exampleCount=Number(process.argv[3]??(training?600:160));
const seed=training?734312:Number(process.argv[4]??3910476);
const rows=[],totals={};
function frame(random){
  const w=.55+random()*.45,h=.45+random()*.55;
  const p=[{x:0,y:random()*.17*h},{x:w,y:random()*.17*h},
    {x:0,y:h*(.81+random()*.19)},{x:w,y:h*(.81+random()*.19)}];
  if(random()<.5)for(const point of p)[point.x,point.y]=[point.y,point.x];
  const order=training?[[0,1,2,3],[0,1,3,2],[0,2,1,3]][Math.floor(random()*3)]:[0,1,2,3];
  const lines=order.map((j,i)=>({a:p[j],b:p[order[(i+1)%4]]}));
  const samples=[];
  // Sample the interior between the two actual frame edges.
  for(let y=0;y<12;y++)for(let x=0;x<12;x++){
    const u=(x+.5)/12,v=(y+.5)/12;
    samples.push(Object.fromEntries(['x','y'].map(axis=>[axis,
      (1-v)*((1-u)*p[0][axis]+u*p[1][axis])+v*((1-u)*p[2][axis]+u*p[3][axis])])));
  }
  return {lines,samples};
}
function scoreChoice(action,field,samples){
  let gain=0;
  for(let i=0;i<samples.length;i++){
    const gap=threadDistance(samples[i],action);
    if(gap<field[i])gain+=field[i]**1.9-gap**1.9;
  }
  // Dense parallel fibers give little new coverage. Acute joins make thin slivers.
  return 2200*gain/samples.length/(.30+action.features[0])*(.65+.35*action.features[1])
    *(.65+.70*action.features[11])*(.68+.62*action.features[12]);
}
function run(site,kind,random){
  const lines=site.lines.slice(),samples=site.samples;
  const field=samples.map(p=>Math.min(...lines.map(s=>threadDistance(p,s))));
  const fixed=kind==='recipe'?oldPattern(lines):null;
  let length=0,recursive=0;
  for(let t=0;t<20;t++){
    let chosen=fixed?.[t];
    if(!chosen){
      const options=candidates(lines,random,training?26:96);
      if(!options.length)break;
      if(training){
        const labels=options.map(a=>scoreChoice(a,field,samples));
        options.forEach((a,k)=>rows.push(...a.features,labels[k]));
        chosen=random()<.32?options[0]:options[labels.indexOf(Math.max(...labels))];
      }else if(kind==='random')chosen=options[0];
      else chosen=options.reduce((a,b)=>weaveScore(a.features)>weaveScore(b.features)?a:b);
    }
    recursive+=Number(chosen.i>=4 || chosen.j>=4);
    length+=Math.hypot(chosen.b.x-chosen.a.x,chosen.b.y-chosen.a.y);
    lines.push(chosen);
    for(let i=0;i<samples.length;i++)field[i]=Math.min(field[i],threadDistance(samples[i],chosen));
  }
  const gaps=field.slice().sort((a,b)=>a-b);
  return {meanGap:gaps.reduce((a,b)=>a+b,0)/gaps.length,p90Gap:gaps[Math.floor(gaps.length*.9)],silk:length,
    additions:lines.length-4,...(kind==='recipe'?{}:{recursive})};
}
for(let i=0;i<exampleCount;i++){
  const site=frame(generator(seed+i*7919));
  for(const k of training?['teacher']:['learned','random','recipe']){
    const result=run(site,k,generator(seed+i*1597+1));
    const total=totals[k]??={};
    for(const [name,v] of Object.entries(result))total[name]=(total[name]??0)+v/exampleCount;
  }
}
if(training){
  writeFileSync(dir+'/weave-examples.f32',Buffer.from(new Float32Array(rows).buffer));
  console.log(rows.length/15,'labeled placement candidates');
}else{
  const summary={layouts:exampleCount,seed,totals};
  writeFileSync(dir+'/held-out.json',JSON.stringify(summary,null,2));
  console.log(summary);
}
