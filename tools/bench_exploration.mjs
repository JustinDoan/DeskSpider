import {readFileSync,writeFileSync} from 'node:fs';
import {buildWorld,fitBody,place,step,supportPoints,TICK_RATE} from '../dist/runner.js';
import {createCoinPlanner} from '../dist/coin-planner.js';
import {catDestination} from '../dist/cat.js';
import {seeded} from './detour_challenges.mjs';

const maps=JSON.parse(readFileSync('runs/creatures/exploration-maps.json'));
const rows=[];
for(const m of maps)for(let trial=0;trial<4;trial++)for(const method of ['previous','explore']){
  const w=buildWorld(m.labels,m.width,m.height,'cat'),points=supportPoints(w,77);
  const random=seeded(3102+trial),plan=createCoinPlanner();
  const b=fitBody(w,{...place(w,{x:90+trial*240,y:w.height},true),x:90+trial*240,y:w.height-w.bodyHeight});
  let cmds=[],i=0,wait=0,ground=0,elevated=0,first=null,maxRise=0;
  const levels=new Set(),decisions=[];
  const startY=b.y+w.bodyHeight;
  // Identical one-second rests make this a comparison of route choice.
  for(let t=0;t<50*TICK_RATE;t++){
    if(i<cmds.length)step(w,b,cmds[i++]);
    else if(b.grounded && wait--<=0){
      step(w,b,0);
      let target={x:b.x,y:b.y,scene:m.id,explore:true};
      if(method==='previous'){
        target=catDestination(w,b,points,random);
        if(!target){
          const choices=points.filter(p=>Math.hypot(p.x-b.x,p.y-b.y)>145);
          const p=(choices.length?choices:points)[Math.floor(random()*(choices.length||points.length))];
          target={x:p.x+w.bodyWidth/2,y:p.y+w.bodyHeight};
        }
      }
      const start=performance.now(),ans=plan(w,b,target,180,1);
      decisions.push(performance.now()-start);cmds=ans.commands;i=0;wait=144;
    } else step(w,b,0);
    if(b.grounded){
      ground++;const rise=startY-b.y-w.bodyHeight;
      maxRise=Math.max(maxRise,rise);
      if(rise>=24){elevated++;levels.add(Math.round((b.y+w.bodyHeight)/8));if(first===null)first=t/TICK_RATE;}
    }
  }
  rows.push({map:m.id,trial,method,first,maxRise,raised:levels.size,ground,elevated,decisions});
}
const summary={};
for(const method of ['previous','explore']){
  const set=rows.filter(r=>r.method===method),times=set.flatMap(r=>r.decisions).sort((a,b)=>a-b);
  summary[method]={runs:set.length,gotUp:set.filter(r=>r.first!==null).length,groundTimeAbove:set.reduce((a,r)=>a+r.elevated,0)/set.reduce((a,r)=>a+r.ground,0),
    avgUpperLevels:set.reduce((a,r)=>a+r.raised,0)/set.length,medianPlanMs:times[Math.floor(times.length/2)],p95PlanMs:times[Math.floor(times.length*.95)]};
}
writeFileSync('runs/creatures/exploration.json',JSON.stringify({summary,rows},null,2));console.log(summary);
