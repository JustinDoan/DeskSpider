// Batched training environment. Binary stdin carries one action per game;
// stdout returns observations, rewards and episode boundaries as float32.
import {readFileSync,readSync,writeSync} from 'node:fs';
import {buildWorld,supportPoints,place,step,JUMP,CUT_JUMP} from '../dist/runner.js';
import {challenge,families} from './detour_challenges.mjs';
import {touchesCoin} from '../dist/coins.js';
import {policyInput,policyObservation} from '../dist/coin-policy.js';

const count=Number(process.argv[2]),maps=JSON.parse(readFileSync('runs/coin-navigation/maps.json'))
  .filter(m=>m.split==='train').map(m=>{
    const world=buildWorld(m.labels,m.width,m.height);
    return {world,points:supportPoints(world,38)};
  }).filter(m=>m.points.length);
let seed=395274;
const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
const pick=a=>a[Math.floor(random()*a.length)];
const detours=process.argv.includes('--detours');
function reset() {
  if(detours && random()<.45){
    const g=challenge(pick(families),random);
    return {...g,startX:g.body.x,stage:0};
  }
  const {world,points}=pick(maps),origin=pick(points);
  const body=place(world,{x:origin.x+world.bodyWidth/2,y:origin.y+world.bodyHeight},true);
  let dest=pick(points);
  if(random()<.5)for(let i=0;i<18 && Math.hypot(dest.x-body.x,dest.y-body.y)>245;i++)dest=pick(points);
  const coin={x:dest.x+world.bodyWidth/2,y:Math.max(5,dest.y+world.bodyHeight/2-random()*78)};
  return {world,body,coin,age:0};
}
function gap({world,body,coin}) {
  return Math.hypot(body.x+world.bodyWidth/2-coin.x,(body.y+world.bodyHeight/2-coin.y)*1.15);
}
const games=Array.from({length:count},reset),inputs=Buffer.alloc(count);
const output=new Float32Array(count*29),bytes=Buffer.from(output.buffer);
function send() {
  for(let offset=0;offset<bytes.length;)offset+=writeSync(1,bytes,offset,bytes.length-offset);
}
for(let i=0;i<count;i++){
  const {world,body,coin}=games[i];output.set(policyObservation(world,body,coin),29*i);
}
send();
for(;;){
  let offset=0;
  while(offset<count){const n=readSync(0,inputs,offset,count-offset);if(!n)process.exit(0);offset+=n;}
  for(let i=0;i<count;i++){
    const g=games[i],{world,body,coin}=g,old=gap(g);
    const input=policyInput(world,body,coin,inputs[i]),ground=body.grounded,wall=body.wall;
    let hit=false,ticks=0;
    for(let t=0;t<12;t++){
      step(world,body,t===0?input:input&~(JUMP|CUT_JUMP));ticks++;
      hit=touchesCoin(world,body,coin);
      if(hit || body.wall && body.wall!==wall || body.grounded && !ground)break;
    }
    g.age++;
    const done=hit || g.age>=(g.family?210:100);
    let bonus=0;
    if((g.family==='run-up'||g.family==='sprint-gap')){
      const sign=g.mirror?-1:1;
      if(g.stage===0 && (g.startX-body.x)*sign>18 && body.grounded){g.stage=1;bonus=.16;}
      if(g.stage===1 && (input&JUMP) && body.vx*sign>.9*world.speed){g.stage=2;bonus=.18;}
    }else if(g.family && body.grounded){
      const elevation=world.height-body.y-world.bodyHeight;
      const stage=elevation>230?2:elevation>110?1:0;
      if(stage>g.stage){bonus=.22*(stage-g.stage);g.stage=stage;}
    }
    const reward=bonus+(hit?3:0)+(old-gap(g))*.004-ticks*.0008;
    if(done)games[i]=reset();
    const next=games[i],j=29*i;
    output.set(policyObservation(next.world,next.body,next.coin),j);
    output[j+26]=reward;output[j+27]=+done;output[j+28]=+hit;
  }
  send();
}
