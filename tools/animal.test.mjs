import test from 'node:test';
import assert from 'node:assert/strict';
import {desktopMotor,actor} from './animal/desktop.mjs';
import {createSession} from './persistent_session.mjs';
import {EXPAND,HUNT} from '../dist/persistent-hunt.js';

test('desktop policy sees one finite state per motor stride, including first and last',()=>{
  const animal=desktopMotor();
  const session=createSession(917,5,12,true,null,true,{animal});
  let n=0,step=session.run();
  while(!step.done){
    assert.equal(step.obs.length,32);
    assert.ok(step.obs.every(x=>Number.isFinite(x)&&Math.abs(x)<=1));
    step=session.run(n++%16);
    assert.ok(Number.isFinite(step.reward));
  }
  assert.equal(n,96);
  assert.deepEqual(animal.counts,Array(16).fill(6));
  assert.equal(session.metrics().decisions.reduce((a,b)=>a+b),2);
});
test('pending construction lasts exactly one strategy decision',()=>{
  const motor=desktopMotor({rememberBuild:true});
  motor.select(13);motor.select(3);
  assert.equal(motor.mode(),EXPAND);
  assert.equal(motor.mode(),HUNT);
  assert.throws(()=>motor.select(16));
});
test('actor adapter applies tanh and excludes a critic output',()=>{
  const layers=[{weight:[Array(32).fill(1)],bias:[0]},
    {weight:Array.from({length:16},(_,i)=>[i]),bias:Array(16).fill(0)}];
  const choose=actor({species:'mica',version:1,layers});
  assert.equal(choose(Array(32).fill(1)),15);
  assert.equal(choose(Array(32).fill(-1)),0);
  assert.throws(()=>actor({species:'mica',version:2,layers}));
});
