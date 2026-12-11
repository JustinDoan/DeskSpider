import test from 'node:test';
import assert from 'node:assert/strict';
import {spring} from '../dist/spring.js';
import {createCoinPlanner} from '../dist/coin-planner.js';
import {buildWorld,place,step,JUMP,DT} from '../dist/runner.js';

const w=buildWorld([],960,540,'spring');
function fromFloor(){
  return place(w,{x:280,y:540},true);
}
function rise(body){
  const start=body.y;
  let highest=start;
  step(w,body,JUMP);
  for(let i=0;i<240 && !body.grounded;i++){
    highest=Math.min(highest,body.y);
    step(w,body,0);
  }
  assert.ok(body.grounded);
  return start-highest;
}

test('resting Rivet stores a stronger jump; an immediate rebound uses a short stroke',()=>{
  const rest=fromFloor();
  for(let i=0;i<80;i++)step(w,rest,0);
  const copy={...rest};
  const high=rise(rest),again=rise(rest);
  assert.ok(high>135 && high<150,'charged apex '+high);
  assert.ok(again>73 && again<90,'rebound apex '+again);
  assert.equal(rise(copy),high);
});

test('a charged coil survives the short ledge grace window but goes slack during a fall',()=>{
  const b={grounded:true,springCharge:.5,coyote:.07};
  spring.beforeStep(w,b,0,DT);
  b.grounded=false;
  const original=b.springCharge;
  spring.beforeStep(w,b,0,DT);
  assert.equal(b.springCharge,original);
  b.coyote=0;
  spring.beforeStep(w,b,0,DT);
  assert.equal(spring.jumpScale(w,b),.75);
});

test('Rivet draws a fixed-palette sprite facing either direction with visible compression',()=>{
  const renderer=spring.create(),b={...fromFloor(),facing:1,springCharge:1};
  const charged=renderer.frame(w,b,170,null),saved=charged.slice();
  assert.equal(charged.length,48*48);
  assert.ok(saved.filter(Boolean).length>155);
  assert.ok(saved.every(color=>color<spring.palette.length));
  b.springCharge=0;
  assert.equal(renderer.frame(w,b,170,null),charged);
  assert.notDeepEqual(charged,saved);
  b.facing=-1;
  const facingLeft=renderer.frame(w,b,170,null).slice();
  assert.ok(facingLeft.filter(Boolean).length>155);
});

test('planning from an unwound floor start can reach a shelf above the short-hop apex',()=>{
  const ledge={type:'floor',x1:237,x2:377,y1:414,y2:414};
  const world=buildWorld([ledge],960,540,'spring');
  const b=place(world,{x:217,y:540},true);
  const route=createCoinPlanner()(world,b,{x:312,y:414},180,1);
  assert.ok(route.reached);
  for(const cmd of route.commands)step(world,b,cmd);
  assert.ok(b.grounded);
  assert.equal(b.y+world.bodyHeight,414);
  assert.ok(Math.abs(b.x+world.bodyWidth/2-312)<16);
});
