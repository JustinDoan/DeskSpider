import test from 'node:test';
import assert from 'node:assert/strict';
import { CoinTrail,touchesCoin } from '../dist/coins.js';
import { buildWorld,place,route,step } from '../dist/runner.js';

test('the planner can intercept a floating coin before its landing',()=>{
  const world=buildWorld([],960,540);
  const body=place(world,{x:220,y:540},true);
  const coins=new CoinTrail();
  const coin=coins.add(body.x+world.bodyWidth/2,body.y-62);
  const plan=route(world,body,coin);
  assert.ok(plan.reached && plan.commands.length>1);
  for(const command of plan.commands.slice(0,-1)){
    step(world,body,command);
    assert.equal(coins.collect(world,body).length,0);
  }
  step(world,body,plan.commands.at(-1));
  assert.equal(body.grounded,false);
  assert.deepEqual(coins.collect(world,body),[coin]);
  assert.equal(coins.collect(world,body).length,0);
  assert.equal(coins.collected,1);
});

test('a missed coin stays placed and a newer reachable coin gets a turn',()=>{
  const barrier={type:'wall',x1:450,x2:450,y1:0,y2:540};
  const world=buildWorld([barrier],960,540);
  const body=place(world,{x:150,y:540},true);
  const coins=new CoinTrail();
  const missed=coins.add(600,512);
  const first=route(world,body,missed,100);
  assert.equal(first.reached,false);
  for(const command of first.commands){step(world,body,command);assert.ok(!touchesCoin(world,body,missed));}
  coins.defer(missed.coinId,100);
  const next=coins.add(260,527);
  assert.equal(coins.next(8000),next);
  const plan=route(world,body,next);
  assert.ok(plan.reached);
  for(const command of plan.commands){step(world,body,command);coins.collect(world,body);}
  assert.deepEqual(coins.items,[missed]);
  assert.equal(coins.next(200),undefined);
  assert.equal(coins.next(8000),missed);
});

test('collection uses the circular pickup area and awards overlapping coins once',()=>{
  const world=buildWorld([],960,540),body=place(world,{x:300,y:540},true);
  const coins=new CoinTrail();
  coins.add(body.x-5,body.y-5);
  const a=coins.add(body.x,body.y),b=coins.add(body.x,body.y);
  assert.deepEqual(coins.collect(world,body),[a,b]);
  assert.equal(coins.items.length,1);
  assert.equal(coins.collected,2);
});
