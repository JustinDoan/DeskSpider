// Measure four-dock reachability using the same body, contact tests, motor
// commands and collision engine as Mica. Truncate each approach for training.
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads';
import {buildWorld,step,place,supportPoints} from '../dist/runner.js';
import {createSpiderBrain} from '../dist/spider-brain.js';
import {atPin,seekGapPin} from '../dist/gap-web.js';
import {scaffoldSites,scaffoldFeatures,orientations} from '../dist/scaffold.js';
import {weaveScore} from '../dist/weave-policy.js';
import {generator} from './spider_courses.mjs';
import {synthetic,families} from './dense_layouts.mjs';

function attempt(w,start,pins,points){
  const b={...start},brain=createSpiderBrain();
  let elapsed=0,reached=0;
  for(const pin of pins){
    const motion={};
    let ticks=0;
    while(!atPin(w,b,pin) && ticks<390){
      const goal=seekGapPin(w,b,pin,motion);
      step(w,b,goal.weaveMotor??brain.act(w,b,goal,points,false));
      ticks++;
    }
    if(!atPin(w,b,pin))break;
    reached++;elapsed+=ticks;
    for(let i=0;i<18;i++)step(w,b,0);
  }
  return .45*reached/4+(reached===4?.55/(1+elapsed/1440):0);
}

function courses({scene,seed}){
  const {width,height,labels,name,source}=scene;
  const w=buildWorld(labels,width,height,'spider'),sites=scaffoldSites(w);
  const random=generator(seed),points=supportPoints(w,62);
  const groups=[];
  for(let repeat=0;repeat<5 && sites.length;repeat++){
    const start=place(w,{x:random()*w.width,y:repeat?random()*w.height:w.height},true);
    if(repeat===3){
      const p=sites[Math.floor(random()*sites.length)].pins[Math.floor(random()*4)];
      Object.assign(start,{x:p.x+p.dx-w.bodyWidth/2,y:p.y+p.dy-w.bodyHeight/2,
        grounded:p.face===0,spiderFace:p.face});
    }
    if(repeat===4){
      start.y-=w.bodyHeight*.2;start.grounded=false;
      if(w.solids.some(([l,t,r,d])=>start.x+w.bodyWidth>l && start.x<r &&
        start.y+w.bodyHeight>t && start.y<d))continue;
    }
    const options=[];
    const available=sites.slice();
    for(let j=0;j<2 && available.length;j++){
      const [site]=available.splice(Math.floor(random()*available.length),1);
      for(const pins of orientations(site)){
        const x=scaffoldFeatures(w,start,site,pins);
        if(!x.every(Number.isFinite))throw Error('invalid dock features');
        options.push({x,y:attempt(w,start,pins,points)});
      }
    }
    groups.push(options);
  }
  return {source,name,count:labels.length,groups};
}

if(!isMainThread)parentPort.postMessage(workerData.map(courses));
else {
  const [mode='train',file='runs/dense-web/'+mode+'.json',iterations=mode==='train'?'60':'10']=process.argv.slice(2);
  const seed=mode==='train'?98317:3360327;
  const list=JSON.parse(readFileSync(file));
  for(let i=0;i<+iterations;i++)for(const [j,f] of families.entries())
    list.push(synthetic(seed+127*j+997*i,f));
  const work=list.map((scene,i)=>({scene,seed:seed+4099*i}));
  const scenes=(await Promise.all(Array.from({length:5},(_,i)=>new Promise((resolve,reject)=>{
    const w=new Worker(new URL(import.meta.url),{workerData:work.filter((_,k)=>k%5===i)});
    w.once('message',resolve);w.once('error',reject);
  })))).flat();
  const groups=scenes.flatMap(x=>x.groups),examples=groups.flat();
  const stats={layouts:scenes.length,eligible:scenes.filter(s=>s.groups.length).length,
    screenshots:scenes.filter(s=>s.source!=='generated'&&s.groups.length).length,
    examples:examples.length,complete:examples.filter(e=>e.y>.45).length,
    denseExamples:scenes.filter(s=>s.count>=40).flatMap(s=>s.groups).flat().length};
  if(mode==='train'){
    mkdirSync('runs/mica-weave',{recursive:true});
    writeFileSync('runs/mica-weave/scaffold-examples.f32',Buffer.from(
      new Float32Array(examples.flatMap(e=>[...e.x,e.y])).buffer));
  }else{
    const {scaffoldWeights}=await import('../dist/scaffold-weights.js');
    for(const [name,score] of Object.entries({model:e=>weaveScore(e.x,scaffoldWeights),nearest:e=>-e.x[7],oracle:e=>e.y})){
      const chosen=groups.map(g=>g.reduce((a,b)=>score(a)>=score(b)?a:b));
      stats[name]={completed:chosen.filter(e=>e.y>.45).length,attempts:chosen.length,
        utility:chosen.reduce((n,e)=>n+e.y,0)/chosen.length};
    }
    stats.random=groups.reduce((n,g)=>n+g.filter(e=>e.y>.45).length/g.length,0)/groups.length;
  }
  console.log(stats);
  writeFileSync('runs/dense-web/'+mode+'-metrics.json',JSON.stringify(stats,null,2));
}
