import test from 'node:test';
import assert from 'node:assert/strict';
import {buildWorld} from '../dist/runner.js';
import {gapSite,gapSupported} from '../dist/gap-web.js';
import {replay} from './gap_web_replay.mjs';

test('open bays support a physical frame and a recursively woven interior',()=>{
  for(const opts of [{},{hanging:true,shift:25},{rightStart:true,hanging:true,gap:158},{shelves:true,gap:82}]){
    const result=replay({...opts,collect:true});
    assert.equal(result.strands,24);
    assert.equal(result.growth,3);
    const lines=result.frames.at(-1).paths;
    assert.ok(lines.every(s=>!s.live));
    assert.deepEqual(lines.map(s=>s.kind),[...Array(4).fill(8),...Array(20).fill(9)]);
    assert.ok(result.counts.includes(4) && result.counts.includes(12));
    const eps=.01;
    for(const {pts} of lines)for(const [x,y] of pts){
      assert.ok(Number.isFinite(x+y));
      assert.ok(!result.solids.some(([l,t,r,d])=>x>l+eps && x<r-eps && y>t+eps && y<d-eps));
    }
    let recursive=0;
    for(let k=4;k<lines.length;k++){
      const parents=[lines[k].pts[0],lines[k].pts.at(-1)].map(p=>lines.slice(0,k)
        .findIndex(s=>s.pts.some(q=>q[0]===p[0] && q[1]===p[1])));
      assert.ok(parents.every(index=>index>=0));
      assert.notEqual(parents[0],parents[1]);
      if(parents.some(index=>index>=4))recursive++;
    }
    assert.ok(recursive>=1,'the policy uses her own additions as attachment surfaces');
  }
});

test('a new obstacle through the frame invalidates the site even with all four pins present',()=>{
  const labels=[{type:'box',id:'a',mode:'solid',x1:140,x2:240,y1:160,y2:420},
    {type:'box',id:'b',mode:'solid',x1:365,x2:455,y1:190,y2:455}];
  const w=buildWorld(labels,960,540,'spider'),s=gapSite(w,{x:244,y:260},[]);
  assert.ok(s && !s.shelves);assert.ok(gapSupported(w,s));
  const obstacle={type:'floor',id:'text',x1:242,x2:356,y1:s.y-20,y2:s.y-20};
  assert.equal(gapSupported(buildWorld([...labels,obstacle],960,540,'spider'),s),false);
});
