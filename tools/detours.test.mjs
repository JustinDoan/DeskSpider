import test from 'node:test';
import assert from 'node:assert/strict';
import {buildWorld,place,step,SPRINT,RIGHT,JUMP} from '../dist/runner.js';
import {createCoinPlanner} from '../dist/coin-planner.js';
import {touchesCoin} from '../dist/coins.js';
import {challenge,seeded} from './detour_challenges.mjs';

test('a failed jump at a coin sealed inside a solid block never plays',()=>{
  const world=buildWorld([{type:'box',mode:'solid',x1:340,x2:600,y1:180,y2:370}],960,540);
  const body=place(world,{x:450,y:540},true);
  const plan=createCoinPlanner();
  for(const misses of [0,1,3,4]){
    const answer=plan(world,body,{x:450,y:265,coinId:1,misses},60,1);
    assert.equal(answer.reached,false);
    assert.deepEqual(answer.commands,[]);
  }
});

test('sprint speed is earned on the ground and can be carried across a gap',()=>{
  const world=buildWorld([],960,540),body=place(world,{x:160,y:540},true);
  step(world,body,RIGHT|JUMP|SPRINT);
  for(let i=0;i<45;i++)step(world,body,RIGHT|SPRINT);
  assert.ok(body.vx<=world.speed+.001);
  const g=challenge('sprint-gap',seeded(7603)),b={...g.body};
  const answer=createCoinPlanner()(g.world,b,g.coin,180,1);
  let retreat=0,launch=0;
  for(const input of answer.commands){
    if(input&JUMP && b.coyote>0)launch=Math.max(launch,Math.abs(b.vx));
    step(g.world,b,input);retreat=Math.max(retreat,(b.x-g.body.x)*(g.mirror?1:-1));
  }
  assert.ok(retreat>3 && launch>g.world.speed*1.1 && touchesCoin(g.world,b,g.coin));
});
