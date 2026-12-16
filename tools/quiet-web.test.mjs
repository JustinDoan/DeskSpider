import assert from 'node:assert/strict';
import test from 'node:test';
import {buildWorld,place,step,supportPoints} from '../dist/runner.js';
import {quietBuilder,roundOverhang} from '../dist/quiet-web.js';
import {createSilkWeb,createDragline} from '../dist/silk-web.js';
import {createSpiderBrain} from '../dist/spider-brain.js';
import {generator} from './spider_courses.mjs';

function open(width=190){
  return buildWorld([],width,190,'spider',{referenceWidth:960,referenceHeight:540,
    monitors:[{x:0,y:0,width,height:190}]});
}
function inspect(w,{score=()=>1,changed=null,foreign=[],seconds=38}={}){
  const q=quietBuilder(createDragline(),generator(42),score),b=place(w,{x:110,y:190},true);
  for(let t=0;t<144*seconds;t++){
    if(changed && t%144===0)q.noteDamage(w,changed);
    q.goal(w,b,true,foreign);q.advance();
    if(q.busy)return t/144;
  }
  return Infinity;
}
test('new construction needs local quiet, a bare area, and an affirmative model decision',()=>{
  const w=open(),existing=Array.from({length:18},(_,i)=>({nodes:[{x:-5,y:i*12},{x:200,y:i*12}]}));
  assert.ok(inspect(w)>=24 && inspect(w)<28);
  assert.equal(inspect(w,{score:()=>-1}),Infinity);
  assert.equal(inspect(w,{changed:()=>true}),Infinity);
  assert.equal(inspect(w,{foreign:existing}),Infinity);
  assert.ok(inspect(open(660),{foreign:existing})<32);
  assert.ok(inspect(open(660),{changed:box=>box.x1<220})<32);
});
test('an unfinished travel strand resumes at its original anchor after an extended interruption',()=>{
  const w=buildWorld([],960,540,'spider'),b=place(w,{x:350,y:540},true);
  const web=createSilkWeb(generator(18)),brain=createSpiderBrain(),points=supportPoints(w,62);
  let anchor=null,pause=0;
  for(let tick=0;tick<144*160;tick++){
    const allowed=!pause;
    const goal=web.goal(w,b,allowed);
    if(!web.riding)web.move(w,b,allowed?brain.act(w,b,goal,points,true):0);
    web.advance(w,b);
    const paths=web.paths(),trail=paths.find(s=>s.live && s.kind===4);
    if(pause){assert.equal(trail?.nodes[0],anchor);pause--;}
    else if(!anchor && trail){anchor=trail.nodes[0];pause=144*35;}
    if(anchor && paths.some(s=>s.district && s.anchor===anchor && s.end))return;
  }
  assert.fail('the original strand never reached its second anchor');
});

test('interrupting a paid-out travel strand leaves a physical thread at its original anchor',()=>{
  const w=buildWorld([],960,540,'spider'),b=place(w,{x:350,y:540},true);
  const web=createSilkWeb(generator(18)),brain=createSpiderBrain(),points=supportPoints(w,62);
  for(let tick=0;tick<144*150;tick++){
    const g=web.goal(w,b,true);
    if(!web.riding)web.move(w,b,brain.act(w,b,g,points,true));web.advance(w,b);
    const trail=web.paths().find(s=>s.live && s.kind===4);
    if(!trail)continue;
    const [a,tip]=trail.nodes;
    if(Math.hypot(a.x-tip.x,a.y-tip.y)<30)continue;
    web.catchFly();
    const kept=web.paths().find(s=>s.anchor===a && !s.end);
    assert.ok(kept && kept.nodes.length>2);
    assert.equal(kept.nodes.at(-1).pinned,false);
    for(let i=0;i<288;i++)web.advance(w,b);
    assert.ok(web.paths().includes(kept));
    const mid=kept.nodes[Math.floor(kept.nodes.length/2)];
    web.dragPointer(w,{x:mid.x-5,y:mid.y},true);
    assert.ok(web.dragPointer(w,{x:mid.x+5,y:mid.y},true));
    assert.ok(!web.paths().includes(kept));return;
  }
  assert.fail('no paid-out strand to interrupt');
});

test('a quiet empty desktop gains traversable strands through the open center without prey, a coin, or a build command',()=>{
  let w=buildWorld([],960,540,'spider');
  const b=place(w,{x:350,y:540},true),web=createSilkWeb(generator(18));
  const brain=createSpiderBrain(),points=supportPoints(w,62);
  for(let t=0;t<144*160;t++){
    // The native detector replaces its world when another window updates.
    if(t%96===0)w=buildWorld([],960,540,'spider');
    const g=web.goal(w,b,true);
    if(!web.riding)web.move(w,b,brain.act(w,b,g,points,true));web.advance(w,b);
    if(t<144*24)assert.equal(web.travelStrands,0);

  }
  const built=web.paths().filter(s=>s.district);
  assert.ok(built.length>=2);assert.ok(built.some(s=>s.nodes.some(p=>p.x>w.width*.3 && p.x<w.width*.7 && p.y>w.height*.3 && p.y<w.height*.7)));
  assert.ok(web.hasHome && web.homeStrands>=3);
  web.removeSilk();assert.equal(web.travelStrands,0);assert.equal(web.junctions,0);
});

test('a stalled approach releases its first anchor and triggers a fresh survey',()=>{
  const w=open(410),b=place(w,{x:200,y:190},true);
  const builder=quietBuilder(createDragline(),generator(42),()=>1);
  // Leave the body frozen regardless of the requested motor command.
  for(let t=0;t<144*39;t++){
    builder.goal(w,b,true,[]);
    builder.advance();
  }
  assert.equal(builder.stats.fastened,0);
  assert.equal(builder.stats.expired,1);
  assert.ok(builder.stats.orders>=2);
});

test('Mica can crawl out from below an input bar and round either clear lip',()=>{
  const box=(id,x1,x2,y1,y2)=>({id,type:'box',mode:'solid',x1,x2,y1,y2});
  const bar=box('bar',232,925,455,504),left=box('left',0,232,440,540),right=box('right',925,960,440,540);
  for(const [x,extra,dir] of [[350,[],-1],[700,[],1],[350,[left],1],[700,[left,right],0]]){
    const w=buildWorld([bar,...extra],960,540,'spider');
    const b={...place(w,{x,y:540},true),x,y:504,spiderFace:2,grounded:false},m={};
    assert.equal(roundOverhang(w,b,{y:540},m),0);
    for(let i=0;i<1200;i++){
      const cmd=roundOverhang(w,b,{y:0},m);
      if(!cmd)break;
      step(w,b,cmd);
      assert.ok(!w.solids.some(([l,t,r,d])=>b.x+w.bodyWidth>l+.001 && b.x<r-.001 &&
        b.y+w.bodyHeight>t+.001 && b.y<d-.001));
    }
    assert.equal(m.lip?.dir??0,dir);
    if(dir){assert.ok(b.grounded);assert.equal(b.y+w.bodyHeight,bar.y1);}
  }
});
