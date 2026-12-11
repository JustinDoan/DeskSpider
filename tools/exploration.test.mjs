import assert from 'node:assert/strict';
import test from 'node:test';
import {createExplorer} from '../dist/exploration.js';
import {planSender,planReceiver} from '../dist/plan-channel.js';
import {buildWorld,step,place} from '../dist/runner.js';
const floor=(x1,x2,y)=>({type:'floor',x1,x2,y1:y,y2:y});
test('exploration crosses open floor and climbs the staircase using replayable landings',()=>{
  const w=buildWorld([floor(288,385,480),floor(392,480,420),floor(492,599,360)],960,540,'cat');
  const b=place(w,{x:110,y:540},true),plan=createExplorer();
  const seen=new Set();
  for(let i=0;i<9;i++){
    const r=plan(w,b,{explore:true,scene:'stairs'});
    assert.ok(r.commands.length);
    for(const cmd of r.commands)step(w,b,cmd);
    assert.ok(b.grounded);assert.equal(b.y+w.bodyHeight,r.landing.y);
    seen.add(r.landing.y);for(let t=0;t<144;t++)step(w,b,0);
  }
  assert.ok(seen.has(360));assert.ok(seen.size>=3);
});
test('unchanged revisions reuse worker geometry and replacements arrive before planning',()=>{
  const sent=[];const send=planSender({postMessage:m=>sent.push(structuredClone(m))});
  const handler=planReceiver(w=>({width:w.width}),1);
  const w={width:52};send(w,{id:1,mapVersion:1});send(w,{id:2,mapVersion:1});
  send({width:75},{id:3,mapVersion:2});
  assert.ok(!('world' in sent[1]));assert.deepEqual(sent.map(m=>handler(m).width),[52,52,75]);
  assert.match(handler({id:4,mapVersion:3}).error,/out of date/);
});
