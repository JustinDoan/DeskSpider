import {readFileSync,writeFileSync} from 'node:fs';
import {buildWorld,supportPoints,place} from '../dist/runner.js';
import {createSilkWeb} from '../dist/silk-web.js';
import {createFlyHabitat} from '../dist/fly.js';
import {createSpiderBrain} from '../dist/spider-brain.js';

const maps=JSON.parse(readFileSync('runs/mica-fly-climb/maps.json','utf8'));
const [out,count='12',variant='crop']=process.argv.slice(2),results=[];
const frame=variant==='inset'?{x:210,y:36,width:1920,height:1080}:{x:0,y:0,width:1093,height:981};
for(const [profile,labels] of Object.entries(maps))for(let seed=1;seed<=+count;seed++){
  const shifted=labels.map(l=>({...l,x1:l.x1+frame.x,x2:l.x2+frame.x,y1:l.y1+frame.y,y2:l.y2+frame.y}));
  const w=buildWorld(shifted,frame.width,frame.height,'spider'),b=place(w,{x:(384+frame.x)*w.scale,y:(334+frame.y)*w.scale});
  const web=createSilkWeb(),brain=createSpiderBrain(),flies=createFlyHabitat(seed),points=supportPoints(w,77);
  flies.release(w,b);
  const x=(880+frame.x)*w.scale,y=(23+frame.y)*w.scale;
  Object.assign(flies.fly,{x,y,homeX:x,homeY:y});
  let spans=0,closest=Infinity,climbed=0,tick=0;
  for(;tick<144*45;tick++){
    const f=flies.fly,goal=web.goal(w,b,true,f,true);
    flies.advance(w,b,false);
    const cmd=brain.act(w,b,goal,points,true,null,f);
    if(!web.riding)web.move(w,b,cmd);
    web.advance(w,b,f);
    if(tick%12===0)spans=Math.max(spans,web.paths().filter(s=>s.end).length);
    climbed+=+(b.spiderOnSilk===true);
    closest=Math.min(closest,Math.hypot(b.x+w.bodyWidth/2-f.x,b.y+w.bodyHeight/2-f.y));
    if(flies.collect(w,b)){web.catchFly(f);break;}
  }
  results.push({profile,seed,caught:!flies.fly,seconds:tick/144,spans,climbed,closest});
}
const summary=Object.fromEntries(Object.keys(maps).map(k=>{const r=results.filter(v=>v.profile===k);return [k,{
  caught:r.filter(v=>v.caught).length,trials:r.length,built:r.filter(v=>v.spans).length,
  seconds:r.reduce((n,v)=>n+v.seconds,0)/r.length}];}));
console.log(summary);writeFileSync(out,JSON.stringify({frame,summary,results},null,2));
