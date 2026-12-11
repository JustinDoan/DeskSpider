import test from 'node:test';
import assert from 'node:assert/strict';
import {buildWorld,place,step,supportPoints,JUMP,LEFT,RIGHT,CLIMB} from '../dist/runner.js';
import {createSpiderBrain,standardWeights,readWeights} from '../dist/spider-brain.js';
import {CoinTrail,touchesCoin} from '../dist/coins.js';

const shelf=(x1,y1,x2,id)=>({id,type:'box',mode:'solid',x1,y1,x2,y2:y1+20});
function encounter(gap,rise,mirror,overrides={},flat=false){
  const lip=442,edge=lip+gap;
  const labels=flat?[]:[shelf(57,376,lip,'launch'),shelf(edge,376-rise,edge+190,'landing')];
  if(mirror)for(const l of labels)[l.x1,l.x2]=[960-l.x2,960-l.x1];
  const flip=x=>mirror?960-x:x;
  const world=buildWorld(labels,960,540,'spider');
  const body=place(world,{x:flip(375),y:flat?540:376},true);
  const coin={x:flip(edge+34),y:(flat?540:376-rise)-8};
  const brain=createSpiderBrain({...standardWeights,...overrides});
  let firstJump=-1,firstSight=-1,firstHit=-1,landed=false,jumpsBeforeHit=0,fellBelowLaunch=false;
  for(let i=0;i<144*6;i++){
    const command=brain.act(world,body,coin,[],false);
    if(firstSight<0 && brain.sight>.01)firstSight=i;
    if(firstJump<0 && (command&JUMP))firstJump=i;
    if(firstHit<0 && (command&JUMP))jumpsBeforeHit++;
    step(world,body,command);
    if(firstHit<0 && !flat && body.y+world.bodyHeight>377)fellBelowLaunch=true;
    if(firstHit<0 && touchesCoin(world,body,coin))firstHit=i;
    if(!flat && body.grounded && Math.abs(body.y+world.bodyHeight-(376-rise))<1)landed=true;
  }
  return {firstJump,firstHit,firstSight,landed,jumpsBeforeHit,fellBelowLaunch,delay:firstJump-firstSight,body};
}
const trials=[];
for(const gap of [24,48,64])for(const rise of [24,49])for(const mirror of [false,true])trials.push([gap,rise,mirror]);
test('programmed connections drive mirrored gap pursuits and stable landings',()=>{
  for(const t of trials){
    const r=encounter(...t);
    assert.ok(r.firstHit>=0 && r.landed,JSON.stringify({t,...r}));
    assert.ok(r.delay>0);
  }
});
test('silencing jump preserves approach but prevents gap crossings',()=>{
  for(const t of trials){
    const r=encounter(...t,{launch:0});
    assert.equal(r.firstJump,-1);assert.equal(r.firstHit,-1);
    assert.ok(Math.abs(r.body.x-(t[2]?960-375:375))>15);
  }
});
test('a single stronger sensory connection shortens the time from sighting to launch',()=>{
  const a=encounter(48,49,false),b=encounter(48,49,false,{excitation:.18});
  assert.ok(a.delay>b.delay && b.delay>0,JSON.stringify([a,b]));
  assert.ok(b.firstHit>=0);
});
test('a flat target settles after contact and no target produces no movement',()=>{
  const r=encounter(20,0,false,{},true);
  assert.ok(r.firstHit>=0);assert.equal(r.body.grounded,true);
  assert.ok(Math.abs(r.body.vx)<1);
  const w=buildWorld([],960,540,'spider'),b=place(w,{x:100,y:540},true),brain=createSpiderBrain();
  for(let i=0;i<144;i++)assert.equal(brain.act(w,b,null,[],false),0);
});
test('unprompted roaming alternates short crawls with long hops, visits raised ledges and pauses',()=>{
  const w=buildWorld([shelf(190,482,364,'perch')],960,540,'spider'),b=place(w,{x:120,y:540},true);
  const brain=createSpiderBrain(),points=supportPoints(w,62);
  let still=0,climbed=false,firstMove=-1,run=0,crawls=0,hops=0,launch=null,wait=0,longest=0;
  const total=144*240;
  for(let i=0;i<total;i++){
    const x=b.x,y=b.y,wasAttached=b.grounded || b.spiderFace;
    step(w,b,brain.act(w,b,null,points,true));
    const delta=Math.hypot(b.x-x,b.y-y),attached=b.grounded || b.spiderFace;
    if(delta<.01){
      still++;longest=Math.max(longest,++wait);
      if(run>8 && run<45)crawls++;
      run=0;
    }else{run+=delta;wait=0;if(firstMove<0)firstMove=i;}
    if(wasAttached && !attached)launch={x,y};
    if(attached && launch){if(Math.hypot(b.x-launch.x,b.y-launch.y)>95)hops++;launch=null;}
    if(b.grounded && b.y+w.bodyHeight<500)climbed=true;
  }
  assert.ok(firstMove>0 && firstMove<3*144);
  assert.ok(climbed && crawls>40 && hops>12 && crawls>hops);
  assert.ok(longest>2*144 && longest<8*144 && still/total<.82);
});
test('motion catches her eye without moving her feet; a coin can interrupt the wait',()=>{
  const w=buildWorld([],960,540,'spider'),b=place(w,{x:300,y:540},true),brain=createSpiderBrain();
  const x=b.x,mouse={x:b.x-40,y:500};
  for(let i=0;i<5;i++)step(w,b,brain.act(w,b,null,[],true,mouse));
  assert.ok(b.spiderWatching);assert.equal(b.facing,-1);assert.equal(b.x,x);
  for(let i=0;i<160;i++)step(w,b,brain.act(w,b,null,[],true,mouse));
  assert.ok(!b.spiderWatching);assert.equal(b.x,x);
  const goal={x:x+140,y:530};
  for(let i=0;i<45;i++)step(w,b,brain.act(w,b,goal,[],true,mouse));
  assert.ok(b.x>x+10);
});
test('older hunting weights keep their settings and zero roaming drive leaves the spider perched',()=>{
  const old={retention:.9,excitation:.12,launch:1.1};
  assert.deepEqual(readWeights(old),{...old,curiosity:.001,attention:.17,lead:.257});
  const w=buildWorld([],960,540,'spider'),b=place(w,{x:300,y:540},true),points=supportPoints(w,62);
  const brain=createSpiderBrain({...old,curiosity:0}),x=b.x;
  for(let i=0;i<144*70;i++)step(w,b,brain.act(w,b,null,points,true));
  assert.equal(b.x,x);assert.equal(brain.focus,null);
});
test('Mica grips a contacted wall, climbs it, then releases into open space',()=>{
  const w=buildWorld([{id:'wall',type:'wall',x1:405,x2:405,y1:0,y2:540}],960,540,'spider');
  const b=place(w,{x:405-w.bodyWidth/2,y:340});
  const y=b.y;
  for(let i=0;i<30;i++)step(w,b,RIGHT);
  assert.equal(b.wall,1);assert.ok(Math.abs(b.y-y)<1);
  for(let i=0;i<72;i++)step(w,b,RIGHT|CLIMB);
  assert.equal(b.wall,1);assert.ok(b.y<y-60);
  for(let i=0;i<55;i++)step(w,b,LEFT);
  assert.equal(b.wall,0);assert.ok(b.vy>0 && b.x+w.bodyWidth<380);
});
test('Mica crosses Silk Span in one pounce in both directions',()=>{
  for(const mirror of [false,true]){
    const r=encounter(230,130,mirror);
    assert.ok(r.firstHit>=0 && r.landed);
    assert.equal(r.jumpsBeforeHit,1);
    assert.equal(r.fellBelowLaunch,false);
  }
});
test('a stalled coin yields attention to another queued coin',()=>{
  const w=buildWorld([],960,540,'spider'),b=place(w,{x:120,y:540},true);
  const brain=createSpiderBrain(),coins=new CoinTrail();
  const high=coins.add(120,10),floor=coins.add(160,530);
  assert.equal(brain.nextCoin(w,b,coins,0),high);
  assert.equal(brain.nextCoin(w,b,coins,5000),floor);
  assert.equal(brain.nextCoin(w,b,coins,5400),floor);
});
if(process.env.MICA_REPORT){
  for(const gap of [150,190,230,270,310]){
    const heights=[48,90,130,165];
    console.log('Long gap',gap,heights.map(rise=>[false,true].filter(mirror=>{
      const r=encounter(gap,rise,mirror);return r.firstHit>=0 && r.landed;
    }).length).join('/'));
  }
  for(const gap of [15,35,55,75,95,115]){
    const heights=[12,32,52,72,92];
    const hits=heights.map(rise=>[false,true].filter(mirror=>encounter(gap,rise,mirror).firstHit>=0).length);
    console.log('Gap sweep',JSON.stringify({gap,heights,hits}));
  }
  for(const [name,edit] of Object.entries({original:{},eager:{excitation:.18},silenced:{launch:0},leaky:{retention:.80}})){
    const result=trials.map(t=>encounter(...t,edit));
    const delays=result.filter(r=>r.firstJump>=0).map(r=>1000*r.delay/144).sort((a,b)=>a-b);
    console.log(name,JSON.stringify({trials:result.length,hits:result.filter(r=>r.firstHit>=0).length,
      landings:result.filter(r=>r.landed).length,pounces:delays.length,medianSightMs:delays.length?Math.round((delays[Math.floor((delays.length-1)/2)]+delays[Math.floor(delays.length/2)])/2):null}));
  }
}
