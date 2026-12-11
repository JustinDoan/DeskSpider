import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {edges,validOutline} from '../dist/geometry.js';
import {buildWorld,firstContact,place,step,supportPoints} from '../dist/runner.js';
import {buriedCoin,CoinTrail} from '../dist/coins.js';
import {createSilkWeb} from '../dist/silk-web.js';
import {createSpiderBrain} from '../dist/spider-brain.js';
import {stableGeometry} from './stable_geometry.mjs';

const saved=JSON.parse(readFileSync(new URL('../runs/stepped-geometry/replay.json',import.meta.url)));
const ref=saved.reference;
const box=([x1,y1,x2,y2])=>({id:'panel',type:'box',mode:'solid',sides:[],x1,y1,x2,y2});
const simple=[box(ref.panel),{...box(ref.paragraph),id:'text'}];
const [l,t,r,b]=ref.panel;
const nx=Math.round((ref.notch[0]-l)*1000/(r-l)),ny=Math.round((ref.notch[3]+1-t)*1000/(b-t));
const oracle=[{...simple[0],outline:[[0,0],[nx,0],[nx,ny],[1000,ny],[1000,1000],[0,1000]]},
  ...ref.text.map(([x1,y1,x2],i)=>({id:'line'+i,type:'floor',x1,x2,y1,y2:y1}))];

function replay(labels){
  const w=buildWorld(labels,960,540,'spider');
  const x=280,coin={x,y:246},body=place(w,{x,y:150}),coins=new CoinTrail();
  coins.add(coin.x,coin.y);
  let picked=false;
  for(let i=0;i<144;i++){step(w,body,0);picked ||= coins.collect(w,body).length>0;}
  const foot=body.y+w.bodyHeight;
  const above=firstContact(w,{x:282,y:98},0,-45);
  const gap=firstContact(w,{x:282,y:64},0,25);
  return {picked,buried:buriedCoin(w,coin),foot,upBlocked:!!above,shortLineBlocks:!!gap};
}
test('the same falling spider collects the notch coin with oracle and detected outlines',()=>{
  const baseline=replay(simple);
  assert.equal(baseline.buried,true);assert.equal(baseline.picked,false);
  assert.equal(baseline.foot,200);assert.equal(baseline.upBlocked,true);
  for(const labels of [oracle,saved.labels]){
    const result=replay(labels);
    assert.equal(result.buried,false);assert.equal(result.picked,true);
    assert.ok(Math.abs(result.foot-258)<2);
    assert.equal(result.upBlocked,false);assert.equal(result.shortLineBlocks,false);
    const w=buildWorld(labels,960,540,'spider');
    assert.ok(Math.abs(firstContact(w,{x:140,y:65},0,22).at-84)<=2);
  }
});

test('Mica fastens silk inside the detected notch and keeps its anchor on a distant refresh',()=>{
  const labels=saved.labels,w=buildWorld(labels,960,540,'spider');
  const edge=w.supports.find(e=>Math.abs(e.at-258)<2 && e.min>215 && e.min<235);
  assert.ok(edge);
  const body=place(w,{x:265,y:edge.at},true),web=createSilkWeb(),brain=createSpiderBrain();
  const points=supportPoints(w,62);web.request();
  for(let i=0;i<144*20 && !web.hasHome;i++){
    const g=web.goal(w,body,true);const cmd=brain.act(w,body,g,points,true);
    if(!web.riding)step(w,body,cmd);web.advance(w,body);
  }
  assert.ok(web.hasHome);
  const pin=web.paths()[0].nodes[0];
  assert.ok(pin.x>226 && pin.x<318 && Math.abs(pin.y-edge.at)<.01);
  const refreshed=stableGeometry(labels,[{...box([750,10,800,20]),confidence:1}],960,.86,s=>s.x1>700);
  const w2=buildWorld(refreshed,960,540,'spider');web.goal(w2,body,true);web.advance(w2,body);
  assert.equal(web.paths()[0].nodes[0],pin);
  assert.ok(w2.supports.some(e=>e.owner===edge.owner && e.at===edge.at));
});

test('polygon winding preserves contact directions and internal seams are absent',()=>{
  const label=oracle[0],reverse={...label,outline:[...label.outline].reverse()};
  const key=e=>[e.axis,e.at,e.min,e.max,e.direction].join('/');
  assert.deepEqual(edges(label).map(key).sort(),edges(reverse).map(key).sort());
  assert.equal(edges(label).length,6);
  assert.ok(validOutline(label.outline));assert.ok(!validOutline([[0,0],[1000,0],[300,500],[0,1000]]));
  const prior={...label,confidence:.99};
  const full={...simple[0],id:'new',confidence:.99};
  assert.equal(stableGeometry([prior],[full],960,.86)[0].outline,undefined);
});

test('coins buried across a slice seam use distance to the exterior',()=>{
  const world=buildWorld(oracle,960,540,'spider');
  assert.ok(buriedCoin(world,{x:150,y:258}));
  assert.equal(buriedCoin(world,{x:226,y:258}),false);
});

test('a wrap change updates sibling ledges while distant supports keep their identity',()=>{
  const prior=saved.labels.filter(b=>b.type==='floor');
  const lines=prior.map(b=>({...b,x2:b.x2-10}));
  const panel=oracle[0];
  const refreshed=stableGeometry([...prior,panel],lines,960,.86,b=>b.y1<=85 && b.y2>=85 && b.x1<100);
  assert.ok(refreshed.includes(panel));
  assert.deepEqual(refreshed.filter(b=>b.type==='floor').map(b=>b.x2),lines.map(b=>b.x2));
});
