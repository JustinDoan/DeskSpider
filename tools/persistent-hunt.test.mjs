import assert from 'node:assert/strict';
import test from 'node:test';
import {buildWorld,place} from '../dist/runner.js';
import {chooseForaging,decisionTicks,persistentHunt,EXPAND} from '../dist/persistent-hunt.js';

test('a long hover gives one traffic vote and moving a window clears only local sightings',()=>{
  const world=buildWorld([],1920,1080,'spider'),body=place(world,{x:70,y:world.height},true);
  const observations=[],policy=persistentHunt(obs=>{observations.push(obs);return EXPAND;});
  const a={x:10,y:100},b={x:250,y:100},fly={x:90,y:100,id:7};
  const sample=(t,f)=>policy.decide(world,body,f,t,null,()=>[],()=>50);
  for(let t=0;t<=decisionTicks;t++)assert.equal(sample(t,fly),EXPAND);
  assert.equal(observations.length,2);
  assert.equal(policy.traffic(a,b,1,decisionTicks),1);
  const deep={x:400,y:350,id:8};
  sample(decisionTicks+144,deep);
  policy.change(world,r=>r.x1<120/world.scale);
  assert.equal(policy.traffic(a,b,1,decisionTicks+144),0);
  assert.equal(policy.traffic({x:320,y:350},{x:500,y:350},1,decisionTicks+144),1);
  policy.clear();
  assert.equal(policy.traffic({x:320,y:350},{x:500,y:350},1,0),0);
});

test('completed material contributes to the policy observation on the occupied monitor',()=>{
  const monitors=[0,1].map(i=>({x:1920*i,y:0,width:1920,height:1080}));
  const w=buildWorld([],3840,1080,'spider',{referenceWidth:1920,referenceHeight:1080,monitors});
  const b=place(w,{x:w.width*.8,y:w.height},true),samples=[];
  const policy=persistentHunt(obs=>{samples.push(obs);return 0;});
  const silk=[{nodes:[{x:w.width*.1,y:50},{x:w.width*.4,y:80}]}];
  policy.decide(w,b,null,0,true,()=>silk,()=>40);
  assert.equal(samples[0][2],0);
  silk.push({nodes:[{x:w.width*.55,y:100},{x:w.width*.95,y:110}]});
  policy.decide(w,b,null,decisionTicks,true,()=>silk,()=>46);
  assert.ok(samples[1][2]>=.15);
  assert.equal(samples[1][3],1/24);
});

test('the availability mask matches training when there is no prey or established net',()=>{
  const obs=Array(12).fill(0);
  const actor=[{weight:[Array(12).fill(0)],bias:[0]},
    {weight:[[0],[0],[0],[0]],bias:[0,1,5,4]}];
  assert.equal(chooseForaging(obs,actor,null,true),1);
  assert.equal(chooseForaging(obs,actor,()=>.999,true),1);
  obs[1]=obs[3]=1;
  assert.equal(chooseForaging(obs,actor,null,true),3);
  obs[4]=1;
  assert.equal(chooseForaging(obs,actor,null,true),2);
});

test('switching foraging modes keeps silk and immediately switches the strategy',()=>{
  const world=buildWorld([],960,540,'spider'),body=place(world,{x:100,y:world.height},true);
  let calls=0;
  const policy=persistentHunt(()=>{calls++;return EXPAND;});
  const silk=[{nodes:[{x:0,y:60},{x:200,y:120}]}];
  const decide=t=>policy.decide(world,body,null,t,true,()=>silk,()=>40);
  policy.setEnabled(false);
  assert.equal(decide(100),0);
  policy.setEnabled(true);
  assert.equal(decide(101),EXPAND);
  policy.setEnabled(false);
  assert.equal(decide(102),0);
  assert.equal(calls,1);
  assert.equal(silk[0].nodes[1].x,200);
});
