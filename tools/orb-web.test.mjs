import test from 'node:test';
import assert from 'node:assert/strict';
import {buildWorld,place,supportPoints} from '../dist/runner.js';
import {createSpiderBrain} from '../dist/spider-brain.js';
import {createSilkWeb} from '../dist/silk-web.js';
import {choosePocket,designOrb,settleOrb} from '../dist/orb-web.js';
import {snagSilk} from '../dist/fly.js';
import {generator} from './spider_courses.mjs';

const line=(x,y,dx,dy)=>({district:{},end:{},quietId:13,
  nodes:Array.from({length:33},(_,i)=>({x:x+dx*i/32,y:y+dy*i/32}))});
const rails=[line(150,60,0,310),line(374,60,0,310)];
const world=labels=>buildWorld(labels,960,540,'spider');
const choice=(w,age)=>choosePocket(w,{x:100,y:300},rails,age);

test('a large orb needs old, clear space and two travel lines on the same monitor',()=>{
  assert.equal(choice(world([]),()=>145),null);
  const plan=choice(world([]),()=>450);
  assert.ok(plan.short>200);
  assert.equal(choice(world([{type:'floor',id:'row',x1:0,x2:500,y1:210,y2:210}]),()=>450),null);
  const w=world([]);w.workAreas=[{x1:0,x2:280,y1:0,y2:540},{x1:280,x2:960,y1:0,y2:540}];
  assert.equal(choice(w,()=>450),null);
  assert.equal(choosePocket(world([]),{x:200,y:250},rails,()=>450,[plan.box]),null);
});

test('the spiral shares real radial knots, tracks moving supports and can snag prey',()=>{
  const plan=choice(world([]),()=>450);
  const [a,b,c,d]=plan.pins;
  const join=(p,q)=>line(p.x,p.y,q.x-p.x,q.y-p.y);
  const o=designOrb(plan,join(a,b),join(c,d),1);
  const strands=o.steps.map(s=>s.line).filter(Boolean);
  const radii=new Set(strands.filter(s=>s.kind===8).flatMap(s=>s.nodes));
  const turns=strands.filter(s=>s.kind===9);
  assert.equal(turns.length,o.turns*o.spokes-1);
  for(const s of turns){
    assert.ok(radii.has(s.nodes[0]) && radii.has(s.nodes.at(-1)));
  }
  const v=turns.at(-1),p=v.nodes[1];
  assert.equal(snagSilk(world([]),{x:p.x-2,y:p.y},{x:p.x+2,y:p.y,age:1},[v]).strand,v);
  const x=o.hub.x,tie=a.host.nodes[a.index];tie.x+=4;
  for(let i=0;i<90;i++)settleOrb(o,1);
  assert.ok(o.hub.x>x+.5 && o.hub.x<x+2);
  tie.x-=4;
});

function court(){
  let w=world([]),b=place(w,{x:350,y:540},true);
  const web=createSilkWeb(generator(17)),brain=createSpiderBrain(),pts=supportPoints(w,62);
  function run(seconds,until=()=>false){
    for(let i=0;i<144*seconds;i++){
      const g=web.goal(w,b,true);
      if(!web.riding)web.move(w,b,brain.act(w,b,g,pts,true));
      web.advance(w,b);
      if(i%24===0 && until())return true;
    }
    return false;
  }
  return {w,web,b,run};
}

test('Mica pays out individual strands, pauses on local activity and returns to her unfinished orb',()=>{
  const {w,web,run}=court();
  assert.ok(run(170,()=>web.quietStats.stitches>=6));
  const prior=web.quietStats.stitches,line=web.paths().find(s=>s.orb);
  assert.ok(web.holdsStrand(line));
  assert.ok([...web.captureStrands()].includes(line));
  web.observeChange(w,box=>box.x1>800);
  assert.equal(web.state,'Weaving a capture web');
  web.observeChange(w,()=>true);
  run(21);
  assert.equal(web.quietStats.stitches,prior);
  assert.ok(run(160,()=>web.quietStats.completedOrbs>0));
  assert.ok(web.holdsStrand(line));
  const p=line.nodes[Math.floor(line.nodes.length/2)];
  web.dragPointer(w,{x:p.x-3,y:p.y},true);
  assert.ok(web.dragPointer(w,{x:p.x+3,y:p.y},true));
  assert.ok(!web.holdsStrand(line));
  web.removeSilk();assert.equal(web.quietStats.orbs,0);
});

test('a window through the capture area invalidates the web on refresh',()=>{
  const {web,b,run}=court();
  assert.ok(run(180,()=>web.quietStats.stitches>4));
  const strand=web.paths().find(s=>s.orb),p=strand.nodes[Math.floor(strand.nodes.length/2)];
  web.goal(world([{type:'box',mode:'solid',id:'window',x1:p.x-6,y1:p.y-6,x2:p.x+6,y2:p.y+6}]),b,true);
  assert.ok(!web.holdsStrand(strand));
  assert.equal(web.quietStats.orbs,0);
});
