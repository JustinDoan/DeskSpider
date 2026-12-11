import assert from 'node:assert/strict';
import test from 'node:test';
import {catBehavior,catDestination,catFrame,catPounce} from '../dist/cat.js';
import {buildWorld,place,step,supportPoints} from '../dist/runner.js';
import {createCoinPlanner} from '../dist/coin-planner.js';
const floor=(x1,x2,y1)=>({type:'floor',x1,x2,y1,y2:y1});
const ledges=[floor(50,275,350),floor(192,260,294)];
const world=buildWorld(ledges,960,540,'cat');
function start(x=137){
  return {...place(world,{x,y:350},true),x:x-world.bodyWidth/2,y:350-world.bodyHeight};
}
test('Clover can land a pounce on a higher shelf at her own movement speed',()=>{
  assert.ok(world.speed<buildWorld(ledges,960,540).speed);
  const b=start(),target={x:207,y:294},plan=createCoinPlanner()(world,b,target,180,1);
  assert.equal(plan.navigation,'pounce');
  for(const cmd of plan.commands)step(world,b,cmd);
  assert.ok(b.grounded);
  assert.equal(b.y+world.bodyHeight,target.y);
  assert.ok(Math.abs(b.x+world.bodyWidth/2-target.x)<=16);
  assert.equal(catPounce(world,start(),{x:205,y:180}),null);
  assert.ok(catDestination(world,b,supportPoints(world),()=>.25));
});
test('Quiet wide surfaces allow sitting then sleeping; a moved support wakes her',()=>{
  const m=catBehavior(()=>.1),b=start();
  for(const [time,state] of [[0,'stand'],[700,'sit'],[1900,'loaf'],[2700,'sleep']]){
    m.update(world,b,time,null);
    assert.equal(m.state,state);
  }
  m.update(world,b,4700,null);assert.ok(m.ready);
  m.update(world,{...b,x:b.x+5},4800,null);assert.equal(m.state,'stand');
  const narrow=start(50);
  m.reset();m.update(world,narrow,0,null);m.update(world,narrow,3000,null);
  assert.equal(m.state,'stand');assert.ok(m.ready);
});
test('A nearby pointer triggers a directed swat once and movement interrupts it',()=>{
  const m=catBehavior(()=>0),b=start(),cursor={x:b.x-2,y:b.y};
  m.update(world,b,0,null);m.update(world,b,3000,cursor);
  m.update(world,b,3250,cursor);assert.equal(m.state,'swat');assert.equal(m.facing,-1);
  assert.equal(catFrame(b,3250,m),14);
  m.update(world,b,5000,cursor);assert.equal(m.state,'watch');
  m.update(world,b,5100,null);m.update(world,b,5200,cursor);m.update(world,b,5450,cursor);assert.equal(m.state,'swat');
  m.update(world,b,5460,cursor,true);assert.equal(m.state,'stand');
});
