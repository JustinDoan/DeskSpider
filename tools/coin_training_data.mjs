import {readFileSync,writeFileSync} from 'node:fs';
import {buildWorld,supportPoints,sampleCoinMoves} from '../dist/runner.js';
import {anchors,collisionGrid,candidate,linkFeatures} from '../dist/navigation.js';

const root='runs/coin-navigation';
const maps=JSON.parse(readFileSync(root+'/maps.json','utf8'));
let seed=19517;
function random(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;}
const rows=[];
let launches=0;
for(const map of maps.filter(m=>m.split==='train')){
  const world=buildWorld(map.labels,map.width,map.height),occupied=collisionGrid(world);
  const nodes=anchors(world,supportPoints(world,36));
  const starts=nodes.map(point=>({point,order:random()})).sort((a,b)=>a.order-b.order).slice(0,32);
  for(const {point:a} of starts) {
    // Rasterize the union of all reachable character footprints on a small local grid.
    // Landing anchors additionally require ground contact at the correct height.
    const air=new Set(),ground=new Set(),airSamples=[];
    for(const vx of [0,-world.speed,world.speed]){
      const body={x:a.x-world.bodyWidth/2,y:a.y-world.bodyHeight,vx,vy:0,grounded:true,wall:0,coyote:.075,lock:0,jumpBuffer:0,facing:1};
      launches++;
      sampleCoinMoves(world,body,b=>{
        const gx=Math.round((b.x+world.bodyWidth/2)/6),gy=Math.round((b.y+world.bodyHeight/2)/6);
        const key=gy*512+gx;
        if(!air.has(key)){air.add(key);airSamples.push({x:gx*6,y:gy*6});}
        if(b.grounded)ground.add(Math.round((b.y+world.bodyHeight)/3)*512+gx);
      });
    }
    for(const b of nodes){
      if(b===a||!candidate(world,a,b))continue;
      let yes=false;
      const gx=Math.round(b.x/6), gy=Math.round(b.y/3);
      for(let i=-3;i<=3;i++)if(ground.has(gy*512+gx+i))yes=true;
      rows.push([...linkFeatures(world,occupied,a,b,false),Number(yes)]);
    }
    for(let i=0;i<32;i++){
      const b=i%3===0?airSamples[Math.floor(random()*airSamples.length)]:
          {x:a.x+(random()-.5)*380,y:a.y+(random()-.43)*310};
      if(!b || !candidate(world,a,b)||b.x<0||b.x>=world.width||b.y<0||b.y>=world.height||occupied(b.x,b.y))continue;
      let yes=false;
      const gx=Math.round(b.x/6),gy=Math.round(b.y/6);
      for(let y=-2;y<=2&&!yes;y++)for(let x=-1;x<=1;x++)if(air.has((gy+y)*512+gx+x))yes=true;
      rows.push([...linkFeatures(world,occupied,a,b,true),Number(yes)]);
    }
  }
}
writeFileSync(root+'/transitions.json',JSON.stringify(rows));
const stats={trainingPages:maps.filter(m=>m.split==='train').length,launchStates:launches,examples:rows.length,positive:rows.filter(r=>r.at(-1)).length};
writeFileSync(root+'/training.json',JSON.stringify(stats,null,2));console.log(stats);
