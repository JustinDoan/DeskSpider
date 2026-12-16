import test from 'node:test';
import assert from 'node:assert/strict';
import {buildWorld,place,step,supportPoints} from '../dist/runner.js';
import {createSpiderBrain} from '../dist/spider-brain.js';
import {createDragline,createSilkWeb} from '../dist/silk-web.js';

function map(...xs){
  const labels=xs.map(x=>({id:Math.random(),type:'box',mode:'enter',sides:['left','right','top','bottom'],
    x1:x,x2:x+100,y1:100,y2:540}));
  return Object.assign(buildWorld(labels,960,540,'spider'),{preserveSilk:true});
}

test('Mac bridges return with the window, unless explicitly cleared',()=>{
  const d=createDragline(),w=map(100,380);
  d.reconcile(w);
  const pin=x=>({x,y:300,wall:true,edge:w.clingEdges.find(e=>e.axis==='x' && e.at===x)});
  const a=pin(200),z=pin(380);
  const nodes=Array.from({length:21},(_,i)=>({x:200+i*9,y:300,ox:200+i*9,oy:300,pinned:i===0 || i===20}));
  const s={anchor:a,end:z,edge:a.edge,lengths:Array(20).fill(9),nodes,quiet:0};
  d.addBridge(w,s);
  for(let i=0;i<4;i++){
    d.reconcile(map(100));assert.equal(d.threads.length,0);
    d.reconcile(map(100,380));assert.equal(d.threads[0],s);
  }
  d.reconcile(map());d.clear();d.reconcile(w);assert.equal(d.threads.length,0);
});

test('Mac restores a travel bridge only when its entire span is clear again',()=>{
  const d=createDragline(),w=map();
  d.reconcile(w);
  const anchor={x:350,y:0,ceiling:true,edge:w.clingEdges.find(e=>e.axis==='y')};
  const end={x:350,y:540,edge:w.supports[0]};
  const strand={anchor,end,edge:anchor.edge,district:{},nodes:[
    {x:350,y:0,pinned:true},{x:350,y:270},{x:350,y:540,pinned:true}]};
  d.addBridge(w,strand);
  for(const next of [map(300),map(300)]){d.reconcile(next);assert.equal(d.threads.length,0);}
  d.reconcile(map());assert.equal(d.threads[0],strand);
});

test('Mac loose ends fade and expire',()=>{
  const d=createDragline(),w=map(),b=place(w,{x:500,y:540},true);
  d.reconcile(w);
  const a={x:100,y:540,edge:w.supports.find(e=>e.at===540)};
  d.keepLoose(w,a,[a,{x:160,y:480}]);
  for(let i=0;i<300;i++)d.settle(w,b);
  assert.ok(d.threads[0].opacity>0 && d.threads[0].opacity<1);
  for(let i=0;i<60;i++)d.settle(w,b);
  assert.equal(d.threads.length,0);
});

test('Mac home survives a 20 second loss of its wall during construction and after completion',()=>{
  let w=map(300),b=place(w,{x:455,y:540},true);
  const web=createSilkWeb(()=>.5),brain=createSpiderBrain(),points=supportPoints(w,62);
  function advance(){
    const goal=web.goal(w,b,true);
    if(!web.riding)step(w,b,brain.act(w,b,goal,points,true));
    web.advance(w,b);
  }
  web.request();
  for(let i=0;i<144*15 && !web.paths().some(s=>!s.live);i++)advance();
  const first=web.paths().find(s=>!s.live)?.nodes;
  assert.ok(first && web.building);
  w=map();
  for(let i=0;i<144*20;i++)web.goal(w,b,true);
  assert.ok(!web.building && web.paths().some(s=>s.nodes===first));
  w=map(300);
  for(let i=0;i<144*25 && !web.hasHome;i++)advance();
  assert.ok(web.hasHome && web.paths().some(s=>s.nodes===first));
  for(const next of [map(),map(300)]){web.goal(next,b,true);assert.ok(web.hasHome && web.paths().some(s=>s.nodes===first));}
});
