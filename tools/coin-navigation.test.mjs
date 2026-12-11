import test from 'node:test';
import assert from 'node:assert/strict';
import { CoinTrail } from '../dist/coins.js';
import { createCoinPlanner } from '../dist/coin-planner.js';
import { buildWorld, place, route, step, adoptCoinRoute } from '../dist/runner.js';

test('coin practice persists on one map and clears when its geometry changes', () => {
  const world = buildWorld([], 960, 540);
  const body = place(world, {x: 220, y: 540}, true);
  const plan = createCoinPlanner();
  const highCoin = {coinId: 1, x: 700, y: 120};
  const atFeet = {coinId: 2, x: body.x + world.bodyWidth/2, y: body.y + world.bodyHeight/2};
  const attempt = plan(world, body, highCoin, 40, 1);
  assert.equal(attempt.navigation, 'approach');
  assert.equal(attempt.reached, false);
  assert.ok(attempt.observations > 0);
  assert.equal(plan(world, body, atFeet, 40, 1).observations, attempt.observations);
  assert.equal(plan(world, body, atFeet, 40, 2).observations, 0);
  const cursor = {x: 400, y: 540};
  assert.deepEqual(plan(world, body, cursor, 40, 2), route(world, body, cursor, 40));
});


test('a missed high coin prompts distinct, replayable takeoff positions',()=>{
  const world=buildWorld([],960,540),body=place(world,{x:130,y:540},true);
  const coins=new CoinTrail(),target=coins.add(480,65),plan=createCoinPlanner();
  for(let i=0;i<3;i++){
    const answer=plan(world,body,target,60,1);
    assert.equal(answer.navigation,'approach');
    assert.equal(answer.reached,false);
    const commands=adoptCoinRoute(world,body,target,answer,0);
    assert.ok(commands?.length);
    coins.afterMiss(target,answer,i*1000);
    for(const cmd of commands)step(world,body,cmd);
    assert.ok(body.grounded);
    assert.ok(target.triedFrom.every(p=>Math.abs(p.x-body.x-world.bodyWidth/2)>40));
  }
  assert.equal(coins.next(3000).coinId,target.coinId);
});

test('buried coins yield to other goals and wake when the geometry changes',()=>{
  const world=buildWorld([{type:'box',mode:'solid',x1:270,x2:600,y1:160,y2:350}],960,540);
  const body=place(world,{x:200,y:540},true),coins=new CoinTrail(),plan=createCoinPlanner();
  const buried=coins.add(400,230),answer=plan(world,body,buried,180,1);
  assert.equal(answer.blocked,true);
  coins.afterMiss(buried,answer,100);
  assert.equal(coins.next(60000),undefined);
  const next=coins.add(215,515);
  assert.equal(coins.next(60100),next);
  assert.equal(plan(world,body,next,180,1).reached,true);
  coins.mapChanged();
  assert.equal(coins.next(60500),buried);
});
