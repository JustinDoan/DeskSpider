import test from 'node:test';
import assert from 'node:assert/strict';
import {adoptCoinRoute,buildWorld,coinLaunch,place,step} from '../dist/runner.js';
import {CoinTrail} from '../dist/coins.js';
import {createSpiderBrain,standardWeights} from '../dist/spider-brain.js';
import {createCoinPlanner} from '../dist/coin-planner.js';
import {planReceiver} from '../dist/plan-channel.js';

const box=(x1,y1,x2,y2)=>({id:`box-${x1}`,type:'box',mode:'solid',x1,y1,x2,y2});
function chase(labels,start,side,goal,options={}){
  const world=buildWorld(labels,960,540,'spider');
  const body=place(world,start,!side);
  if(side)body.spiderFace=side;
  const weights={...standardWeights,...options.weights};
  const brain=createSpiderBrain(weights),coins=new CoinTrail();
  const coin=coins.add(goal.x,goal.y);
  const worker=planReceiver(createCoinPlanner(),220);
  let commands=[],commandIndex=0,reply=null,lead=0,requests=0,accepted=0;
  for(let tick=0;tick<144*16;tick++){
    const now=tick*1000/144;
    if(!reply && commandIndex>=commands.length){
      const next=brain.nextCoin(world,body,coins,now);
      if(options.recover && brain.needsRoute(next,now)){
        const launch=coinLaunch(world,body);
        const target=brain.recoveryTarget(next,now);
        assert.deepEqual(target.spiderWeights,weights);
        const answer=worker({world,id:++requests,start:launch.start,target,mapVersion:1});
        assert.ok(!answer.error,answer.error);
        reply={answer,ready:tick+6};lead=launch.lead;
      }
    }
    if(reply && tick===reply.ready){
      const {answer}=reply;
      commands=adoptCoinRoute(world,body,coin,answer,lead)??[];
      if(commands.length)accepted++;
      if(!answer.reached)coins.afterMiss(coin,answer,now);
      commandIndex=0;reply=null;
    }
    if(reply){step(world,body,0);lead--;}
    else{
      const input=brain.act(world,body,coins.next(now),[],false);
      step(world,body,commandIndex<commands.length?commands[commandIndex++]:input);
    }
    for(const [l,t,r,b] of world.solids){
      const overlapX=Math.min(body.x+world.bodyWidth,r)-Math.max(l,body.x);
      const overlapY=Math.min(body.y+world.bodyHeight,b)-Math.max(t,body.y);
      assert.ok(Math.min(overlapX,overlapY)<.001,'crossed into a solid on tick '+tick);
    }
    if(coins.collect(world,body).length)return {seconds:tick/144,accepted};
  }
  return {seconds:Infinity,accepted};
}

test('Mica goes around a solid shelf to pick up a coin on its opposite side',()=>{
  const shelf=box(280,240,650,262);
  for(const x of [430,510]){
    assert.ok(chase([shelf],{x,y:275},2,{x,y:229}).seconds<5);
    assert.ok(chase([shelf],{x,y:240},0,{x,y:340}).seconds<5);
    assert.ok(chase([shelf],{x,y:275},2,{x,y:350}).seconds<1);
  }
});

test('Mica can leave the floor for a shelf or follow a screen wall vertically',()=>{
  assert.ok(chase([box(245,420,705,447)],{x:475,y:540},0,{x:475,y:408}).seconds<6);
  assert.ok(chase([],{x:11.5,y:455},-1,{x:15,y:75}).seconds<4);
  assert.ok(chase([],{x:948.5,y:130},1,{x:946,y:444}).seconds<4);
});

test('a stalled three-platform pursuit recovers using replayable neural motor commands',()=>{
  const steps=[box(145,405,330,430),box(330,282,530,300),box(542,167,695,190)];
  const start={x:70,y:540},goal={x:609,y:152};
  const result=chase(steps,start,0,goal,{recover:true,weights:{curiosity:0}});
  assert.ok(result.accepted>0);
  assert.ok(result.seconds<15);
});

test('a coin enclosed in a solid yields to the next coin and wakes after a geometry change',()=>{
  const world=buildWorld([box(240,300,450,380)],960,540,'spider');
  const body=place(world,{x:100,y:540},true),coins=new CoinTrail(),brain=createSpiderBrain();
  const inside=coins.add(330,340),outside=coins.add(180,530);
  assert.equal(brain.nextCoin(world,body,coins,0),outside);
  assert.equal(inside.retryAt,Infinity);
  coins.mapChanged();
  assert.equal(brain.nextCoin(buildWorld([],960,540,'spider'),body,coins,100),inside);
});
