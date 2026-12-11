import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {buildWorld,place,step,supportPoints,LEFT,RIGHT,JUMP,CLIMB} from '../dist/runner.js';
import {createSpiderBrain,standardWeights} from '../dist/spider-brain.js';
import {createFlyHabitat,seesFly,snagSilk,canCatchFly,flyRows} from '../dist/fly.js';
import {replay as replaySnaredFly} from './replay_snared_fly.mjs';
import {DESCEND,STRIKE} from '../dist/spider.js';

const slab={id:'beam',type:'box',mode:'solid',x1:220,y1:180,x2:730,y2:202};
function fixture(face){
  const w=buildWorld(face==='ceiling'?[slab]:[],960,540,'spider');
  let b;
  if(face==='floor')b=place(w,{x:460,y:540},true);
  else if(face==='ceiling'){b=place(w,{x:460,y:202+w.bodyHeight});b.spiderFace=2;}
  else{
    b=place(w,{x:face==='left'?w.bodyWidth/2:w.width-w.bodyWidth/2,y:290});
    b.spiderFace=face==='left'?-1:1;
  }
  return {w,b};
}
const faces=['floor','left','right','ceiling'];
function hunt(face,seed,edit={},scene=fixture(face)){
  const {w,b}=scene,brain=createSpiderBrain({...standardWeights,...edit}),habitat=createFlyHabitat(seed);
  // The retinal comparison starts with a visible encounter on each perch.
  // Screenshot trials (no preset face) use the first map-wide release.
  for(let i=0;i<512;i++){
    if(!habitat.release(w,b))return {spawned:false,caught:false,strikes:0};
    const dx=habitat.fly.x-b.x-w.bodyWidth/2,dy=habitat.fly.y-b.y-w.bodyHeight/2;
    if(!face || (Math.hypot(dx,dy)<140 && seesFly(w,b,habitat.fly)))break;
    habitat.clear();
  }
  assert.ok(habitat.fly,'expected an in-range prey encounter');
  const points=supportPoints(w,62);
  let strikes=0,oriented=false;
  for(let i=0;i<144*10 && habitat.fly;i++){
    habitat.advance(w,b,false);
    const cmd=brain.act(w,b,null,points,true,null,habitat.fly);
    if(cmd&STRIKE)strikes++;
    if(brain.hunt==='Watching fly' || brain.hunt==='Crouching')oriented=true;
    step(w,b,cmd);
    if(habitat.collect(w,b))return {spawned:true,caught:true,strikes,oriented,seconds:i/144};
  }
  return {spawned:true,caught:false,strikes,oriented};
}
test('a fly snags real material, struggles on its moving bead and flies free when the strand is cut',()=>{
  const {w,b}=fixture('floor'),h=createFlyHabitat(83);
  const strand={nodes:[{x:480,y:230,ox:480,oy:230,pinned:true},{x:480,y:265,ox:480,oy:265,pinned:false}]};
  let intact=true;
  const web={captureStrands:()=>intact?[strand]:[],holdsStrand:s=>intact && s===strand};
  assert.ok(h.release(w,b));
  const f=h.fly;Object.assign(f,{x:473,y:250,homeX:500,homeY:250,phase:0,vx:80,vy:0});
  for(let i=0;i<144 && !f.trapped;i++)h.advance(w,b,false,web);
  assert.equal(f.trapped?.strand,strand);
  const originalY=f.y;for(const p of strand.nodes)p.y+=12;
  h.advance(w,b,false,web);assert.ok(f.y>originalY+10);
  assert.notDeepEqual(flyRows(f),flyRows({...f,trapped:null}));
  const rider={...b,x:f.x-w.bodyWidth/2,y:f.y-w.bodyHeight/2,grounded:false,spiderOnSilk:true,spiderFlight:0};
  assert.ok(canCatchFly(w,rider,f));assert.ok(!canCatchFly(w,rider,{...f,trapped:null}));
  intact=false;h.advance(w,b,false,web);assert.ok(!f.trapped);
  assert.ok(Number.isFinite(f.x+f.y) && Math.hypot(f.vx,f.vy)>0);
  const wall=buildWorld([{id:'divider',type:'wall',x1:481,x2:481,y1:200,y2:290}],960,540,'spider');
  assert.equal(snagSilk(wall,{x:482,y:250},{x:482,y:250,age:1},[strand]),null);
});

test('Mica reaches a fly snagged on her completed web, wraps it and stores it',()=>{
  const r=replaySnaredFly(41);
  assert.ok(r.snag>0 && r.pickup>r.snag+100 && r.finished>r.pickup);
  assert.equal(r.stored,1);
});

test('all four perches hold at rest, and signed inputs crawl along the contacted surface',()=>{
  for(const face of faces){
    const {w,b}=fixture(face),x=b.x,y=b.y;
    for(let i=0;i<144;i++)step(w,b,0);
    assert.ok(Math.hypot(b.x-x,b.y-y)<.01,face);
    const vertical=face==='left'||face==='right';
    for(let i=0;i<32;i++)step(w,b,vertical?CLIMB:LEFT);
    assert.ok(vertical?b.y<y-15:b.x<x-15,face);
    for(let i=0;i<64;i++)step(w,b,vertical?DESCEND:RIGHT);
    assert.ok(vertical?b.y>y+15:b.x>x+15,face);
  }
});
test('a real jump sticks on impact with the underside and can launch back into free space',()=>{
  const w=buildWorld([slab,{...slab,id:'start',y1:305,y2:326}],960,540,'spider');
  const b=place(w,{x:400,y:305},true);
  for(let i=0;i<100 && b.spiderFace!==2;i++)step(w,b,i===0?JUMP:0);
  assert.equal(b.spiderFace,2);assert.equal(b.y,slab.y2);
  for(let i=0;i<50;i++)step(w,b,0);
  assert.equal(b.y,slab.y2);
  step(w,b,JUMP|RIGHT);
  assert.ok(b.vy>0 && b.vx>0 && !b.spiderFace);
});
test('a removed ceiling releases the spider and an intervening slab hides prey',()=>{
  const {w,b}=fixture('ceiling');
  assert.equal(seesFly(w,b,{x:460,y:155}),false);
  assert.equal(seesFly(w,b,{x:460,y:240}),true);
  const empty=buildWorld([],960,540,'spider');
  for(let i=0;i<20;i++)step(empty,b,0);
  assert.equal(b.spiderFace,0);assert.ok(b.y>206);
});
test('repeated releases cover the map and keep the fly clear of map geometry and Mica',()=>{
  const wall={id:'divider',type:'wall',x1:480,x2:480,y1:0,y2:540};
  const w=buildWorld([slab,wall],960,540,'spider'),b=place(w,{x:50,y:540},true);
  const habitat=createFlyHabitat(12345),quadrants=new Set(),homes=new Set();
  for(let i=0;i<64;i++){
    habitat.clear();
    assert.ok(habitat.release(w,b));
    const f=habitat.fly,{x,y}=f;
    assert.ok(x>=8 && x<=952 && y>=8 && y<=532);
    assert.ok(Math.abs(x-480)>=5.5);
    assert.ok(x<=slab.x1-5.5 || x>=slab.x2+5.5 || y<=slab.y1-3 || y>=slab.y2+3);
    assert.ok(x<=b.x-5.5 || x>=b.x+w.bodyWidth+5.5 || y<=b.y-3 || y>=b.y+w.bodyHeight+3);
    quadrants.add([x>480,y>270].join());homes.add([x,y].join());
    assert.ok(habitat.release(w,b));assert.equal(habitat.fly,f);
  }
  assert.equal(quadrants.size,4);assert.equal(homes.size,64);
});

test('wild flies respawn in fresh locations after a catch',()=>{
  const {w,b}=fixture('floor'),habitat=createFlyHabitat(91),homes=new Set(),quadrants=new Set();
  for(let i=0;i<144*1200 && homes.size<12;i++){
    habitat.advance(w,b,true);
    if(habitat.fly?.age===0){
      const {homeX,homeY}=habitat.fly;
      homes.add([homeX,homeY].join());quadrants.add([homeX>480,homeY>270].join());
      const pouncing={x:homeX-w.bodyWidth/2,y:homeY-w.bodyHeight/2,spiderFlight:1};
      assert.ok(habitat.collect(w,pouncing));
    }
  }
  assert.equal(homes.size,12);assert.equal(quadrants.size,4);
});

test('an uncaught fly stays alive, including when a desktop refresh covers its position',()=>{
  const {w,b}=fixture('floor'),habitat=createFlyHabitat(18);
  habitat.release(w,b);
  const f=habitat.fly;
  for(let i=0;i<144*120;i++)habitat.advance(w,b,false);
  assert.equal(habitat.fly,f);assert.ok(f.age>119);
  const x=f.x,y=f.y;
  const covered={...slab,x1:x-18,y1:y-18,x2:x+18,y2:y+18};
  const changed=buildWorld([covered],960,540,'spider');
  habitat.advance(changed,b,false);
  assert.equal(habitat.fly,f);assert.equal(habitat.caught,0);
  assert.ok(Math.hypot(f.x-x,f.y-y)<26);
  assert.ok(f.x<=covered.x1 || f.x>=covered.x2 || f.y<=covered.y1 || f.y>=covered.y2);
  const full=buildWorld([{...slab,x1:0,y1:0,x2:960,y2:540}],960,540,'spider');
  habitat.advance(full,b,true);habitat.advance(w,b,true);
  assert.equal(habitat.fly,f);
});

test('Mica spots distant prey through thin ledges and takes a closing route',()=>{
  const line={id:'edge',type:'floor',x1:0,x2:960,y1:498,y2:498};
  const w=buildWorld([line],960,540,'spider'),b=place(w,{x:50,y:540},true);
  const brain=createSpiderBrain(),points=supportPoints(w,62),f={id:1,x:910,y:477};
  assert.ok(seesFly(w,b,f));
  let stalked=false,hit=false;
  for(let i=0;i<144*16;i++){
    const cmd=brain.act(w,b,null,points,true,null,f);
    stalked ||= brain.hunt==='Stalking fly';
    step(w,b,cmd);
    if(b.spiderFlight>0 && Math.hypot(b.x+w.bodyWidth/2-f.x,b.y+w.bodyHeight/2-f.y)<18){hit=true;break;}
  }
  assert.ok(stalked);assert.ok(hit);
});

test('a solid occluder leaves only a short memory of the last visible location',()=>{
  const {w,b}=fixture('floor'),brain=createSpiderBrain(),f={x:600,y:370,id:1};
  for(let i=0;i<60;i++)brain.act(w,b,null,[],true,null,f);
  const wall=buildWorld([{...slab,x1:500,x2:510,y1:0,y2:540}],960,540,'spider');
  f.x=920;
  assert.equal(seesFly(wall,b,f),false);
  brain.act(wall,b,null,[],true,null,f);
  assert.equal(brain.hunt,'Checking last sighting');assert.equal(brain.focus.x,600);
  for(let i=0;i<190;i++)brain.act(wall,b,null,[],true,null,f);
  assert.equal(brain.focus,null);assert.equal(brain.hunt,null);
});

test('a crowded map yields its last open pocket and a fully covered map yields no fly',()=>{
  const block={...slab,x1:0,y1:0,x2:944,y2:540},b={x:0,y:0};
  const habitat=createFlyHabitat(19),tight=buildWorld([block],960,540,'spider');
  assert.ok(habitat.release(tight,b));
  assert.ok(habitat.fly.x>=949.5 && habitat.fly.x<=952);
  habitat.clear();
  assert.equal(habitat.release(buildWorld([{...block,x2:960}],960,540,'spider'),b),false);
  assert.equal(habitat.fly,null);
});

test('matched flying-prey trials with and without the retinal connection',()=>{
  for(const face of faces){
    let caught=0,strikes=0;
    for(let seed=1;seed<=16;seed++){
      const id=Math.imul(seed,2654435761)>>>0;
      const r=hunt(face,id);caught+=Number(r.caught);strikes+=r.strikes;
      const off=hunt(face,id,{attention:0});
      assert.equal(off.strikes,0);assert.equal(off.caught,false);
    }
    console.log(face,{caught,strikes,trials:16});
    assert.ok(caught>=8,face);
  }
});

if(process.env.MICA_REPORT){
  for(const site of ['community-stackexchange','culture-libraryofcongress','tools-pandoc']){
    const data=JSON.parse(readFileSync(new URL('../corpus/public-web/validation/'+site+'/labels.json',import.meta.url),'utf8'));
    const w=buildWorld(data.labels,data.width,data.height,'spider');
    for(const [setting,edit] of Object.entries({program:{},noLead:{lead:0},noAttention:{attention:0}})){
      let released=0,caught=0,firstStrike=0;
      for(let i=0;i<40;i++){
        const b=place(w,{x:130+(i*137)%710,y:w.height*(.3+i%5*.16)},true);
        const r=hunt(null,Math.imul(1009+i,2654435761)>>>0,edit,{w,b});
        released+=+r.spawned;caught+=+r.caught;firstStrike+=Number(r.caught && r.strikes===1);
      }
      console.log('Screenshot replay',JSON.stringify({site,setting,placements:40,released,caught,firstStrike}));
    }
  }
}
