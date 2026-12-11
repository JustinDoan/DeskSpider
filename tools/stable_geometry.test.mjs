import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { matchSupport, supportRide } from './support_motion.mjs';
import { changedRegion, stableGeometry } from './stable_geometry.mjs';

const box = (x,confidence,mode='solid') => ({x1:x,y1:20,x2:x+50,y2:40,confidence,mode});
test('steady colliders survive score flicker and small coordinate shifts', () => {
  const prior = box(30,.88);
  assert.deepEqual(stableGeometry([prior],[box(32,.70),box(100,.70)],1920,.86), [prior]);
});
test('closed, moved and reclassified windows immediately replace their old geometry', () => {
  const prior = box(30,.88), moved = box(42,.88), open = box(30,.91,'enterable');
  assert.deepEqual(stableGeometry([prior],[],1920,.86), []);
  assert.deepEqual(stableGeometry([prior],[moved,open],1920,.86), [moved,open]);
});


test('support tracking rejects indistinguishable alternatives, absent supports and airborne riders',()=>{
  const {weights}=JSON.parse(readFileSync(new URL('./support_motion_weights.json',import.meta.url)));
  const before={...box(30,.99),appearance:'80'.repeat(144)};
  const left={...before,x1:20,x2:70},right={...before,x1:40,x2:90};
  assert.equal(matchSupport(before,[before],[left,right],960,weights),null);
  assert.equal(matchSupport(before,[before],[],960,weights),null);
  assert.equal(matchSupport(before,[before],[right],960,weights),right);
  assert.equal(supportRide({grounded:false},{},[before],[right],960,weights),null);
});

function tileChange(width,height,x1,y1,x2,y2){
  const tile=32,cols=Math.ceil(width/tile),bounds=Buffer.alloc(4*cols*Math.ceil(height/tile));
  for(let y=0;y<height;y+=tile)for(let x=0;x<width;x+=tile){
    const left=Math.max(x,x1),top=Math.max(y,y1),right=Math.min(x+tile,x2),bottom=Math.min(y+tile,y2);
    if(right>left && bottom>top)bounds.set([left-x,top-y,right-x,bottom-y],4*(y/tile*cols+x/tile));
  }
  return {width,height,tile,bounds:bounds.toString('base64')};
}
test('distant animation cannot remove, add or reclassify colliders on unchanged pixels',()=>{
  const fixed=box(10,.99),popup=box(130,.94),ghost=box(67,.99);
  const changed=changedRegion(tileChange(233,91,129,15,188,44),233,91);
  const update=stableGeometry([fixed],[{...fixed,mode:'enterable'},ghost,popup],233,.86,changed);
  assert.deepEqual(update,[fixed,popup]);
  assert.equal(update[0],fixed);
  assert.deepEqual(stableGeometry(update,[],233,.86,changed),[fixed]);
});
test('changed windows move and disappear, even when desktop changes share a tile with clean boxes',()=>{
  const changed=changedRegion(tileChange(133,67,62,19,131,41),133,67);
  const clean=box(8,.99),moved=box(76,.92),old=box(65,.89);
  assert.equal(changed(clean),false);
  assert.deepEqual(stableGeometry([old,clean],[moved],133,.86,changed),[clean,moved]);
  assert.deepEqual(stableGeometry([clean,moved],[],133,.86,changed),[clean]);
});
test('damage includes the outer edge halo; a resize or missing baseline falls back to fresh detection',()=>{
  const d=tileChange(129,65,126,63,129,65),changed=changedRegion(d,129,65);
  assert.ok(changed({x1:70,y1:22,x2:125,y2:62}));
  assert.equal(changed({x1:65,y1:22,x2:100,y2:60}),false);
  assert.equal(changedRegion(d,128,65),null);
  assert.equal(changedRegion({...d,bounds:''},129,65),null);
  assert.deepEqual(stableGeometry([box(10,.99)],[],129,.86,null),[]);
});
