import {writeFileSync} from 'node:fs';
import {wallCourse} from './wall_courses.mjs';
import {seeded} from './detour_challenges.mjs';
import {policyRollouts} from '../dist/coin-policy.js';
import {policy as wall} from '../dist/coin-wall-weights.js';
import {policy as runway} from '../dist/coin-runway-weights.js';
import {createCoinPlanner} from '../dist/coin-planner.js';
import {touchesCoin} from '../dist/coins.js';
import {step,SPRINT,JUMP,DT} from '../dist/runner.js';

function measure(c,commands,drop=''){
  const b={...c.body}, w=c.world, signs=[];
  let takeoff=null, crossed=false;
  for(let t=0;t<commands.length;t++){
    let input=commands[t];
    if(drop==='sprint')input&=~SPRINT;
    const wall=b.wall, ground=b.grounded, grace=b.coyote, x=b.x, vx=b.vx;
    if(drop==='kick' && wall && !ground && grace<=DT)input&=~JUMP;
    step(w,b,input);
    if((ground || grace>DT) && (input&JUMP) && b.vy<0 && Math.abs(vx)>w.speed*1.1)takeoff=x;
    if(takeoff!==null && b.wall && Math.abs(b.x-takeoff)>=135)crossed=true;
    if(wall && !ground && grace<=DT && b.lock>0 && b.vy<0 && (input&JUMP) && Math.sign(b.vx)===-wall)signs.push(wall);
    if(b.grounded){takeoff=null;crossed=false;signs.length=0;}
    if(touchesCoin(w,b,c.coin))return {hit:true,chain:crossed && signs[0]===c.direction && (!c.double || signs.includes(-c.direction)),ticks:t+1};
  }
  return {hit:false,chain:false};
}
const split=process.argv[2]??'validation',count=Number(process.argv[3]??30),mode=process.argv[4]??'policy';
const random=seeded(split==='validation'?390817:split==='test'?616903:3801291),result={split,countPerFamily:count,mode,families:{}};
for(const double of [false,true]){
 const stats={};
 for(let i=0;i<count;i++){
   let c; do{c=wallCourse(random,double,split!=='validation',split==='holdout');}while(!c);
   const cases=mode==='planner'?{previous:()=>createCoinPlanner({useWall:false})(c.world,c.body,c.coin,180,1).commands,
      current:()=>createCoinPlanner()(c.world,c.body,c.coin,180,1).commands}:
    {witness:()=>c.commands,noSprint:()=>c.commands,noKick:()=>c.commands,
      runway:()=>policyRollouts(c.world,c.body,c.coin,runway,6)?.commands??[],
      wall:()=>policyRollouts(c.world,c.body,c.coin,wall,6)?.commands??[]};
   for(const [name,run] of Object.entries(cases)){
     const s=stats[name]??={pickups:0,chains:0,ticks:[],ms:[]};
     const start=performance.now(),commands=run();s.ms.push(performance.now()-start);
     const m=measure(c,commands,name==='noSprint'?'sprint':name==='noKick'?'kick':'');
     s.pickups+=+m.hit;s.chains+=+m.chain;if(m.hit)s.ticks.push(m.ticks);
   }
 }
 const median=xs=>xs.length?+xs.sort((a,b)=>a-b)[Math.floor(xs.length/2)].toFixed(2):null;
 for(const s of Object.values(stats)){s.medianTicks=median(s.ticks);s.medianMs=median(s.ms);delete s.ticks;delete s.ms;}
 result.families[double?'double':'single']=stats;
}
const out='runs/wall-hop/'+split+'-'+mode+'.json';
writeFileSync(out,JSON.stringify(result,null,2));console.log(JSON.stringify(result));
