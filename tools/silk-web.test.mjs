import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {buildWorld,place,step,supportPoints,JUMP,RIGHT,LEFT} from '../dist/runner.js';
import {encodePounce} from '../dist/spider.js';
import {createSpiderBrain} from '../dist/spider-brain.js';
import {createSilkWeb,createDragline} from '../dist/silk-web.js';

function build(x,random=Math.random){
  const world=buildWorld([],960,540,'spider'),body=place(world,{x,y:540},true);
  const web=createSilkWeb(random),brain=createSpiderBrain(),points=supportPoints(world,62);
  const counts=new Set(),times=[];
  web.request();
  for(let i=0;i<144*18;i++){
    const goal=web.goal(world,body,true);
    const input=brain.act(world,body,goal,points,true);
    if(!web.riding)step(world,body,input);
    web.advance(world,body);
    const fixed=web.paths().filter(s=>!s.live).length;
    if(!counts.has(fixed)){counts.add(fixed);times.push(i);}
    if(!web.building)break;
    if(web.tying)assert.ok(body.grounded || body.spiderFace || body.spiderOnSilk);
  }
  assert.deepEqual([...counts],[0,1,2,3]);
  assert.ok(times.every((t,i)=>i===0 || t-times[i-1]>=25));
  assert.ok(web.knots>0);
  return {world,body,web};
}

test('Mica pays out and ties each span at actual floor and wall contacts on both sides',()=>{
  for(const x of [180,870]){
    const {web,world}=build(x);
    for(const {nodes} of web.paths()){
      for(const p of [nodes[0],nodes.at(-1)]){
        assert.ok(p.pinned && (p.y===world.height || p.x===0 || p.x===world.width));
      }
    }

  }
});

test('interrupting a starter with a catch keeps finished silk and the paid-out free end',()=>{
  const w=buildWorld([],960,540,'spider'),b=place(w,{x:180,y:540},true);
  const web=createSilkWeb(()=>.25),brain=createSpiderBrain(),points=supportPoints(w,62);
  web.request();
  for(let i=0;i<144*18;i++){
    const g=web.goal(w,b,true);
    if(!web.riding)web.move(w,b,brain.act(w,b,g,points,true));
    web.advance(w,b);
    const strands=web.paths(),finished=strands.find(s=>!s.live),live=strands.find(s=>s.live);
    if(!finished || !live || Math.hypot(live.nodes[0].x-live.nodes.at(-1).x,live.nodes[0].y-live.nodes.at(-1).y)<10)continue;
    const a=finished.nodes[0],z=finished.nodes.at(-1);
    web.catchFly();
    const fixed=web.paths().find(s=>s.end && s.anchor.x===a.x && s.anchor.y===a.y && s.end.x===z.x && s.end.y===z.y);
    const loose=web.paths().find(s=>s.anchor && !s.end);
    assert.ok(fixed && loose);
    assert.equal(loose.nodes.at(-1).pinned,false);
    for(let t=0;t<144*7;t++){web.goal(w,b,false);web.advance(w,b);}
    assert.ok(web.paths().includes(fixed) && web.paths().includes(loose));
    web.removeSilk();assert.ok(!web.paths().includes(fixed) && !web.paths().includes(loose));return;
  }
  assert.fail('starter never reached its second strand');
});

test('a pointer pluck displaces silk and it settles with its anchors fixed',()=>{
  const {web,world,body}=build(180);
  for(let i=0;i<800;i++)web.advance(world,body);
  const nodes=web.paths()[0].nodes,p=nodes[5],x=p.x,y=p.y,anchor={...nodes[0]};
  let peak=0;
  for(let i=0;i<18;i++){
    web.advance(world,body,null,{x:x-8+i,y:y-3});
    peak=Math.max(peak,Math.hypot(p.x-x,p.y-y));
  }
  assert.ok(peak>.5);
  for(let i=0;i<1200;i++)web.advance(world,body);
  assert.ok(Math.hypot(p.x-p.ox,p.y-p.oy)<.03);
  assert.deepEqual(nodes[0],anchor);
  web.goal(buildWorld([],960,720,'spider'),body,false);
  assert.equal(web.paths().length,3);
  assert.equal(web.paths()[0].nodes[0],nodes[0]);
  assert.equal(nodes[0].y,720);
});
import {createFlyHabitat} from '../dist/fly.js';
import {sceneActivity} from './stable_geometry.mjs';

test('Mica swings beneath a solid overhang and releases with forward momentum',()=>{
  const w=buildWorld([{id:'roof',type:'box',mode:'solid',x1:150,y1:120,x2:445,y2:182}],960,540,'spider');
  const b=place(w,{x:270,y:182+w.bodyHeight});b.spiderFace=2;
  const d=createDragline(),start=b.x;
  let anchored=0,drop=0;
  for(let i=0;i<144*9;i++){
    d.goal(w,b,true);
    if(d.active){
      assert.equal(d.state,'Swinging');
      const {nodes}=d.path(w,b);assert.equal(nodes[0].y,182);anchored++;
      d.advance(w,b);drop=Math.max(drop,b.y-182);
      assert.ok(b.y>=182);
      if(!d.active)break;
    }else step(w,b,0);
  }
  assert.ok(anchored>40 && drop>35 && b.x>start+60 && b.vx>100);
  assert.equal(d.path(w,b),null);
});

test('a drop pays out along the launch wall and touches down on a lower shelf',()=>{
  const w=buildWorld([{id:'block',type:'box',mode:'solid',x1:150,y1:120,x2:445,y2:184},
    {id:'shelf',type:'floor',x1:410,x2:590,y1:253,y2:253}],960,540,'spider');
  const b=place(w,{x:417,y:120},true),d=createDragline(),brain=createSpiderBrain();
  let paid=0;
  for(let i=0;i<144*12;i++){
    const g=d.goal(w,b,true);
    if(!d.active)step(w,b,g?brain.act(w,b,g,[],false):0);
    else{paid++;assert.equal(d.state,'Lowering on silk');}
    d.advance(w,b);
    assert.ok(!(b.x+w.bodyWidth>150 && b.x<445-1e-6 && b.y<184 && b.y+w.bodyHeight>120+1e-6));
    if(b.grounded && Math.abs(b.y+w.bodyHeight-253)<.01)break;
  }
  assert.ok(paid>150);assert.equal(b.grounded,true);assert.equal(b.y+w.bodyHeight,253);
  assert.equal(d.active,false);
});

test('caught flies are wrapped, carried across the map and attached to one persistent home',()=>{
  const {world:w,body:b,web}=build(180),brain=createSpiderBrain(),points=supportPoints(w,62);
  const flies=createFlyHabitat(27);
  const first=web.paths()[0].nodes[0];
  web.request();
  // An equivalent fresh map and another explicit build cannot replace the web.
  for(let i=0;i<144*65;i++)web.goal(w,b,true);
  assert.equal(web.building,false);assert.equal(web.paths()[0].nodes[0],first);
  const equivalent=buildWorld([],960,540,'spider');web.goal(equivalent,b,true);
  for(let fly=1;fly<=3;fly++){
    assert.ok(flies.release(w,b));const f=flies.fly;
    Object.assign(b,place(w,{x:f.x,y:f.y+w.bodyHeight/2}),{grounded:false,spiderFace:0,spiderFlight:.5});
    assert.ok(flies.collect(w,b));web.catchFly();const states=new Set();
    for(let i=0;i<144*40 && web.carrying;i++){
      const goal=web.goal(w,b,true);
      const command=brain.act(w,b,goal,points,true);
      if(!web.riding)step(w,b,command);
      web.advance(w,b);states.add(web.state);
    }
    assert.ok(states.has('Wrapping the fly') && states.has('Carrying the fly home') && states.has('Securing the bundle'));
    assert.equal(web.stored,fly);assert.equal(web.carrying,false);
  }
  assert.equal(flies.caught,3);assert.equal(web.paths().filter(p=>!p.kind).length,3);
  assert.ok(web.paths().some(p=>p.kind===5));web.clear();
  assert.equal(web.hasHome,false);assert.equal(web.stored,0);assert.deepEqual(web.paths(),[]);
  for(let i=0;i<144*23;i++)web.goal(w,b,true);
  assert.equal(web.building,false);
});

test('without a home she finishes wrapping and feeding, and scene changes distinguish local noise from scrolling',()=>{
  const w=buildWorld([],960,540,'spider'),b=place(w,{x:300,y:540},true),web=createSilkWeb();
  web.catchFly();
  for(let i=0;i<144*3;i++){web.goal(w,b,true);web.advance(w,b);}
  assert.equal(web.carrying,false);assert.equal(web.stored,0);
  const changed=sceneActivity();
  for(let i=0;i<100;i++)assert.equal(changed(.001,i*400),false);
  assert.equal(changed(.08,40500),true);
  assert.equal(changed(0,40600),false);
  assert.ok([1,2,3,4,5].some(i=>changed(.038,40600+i*300)));
});
test('a freely spawned fly is hunted, intercepted in flight and carried home',()=>{
  const {world:w,body:b,web}=build(180),brain=createSpiderBrain(),flies=createFlyHabitat(5);
  const points=supportPoints(w,62);
  assert.ok(flies.release(w,b));
  for(let i=0;i<144*30 && !web.stored;i++){
    const g=web.goal(w,b,true,flies.fly);
    flies.advance(w,b,false);
    const command=brain.act(w,b,g,points,true,null,flies.fly);
    if(!web.riding)step(w,b,command);
    web.advance(w,b,flies.fly);
    if(flies.collect(w,b))web.catchFly();
  }
  assert.equal(flies.caught,1);
  assert.equal(web.stored,1);
});
test('losing the home during a return keeps the wrapped fly with Mica',()=>{
  const {world:w,body:b,web}=build(180);
  Object.assign(b,place(w,{x:700,y:w.height},true));
  web.catchFly();
  for(let i=0;i<175;i++){web.goal(w,b,true);web.advance(w,b);}
  assert.equal(web.returning,true);
  web.removeHome();
  assert.equal(web.hasHome,false);assert.equal(web.returning,false);assert.equal(web.carrying,true);
  for(let i=0;i<230;i++){web.goal(w,b,true);web.advance(w,b);}
  assert.equal(web.carrying,false);assert.equal(web.stored,0);
});

function runUntil(w,b,web,done,maxSeconds=50){
  const brain=createSpiderBrain(),points=supportPoints(w,62);
  let silkSteps=0;
  for(let i=0;i<144*maxSeconds;i++){
    const goal=web.goal(w,b,true);
    const command=brain.act(w,b,goal,points,true);
    if(!web.riding)step(w,b,command);
    web.advance(w,b);
    if(b.spiderOnSilk)silkSteps++;
    if(done())return silkSteps;
  }
  assert.fail('Web did not finish the expected action');
}

test('prey is wrapped progressively and different random draws deliver to different real strands',()=>{
  const deposits=[];
  for(const random of [()=>.01,()=>.96]){
    const {world:w,body:b,web}=build(180,random);
    const site=web.paths().map(s=>s.nodes);
    Object.assign(b,place(w,{x:180,y:540},true),{spiderFace:0});
    web.catchFly({x:b.x+w.bodyWidth,y:b.y});
    web.advance(w,b);web.advance(w,b);
    assert.ok(web.paths().some(p=>p.kind===6),'fresh catch still has a visible eye');
    for(let i=0;i<150;i++)web.advance(w,b);
    assert.ok(!web.paths().some(p=>p.kind===6),'silk has covered the fly');
    assert.ok(web.paths().filter(p=>p.kind===4).length>=3);
    const walked=runUntil(w,b,web,()=>web.stored===1);
    assert.ok(walked>12);
    web.advance(w,b);web.advance(w,b);
    const bundle=web.paths().find(p=>p.kind===5);
    const cx=(bundle.nodes[0].x+bundle.nodes[1].x)/2;
    const cy=(bundle.nodes[0].y+bundle.nodes[1].y)/2;
    assert.ok(site.some(nodes=>nodes.slice(2,-2).some(n=>Math.hypot(cx-n.x,cy-n.y)<4)));
    deposits.push([cx,cy]);
  }
  assert.ok(Math.hypot(deposits[0][0]-deposits[1][0],deposits[0][1]-deposits[1][1])>9);
});

test('deliveries grow the same physical frame, spend bundles, and stop adding particles at maturity',()=>{
  const {world:w,body:b,web}=build(180);
  const frame=web.paths().map(s=>s.nodes);
  const firstWidth=frame[0][0].x;
  let outer=frame.at(-1),previousWidth=firstWidth,previousHeight=w.height-outer.at(-1).y;
  for(let n=1;n<=14;n++){
    web.catchFly();
    const walked=runUntil(w,b,web,()=>!web.carrying && web.growth===Math.min(n,12));
    assert.equal(web.stored,Math.min(3,Math.max(0,n-12)));
    assert.equal(web.delivered,n);
    assert.equal(web.homeStrands,3+3*Math.min(n,12));
    assert.ok(frame.every((nodes,i)=>web.paths()[i].nodes===nodes));
    if(n>12)continue;
    assert.ok(walked>25);
    const [leg,rim,brace]=web.paths().slice(n*3,n*3+3).map(s=>s.nodes);
    assert.equal(leg[0],outer.at(-1));
    assert.equal(rim[0],leg.at(-1));
    if(n>1)assert.equal(brace.at(-1),web.paths()[n*3-1].nodes[0]);
    assert.ok(rim.includes(brace[0]) && outer.includes(brace.at(-1)));
    assert.ok(leg.at(-1).x>previousWidth && w.height-rim.at(-1).y>previousHeight);
    previousWidth=leg.at(-1).x;previousHeight=w.height-rim.at(-1).y;outer=rim;
  }
  web.removeHome();assert.equal(web.growth,0);assert.equal(web.delivered,0);assert.equal(web.homeStrands,0);
});

test('interrupting an extension keeps its material on the existing home through a retry',()=>{
  const {world:w,body:b,web}=build(180,()=>.25);
  web.catchFly();
  runUntil(w,b,web,()=>web.building && web.paths().filter(p=>!p.kind && !p.live).length===4);
  const saved=web.paths()[3].nodes;
  web.goal(w,b,false);
  assert.equal(web.growth,0);assert.equal(web.stored,1);
  assert.ok(web.paths().some(s=>s.nodes===saved));
  runUntil(w,b,web,()=>web.growth===1);
  assert.ok(web.paths().some(s=>s.nodes===saved));
  assert.equal(web.stored,0);
});

test('obstructing only a planned extension preserves the starter and retries inside the available space',()=>{
  const {world:w,body:b,web}=build(180);
  const frame=web.paths().map(s=>s.nodes);
  web.catchFly();
  runUntil(w,b,web,()=>web.homeStrands===3 && web.building && web.paths().filter(s=>!s.kind && !s.live).length===4);
  const narrow=buildWorld([{type:'wall',id:'partition',x1:61,x2:61,y1:400,y2:540}],960,540,'spider');
  web.goal(narrow,b,false);
  assert.equal(web.hasHome,true);assert.equal(web.building,false);assert.equal(web.stored,1);
  assert.equal(web.paths().filter(s=>!s.kind).length,3);
  assert.ok(frame.every((nodes,i)=>web.paths()[i].nodes===nodes));
  // Move back onto the retained structure after the partition arrives.
  Object.assign(b,place(narrow,{x:35,y:540},true),{spiderFace:0});
  runUntil(narrow,b,web,()=>web.growth===1);
  assert.equal(web.homeStrands,6);assert.equal(web.stored,0);
  assert.ok(web.paths().slice(0,6).flatMap(s=>s.nodes).every(p=>p.x<61));
});

test('a held left drag must move across real silk to break the home',()=>{
  const {world:w,body:b,web}=build(180);
  const far={x:250,y:450},away={x:390,y:420};
  for(let n=0;n<500;n++)web.advance(w,b);
  const bead=web.paths()[0].nodes[5],on={x:bead.x,y:bead.y};
  assert.equal(web.dragPointer(w,far,true),false);
  assert.equal(web.dragPointer(w,away,true),false);
  web.dragPointer(w,away,false);
  assert.equal(web.dragPointer(w,on,false),false);
  assert.equal(web.dragPointer(w,on,true),false);
  assert.equal(web.dragPointer(w,on,true),false);
  web.dragPointer(w,on,false);
  assert.equal(web.hasHome,true);
  // Both endpoints miss the web; the swept path crosses it between samples.
  web.dragPointer(w,{x:on.x,y:400},true);
  assert.equal(web.dragPointer(w,{x:on.x,y:540},true),true);
  assert.equal(web.hasHome,false);assert.deepEqual(web.paths(),[]);
});

test('a replaced screen preserves every committed strand, bundle and growth credit',()=>{
  const {world:w,body:b,web}=build(180);
  web.catchFly();runUntil(w,b,web,()=>web.stored===1);
  const anchors=web.paths().slice(0,3).map(s=>s.nodes[0]);
  const blocked=buildWorld([{id:'window',type:'box',mode:'solid',x1:0,y1:490,x2:220,y2:540}],960,540,'spider');
  for(let i=0;i<144*30;i++){
    if(i%100===0)web.sceneChanged();
    web.goal(blocked,b,true);web.advance(blocked,b);
  }
  assert.ok(web.hasHome);assert.equal(web.stored,1);assert.equal(web.delivered,1);assert.equal(web.growth,0);
  assert.ok(anchors.every((p,i)=>p===web.paths()[i].nodes[0]));
  runUntil(w,b,web,()=>web.growth===1);
  assert.equal(web.homeStrands,6);
});

test('a released swing and a long rappel become climbable on real contact',()=>{
  for(const swing of [true,false]){
    const roof={id:'roof',type:'box',mode:'solid',x1:150,y1:120,x2:445,y2:182};
    const w=buildWorld([roof],960,540,'spider'),brain=createSpiderBrain();
    const b=place(w,swing?{x:270,y:182+w.bodyHeight}:{x:417,y:120},!swing);
    if(swing)b.spiderFace=2;
    const d=createDragline(()=>1,()=>0,()=>-1);
    let top=null,boarded=false,arrived=false;
    for(let tick=0;tick<144*25;tick++){
      const g=d.goal(w,b,!top,top);
      if(!d.active)step(w,b,g?brain.act(w,b,g,[],false):0);
      d.advance(w,b);if(tick%2===0)d.settle(w,b);
      const s=d.threads.find(s=>s.end);
      if(s && !top){
        assert.ok(b.grounded && Math.abs(b.y+w.bodyHeight-w.height)<.01);
        assert.ok(Math.abs(s.anchor.y-s.end.y)>350 && s.nodes[0].pinned && s.nodes.at(-1).pinned);
        top=s.anchor.y<s.end.y?s.anchor:s.end;
      }
      assert.ok(!(b.x<roof.x2-1e-5 && b.x+w.bodyWidth>roof.x1+1e-5 &&
        b.y<roof.y2-1e-5 && b.y+w.bodyHeight>roof.y1+1e-5),'body entered the shelf');
      boarded||=d.climbing;
      if(boarded && !d.climbing){
        arrived=swing?b.spiderFace===2 && Math.abs(b.y-roof.y2)<.01:
          b.grounded && Math.abs(b.y+w.bodyHeight-roof.y1)<.01;
        break;
      }
    }
    assert.ok(arrived,'finished the return climb');
  }
});

test('released swing silk keeps its momentum, settles, and can be plucked awake',()=>{
  const roof={id:'roof',type:'box',mode:'solid',x1:150,y1:120,x2:445,y2:182};
  const w=buildWorld([roof],960,540,'spider'),b=place(w,{x:270,y:182+w.bodyHeight});
  const web=createSilkWeb();
  b.spiderFace=2;
  for(let i=0;i<144*10 && !web.paths().some(p=>p.anchor);i++){
    web.goal(w,b,true);
    if(!web.riding)step(w,b,0);
    web.advance(w,b);
  }
  const strand=web.paths().find(p=>p.anchor);assert.ok(strand);
  const pin=strand.nodes[0],tip=strand.nodes.at(-1),x=tip.x;
  assert.equal(pin.pinned,true);assert.ok(tip.x-tip.ox>1);
  b.x=850;b.y=200;
  for(let i=0;i<20;i++)web.advance(w,b);
  assert.ok(Math.abs(tip.x-x)>5);
  for(let i=0;i<2200;i++)web.advance(w,b);
  assert.ok(strand.quiet>=72 && Math.abs(tip.x-pin.x)<2 && tip.y-pin.y>50);
  const resting={x:tip.x,y:tip.y};
  for(let i=0;i<20;i++)web.advance(w,b,null,{x:resting.x-9+i*.42,y:resting.y});
  assert.ok(Math.abs(tip.x-resting.x)>2 && strand.quiet<72);
  const far={id:'panel',type:'box',mode:'solid',x1:600,y1:220,x2:820,y2:290};
  web.sceneChanged();web.advance(buildWorld([roof,far],960,540,'spider'),b);
  assert.ok(web.paths().includes(strand));
  const cover={...far,x1:pin.x-10,x2:pin.x+10,y1:pin.y-5,y2:pin.y+20};
  web.advance(buildWorld([roof,cover],960,540,'spider'),b);
  assert.ok(!web.paths().includes(strand));
});

test('a drag removes just the strand it crosses; moving another anchor removes its own strand',()=>{
  const left={id:'left',type:'box',mode:'solid',x1:70,y1:100,x2:345,y2:150};
  const right={...left,id:'right',x1:570,x2:850};
  const w=buildWorld([left,right],960,540,'spider'),web=createSilkWeb();
  let b;
  for(const [at,expected] of [[150,1],[660,2]]){
    b=place(w,{x:at,y:150+w.bodyHeight});b.spiderFace=2;
    for(let i=0;i<144*15 && web.paths().filter(p=>p.anchor).length<expected;i++){
      web.goal(w,b,true);if(!web.riding)step(w,b,0);web.advance(w,b);
    }
    assert.equal(web.paths().filter(p=>p.anchor).length,expected);
  }
  const [one,two]=web.paths().filter(p=>p.anchor);
  const mid=one.nodes[Math.floor(one.nodes.length/2)];
  web.dragPointer(w,{x:mid.x-30,y:mid.y},true);
  assert.equal(web.dragPointer(w,{x:mid.x+30,y:mid.y},true),true);
  assert.deepEqual(web.paths().filter(p=>p.anchor),[two]);
  const moved=buildWorld([left,{...right,y1:175,y2:225}],960,540,'spider');
  web.advance(moved,b);
  assert.equal(web.paths().filter(p=>p.anchor).length,0);
});

const wallPair=[
  {id:'left',type:'box',mode:'solid',x1:210,y1:100,x2:240,y2:480},
  {id:'right',type:'box',mode:'solid',x1:360,y1:100,x2:390,y2:480},
];
// These fixtures exercise the motor for a commanded traversal regardless of route preference.
const testCrossingWeb=()=>createSilkWeb(Math.random,()=>1,()=>1);
function crossingScene(){
  const w=buildWorld(wallPair,960,540,'spider'),web=testCrossingWeb();
  const b=place(w,{x:240+w.bodyWidth/2,y:300});b.spiderFace=-1;
  let airborne=0;
  for(let i=0;i<144*8;i++){
    web.goal(w,b,true);
    if(!web.riding)web.move(w,b,0);
    web.advance(w,b);
    if(web.state==='Laying a crossing' && !b.spiderFace && !b.grounded)airborne++;
    const strand=web.paths().find(s=>s.end);
    if(strand){
      assert.ok(airborne>10);
      assert.deepEqual([strand.anchor.x,strand.end.x],[240,360]);
      assert.ok(strand.end.y<strand.anchor.y-40);
      return {w,b,web,strand};
    }
  }
  assert.fail('Mica never anchored the far end');
}
function useCrossing(w,b,web,pin){
  let ticks=0;
  for(let i=0;i<144*8;i++){
    const start={x:b.x,y:b.y};
    web.goal(w,b,false,null,false,pin);
    if(!web.riding)web.move(w,b,0);
    web.advance(w,b);
    if(web.state==='Climbing silk'){
      ticks++;
      assert.ok(Math.hypot(b.x-start.x,b.y-start.y)<=81/144);
      assert.equal(b.spiderOnSilk,true);
      for(const [l,t,r,d] of w.solids)assert.ok(b.x>=r-.001 || b.x+w.bodyWidth<=l+.001 ||
        b.y>=d-.001 || b.y+w.bodyHeight<=t+.001,'body inside a panel');
    }else if(ticks){
      assert.equal(b.spiderFace,pin.face);
      assert.ok(Math.hypot(b.x+w.bodyWidth/2-pin.x-pin.dx,b.y+w.bodyHeight/2-pin.y-pin.dy)<.01);
      assert.ok(ticks>70);return;
    }
  }
  assert.fail('Mica never completed the crossing');
}
test('a wall jump lays a loaded two-ended bridge and Mica can climb it in both directions',()=>{
  const {w,b,web,strand}=crossingScene();
  const pins=[strand.nodes[0],strand.nodes.at(-1)],before=pins.map(p=>({...p}));
  useCrossing(w,b,web,strand.anchor);
  useCrossing(w,b,web,strand.end);
  assert.deepEqual(pins,before);
  const middle=strand.nodes[Math.floor(strand.nodes.length/2)];
  assert.ok(middle.y>(pins[0].y+pins[1].y)/2+2);
});
test('changing activity mid-crossing leaves the already visible silk attached',()=>{
  const w=buildWorld([{id:'a',type:'box',mode:'solid',x1:110,y1:350,x2:250,y2:400},
    {id:'b',type:'box',mode:'solid',x1:330,y1:350,x2:550,y2:400}],960,540,'spider');
  const d=createDragline(()=>1,()=>1,()=>1),b=place(w,{x:244,y:350},true);
  const launch=RIGHT|JUMP|encodePounce(.75,.62);
  d.watchJump(w,b,launch);
  for(let i=0;i<12;i++){step(w,b,i?RIGHT:launch);d.advance(w,b);}
  const start=d.path(w,b).nodes[0];
  d.cancel();
  const s=d.threads.find(s=>s.anchor===start);
  assert.ok(s && !s.end && s.nodes[0].pinned && !s.nodes.at(-1).pinned);
  for(let i=0;i<144;i++)d.settle(w,b);
  assert.ok(d.threads.includes(s));
  d.clear();assert.equal(d.threads.length,0);
});

test('ordinary jumps across platform tops make traversable silk without changing the jump',()=>{
  const labels=[{id:'a',type:'box',mode:'solid',x1:110,y1:350,x2:250,y2:400},
    {id:'b',type:'box',mode:'solid',x1:330,y1:350,x2:550,y2:400}];
  const w=buildWorld(labels,960,540,'spider'),web=testCrossingWeb();
  const b=place(w,{x:244,y:350});b.grounded=true;
  const ghost={...b};
  for(let i=0;i<180;i++){
    const cmd=i?RIGHT:RIGHT|JUMP|encodePounce(.75,.62);
    web.goal(w,b,false);web.move(w,b,cmd);web.advance(w,b);step(w,ghost,cmd);
    assert.deepEqual([b.x,b.y],[ghost.x,ghost.y]);
    if(b.grounded)break;
  }
  const s=web.paths().find(s=>s.end);assert.ok(s);
  useCrossing(w,b,web,s.anchor);
});
test('bridges follow local anchor changes and left-dragging an occupied span releases the rider',()=>{
  const {b,web,strand}=crossingScene();
  const extra={...wallPair[0],id:'remote',x1:810,x2:840};
  // A detector refresh can reissue IDs even though both physical faces still match.
  const w=buildWorld([...wallPair.map(s=>({...s,id:s.id+'-refresh'})),extra],960,540,'spider');
  web.sceneChanged();web.advance(w,b);assert.ok(web.paths().includes(strand));
  for(let i=0;i<300;i++){
    web.goal(w,b,false,null,false,strand.anchor);if(!web.riding)web.move(w,b,0);web.advance(w,b);
    if(web.riding && b.x<300)break;
  }
  assert.ok(web.riding && b.x<300);
  const p=strand.nodes[Math.floor(strand.nodes.length/2)];
  web.dragPointer(w,{x:p.x,y:p.y-10},true);
  assert.equal(web.dragPointer(w,{x:p.x,y:p.y+10},true),true);
  assert.equal(web.riding,false);assert.equal(web.paths().includes(strand),false);
  const y=b.y;for(let i=0;i<16;i++)web.move(w,b,0);
  assert.ok(b.y>y);
  for(const changed of [0,1]){
    const other=crossingScene();
    const moved=wallPair.map((v,i)=>i===changed?{...v,x1:v.x1+10,x2:v.x2+10}:v);
    other.web.advance(buildWorld(moved,960,540,'spider'),other.b);
    assert.equal(other.web.paths().includes(other.strand),false);
  }
});

function floorJump(ledge,x,manual=false){
  const w=buildWorld([ledge],960,540,'spider'),web=testCrossingWeb();
  const b=place(w,{x,y:540});b.grounded=true;
  const ghost={...b},dir=x<ledge.x1?RIGHT:0;
  let sawRim=false;
  for(let i=0;i<144*8;i++){
    web.goal(w,b,!manual);
    const cmd=manual?(i?dir:dir|JUMP|encodePounce(.55,.65)):0;
    if(!web.riding)web.move(w,b,cmd);
    if(manual)step(w,ghost,cmd);
    web.advance(w,b);
    if(manual)assert.deepEqual([b.x,b.y],[ghost.x,ghost.y]);
    sawRim ||= web.paths().some(s=>s.tether && s.nodes.length===3);
    const s=web.paths().find(s=>s.end);
    if(s){
      assert.ok(b.grounded);
      assert.deepEqual([s.anchor.y,s.end.y],[540,ledge.y1]);
      return {w,b,web,s,sawRim};
    }
  }
  assert.fail('floor jump never tied the higher ledge');
}
test('floor pounces wrap solid lips from either side and climb back to the real landing',()=>{
  for(const [left,manual] of [[534,false],[230,false],[534,true]]){
    const ledge={id:'ledge',type:'box',mode:'solid',x1:left,x2:left+142,y1:470,y2:512};
    const {w,b,web,s,sawRim}=floorJump(ledge,450,manual);
    assert.ok(sawRim);assert.equal(s.nodes[s.rimIndex].pinned,true);
    assert.equal(s.rim.x,left>450?ledge.x1:ledge.x2);
    for(const p of s.nodes)assert.ok(p.y<=ledge.y1+.001 || p.x<=ledge.x1 || p.x>=ledge.x2);
    useCrossing(w,b,web,s.anchor);useCrossing(w,b,web,s.end);
    const changed={...ledge,x1:ledge.x1-5,x2:ledge.x2+5};
    web.advance(buildWorld([changed],960,540,'spider'),b);
    assert.ok(!web.paths().includes(s),'moving the supporting corner releases its strand');
  }
});
test('a vertical floor jump anchors a thin shelf and the same strand works after detection refresh',()=>{
  const ledge={id:'shelf',type:'floor',x1:340,x2:530,y1:470,y2:470};
  const {b,web,s}=floorJump(ledge,430);
  assert.equal(s.rim,null);assert.equal(s.anchor.x,s.end.x);
  const fresh=buildWorld([{...ledge}],960,540,'spider');
  useCrossing(fresh,b,web,s.anchor);useCrossing(fresh,b,web,s.end);
  web.advance(buildWorld([{...ledge,type:'box',mode:'solid',y2:510}],960,540,'spider'),b);
  assert.ok(!web.paths().includes(s));
});
test('a jump into the underside of a solid never ties an ascent through the panel',()=>{
  const w=buildWorld([{id:'solid',type:'box',mode:'solid',x1:250,x2:560,y1:440,y2:475}],960,540,'spider');
  const web=createSilkWeb(),b=place(w,{x:400,y:540});b.grounded=true;
  for(let i=0;i<200;i++){
    web.goal(w,b,false);web.move(w,b,i?0:JUMP|encodePounce(0,.9));web.advance(w,b);
    assert.ok(b.y>=475);
    assert.ok(!web.paths().some(s=>s.end?.face===0),'attached to an inaccessible top');
  }
});

test('the shipped actor walks past a line for a shelf target and boards it for a midair target',()=>{
  const w=buildWorld([{id:'shelf',type:'floor',x1:300,x2:580,y1:450,y2:450}],960,540,'spider');
  const b=place(w,{x:450,y:540}),web=createSilkWeb();
  b.grounded=true;
  for(let i=0;i<185;i++){
    web.goal(w,b,false);web.move(w,b,i?0:JUMP|encodePounce(0,.75));web.advance(w,b);
    if(web.paths().some(s=>s.end))break;
  }
  assert.ok(web.paths().some(s=>s.through));
  for(let i=0;i<165;i++){
    web.goal(w,b,false,null,false,{x:522,y:445});
    assert.equal(web.riding,false);
    web.move(w,b,0);web.advance(w,b);
  }
  const coin={x:450,y:490};
  for(let i=0;i<200;i++){
    web.goal(w,b,false,null,false,coin);
    if(!web.riding)web.move(w,b,0);
    web.advance(w,b);
    if(web.state==='Climbing silk' && Math.abs(b.y+w.bodyHeight/2-coin.y)<3)return;
  }
  assert.fail('the learned policy never rode past the midair coin');
});

function crossedWallSpans(){
  const walls=wallPair.map((s,i)=>({...s,x1:i?402:210,x2:i?432:240,y1:40,y2:510}));
  const w=buildWorld(walls,960,540,'spider'),d=createDragline(()=>1,()=>1,()=>1);
  for(const side of [1,-1]){
    const x=side===1?240+w.bodyWidth/2:402-w.bodyWidth/2;
    const b=place(w,{x,y:353});b.spiderFace=-side;
    const dir=side===1?RIGHT:LEFT,cmd=dir|JUMP|encodePounce(.87,.64);
    d.watchJump(w,b,cmd);
    for(let i=0;i<210 && d.paying;i++){
      step(w,b,i?dir:cmd);d.advance(w,b);if(i%2===0)d.settle(w,b);
    }
    for(let i=0;i<440;i++){d.goal(w,b,false);if(i%2===0)d.settle(w,b);}
  }
  const [first,second]=d.threads;
  assert.equal(d.junctions,1);
  const pin=first.anchor;
  const b=place(w,{x:pin.x+pin.dx,y:pin.y+pin.dy+w.bodyHeight/2});b.spiderFace=pin.face;
  return {w,d,b,first,second,target:{x:second.anchor.x+second.anchor.dx,y:second.anchor.y+second.anchor.dy}};
}
test('Mica ties two real pounces together and changes strands in midair',()=>{
  const {w,d,b,first,second,target}=crossedWallSpans();
  const dock=p=>[p.nodes[0].x,p.nodes[0].y,p.nodes.at(-1).x,p.nodes.at(-1).y],pins=[dock(first),dock(second)];
  const before=d.marks(1)[0].nodes[1];let moved=0;
  for(let i=0;i<800;i++){
    const x=b.x,y=b.y;
    d.goal(w,b,false,target);if(!d.active)step(w,b,0);d.advance(w,b);
    if(i%2===0)d.settle(w,b,null,{x:before.x+i%8,y:before.y});
    const knot=d.marks(1)[0].nodes[1];moved=Math.max(moved,Math.hypot(knot.x-before.x,knot.y-before.y));
    assert.ok(Math.hypot(b.x-x,b.y-y)<.57);
    if(d.transfers && !d.active)break;
  }
  assert.equal(d.transfers,1);assert.equal(b.spiderFace,1);
  assert.ok(Math.hypot(b.x+w.bodyWidth/2-target.x,b.y+w.bodyHeight/2-target.y)<.05);
  assert.deepEqual([dock(first),dock(second)],pins);assert.ok(moved>1);
});
test('cutting a future branch discards the transfer and leaves the current strand usable',()=>{
  const {w,d,b,first,second,target}=crossedWallSpans();
  for(let i=0;i<15;i++){d.goal(w,b,false,target);d.advance(w,b);}
  assert.ok(d.climbing);
  const p=second.nodes[2];
  assert.equal(d.cut({x:p.x,y:p.y-2},{x:p.x,y:p.y+2},1),true);
  assert.equal(d.junctions,0);assert.deepEqual(d.threads,[first]);
  for(let i=0;i<700 && d.climbing;i++){d.advance(w,b);if(i%2===0)d.settle(w,b);}
  assert.equal(d.transfers,0);assert.equal(b.spiderFace,first.end.face);
  assert.ok(Math.abs(b.y+w.bodyHeight/2-first.end.y-first.end.dy)<.01);
});

test('an exploring spider builds a connected web and uses a branch without a placed coin',()=>{
  const walls=wallPair.map((s,i)=>({...s,x1:i?402:210,x2:i?432:240,y1:40,y2:510}));
  const shelf={id:'shelf',type:'floor',x1:243,x2:395,y1:405,y2:405};
  const w=buildWorld([...walls,shelf],960,540,'spider'),points=supportPoints(w,62);
  const b=place(w,{x:240+w.bodyWidth/2,y:353}),brain=createSpiderBrain(),web=createSilkWeb();
  b.spiderFace=-1;
  for(let tick=0;tick<36*144;tick++){
    const goal=web.goal(w,b,true);
    if(!web.riding)web.move(w,b,brain.act(w,b,goal,points,true));
    web.advance(w,b);
    if(web.transfers && web.junctions>=2)return;
  }
  assert.fail('roaming never built and traversed a junction');
});

test('the same mid-strand pounce can catch a line with or without paying out silk',()=>{
  const surfaces=[{id:'a',type:'box',mode:'solid',x1:170,x2:200,y1:100,y2:510},
    {id:'b',type:'box',mode:'solid',x1:380,x2:410,y1:100,y2:510}];
  const w=buildWorld(surfaces,960,540,'spider');
  function rail(d,y){
    const pin=(x,face)=>({x,y,wall:true,face,dir:-face,dx:-face*w.bodyWidth/2,dy:0,
      edge:w.clingEdges.find(e=>e.axis==='x' && e.at===x)});
    const a=pin(200,-1),z=pin(380,1);
    const nodes=Array.from({length:21},(_,i)=>({x:200+i*9,y,ox:200+i*9,oy:y,pinned:i===0 || i===20}));
    const s={anchor:a,end:z,edge:a.edge,lengths:Array(20).fill(9.04),nodes,quiet:0};
    d.addBridge(w,s);return s;
  }
  for(const build of [true,false]){
    const d=createDragline(()=>1,()=>-1,()=>build?1:-1),lower=rail(d,370),upper=rail(d,300);
    const b=place(w,{x:200+w.bodyWidth/2,y:370+w.bodyHeight/2});b.spiderFace=-1;
    for(let i=0;i<148;i++){d.goal(w,b,false);d.settle(w,b);}
    let airborne=0;
    for(let i=0;i<800 && !d.catches;i++){
      const x=b.x,y=b.y;
      d.goal(w,b,false,{x:321,y:299});if(!d.active)step(w,b,0);d.advance(w,b);
      if(i%2===0)d.settle(w,b);
      if(d.leaps && !d.climbing)airborne++;
      assert.ok(Math.hypot(x-b.x,y-b.y)<6);
      assert.ok(b.x>=200-.001 && b.x+w.bodyWidth<=380+.001);
    }
    assert.ok(airborne>8);assert.equal(d.catches,1);assert.ok(d.climbing);
    assert.equal(d.threads.length,build?3:2);
    if(!build)continue;
    const branch=d.threads[2];assert.equal(branch.anchor.host,lower);assert.equal(branch.end.host,upper);
    assert.ok(branch.anchor.index>0 && branch.anchor.index<lower.nodes.length-1);
    assert.ok(branch.end.index>0 && branch.end.index<upper.nodes.length-1);
    assert.equal(d.junctions,2);
    d.reconcile(buildWorld(surfaces,960,540,'spider'));assert.ok(d.threads.includes(branch));
    const p=lower.nodes[2];d.cut({x:p.x,y:p.y-3},{x:p.x,y:p.y+3},1);
    assert.deepEqual(d.threads,[upper]);assert.equal(d.junctions,0);
  }
});

test('a cut home repaints surviving travel junctions immediately and clear silk releases the spider',()=>{
  const map=JSON.parse(readFileSync(new URL('./fixtures/silk-junction.json',import.meta.url)));
  const w=buildWorld(map.labels,map.width,map.height,'spider'),points=supportPoints(w,50);
  const b=place(w,{x:points[0].x+12,y:points[0].y+13},true);
  const web=createSilkWeb(),brain=createSpiderBrain();
  function tick(){
    const goal=web.goal(w,b,true);
    if(!web.riding)web.move(w,b,brain.act(w,b,goal,points,true));
    web.advance(w,b);
  }
  let requested=false,cut=false;
  for(let t=0;t<60*144 && !cut;t++){
    tick();if(t%12 || !web.junctions)continue;
    if(!requested){web.request();requested=true;}
    const line=web.paths().find(s=>!s.anchor && s.nodes.length===11);
    if(!line)continue;
    const p=line.nodes[5];
    web.dragPointer(w,{x:p.x,y:p.y-2},true);
    cut=web.dragPointer(w,{x:p.x,y:p.y+2},true);
  }
  assert.ok(cut && web.junctions>0);
  // The desktop paints in the input handler, before goal() or advance().
  assert.ok(web.paths().some(s=>s.kind===4));
  web.removeSilk();web.removeSilk();
  assert.deepEqual(web.paths(),[]);assert.equal(web.junctions,0);
  const start={x:b.x,y:b.y};let moved=false;
  for(let t=0;t<144*6;t++){
    tick();
    assert.ok(Number.isFinite(b.x+b.y));
    moved ||= Math.hypot(b.x-start.x,b.y-start.y)>1;
  }
  assert.ok(moved);
});

test('corner tending counts nearby roaming time and keeps the next delivery useful',()=>{
  const {world:w,body:b,web}=build(180,()=>.25);
  for(let i=0;i<144*21;i++){
    web.goal(w,b,true,null,false);
    web.advance(w,b);
  }
  assert.equal(web.homeStrands,3);
  assert.equal(web.building,false);
  runUntil(w,b,web,()=>web.growth===1);
  assert.equal(web.delivered,0);
  assert.equal(web.homeStrands,6);
  web.catchFly();
  runUntil(w,b,web,()=>web.growth===2,17);
  assert.equal(web.delivered,1);
  assert.equal(web.stored,0);
});
