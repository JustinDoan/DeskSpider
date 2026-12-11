// Compare complete webs with the same silk-placement budget on hidden fly paths.
import {createWriteStream,readFileSync} from 'node:fs';
import {once} from 'node:events';
import {buildWorld} from '../dist/runner.js';
import {moveFly} from '../dist/fly.js';
import {quietObservation,accessField,routeGraph,travelScore} from '../dist/quiet-policy.js';
import {weaveScore} from '../dist/weave-policy.js';
import {generator} from './spider_courses.mjs';

const [mode='train',count='3000',seed='76123',dir='runs/foraging-silk']=process.argv.slice(2);
const world=buildWorld([],960,540,'spider'),train=mode==='train';
const data=train?createWriteStream(dir+'/forage-examples.f32'):null;
const weights=train?null:JSON.parse(readFileSync(dir+'/forage-actor.json'));
const totals={};
function makeOpening(rng){
  const width=90+650*rng(),height=80+360*rng(),pins=[];
  for(let i=0;i<16;i++){
    const side=i%4,t=(Math.floor(i/4)+rng())/4;
    pins.push({x:90+width*(side===0?0:side===1?1:t),y:48+height*(side===2?0:side===3?1:t),
      surface:side,face:[-1,1,2,0][side]});
  }
  const flights=[];
  for(let i=0;i<32;i++){
    const x=90+rng()*width,y=48+rng()*height;
    const fly={x,y,homeX:x,homeY:y,phase:rng()*Math.PI*2,age:rng()*5,vx:0,vy:0};
    const path=[{x,y}];
    for(let t=0;t<216;t++){
      fly.age+=1/144;moveFly(world,fly);
      if(t%18===17)path.push({x:fly.x,y:fly.y});
    }
    flights.push(path);
  }
  return {pins,flights};
}
function crosses(a,b,p,q){
  const dx=b.x-a.x,dy=b.y-a.y,vx=q.x-p.x,vy=q.y-p.y,det=dx*vy-dy*vx;
  if(Math.abs(det)<.00001)return false;
  const t=((p.x-a.x)*vy-(p.y-a.y)*vx)/det,s=((p.x-a.x)*dy-(p.y-a.y)*dx)/det;
  return t>=0 && t<=1 && s>=0 && s<=1;
}
function episode(scene,rng,weight,rows){
  const pins=scene.pins.slice(),spans=[],caught=new Set();
  let body=pins[0],silk=0;
  for(let turn=0;turn<8;turn++){
    const field=accessField(pins,spans,1),graph=routeGraph(pins,spans,1);
    let best,rank=-Infinity;
    for(let k=0;k<24;k++){
      const i=Math.floor(rng()*pins.length),j=Math.floor(rng()*pins.length),a=pins[i],b=pins[j];
      const length=Math.hypot(a.x-b.x,a.y-b.y);
      if(a.surface===b.surface || length<30 || spans.some(s=>(s.anchor===a && s.end===b)||(s.anchor===b && s.end===a)))continue;
      const features=quietObservation(pins,spans,graph,i,j,body,40,1,field);
      const hits=[];
      for(let h=0;h<scene.flights.length;h++){
        if(caught.has(h))continue;
        const p=scene.flights[h];
        if(p.some((v,t)=>t>0 && crosses(a,b,p[t-1],v)))hits.push(h);
      }
      const utility=hits.length-.004*length-.002*Math.hypot(body.x-a.x,body.y-a.y);
      if(train)rows.push(...features,utility);
      const value=train?(rng()<.3?rng()*4:utility):travelScore(features)+weight*weaveScore(features,weights);
      if(value>rank){rank=value;best={a,b,hits,length};}
    }
    if(!best)break;
    const {a,b,hits,length}=best,s={anchor:a,end:b,nodes:[a,{},b]};
    spans.push(s);pins.push({x:(a.x+b.x)/2,y:(a.y+b.y)/2,surface:s,host:s,index:1,face:null});
    for(const h of hits)caught.add(h);
    body=b;silk+=length;
  }
  return {captures:caught.size,silk,branches:spans.filter(s=>s.anchor.host||s.end.host).length};
}
for(let i=0;i<Number(count);i++){
  const scene=makeOpening(generator(+seed+i*7919)),rows=[];
  for(const weight of train?[0]:[0,.75,1.5,3]){
    const r=episode(scene,generator(+seed+i*1597+2),weight,rows),stats=totals[weight]??={captures:0,silk:0,branches:0};
    for(const k of Object.keys(stats))stats[k]+=r[k];
  }
  if(data && !data.write(Buffer.from(new Float32Array(rows).buffer)))await once(data,'drain');
}
if(data){data.end();await once(data,'finish');}
console.log(JSON.stringify({count:+count,seed:+seed,flightsPerScene:32,placements:8,totals},null,2));
