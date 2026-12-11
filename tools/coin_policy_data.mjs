import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads';
import {buildWorld,supportPoints,place,step} from '../dist/runner.js';
import {precisionRoute,buildFlightGuide} from '../dist/precision.js';
import {policyObservation,actionClass} from '../dist/coin-policy.js';

const folder='runs/coin-policy';
if(isMainThread){
  mkdirSync(folder,{recursive:true});
  const maps=JSON.parse(readFileSync('runs/coin-navigation/maps.json')).filter(m=>m.split!=='test');
  const parts=await Promise.all(Array.from({length:4},(_,i)=>new Promise((resolve,reject)=>{
    const w=new Worker(new URL(import.meta.url),{workerData:{i,maps:maps.filter((_,j)=>j%4===i)}});
    w.once('message',resolve);w.once('error',reject);
  })));
  writeFileSync(folder+'/data.json',JSON.stringify(parts.flat(),null,2));
  console.log(parts.flat().reduce((a,r)=>a+r.examples,0),'examples');
}else{
  const stats=[];
  for(const map of workerData.maps){
    let seed=12345;
    for(const ch of map.name)seed=(Math.imul(seed,31)+ch.charCodeAt(0))>>>0;
    const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
    const world=buildWorld(map.labels,map.width,map.height),points=supportPoints(world,38);
    if(!points.length)continue;
    const guide=buildFlightGuide(world), rows=[];
    const pick=()=>points[Math.floor(random()*points.length)];
    const attempts=map.split==='train'?108:34;
    let pickups=0,ticks=0;
    for(let task=0;task<attempts;task++){
      const origin=pick(),start=place(world,{x:origin.x+world.bodyWidth/2,y:origin.y+world.bodyHeight},true);
      let goal=pick();
      if(task%3===0)for(let j=0;j<10&&Math.abs(goal.x-start.x)>220;j++)goal=pick();
      const coin={coinId:1,x:goal.x+world.bodyWidth/2,y:Math.max(4,goal.y+world.bodyHeight*.5-random()*80)};
      const result=precisionRoute(world,start,coin,470,guide(coin));
      if(!result.reached || !result.commands.length)continue;
      pickups++; ticks+=result.commands.length;
      const states=[],b={...start};
      for(const input of result.commands){states.push({...b});step(world,b,input);}
      for(let i=0;i<states.length;){
        const body=states[i],input=result.commands[i];
        rows.push(...policyObservation(world,body,coin),actionClass(world,body,coin,input));
        if(i+20<states.length && random()<.4){
          const future=states[Math.min(states.length-1,i+16+Math.floor(random()*160))];
          const relabeled={x:future.x+world.bodyWidth/2,y:future.y+world.bodyHeight/2};
          rows.push(...policyObservation(world,body,relabeled),actionClass(world,body,relabeled,input));
        }
        let j=i+1;
        while(j<states.length && j<i+12 && (result.commands[j]&~20)===(input&~20) && !(result.commands[j]&20))j++;
        i=j;
      }
    }
    const file=folder+'/'+map.name.replaceAll('/','_')+'.f32';
    const data=Float32Array.from(rows);writeFileSync(file,Buffer.from(data.buffer));
    stats.push({file,split:map.split,page:map.name,attempts,pickups,ticks,examples:rows.length/27});
  }
  parentPort.postMessage(stats);
}
