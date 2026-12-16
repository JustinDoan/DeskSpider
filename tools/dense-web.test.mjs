import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildWorld,place} from '../dist/runner.js';
import {chooseScaffold,scaffoldSites,scaffoldFeatures,orientations,reachablePane} from '../dist/scaffold.js';
import {scaffoldWeights} from '../dist/scaffold-weights.js';
import {compactOrbWeights} from '../dist/compactOrb-weights.js';
import {choosePocket} from '../dist/orb-web.js';
import {synthetic,families} from './dense_layouts.mjs';
import {clearSpan} from '../dist/open-space.js';

test('compact frames still need local quiet, room for Mica and clear sightlines',()=>{
  const rails=[180,235].map(x=>({district:{},end:{},nodes:Array.from({length:12},(_,i)=>({x,y:110+8*i}))}));
  const choose=(labels,age=160,weights=compactOrbWeights)=>choosePocket(buildWorld(labels,960,540,'spider'),
    {x:100,y:225},rails,()=>age,[],()=>false,()=>0,weights);
  assert.equal(choose([],160,null),null);
  assert.ok(choose([]));
  assert.equal(choose([],65),null);
  assert.equal(choose([{type:'floor',x1:168,x2:262,y1:147,y2:147,id:'text'}]),null);
});

test('dense courses produce finite motor features and the ranker honors site vetoes',()=>{
  const counts=[];
  for(const f of families){
    const s=synthetic(39173,f),w=buildWorld(s.labels,s.width,s.height,'spider');
    const b=place(w,{x:350,y:w.height},true);
    const sites=scaffoldSites(w);
    counts.push(s.labels.length);
    for(const site of sites)for(const pins of orientations(site)){
      const x=scaffoldFeatures(w,b,site,pins);
      assert.equal(x.length+1,scaffoldWeights.hidden[0].length);
      assert.ok(x.every(Number.isFinite));
      assert.ok(clearSpan(w,pins[0],pins[1]) && clearSpan(w,pins[2],pins[3]));
    }
    assert.equal(chooseScaffold(w,b,scaffoldWeights,()=>false),null);
  }
  assert.ok(Math.max(...counts)>100 && Math.min(...counts)<2);
});

test('a text gutter must leave above both rows, with a solid receiving wall',()=>{
  const f=synthetic(39173,'editor'),w=buildWorld(f.labels,960,f.height,'spider');
  const slots=scaffoldSites(w).filter(s=>s.pins[0].edge.oneWayFloor && s.pins[1].wall);
  assert.ok(slots.length);
  for(const {pins:[a,b,c,d]} of slots){
    assert.ok(a.y>b.y && d.y>c.y);
    assert.equal(a.face,0);assert.equal(d.face,0);
    assert.equal(b.edge,c.edge);
    assert.notEqual(a.edge,d.edge);
  }
});

test('a header and full-height divider isolate panes but a passable gap leaves them connected',()=>{
  const header={id:'header',type:'box',mode:'solid',x1:0,y1:0,x2:960,y2:40};
  const divider={id:'bar',type:'box',mode:'solid',x1:480,y1:40,x2:484,y2:540};
  const closed=buildWorld([header,divider],960,540,'spider');
  assert.deepEqual(reachablePane(closed,250),{left:0,right:482});
  assert.deepEqual(reachablePane(closed,590),{left:482,right:960});
  const open=buildWorld([header,{...divider,y2:510}],960,540,'spider');
  assert.deepEqual(reachablePane(open,250),{left:0,right:960});
});
