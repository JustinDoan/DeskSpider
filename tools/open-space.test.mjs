import test from 'node:test';
import assert from 'node:assert/strict';
import {buildWorld} from '../dist/runner.js';
import {createDragline} from '../dist/silk-web.js';
import {clearSpan,openings,bindBridge,constrainBridge} from '../dist/open-space.js';

const panel=(x1,x2)=>({type:'box',mode:'solid',id:String(x1),x1,x2,y1:40,y2:500});
const world=labels=>buildWorld(labels,960,540,'spider');
test('survey finds the full gutter between panels and stays inside an offset monitor',()=>{
  const monitors=[0,960].map(x=>({x,y:0,width:960,height:540}));
  const w=buildWorld([panel(960,1300),panel(1500,1920)],1920,540,'spider',
    {monitors,referenceWidth:960,referenceHeight:540});
  const regions=openings(w,w.workAreas[1]);
  assert.ok(regions.some(r=>r.x1<=1300 && r.x2>=1500 && r.y1<=40 && r.y2>=500));
  assert.ok(regions.every(r=>r.x1>=960 && r.x2<=1920));
});
test('a text ledge can be an anchor but cannot bisect a span in either direction',()=>{
  const w=world([{id:'text',type:'floor',x1:40,x2:340,y1:110,y2:110}]);
  const a={x:50,y:50},b={x:180,y:170},dock={x:115,y:110};
  assert.ok(!clearSpan(w,a,b) && !clearSpan(w,b,a));
  assert.ok(clearSpan(w,a,dock) && clearSpan(w,dock,a));
});
test('a bead on a panel underside stays on the exposed side under load',()=>{
  const w=world([panel(120,360)]),p={x:200,y:500};
  bindBridge(w,{nodes:[p]});p.y-=8;constrainBridge(p);
  assert.ok(p.y>=500);
});
test('a map refresh cuts just the bridges obstructed between surviving docks',()=>{
  const w=world([]),travel=createDragline();
  travel.reconcile(w);
  for(const x of [200,700]){
    const anchor={x,y:0,ceiling:true,edge:w.clingEdges.find(e=>e.axis==='y')};
    const end={x,y:540,edge:w.supports[0]};
    travel.addBridge(w,{anchor,end,edge:anchor.edge,district:{},nodes:[{x,y:0,pinned:true},{x,y:270},{x,y:540,pinned:true}]});
  }
  travel.reconcile(world([]));assert.equal(travel.threads.length,2);
  travel.reconcile(world([panel(170,230)]));
  assert.deepEqual(travel.threads.map(s=>s.anchor.x),[700]);
});

test('a strand can curl around the tip of a text ledge without cutting through it',()=>{
  const w=world([{id:'text',type:'floor',x1:760,x2:910,y1:65,y2:65}]);
  const a={x:916,y:69},b={x:912,y:62};
  bindBridge(w,{nodes:[a,b]});
  b.x=904;b.y=68;constrainBridge(b);
  assert.ok(b.x>910 && b.y<65);
  assert.ok(clearSpan(w,a,b));
});

test('uneven sag cannot pull a diagonal across a text tip between beads',()=>{
  const w=world([{id:'line',type:'floor',x1:202,x2:326,y1:142,y2:142}]);
  for(const side of [-1,1]){
    const tip=side>0?326:202;
    const a={x:tip-5*side,y:139},b={x:tip+4*side,y:143};
    bindBridge(w,{nodes:[a,b]});
    a.y+=5;b.y+=8;a.x-=3*side;b.x-=3*side;
    constrainBridge(a);constrainBridge(b);
    assert.ok(clearSpan(w,a,b));
  }
});

test('two branches stay attached to their shared moving knot after the solver settles',()=>{
  const w=world([]),travel=createDragline(),b={x:40,y:30};
  travel.reconcile(w);
  const bead=(x,y,pinned=false)=>({x,y,ox:x,oy:y,pinned});
  const host={anchor:{x:400,y:0},end:{x:400,y:540},district:{},rest:270,
    nodes:[bead(400,0,true),bead(400,270),bead(400,540,true)]};
  travel.addBridge(w,host);
  for(const x of [0,960]){
    travel.addBridge(w,{anchor:{host,index:1,x:400,y:270},end:{x,y:200},district:host.district,
      nodes:[bead(400,270),bead((400+x)/2,235),bead(x,200,true)],rest:Math.abs(400-x)*.49});
  }
  for(let i=0;i<100;i++){
    travel.settle(w,b);
    for(const s of travel.threads.slice(1)){
      assert.equal(s.nodes[0].x,host.nodes[1].x);
      assert.equal(s.nodes[0].y,host.nodes[1].y);
    }
  }
});
