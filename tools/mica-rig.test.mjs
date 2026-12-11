import test from 'node:test';
import assert from 'node:assert/strict';
import {footStep,legJoints,createMicaAnimator} from '../dist/mica-rig.js';
import {micaPose} from '../dist/spider.js';
import {buildWorld} from '../dist/runner.js';

test('planted toes stay still in world coordinates while the opposite legs recover',()=>{
  for(let leg=0;leg<8;leg++){
    let planted=0,lifted=0;
    for(let d=0;d<30;d+=.25){
      const a=footStep(d,leg),b=footStep(d+.25,leg);
      if(!a.lift && !b.lift){
        assert.ok(Math.abs(a.x+d-b.x-d-.25)<1e-9);planted++;
      }else if(a.lift>1)lifted++;
    }
    assert.ok(planted>60 && lifted>20);
  }
});

test('solved femur and tibia keep their lengths on reachable toe targets',()=>{
  for(const [pair,x] of [18,38,60,95].entries()){
    const [a,k,z,toe]=legJoints({x:[43,52,61,69][pair],y:50},{x,y:76},pair);
    const length=(p,q)=>Math.hypot(q.x-p.x,q.y-p.y);
    assert.ok(Math.abs(length(a,k)-[22,17,16,23][pair])<1e-6);
    assert.ok(Math.abs(length(k,z)-[24,20,19,25][pair])<1e-6);
    assert.deepEqual(toe,{x,y:76});
  }
});

test('out-of-reach or fully folded toes stay inside the two-link reach envelope',()=>{
  const hip={x:61,y:50};
  for(const toe of [{x:264,y:150},{x:64.5,y:56.5}]){
    const [a,k,z]=legJoints(hip,toe,2);
    assert.ok(Math.abs(Math.hypot(k.x-a.x,k.y-a.y)-16)<1e-6);
    assert.ok(Math.abs(Math.hypot(z.x-k.x,z.y-k.y)-19)<1e-6);
  }
});

test('rope sway, reversed bead order and a corner preserve her planted side at 30 and 144 Hz',()=>{
  for(const fps of [30,144]){
    const w=buildWorld([],960,540,'spider'),animate=createMicaAnimator();
    const b={x:100,y:150,vx:0,vy:0,spiderOnSilk:true};
    let previous,firstHead,lastHead;
    for(let i=0;i<fps*3;i++){
      const t=i/fps,angle=.89+Math.min(1,Math.max(0,t-1))*1.05+.012*Math.sin(i*2);
      const dx=Math.cos(angle),dy=Math.sin(angle);
      const speed=t<1.7?45:t<2?0:-45;
      b.x+=dx*speed/fps;b.y+=dy*speed/fps;b.vx=dx*speed;b.vy=dy*speed;
      const cx=b.x+w.bodyWidth/2,cy=b.y+w.bodyHeight/2;
      const nodes=[{x:cx-70*dx,y:cy-70*dy},{x:cx+70*dx,y:cy+70*dy}];
      if(i%2)nodes.reverse();
      const frame=animate(w,b,i%2?5:0,t*1000,nodes),k=72;
      const nx=frame[k+4]-frame[k],ny=frame[k+5]-frame[k+1],len=Math.hypot(nx,ny);
      if(previous)assert.ok((nx*previous.x+ny*previous.y)/len>.94,'torso rolled between frames');
      previous={x:nx/len,y:ny/len};
      const along=(frame[k+2]-frame[k])*dx+(frame[k+3]-frame[k+1])*dy;
      if(!i)firstHead=Math.sign(along);
      lastHead=Math.sign(along);
    }
    assert.equal(lastHead,-firstHead,'deliberately reversing turns her head');
  }
});

test('legs fit all contact orientations, deform with silk, and yield to pounces, rest and prey handling',()=>{
  const w=buildWorld([],960,540,'spider');
  const anim=createMicaAnimator();
  const b={x:100,y:540-w.bodyHeight,vx:25,vy:0,grounded:true,facing:1};
  for(let i=0;i<8;i++){
    const p={...b,grounded:i<2,spiderFace:i<2?0:i<4?2:i<6?1:-1,facing:i%2?-1:1,spiderAlong:i%2?1:-1,vy:i>=4?30:0};
    const frame=anim(w,p,micaPose(p,0),0);
    assert.equal(frame.length,150);
    assert.ok(frame.every(v=>v>0 && v<128));
  }
  const p={...b,grounded:false,spiderOnSilk:true},cy=b.y+w.bodyHeight/2;
  const nodes=[{x:60,y:cy},{x:175,y:cy}];
  const flat=anim(w,p,0,20,nodes);nodes[1].y+=10;
  assert.notDeepEqual(flat,anim(w,p,0,30,nodes));
  for(const action of [{grounded:false,vy:-65},{spiderWrapping:true},{spiderTying:true},{spiderLand:1},{vx:0}]){
    const actor={...b,...action};assert.equal(anim(w,actor,micaPose(actor,500),500),null);
  }
});
