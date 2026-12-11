// Check whether a route planned on screenshot predictions still lands on the annotated shelf.
import {readFile,readdir,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {buildWorld,step} from '../dist/runner.js';
import {catPounce} from '../dist/cat.js';
import {predictor,profileSensitivity} from '../runtime.mjs';
import {seeded} from './detour_challenges.mjs';

const root=process.cwd(),dir=resolve(process.argv[2]??'corpus/robust-v1/test');
const infer=predictor(root,0),random=seeded(831301);
function clear(w,b){
  return !w.solids.some(([x,y,r,d])=>b.x<r && b.x+w.bodyWidth>x && b.y<d-.01 && b.y+w.bodyHeight>y+.01);
}
function launch(w,x,y){
  return {x:x-w.bodyWidth/2,y:y-w.bodyHeight,vx:0,vy:0,grounded:true,coyote:.075,wall:0,lock:0,jumpBuffer:0,facing:1};
}
function perches(w){
  const pts=[];
  for(const s of w.supports){
    if(s.at>w.height-2 || s.at<w.bodyHeight || s.max-s.min<w.bodyWidth+4)continue;
    const left=s.min+w.bodyWidth/2+1,right=s.max-w.bodyWidth/2-1;
    for(let i=0,n=Math.max(1,Math.ceil((right-left)/28));i<n;i++){
      const x=left+(right-left)*(i+.5)/n;
      if(clear(w,launch(w,x,s.at)))pts.push({x,y:s.at});
    }
  }
  return pts;
}
function nearbyStart(w,p){
  const y=w.supports.filter(s=>Math.abs(s.at-p.y)<=3 && p.x-w.bodyWidth/2>=s.min-1 && p.x+w.bodyWidth/2<=s.max+1)
    .map(s=>s.at).sort((a,b)=>Math.abs(a-p.y)-Math.abs(b-p.y))
    .find(y=>clear(w,launch(w,p.x,y)));
  return y===undefined?null:launch(w,p.x,y);
}
const profiles=['desktop','web','detail','context','dense'],results=[];
for(const file of (await readdir(dir)).sort()){
  const folder=join(dir,file),data=JSON.parse((await readFile(join(folder,'labels.json'),'utf8')).replace(/^\uFEFF/,''));
  const world=buildWorld(data.labels,data.width,data.height,'cat');
  const pts=perches(world),pairs=[];
  for(const from of pts)for(const to of pts){
    const dx=Math.abs(from.x-to.x),dy=to.y-from.y;
    if(dx>=25&&dx<=124 && Math.abs(dy)>=10 && dy>=-82 && dy<=95)pairs.push([from,to,random()]);
  }
  pairs.sort((a,b)=>a[2]-b[2]);
  const tasks=[];
  for(const [from,to] of pairs){
    if(tasks.some(t=>Math.abs(t.from.x-from.x)<30&&t.from.y===from.y&&Math.abs(t.to.x-to.x)<30&&t.to.y===to.y))continue;
    if(catPounce(world,launch(world,from.x,from.y),to))tasks.push({from,to});
    if(tasks.length>=24)break;
  }
  const row={file,tasks:tasks.length,models:{}};
  for(const profile of profiles){
    const pred=await infer(join(folder,'screenshot.png'),profileSensitivity(profile).balanced,profile);
    const w=buildWorld(pred.labels,data.width,data.height,'cat');
    const score={starts:0,planned:0,transferred:0};
    for(const {from,to} of tasks){
      const b=nearbyStart(w,from);
      if(!b)continue;
      score.starts++;
      const plan=catPounce(w,b,to);
      if(!plan)continue;
      score.planned++;
      const actual=launch(world,from.x,from.y);
      for(const input of plan.commands)step(world,actual,input);
      if(actual.grounded && Math.abs(actual.x+world.bodyWidth/2-to.x)<=18 && Math.abs(actual.y+world.bodyHeight-to.y)<=4)score.transferred++;
    }
    row.models[profile]=score;
  }
  results.push(row);
}
const total=k=>results.reduce((a,r)=>a+r[k],0);
const totals=Object.fromEntries(profiles.map(k=>[k,Object.fromEntries(['starts','planned','transferred'].map(v=>
  [v,results.reduce((a,r)=>a+r.models[k][v],0)]))]));
const report={tasks:total('tasks'),totals,results};
await writeFile(process.argv[3]??'runs/cat/perches.json',JSON.stringify(report,null,2));
console.log(JSON.stringify({tasks:report.tasks,totals}));process.exit(0);
