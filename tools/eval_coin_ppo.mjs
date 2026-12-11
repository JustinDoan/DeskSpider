import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {createCoinPlanner} from '../dist/coin-planner.js';
import {policyRollouts} from '../dist/coin-policy.js';
import {buildWorld,step,place,supportPoints} from '../dist/runner.js';
import {touchesCoin} from '../dist/coins.js';

const root='runs/coin-policy',read=f=>JSON.parse(readFileSync(f));
const split=process.argv[2]??'validation';
const maps=read('runs/coin-navigation/maps.json').filter(m=>m.split===split);
const teacher=read(root+'/weights.json'),ppo=read(root+'/ppo.json'),plan=createCoinPlanner({usePolicy:false});
const rows=[];
for(const map of maps){
  const world=buildWorld(map.labels,map.width,map.height),points=supportPoints(world,38);
  let seed=99873;
  for(const ch of map.name)seed=(Math.imul(seed,31)+ch.charCodeAt(0))>>>0;
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const pick=()=>points[Math.floor(random()*points.length)];
  for(let i=0;i<32;i++) {
    const a=pick();if(!a)continue;
    let b=pick();
    for(let j=0;j<100;j++){
      if(i%2===0?b.y<a.y-95&&Math.abs(a.x-b.x)>70:Math.hypot(a.x-b.x,a.y-b.y)>140)break;
      b=pick();
    }
    const start=place(world,{x:a.x+world.bodyWidth/2,y:a.y+world.bodyHeight},true);
    const coin={x:b.x+world.bodyWidth/2,y:Math.max(4,b.y+world.bodyHeight/2-random()*67),coinId:i+1};
    const base=plan(world,start,coin,map.profile==='web'?220:180,map.name);
    const count=base.reached?1:12;
    function run(net,tries) {
      const r=policyRollouts(world,start,coin,net,tries);
      if(!r)return null;
      const body={...start};
      for(const cmd of r.commands)step(world,body,cmd);
      assert.ok(touchesCoin(world,body,coin));
      return r.commands.length;
    }
    const bc=run(teacher,count),rl=run(ppo,count);
    // Equal maximum rollout count to the two-policy ensemble on failed searches.
    const extra=bc===null && !base.reached ? run(teacher,2*count) : bc;
    rows.push({map:map.name,i,base:base.reached?base.commands.length:null,bc,rl,extra});
  }
}
const sum=fn=>rows.filter(fn).length;
const summary={tasks:rows.length,precision:sum(r=>r.base!==null),teacher:sum(r=>r.base!==null||r.bc!==null),
  ppo:sum(r=>r.base!==null||r.rl!==null),both:sum(r=>r.base!==null||r.bc!==null||r.rl!==null),
  doubleTeacher:sum(r=>r.base!==null||r.extra!==null),teacherAlone:sum(r=>r.bc!==null),ppoAlone:sum(r=>r.rl!==null)};
writeFileSync(root+'/'+split+'-ppo.json',JSON.stringify({summary,rows},null,2));console.log(summary);
