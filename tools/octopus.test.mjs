import test from 'node:test';
import assert from 'node:assert/strict';
import {octopus} from '../dist/octopus.js';
import {buildWorld, step, LEFT, RIGHT, CLIMB, JUMP} from '../dist/runner.js';

const suction=octopus.palette.indexOf(0x9de4cf);
const floor=(x1,x2,y)=>({type:'floor',x1,x2,y1:y,y2:y});
const wall=(x,y1,y2)=>({type:'wall',x1:x,x2:x,y1,y2});
function body(x,y,grounded){
  return {x,y,vx:0,vy:0,grounded,wall:0,lock:0,coyote:0,jumpBuffer:0,facing:1};
}
function cups(pixels,w,b){
  const points=[];
  for(let y=0;y<48;y++)for(let x=0;x<48;x++){
    if(pixels[y*48+x]===suction)points.push([x-24+b.x+w.bodyWidth/2,y-36+b.y+w.bodyHeight]);
  }
  return points;
}

test('the visible tentacle cups plant on a real ledge and stay in world space during a stride',()=>{
  const world=buildWorld([floor(78,120,96)],960,540,'octopus');
  const b=body(91,96-world.bodyHeight,true);
  const display=octopus.create(), pixels=display.frame(world,b,0);
  const planted=cups(pixels,world,b);
  assert.ok(planted.length>=3);
  assert.ok(planted.every(([x,y])=>x>=78 && x<=120 && Math.abs(y-96)<=1));
  b.x+=2;b.vx=26;
  assert.equal(display.frame(world,b,33),pixels);
  assert.deepEqual(cups(pixels,world,b),planted);
  const noLedge=buildWorld([],960,540,'octopus');
  assert.deepEqual(cups(display.frame(noLedge,b,66),noLedge,b),[]);
});

test('open air releases every cup and narrow shelves constrain the span of the grip',()=>{
  const world=buildWorld([floor(96,104,140)],960,540,'octopus');
  const b=body(91,140-world.bodyHeight,true),display=octopus.create();
  const narrow=cups(display.frame(world,b,10),world,b);
  assert.ok(narrow.length>0);
  assert.ok(narrow.every(([x,y])=>x>=96 && x<=104 && y===139));
  b.grounded=false;b.vy=-200;b.y-=6;
  assert.deepEqual(cups(display.frame(world,b,45),world,b),[]);
});

test('wall latches hold altitude, climb, release on steering away and allow a wall kick',()=>{
  const world=buildWorld([wall(180,40,400)],960,540,'octopus');
  const b=body(180-world.bodyWidth,205,false);
  b.wall=1;b.vy=45;
  for(let t=0;t<72;t++)step(world,b,RIGHT);
  assert.ok(Math.abs(205-b.y)<.01);
  const held=cups(octopus.create().frame(world,b,0),world,b);
  assert.ok(held.length>=1);assert.ok(held.every(([x])=>x===180));
  for(let t=0;t<80;t++)step(world,b,RIGHT|CLIMB);
  assert.ok(b.y<165);assert.ok(b.wall);
  const kicked={...b};
  step(world,kicked,RIGHT|JUMP);
  assert.ok(kicked.vx<0 && kicked.vy<0);
  const releaseY=b.y;
  for(let t=0;t<100;t++)step(world,b,LEFT);
  assert.ok(b.y>releaseY && b.wall===0);
});
