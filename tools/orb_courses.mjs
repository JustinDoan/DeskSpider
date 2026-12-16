// Fit the benefit of a web on an existing frame. Evaluate on independent
// geometry and unseen sweeps, comparing several sites and tensions per trial.
import {mkdirSync,writeFileSync} from 'node:fs';
import {generator} from './spider_courses.mjs';
import {designOrb,orbFeatures} from '../dist/orb-web.js';
import {weaveScore} from '../dist/weave-policy.js';
import {snagSilk} from '../dist/fly.js';

const train=process.argv[2]==='train',n=Number(process.argv[3]??(train?1200:180));
const random=generator(train?95437:929803);
const compact=process.argv.includes('--compact'),name=compact?'compactOrb':'orb';
const weights=train?null:compact?(await import('../dist/compactOrb-weights.js')).compactOrbWeights:
  (await import('../dist/orb-weights.js')).orbWeights;
const world={bodyHeight:13,cells:{x:{},y:{}}};
const dir='runs/mica-weave';
mkdirSync(dir,{recursive:true});
const data=[],results=[];
function thread(a,b,id){
  const n=Math.max(5,Math.ceil(Math.hypot(b.x-a.x,b.y-a.y)/9));
  return {quietId:id,nodes:Array.from({length:n+1},(_,i)=>({
    x:a.x+(b.x-a.x)*i/n,y:a.y+(b.y-a.y)*i/n+Math.sin(Math.PI*i/n)*1.3}))};
}
function course(){
  const width=compact?43+random()**2*125:70+random()*245;
  const height=width*(.8+random()*.7),skew=width*(random()-.5)*.52;
  const angle=compact?(random()<.5?0:Math.PI/2)+(random()-.5)*.45:random()*Math.PI;
  const cs=Math.cos(angle),sn=Math.sin(angle);
  const pt=(x,y)=>({x:512+x*cs-y*sn,y:512+y*cs+x*sn});
  const offset=width*(random()-.5)*.32;
  const a=pt(0,0),b=pt(width,0),c=pt(width+skew,height),d=pt(offset,height);
  const left=thread(a,d),right=thread(b,c),first=thread(a,b,Math.floor(random()*90)),second=thread(c,d);
  const pin=(host,i)=>({host,index:i,...host.nodes[i]});
  const pins=[pin(left,0),pin(right,0),pin(right,right.nodes.length-1),pin(left,left.nodes.length-1)];
  const short=Math.min(...pins.map((p,i)=>Math.hypot(p.x-pins[(i+1)%4].x,p.y-pins[(i+1)%4].y)));
  const sweeps=[];
  // Use identical flight segments for all designs on this frame. Do not
  // credit prey that would already have hit a travel strand or crossbar.
  for(let i=0;i<56;i++){
    const t=random(),x=t*d.x+(1-t)*a.x,y=t*d.y+(1-t)*a.y,f=random();
    const from={x:x+(t*c.x+(1-t)*b.x-x)*f,y:y+(t*c.y+(1-t)*b.y-y)*f};
    const to={x:from.x+60*(random()-.5),y:from.y+34*(random()-.5),age:1};
    if(!snagSilk(world,from,to,[left,right,first,second]))sweeps.push([from,to]);
  }
  return [-1,0,1].map(style=>{
    const o=designOrb({pins,short,style},first,second,1),lines=[];
    let seconds=0,p=o.from;
    for(const step of o.steps){
      seconds+=Math.hypot(p.x-step.to.x,p.y-step.to.y)/(step.line?.kind===9?67:97);
      if(step.line){lines.push(step.line);seconds+=(step.line.kind===9?9:17)/144;}
      p=step.to;
    }
    const caught=sweeps.filter(([a,b])=>snagSilk(world,a,b,lines)).length;
    const area=height*(2*width+skew-offset)/2;
    const gain=caught/56*area/10000/(1+seconds/180);
    const obs=orbFeatures(pins,1,short,style);
    data.push(...obs,gain);
    return {gain,short,style,score:weights?weaveScore(obs,weights):0};
  });
}
for(let i=0;i<n;i++){
  const options=[...course(),...course(),...course(),...course()];
  const best=fn=>options.reduce((a,b)=>fn(a)>fn(b)?a:b);
  results.push({learned:best(x=>x.score).gain,largest:best(x=>x.style===0?x.short:0).gain,
    oracle:best(x=>x.gain).gain,random:options.reduce((a,x)=>a+x.gain,0)/options.length});
}
if(train)writeFileSync(dir+'/'+name+'-examples.f32',Buffer.from(new Float32Array(data).buffer));
else writeFileSync(dir+'/'+name+'-evaluation.json',JSON.stringify(results));
console.log(train?'training':'validation',n*12,'designs',Object.fromEntries(
  Object.keys(results[0]).map(key=>[key,results.reduce((a,r)=>a+r[key],0)/n])));
