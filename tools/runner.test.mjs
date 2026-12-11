import test from 'node:test';
import assert from 'node:assert/strict';
import { buildWorld, place, route, step, fitBody, TICK_RATE, RIGHT, JUMP, CLIMB, CUT_JUMP, LEFT } from '../dist/runner.js';

const ticks90 = count => Math.round(count*TICK_RATE/90);

function solid(x1,y1,x2,y2) { return { type:'box',mode:'solid',x1,y1,x2,y2,sides:[] }; }
const wall = { type:'wall',x1:480,y1:100,x2:480,y2:540 };

test('swept collisions prevent a fast frame from tunneling through a thin wall',()=>{
  const world=buildWorld([wall],960,540);
  const pip=place(world,{x:463,y:420});
  pip.vx=2400;
  pip.lock=.15;
  step(world,pip,RIGHT);
  assert.equal(pip.x+world.bodyWidth,480);
  assert.equal(pip.wall,1);
});

test('Pip can climb and kick away from a wall',()=>{
  const world=buildWorld([wall],960,540);
  const pip=place(world,{x:448,y:540},true);
  for(let i=0;i<ticks90(70);i++)step(world,pip,RIGHT);
  assert.equal(pip.x+world.bodyWidth,480);
  step(world,pip,RIGHT|JUMP);
  for(let i=0;i<ticks90(100);i++)step(world,pip,RIGHT|CLIMB);
  assert.ok(pip.y<360 && pip.wall===1);
  step(world,pip,RIGHT|JUMP);
  assert.ok(pip.vx<0 && pip.vy<0);
});

test('an enterable box leaves the inside free and respects a blocked side',()=>{
  const room={ ...solid(468,250,580,540),mode:'enterable',sides:['right'] };
  const world=buildWorld([room],960,540);
  const pip=place(world,{x:430,y:540},true);
  for(let i=0;i<ticks90(100);i++)step(world,pip,RIGHT);
  assert.equal(pip.x+world.bodyWidth,580);
});

test('route commands replay to the same landing through a series of tall jumps',()=>{
  const platforms=[
    solid(47,493,224,524),solid(179,418,344,491),solid(324,351,490,430),
    solid(473,283,631,351),solid(623,215,818,301),solid(788,145,920,210),
  ];
  const world=buildWorld(platforms,960,540);
  const pip=place(world,{x:112,y:493},true);
  const path=route(world,pip,{x:850,y:145});
  assert.ok(path.reached && path.commands.length>100);
  for(const input of path.commands)step(world,pip,input);
  assert.equal(pip.y+world.bodyHeight,145);
  assert.equal(pip.x+world.bodyWidth/2,path.landing.x);
});

test('a destination behind an unbroken wall falls back to the reachable side',()=>{
  const world=buildWorld([{ ...wall,y1:0 }],960,540);
  const pip=place(world,{x:225,y:540},true);
  const path=route(world,pip,{x:739,y:540},160);
  assert.equal(path.reached,false);
  assert.ok(path.landing.x+world.bodyWidth/2<=480);
});

test('Pip can rebase when a changed desktop puts a solid region through him',()=>{
  const empty=buildWorld([],960,540);
  const pip=place(empty,{x:190,y:540},true);
  const world=buildWorld([solid(145,410,254,540)],960,540);
  const moved=fitBody(world,pip);
  assert.ok(moved.x+world.bodyWidth<=145 || moved.x>=254 || moved.y+world.bodyHeight<=410);
});


test('a tapped jump clears a low ledge and a held jump clears Switchyard steps',()=>{
  const world=buildWorld([],960,540);
  const height=cut=>{
    const pip=place(world,{x:250,y:540},true);
    const floor=pip.y;
    let peak=0;
    for(let tick=0;tick<ticks90(100);tick++) {
      step(world,pip,(tick===0 ? JUMP : 0)|(tick===ticks90(cut) ? CUT_JUMP : 0));
      peak=Math.max(peak,floor-pip.y);
    }
    return peak;
  };
  assert.ok(height(4)>27 && height(4)<49);
  assert.ok(height(-1)>84 && height(-1)<96);
});

test('ground acceleration, reversal and a buffered landing work at the slower pace',()=>{
  const world=buildWorld([],960,540);
  const pip=place(world,{x:400,y:540},true);
  for(let i=0;i<ticks90(15);i++)step(world,pip,RIGHT);
  assert.equal(pip.vx,178);
  for(let i=0;i<ticks90(6);i++)step(world,pip,LEFT);
  assert.ok(pip.vx<0);
  pip.y=world.height-world.bodyHeight-3;
  pip.grounded=false;pip.coyote=0;pip.vy=140;
  step(world,pip,JUMP);
  for(let i=0;i<ticks90(5);i++)step(world,pip,0);
  assert.ok(pip.vy<0 && !pip.grounded && pip.jumpBuffer===0);
});

test('a moving support carries the rider while a fixed barrier blocks the transfer',()=>{
  const initial={...solid(110,310,200,340),id:'source'};
  const old=buildWorld([initial],960,540);
  const pip=place(old,{x:170,y:310},true);
  const target={...solid(160,290,250,320),id:'target'};
  const ride={dx:50,dy:-20,owner:target.id};
  const next=fitBody(buildWorld([target],960,540),pip,ride);
  assert.equal(next.x,pip.x+50);
  assert.equal(next.y,pip.y-20);
  assert.equal(next.grounded,true);
  const distant={...solid(170,310,260,340),id:'other'};
  const barrier={type:'wall',id:'fixed',x1:200,x2:200,y1:100,y2:400};
  const stopped=fitBody(buildWorld([distant,barrier],960,540),pip,{dx:60,dy:0,owner:distant.id});
  assert.ok(stopped.x+old.bodyWidth<=200);
  const empty=buildWorld([],960,540);
  const released=fitBody(empty,pip);
  assert.equal(released.grounded,false);
  step(empty,released,0);
  assert.ok(released.y>pip.y && released.vy>0);
});
