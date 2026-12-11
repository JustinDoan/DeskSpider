import {mkdirSync,writeFileSync} from 'node:fs';
import {sampleCorner,chooseCorner} from '../dist/weave-frame.js';
import {threadDistance} from '../dist/weave-policy.js';
import {generator} from './spider_courses.mjs';

const dir='runs/mica-weave',training=process.argv[2]==='train',count=training?8000:160;
mkdirSync(dir,{recursive:true});
const seed=training?186251:443719,rows=[],means={};
for(let i=0;i<count;i++){
  const random=generator(seed+7919*i),aspect=.8+random()*1.7;
  const w=Math.min(1,aspect),h=Math.min(1,1/aspect);
  for(const method of training?['sample']:['learned','random','previous']){
    const proposal=sampleCorner(random,aspect);
    const knots=method==='learned'?chooseCorner(random,aspect):method==='previous'?
      [[1,0],[0,.62],[.43,0],[0,1]]:proposal.points;
    const pins=knots.map(([x,y])=>({x:x*w,y:y*h}));
    const silk=pins.slice(1).map((b,k)=>({a:pins[k],b}));
    const holes=[];
    for(let j=0;j<20;j++)for(let k=0;k<20-j;k++){
      const p={x:(k+.35)*w/20,y:(j+.35)*h/20};
      holes.push(Math.min(...silk.map(l=>threadDistance(p,l))));
    }
    holes.sort((a,b)=>a-b);
    const gap=holes.reduce((s,v)=>s+v,0)/holes.length,tail=holes[Math.floor(.9*holes.length)];
    if(training)rows.push(...proposal.features,5-23*(gap+.55*tail));
    else means[method]=(means[method]??0)+gap/count;
  }
}
if(training)writeFileSync(dir+'/corner-examples.f32',Buffer.from(new Float32Array(rows).buffer));
else {const r={count,seed,meanGap:means};console.log(r);writeFileSync(dir+'/corners-held-out.json',JSON.stringify(r,null,2));}
