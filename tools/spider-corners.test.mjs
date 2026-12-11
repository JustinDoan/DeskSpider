import test from 'node:test';
import assert from 'node:assert/strict';
import {buildWorld,place,step,LEFT,RIGHT,CLIMB,JUMP} from '../dist/runner.js';
import {buriedCoin,touchesCoin} from '../dist/coins.js';
import {createSpiderBrain} from '../dist/spider-brain.js';
import {micaPose,encodePounce,ROUND_EDGE,DESCEND} from '../dist/spider.js';

const box=(l,t,r,b)=>({id:'shelf',type:'box',mode:'solid',x1:l,y1:t,x2:r,y2:b});
test('Mica rounds either bottom lip and follows the underside to the opposite face',()=>{
  const w=buildWorld([box(240,330,460,360)],960,540,'spider');
  for(const mirror of [false,true]){
    const goal={x:mirror?465:235,y:351,coinId:1};
    const b=place(w,{x:mirror?228.5:471.5,y:363});
    b.spiderFace=mirror?1:-1;
    const brain=createSpiderBrain();
    let switches=0,tick=0,last;
    for(;tick<650 && !touchesCoin(w,b,goal);tick++){
      step(w,b,brain.act(w,b,goal,[],false));
      const orientation=micaPose(b,tick*1000/144)%8;
      if(last!==undefined && last!==orientation)switches++;
      last=orientation;
    }
    assert.ok(tick<650,'coin pickup timed out');
    assert.ok(switches<=6,'oscillated at the lip');
  }
});
test('a coin exposed only outside the desktop is inaccessible',()=>{
  const w=buildWorld([box(0,330,220,360)],960,540,'spider');
  assert.equal(buriedCoin(w,{x:2,y:351}),true);
  assert.equal(buriedCoin(w,{x:2,y:357}),false);
  assert.equal(buriedCoin(w,{x:218,y:351}),false);
});

test('a pounce out of a ceiling and wall junction clears the adjacent face',()=>{
  for(const mirror of [false,true]){
    const rect=(l,t,r,b)=>box(mirror?960-r:l,t,mirror?960-l:r,b);
    const w=buildWorld([rect(120,255,228,269),rect(121,280,186,293)],960,540,'spider');
    const b=place(w,{x:mirror?762.5:197.5,y:282});
    b.spiderFace=2;b.wall=mirror?1:-1;
    const startX=b.x;
    for(let tick=0;tick<12;tick++){
      const pulse=tick%4===0?JUMP|encodePounce(.52,1):0;
      step(w,b,(mirror?RIGHT:LEFT)|CLIMB|pulse);
      assert.equal(b.spiderFace,0,'immediately regripped at the launch corner');
    }
    assert.ok(Math.abs(startX-b.x)>w.bodyWidth/2);
    assert.ok(b.y>293);
  }
});

test('a slightly lower adjacent shelf takes the landing without regripping the hidden lip',()=>{
  const w=buildWorld([box(100,350.8,201,370),box(220,350,400,368)],960,540,'spider');
  const b=place(w,{x:220-w.bodyWidth/2,y:350.8});
  b.grounded=true;
  for(let tick=0;tick<24;tick++){
    step(w,b,LEFT|ROUND_EDGE|DESCEND);
    assert.equal(b.grounded,true);
  }
  assert.ok(b.x<220-w.bodyWidth-8);
});
test('she crawls sideways out of a body-height slot before jumping again',()=>{
  const w=buildWorld([box(0,0,960,42),box(15,28,40,52),box(8,55,42,63)],960,540,'spider');
  const b=place(w,{x:40+w.bodyWidth/2,y:55});
  b.grounded=true;
  let flips=0,last=0;
  for(let tick=0;tick<32;tick++){
    step(w,b,tick%4===0?JUMP|encodePounce(0,1):DESCEND);
    const orientation=micaPose(b,tick*1000/144)%8;
    if(orientation!==last)flips++;
    last=orientation;
  }
  assert.ok(b.x>=42 && b.y>42);
  assert.ok(flips<=2);
});
