import assert from 'node:assert/strict';
import test from 'node:test';
import {glider} from '../dist/glider.js';
import {buildWorld,step,DT,LEFT,RIGHT,JUMP} from '../dist/runner.js';
import {touchesCoin} from '../dist/coins.js';

const floor=(x1,x2,y1)=>({id:'f'+x1,type:'floor',x1,x2,y1,y2:y1});
const shelves=[floor(75,195,265),floor(353,457,305),floor(490,570,305)];
const start={x:160,y:248,vy:0,vx:0,facing:1,grounded:true,coyote:.075,jumpBuffer:0,lock:0,wall:0};

test('Kite can steer one launch to the far shelf or fold onto the nearer shelf',()=>{
  const w=buildWorld(shelves,960,540,'glider');
  for(const [fold,landingMin,landingMax] of [[Infinity,490,570],[198,353,457]]){
    const b={...start};let spread=0,landed=false;
    for(let i=0;i<600;i++){
      step(w,b,(i<fold?RIGHT:0)|(i===0?JUMP:0));
      if(i>=fold)assert.equal(b.gliding,false);
      if(b.gliding&&!b.grounded){assert.ok(b.vy>0);spread++;}
      if(b.grounded && i>2){landed=true;break;}
    }
    assert.ok(landed && spread>100);
    assert.equal(b.y+w.bodyHeight,305);
    assert.ok(b.x+w.bodyWidth/2>=landingMin && b.x+w.bodyWidth/2<=landingMax);
  }
});

test('A reverse input folds the wings before the new direction builds airspeed',()=>{
  const w=buildWorld([],960,540,'glider'),b={...start,grounded:false,vx:w.speed,vy:100,y:30};
  step(w,b,RIGHT);assert.equal(b.gliding,true);
  const y=b.y;
  step(w,b,LEFT);assert.equal(b.gliding,false);assert.ok(b.y>y);
  for(let t=0;t<36;t++)step(w,b,LEFT);
  assert.ok(b.vx<-.4*w.speed && b.gliding);
  const airborne={...b,vy:-100,grounded:false};
  glider.beforeMove(w,airborne,LEFT,DT);
  assert.equal(airborne.gliding,false);assert.equal(airborne.vy,-100);
});

test('Gliding routes replay a real landing or coin pickup in both directions',()=>{
  for(const mirror of [false,true]){
    const labels=mirror?shelves.map(e=>floor(960-e.x2,960-e.x1,e.y1)):shelves;
    const w=buildWorld(labels,960,540,'glider');
    const at={...start,x:mirror?960-start.x-w.bodyWidth:start.x,facing:mirror?-1:1};
    for(const target of [{x:510,y:305},{x:505,y:284,coinId:1}]){
      if(mirror)target.x=960-target.x;
      const plan=glider.directRoute(w,at,target,step);
      assert.ok(plan?.reached);
      const replay={...at};
      for(const cmd of plan.commands)step(w,replay,cmd);
      if(target.coinId){assert.ok(touchesCoin(w,replay,target));}
      else{
        assert.ok(replay.grounded);
        assert.ok(Math.abs(replay.x+w.bodyWidth/2-target.x)<=14);
        assert.equal(replay.y+w.bodyHeight,target.y);
      }
    }
  }
});

test('Kite cannot glide through a window divider',()=>{
  const divider={id:'barrier',type:'wall',x1:330,x2:330,y1:0,y2:540};
  const w=buildWorld([...shelves,divider],960,540,'glider');
  assert.equal(glider.directRoute(w,start,{x:510,y:305},step),null);
  const b={...start};
  for(let i=0;i<480;i++){
    step(w,b,RIGHT|(i===0?JUMP:0));
    assert.ok(b.x+w.bodyWidth<=330.00001);
  }
});

test('The indexed renderer caches poses and mirrors the gliding silhouette',()=>{
  const w=buildWorld([],960,540,'glider'),art=glider.create();
  const b={...start,grounded:false,vx:w.speed,vy:55,gliding:true};
  const right=art.frame(w,b,406,null),left=art.frame(w,{...b,facing:-1},406,null);
  assert.equal(right.length,48*48);
  assert.equal(art.frame(w,b,416,null),right);
  assert.ok(right.filter(x=>x>0).length>240);
  assert.ok(right.every(v=>v<glider.palette.length));
  assert.ok(right.slice(0,48).every(v=>v===0));
  for(let y=0;y<48;y++)for(let x=0;x<48;x++)assert.equal(right[y*48+x],left[y*48+47-x]);
  assert.notDeepEqual(art.frame(w,{...b,gliding:false},406,null),right);
});
