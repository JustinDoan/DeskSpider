import {readFileSync,writeFileSync} from 'node:fs';
import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads';
import {buildWorld,place,supportPoints,route,step} from '../dist/runner.js';
import {anchors,buildNavigationMap} from '../dist/navigation.js';
import {touchesCoin} from '../dist/coins.js';

const root='runs/coin-navigation';
function tasks(map,world,points){
  let seed=247;
  for(const char of map.name)seed=(Math.imul(seed,31)+char.charCodeAt(0))>>>0;
  function random(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;}
  const spots=anchors(world,points),result=[];
  const pick=()=>spots[Math.floor(random()*spots.length)];
  for(let i=0;i<16;i++){
    const hard=i%2===0;let pair;
    for(let tries=0;tries<180;tries++){
      const from=pick(),to=pick();
      if(!from||!to)break;
      const dx=Math.abs(to.x-from.x),dy=to.y-from.y;
      if(hard ? dy > -95 || dx<70 : Math.hypot(dx,dy)<140)continue;
      const coin={x:to.x,y:to.y-world.bodyHeight*(i%4<2?.58:1.85),coinId:i+1};
      if(coin.y<6||world.solids.some(([x1,y1,x2,y2])=>coin.x>=x1&&coin.x<=x2&&coin.y>=y1&&coin.y<=y2))continue;
      pair={start:place(world,from,true),coin,hard};break;
    }
    if(pair)result.push(pair);
  }
  return result;
}

function bench(map,models,trees,budget){
  const world=buildWorld(map.labels,map.width,map.height),points=supportPoints(world,36),out=[],maps=new Map();
  for(const [index,{start,coin,hard}] of tasks(map,world,points).entries()){
    for(const model of models){
      const limit=budget || (map.profile==='web'?220:180);
      const time=performance.now();
      const scout=model.scout?route(world,start,coin,Math.min(model.scout,limit)):null;
      let plan=scout;
      if(!scout?.reached && (scout?.expanded??0)<limit){
        if((model.mode==='trees'||model.mode==='geo')&&!maps.has(model.name)){
          maps.set(model.name,buildNavigationMap(world,points,model.mode==='trees'?trees:null,model));
        }
        const mapGuide=maps.get(model.name);
        const guide=model.mode==='direct' ? (_,d)=>d*model.weight/(world.speed*.68) : mapGuide?.estimate(coin);
        plan=route(world,start,coin,limit-(scout?.expanded??0),guide,model.adapt?mapGuide.learn:null);
        plan.expanded+=scout?.expanded??0;
      }
      const ms=performance.now()-time;
      const body={...start};
      for(const command of plan.commands)step(world,body,command);
      const hit=touchesCoin(world,body,coin);
      if(hit!==plan.reached)throw Error('Replay disagrees: '+map.name);
      out.push({page:map.name,index,hard,profile:map.profile,model:model.name,start,coin,budget:limit,observations:maps.get(model.name)?.observations??0,hit,expanded:plan.expanded,ticks:plan.commands.length,ms});
    }
  }
  return out;
}
if(!isMainThread){
  const {maps,models,trees,budget}=workerData;
  parentPort.postMessage(maps.flatMap(map=>bench(map,models,trees,budget)));
} else {
  const [split,run,rawModels,rawBudget]=process.argv.slice(2);
  const models=JSON.parse(rawModels),budget=Number(rawBudget)||0;
  const maps=JSON.parse(readFileSync(root+'/maps.json')).filter(m=>m.split===split);
  const trees=JSON.parse(readFileSync(root+'/forest.json'));
  const count=Math.min(4,maps.length);
  const results=(await Promise.all(Array.from({length:count},(_,i)=>new Promise((resolve,reject)=>{
    const worker=new Worker(new URL(import.meta.url),{workerData:{models,trees,budget,maps:maps.filter((_,j)=>j%count===i)}});
    worker.once('message',resolve);worker.once('error',reject);
  })))).flat();
  const summary={};
  for(const {name} of models) {
    const rows=results.filter(r=>r.model===name),hard=rows.filter(r=>r.hard);
    const times=rows.map(r=>r.ms).sort((a,b)=>a-b);
    if(!rows.length)throw Error('Missing evaluation tasks');
    summary[name]={hits:rows.filter(r=>r.hit).length,total:rows.length,hardHits:hard.filter(r=>r.hit).length,
      hardTotal:hard.length,pages:new Set(rows.map(r=>r.page)).size,medianMs:times[Math.floor(times.length/2)],p95Ms:times[Math.floor(times.length*.95)],
      meanExpanded:rows.reduce((s,r)=>s+r.expanded,0)/rows.length};
  }
  writeFileSync(root+'/'+run+'.json',JSON.stringify({split,models,budget,summary,results},null,2));
  console.log(JSON.stringify(summary,null,2));
}
