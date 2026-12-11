import test from 'node:test';
import assert from 'node:assert/strict';
import {buildWorld,place,supportPoints} from '../dist/runner.js';
import {createFlyHabitat} from '../dist/fly.js';
import {createSpiderBrain} from '../dist/spider-brain.js';
import {createSilkWeb} from '../dist/silk-web.js';
import {generator} from './spider_courses.mjs';

function roam(monitors,spawn,seconds=120){
  const primary=monitors[0],width=Math.max(...monitors.map(m=>m.x+m.width));
  const height=Math.max(...monitors.map(m=>m.y+m.height));
  const world=buildWorld([],width,height,'spider',{referenceWidth:primary.width,referenceHeight:primary.height,monitors});
  const body=place(world,{x:spawn.x*world.scale,y:spawn.y*world.scale},true);
  const web=createSilkWeb(generator(41021)),brain=createSpiderBrain(),points=supportPoints(world,77);
  for(let tick=0;tick<seconds*144;tick++){
    const goal=web.goal(world,body,true);
    if(!web.riding)web.move(world,body,brain.act(world,body,goal,points,true));
    web.advance(world,body);
  }
  return web.paths().filter(s=>s.district).map(s=>s.nodes.map(p=>({x:p.x/world.scale,y:p.y/world.scale})));
}

test('Mica starts one home after quiet roaming and reaches it on a three-monitor desktop with a wild fly',()=>{
  const width=1920,height=1040,monitors=[0,1,2].map(i=>({x:i*width,y:0,width,height}));
  const w=buildWorld([],width*3,height,'spider',{referenceWidth:width,referenceHeight:height,monitors});
  const b=place(w,{x:.9*w.width,y:w.height-1},true),points=supportPoints(w,77);
  const web=createSilkWeb(generator(18)),brain=createSpiderBrain(),flies=createFlyHabitat(42);
  assert.ok(flies.release(w,b));
  // Cursor/coin control and a disabled roam drive do not accrue the home timer.
  for(const [allowed,auto] of [[false,true],[true,false]]){
    for(let t=0;t<144*30;t++){web.goal(w,b,allowed,flies.fly,auto);web.advance(w,b,flies.fly);}
    assert.equal(web.homeStrands,0);assert.equal(web.building,false);
  }
  let first=-1;
  for(let t=0;t<144*60;t++){
    const g=web.goal(w,b,true,flies.fly);
    if(g && web.state==='Building her home web' && first===-1)first=t;
    if(!web.carrying)flies.advance(w,b,!g);
    if(!web.riding)web.move(w,b,brain.act(w,b,g,points,true,null,flies.fly));
    web.advance(w,b,flies.fly);
    if(!web.carrying && flies.collect(w,b))web.catchFly();
    if(web.hasHome)break;
  }
  assert.ok(first>=24*144-1 && first<40*144);
  assert.equal(web.homeStrands,3);
});

test('roaming Mica puts travel silk through the interior of a full HD work area',()=>{
  const w=1920,h=1040;
  const strands=roam([{x:0,y:0,width:w,height:h}],{x:w*.13,y:h-1});
  assert.ok(strands.some(nodes=>nodes.some(p=>p.x>.3*w && p.x<.7*w && p.y>.3*h && p.y<.7*h)));
});

test('travel silk can be built on a third desktop at its real virtual-screen offset',()=>{
  const w=1920,h=1040;
  const monitors=[0,1,2].map(i=>({x:i*w,y:0,width:w,height:h}));
  const strands=roam(monitors,{x:2.7*w,y:h-1});
  assert.ok(strands.some(nodes=>nodes.some(p=>p.x>2.25*w && p.x<3*w)));
});
