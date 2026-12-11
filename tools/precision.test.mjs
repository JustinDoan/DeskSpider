import test from 'node:test';
import assert from 'node:assert/strict';
import {createCoinPlanner} from '../dist/coin-planner.js';
import {adoptCoinRoute, coinLaunch, buildWorld, place, step, JUMP, RIGHT, CLIMB, DT} from '../dist/runner.js';
import {CoinTrail,touchesCoin} from '../dist/coins.js';

test('a wall climb and airborne exit can reach a coin two jump heights above the floor',()=>{
  const world=buildWorld([{type:'wall',x1:470,y1:120,x2:470,y2:540}],960,540);
  const start=place(world,{x:430,y:540},true),goal={coinId:1,x:409,y:276};
  const plan=createCoinPlanner()(world,start,goal,180,1);
  assert.ok(plan.reached);
  let contact=false;
  for(const command of plan.commands){
    step(world,start,command);
    if(start.wall && (command&CLIMB))contact=true;
  }
  assert.ok(contact);
  assert.ok(touchesCoin(world,start,goal));
});

test('an early worker reply starts at its predicted airborne position on the correct tick',()=>{
  assert.equal(DT,1/144);
  const world=buildWorld([],960,540),body=place(world,{x:210,y:540},true);
  step(world,body,RIGHT|JUMP);
  const {start,lead}=coinLaunch(world,body);
  const goal={x:start.x+65,y:start.y-43,coinId:1};
  const answer=createCoinPlanner()(world,start,goal,180,1);
  assert.ok(answer.reached);
  step(world,body,0);
  const commands=adoptCoinRoute(world,body,goal,answer,lead-1);
  assert.ok(commands);
  for(const c of commands)step(world,body,c);
  assert.ok(touchesCoin(world,body,goal));
  assert.equal(adoptCoinRoute(world,place(world,{x:850,y:540},true),goal,answer,-20),null);
});

test('a failed coin gets a prompt retry and fresh coins get priority',()=>{
  const coins=new CoinTrail(),a=coins.add(100,40);
  coins.defer(a.coinId,100);
  assert.equal(coins.next(279),undefined);
  assert.equal(coins.next(280),a);
  const b=coins.add(160,80);
  assert.equal(coins.next(280),b);
  coins.defer(a.coinId,300,true);
  assert.equal(a.retryAt,380);
});
