import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {challenge,families,seeded} from './detour_challenges.mjs';
import {createCoinPlanner} from '../dist/coin-planner.js';
import {step,JUMP,RIGHT,LEFT,SPRINT} from '../dist/runner.js';
import {touchesCoin} from '../dist/coins.js';

const [name='current',seedArg='725198']=process.argv.slice(2),random=seeded(Number(seedArg)),rows=[];
for(const family of families)for(let i=0;i<12;i++){
  const {world,body,coin,mirror}=challenge(family,random);
  const plan=createCoinPlanner()(world,body,coin,180,i);
  const b={...body};let retreat=0,topSpeed=0,takeoffs=0;
  for(const cmd of plan.commands){
    if((cmd&JUMP)&&b.coyote>0){takeoffs++;topSpeed=Math.max(topSpeed,Math.abs(b.vx));}
    step(world,b,cmd);retreat=Math.max(retreat,(b.x-body.x)*(mirror?1:-1));
  }
  assert.equal(plan.reached,touchesCoin(world,b,coin));
  if(family==='run-up'||family==='sprint-gap'){
    const dir=(mirror?LEFT:RIGHT)|(family==='sprint-gap'?SPRINT:0);
    for(let launch=0;launch<=20;launch++){
      const direct={...body};
      for(let t=0;t<170;t++){step(world,direct,dir|(t===launch?JUMP:0));assert.ok(!touchesCoin(world,direct,coin),'straight leap reached run-up fixture');}
    }
  }
  if(family==='sprint-gap' && plan.reached)assert.ok(retreat>3 && topSpeed>world.speed*1.05);
  if(family==='relay' && plan.reached)assert.ok(takeoffs>=2 && topSpeed>world.speed*1.05);
  rows.push({takeoffs,family,i,hit:plan.reached,method:plan.navigation,ticks:plan.commands.length,retreat,topSpeed});
}
const counts=Object.fromEntries(families.map(f=>[f,rows.filter(r=>r.family===f&&r.hit).length]));
mkdirSync('runs/detours',{recursive:true});writeFileSync('runs/detours/'+name+'.json',JSON.stringify({counts,rows},null,2));console.log(counts);
