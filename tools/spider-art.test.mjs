import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {micaPlacement,micaPose,micaSilk} from '../dist/spider.js';

test('the complete stride cycle plays against all four contact planes in both directions',()=>{
  const sheet=readFileSync(new URL('../dist/mica.png',import.meta.url));
  assert.equal(sheet.readUInt32BE(16),128*8);
  assert.equal(sheet.readUInt32BE(20),128*22);
  for(const [orientation,face,dir] of [[0,0,1],[1,0,-1],[2,2,1],[3,2,-1],
    [4,1,-1],[5,1,1],[6,-1,-1],[7,-1,1]]){
    const b={grounded:face===0,spiderFace:face,spiderAlong:dir,facing:dir,vx:40,vy:40};
    for(let row=0;row<8;row++){
      b.spiderStride=(row+.5)/8;
      assert.equal(micaPose(b,0),row*8+orientation);
    }
  }
});

test('pounce, landing and quiet grooming use their own artwork',()=>{
  const air={facing:1,grounded:false,vx:160,vy:-190,spiderFlight:1.25};
  const row=(b,t=0)=>Math.floor(micaPose(b,t)/8);
  assert.deepEqual([row(air),row({...air,spiderFlight:1.1}),row({...air,vy:0,spiderFlight:.9}),
    row({...air,vy:170,spiderFlight:.7})],[13,20,14,15]);
  const perch={grounded:true,facing:1,vx:0,vy:0};
  assert.deepEqual([.9,.7,.3].map(spiderLand=>row({...perch,spiderLand})),[15,12,19]);
  const idle=new Set(Array.from({length:83},(_,i)=>row(perch,i*100)));
  assert.ok(idle.has(10) && idle.has(21) && idle.has(16));
  assert.equal(micaSilk({bodyHeight:13,bodyWidth:23},perch),null);
});

test('compact artwork stays attached at the toe line on every surface',()=>{
  const w={bodyWidth:23,bodyHeight:13},b={x:80,y:50};
  for(let orientation=0;orientation<8;orientation++){
    const {x,y,unit}=micaPlacement(w,b,orientation);
    assert.equal(unit,.25);
    if(orientation<2)assert.equal(y+78*unit,b.y+w.bodyHeight);
    else if(orientation<4)assert.equal(y+52*unit,b.y);
    else{
      assert.equal(y+65*unit,b.y+w.bodyHeight/2);
      const right=orientation<6;
      assert.equal(x+(right?87:41)*unit,right?b.x+w.bodyWidth:b.x);
    }
  }
});
