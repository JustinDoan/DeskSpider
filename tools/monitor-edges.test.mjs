import test from 'node:test';
import assert from 'node:assert/strict';
import {buildWorld,place,step,RIGHT,CLIMB} from '../dist/runner.js';
import {desktopTerrain} from '../dist/desktop-layout.js';
import {spiderCoinRoute} from '../dist/spider-coin-route.js';
import {standardWeights} from '../dist/spider-brain.js';
import {touchesCoin} from '../dist/coins.js';

const monitor=(x,y,width=960,height=540)=>({x,y,width,height});
const row=[monitor(0,0),monitor(960,0),monitor(1920,0)];
const virtual=(monitors)=>buildWorld([],Math.max(...monitors.map(m=>m.x+m.width)),
  Math.max(...monitors.map(m=>m.y+m.height)),'spider',{referenceWidth:960,referenceHeight:540,monitors});

test('offset and stacked work areas preserve exposed walls, open borders, taskbar gaps and missing corners',()=>{
  const {edges,seams,voids}=desktopTerrain([monitor(0,100),monitor(960,0),monitor(960,540)],1);
  assert.deepEqual(seams,[{axis:'x',at:960,min:100,max:640,direction:0}]);
  assert.deepEqual(voids,[[0,0,960,100],[0,640,960,1080]]);
  assert.ok(edges.some(e=>e.axis==='x' && e.at===960 && e.min===0 && e.max===100 && e.direction===-1));
  assert.ok(!edges.some(e=>e.axis==='y' && e.at===540));
  assert.deepEqual(desktopTerrain([monitor(0,0,960,500),monitor(0,540)],1).voids,[[0,500,960,540]]);
  const w=virtual([monitor(0,100),monitor(960,0),monitor(960,540)]);
  const spawn=place(w,{x:100,y:50});
  assert.ok(spawn.y>=100 || spawn.x>=960);
});

test('running crosses a monitor seam and deliberate climbing grips the same seam',()=>{
  const w=virtual(row), single=virtual(row.slice(0,1));
  assert.equal(w.width,2880);assert.equal(w.bodyWidth,single.bodyWidth);
  const walk=place(w,{x:930,y:540},true), grip={...walk};
  for(let i=0;i<160;i++){step(w,walk,RIGHT);step(w,grip,RIGHT|CLIMB);}
  assert.ok(walk.x>970);assert.equal(grip.spiderFace,1);assert.ok(grip.y<500);
});

function replay(world,body,coin){
  const plan=spiderCoinRoute(world,body,coin,standardWeights);
  assert.ok(plan.reached,'no pickup for '+JSON.stringify(coin));
  for(const cmd of plan.commands)step(world,body,cmd);
  assert.ok(touchesCoin(world,body,coin),'pickup must survive replay');
}

// Bounding boxes detected in the reported Discord screenshot, in source pixels.
const boxes=[[0,160,106,195,"solid"],[0,172,106,193,"solid"],[0,122,135,133,"solid"],[0,210,75,255,"solid"],[257,10,384,25,"solid"],[15,197,135,210,"solid"],[0,197,135,210,"solid"],[1030,214,1144,249,"solid"],[0,592,592,610,"solid"],[0,861,25,876,"solid"],[0,276,35,301,"solid"],[0,31,1278,1042,"enterable"],[0,477,52,490,"solid"],[1028,266,1262,309,"solid"],[0,776,311,791,"solid"],[0,278,33,291,"solid"],[1003,8,1032,23,"solid"],[0,158,137,257,"solid"]];
for(const mirror of [false,true])test('Discord open-space pickup by the '+(mirror?'left':'right')+' desktop edge',()=>{
  const width=1278,height=1042,flip=x=>mirror?width-x:x;
  const labels=boxes.map(([l,t,r,b,mode],i)=>({id:String(i),type:'box',mode,sides:[],
    x1:Math.min(flip(l),flip(r)),x2:Math.max(flip(l),flip(r)),y1:t,y2:b}));
  const w=buildWorld(labels,width,height,'spider',{referenceWidth:width,referenceHeight:height,monitors:[monitor(0,0,width,height)]});
  replay(w,place(w,{x:flip(690)*w.scale,y:936*w.scale}),{x:flip(1233)*w.scale,y:227*w.scale});
});

test('Mica can reach high coins on either side of an interior seam and run to a third screen',()=>{
  const w=virtual(row);
  for(const x of [920,1000,2250]){
    replay(w,place(w,{x:500,y:540},true),{x,y:x===2250?528:100});
  }
});
