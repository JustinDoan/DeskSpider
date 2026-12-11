import {oldPattern} from './weave_baseline.mjs';
import {mkdirSync,writeFileSync} from 'node:fs';
import {generator} from './spider_courses.mjs';
import {bestWeave,threadDistance} from '../dist/weave-policy.js';
import {sampleFrame,chooseFrame} from '../dist/weave-frame.js';

const dir='runs/mica-weave',training=process.argv[2]==='train';
mkdirSync(dir,{recursive:true});
const count=training?Number(process.argv[3]??6000):Number(process.argv[3]??160);
const seed=training?92716:Number(process.argv[4]??738191);
const rows=[],means={},orders={};
for(let index=0;index<count;index++){
  const random=generator(seed+index*7919),aspect=.48+random()*1.6,rotate=random()<.5;
  const w=Math.min(1,aspect),h=Math.min(1,1/aspect);
  const project=(s,t)=>rotate?{x:t*h,y:s*w}:{x:s*w,y:t*h};
  const samples=[];
  for(let i=0;i<12;i++)for(let j=0;j<12;j++)samples.push(project((i+.5)/12,(j+.5)/12));
  const options=training?['sample']:['policy','random','old','oldRecipe'];
  for(const name of options){
    const proposal=sampleFrame(random,aspect);
    const points=name==='policy'?chooseFrame(random,aspect):(name==='old' || name==='oldRecipe')?
      [{s:0,t:.09},{s:1,t:0},{s:0,t:.91},{s:1,t:1}]:proposal.points;
    const lines=points.map(({s,t},i)=>({a:project(s,t),b:project(points[(i+1)%4].s,points[(i+1)%4].t)}));
    const construction=lines.reduce((d,l)=>d+Math.hypot(l.a.x-l.b.x,l.a.y-l.b.y),0);
    const fixed=name==='oldRecipe'?oldPattern(lines):null;
    const roll=generator(seed+index*983+7);
    for(let i=0;i<(training?5:20);i++){
      const action=fixed?.[i]??bestWeave(lines,roll);
      if(!action)break;
      lines.push(action);
    }
    const gaps=samples.map(p=>Math.min(...lines.map(l=>threadDistance(p,l)))).sort((a,b)=>a-b);
    const mean=gaps.reduce((a,b)=>a+b,0)/gaps.length,tail=gaps[Math.floor(gaps.length*.9)];
    if(training)rows.push(...proposal.features,5-22*(mean+tail*.55)-.10*construction);
    else{
      const m=means[name]??={meanGap:0,p90Gap:0,totalSilk:0};
      m.totalSilk+=lines.reduce((n,l)=>n+Math.hypot(l.a.x-l.b.x,l.a.y-l.b.y),0)/count;
      m.meanGap+=mean/count;m.p90Gap+=tail/count;
      if(name==='policy'){
        const topology=points.map(p=>p.s+(p.t>.5?'h':'l')).join('-');
        orders[topology]=(orders[topology]??0)+1;
      }
    }
  }
}
if(training)writeFileSync(dir+'/frame-examples.f32',Buffer.from(new Float32Array(rows).buffer));
else {const r={count,seed,means,orders};console.log(r);writeFileSync(dir+'/frames-held-out.json',JSON.stringify(r,null,2));}
