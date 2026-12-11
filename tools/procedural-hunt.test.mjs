import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {huntCourse,families} from './procedural_hunt.mjs';
import {generator} from './spider_courses.mjs';
import {buildWorld,place,supportPoints} from '../dist/runner.js';
import {createSilkWeb} from '../dist/silk-web.js';
import {createSpiderBrain} from '../dist/spider-brain.js';
import {createFlyHabitat} from '../dist/fly.js';
import {valid,validOutline} from '../dist/geometry.js';

test('each hunt seed reproduces its map and starts both animals in free space',()=>{
  const rng=generator(536),counts=new Set(),kinds=new Set(),seen=new Set();
  for(let i=0;i<300;i++){
    const seed=Math.floor(rng()*2**32),g=huntCourse(seed),again=huntCourse(seed);
    assert.deepEqual([g.labels,g.b,g.fly],[again.labels,again.b,again.fly]);
    counts.add(g.labels.length);seen.add(g.family);
    for(const l of g.labels){
      assert.ok(valid(l));if(l.outline)assert.ok(validOutline(l.outline));
      kinds.add(l.outline?'step':l.mode==='enterable'?'open':l.type);
    }
    for(const [l,t,r,d] of g.w.solids){
      assert.ok(g.fly.x<=l || g.fly.x>=r || g.fly.y<=t || g.fly.y>=d);
      assert.ok(g.b.x+g.w.bodyWidth<=l+1e-5 || g.b.x>=r-1e-5 ||
                g.b.y+g.w.bodyHeight<=t+1e-5 || g.b.y>=d-1e-5);
    }
  }
  assert.equal(seen.size,families.length);assert.equal(kinds.size,5);
  assert.ok(counts.has(0) && Math.max(...counts)>=30);
});

test('Mica catches a drifting fly above a card',()=>{
  const labels=JSON.parse(readFileSync(new URL('./fixtures/high-fly.json',import.meta.url)));
  const w=buildWorld(labels,1093,981,'spider');
  const b=place(w,{x:384*w.scale,y:334*w.scale}),points=supportPoints(w,77);
  const web=createSilkWeb(generator(23)),brain=createSpiderBrain(),flies=createFlyHabitat(7);
  assert.ok(flies.release(w,b));
  const x=880*w.scale,y=23*w.scale;
  Object.assign(flies.fly,{x,y,homeX:x,homeY:y});
  for(let t=0;t<144*15;t++){
    const f=flies.fly,goal=web.goal(w,b,true,f,true);
    flies.advance(w,b,false);
    const cmd=brain.act(w,b,goal,points,true,null,f);
    if(!web.riding)web.move(w,b,cmd);
    web.advance(w,b,f);
    if(flies.collect(w,b))return;
  }
  assert.fail('The high-fly hunt stalled');
});
