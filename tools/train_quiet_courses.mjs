import {mkdirSync,writeFileSync} from 'node:fs';
import {accessField,accessGain,routeGraph,routeSaving,quietObservation,travelScore} from '../dist/quiet-policy.js';
import {generator} from './spider_courses.mjs';
const train=process.argv[2]==='train',rng=generator(train?721537:182673),rows=[],metrics={};
const nCourses=train?3200:320;
function episode(layout,policy){
  const pins=layout.map(p=>({...p})),spans=[];
  let body=pins[0],benefit=0;
  const seconds=train?rng()*52:policy==='unstable'?1:39;
  const trips=Array.from({length:64},()=>[Math.floor(rng()*layout.length),Math.floor(rng()*layout.length)]);
  const xs=pins.map(p=>p.x),ys=pins.map(p=>p.y);
  const x0=Math.min(...xs),y0=Math.min(...ys),width=Math.max(...xs)-x0,height=Math.max(...ys)-y0;
  const stops=Array.from({length:37},()=>({x:x0+rng()*width,y:y0+rng()*height}));
  for(let turn=0;turn<18;turn++){
    const d=routeGraph(pins,spans,1),field=accessField(pins,spans,1),hidden=accessField(pins,spans,1,stops),options=[];
    for(let k=0;k<36;k++){
      const i=Math.floor(rng()*pins.length),j=Math.floor(rng()*pins.length);
      const a=pins[i],b=pins[j],length=Math.hypot(a.x-b.x,a.y-b.y);
      if(a.surface===b.surface || length<30)continue;
      const obs=quietObservation(pins,spans,d,i,j,body,seconds,1,field);
      const savings=trips.reduce((v,[s,t])=>v+routeSaving(d,i,j,length,s,t),0)/trips.length;
      // A new lane provides access from its interior as well as between its docks.
      // Its lifetime and future trip volume must amortize silk and construction travel.
      const lane=Math.min(65,obs[6]*70)*Math.min(1,length/100);
      const value=(savings*2+lane*.30+2.8*accessGain(hidden,a,b,1))*Math.min(1.6,(seconds/24)**2)
        -6-.026*length-.018*Math.hypot(body.x-a.x,body.y-a.y)-spans.length*.53;
      if(train)rows.push(...obs,value/30);
      options.push({a,b,value,rank:policy==='random'?rng():train?value:travelScore(obs)});
    }
    if(!options.length)break;
    options.sort((a,b)=>b.rank-a.rank);
    const chosen=train && rng()<.38?options[Math.floor(rng()*options.length)]:options[0];
    if(!train && chosen.rank<=0)break;
    const {a,b}=chosen;
    const span={anchor:a,end:b,nodes:[a,{},b]};spans.push(span);
    pins.push({x:(a.x+b.x)/2,y:(a.y+b.y)/2,surface:span,host:span,index:1,face:null});
    benefit+=chosen.value;body=b;
    if(train && turn>3 && rng()<.10)break;
  }
  return {strands:spans.length,benefit};
}
for(let n=0;n<nCourses;n++){
  const layout=[];
  const width=200+rng()*780,height=120+rng()*430;
  if(n%3===0){
    for(let k=0;k<5;k++){
      const x=(k+.5)*width/5,y=(k+.5)*height/5;
      layout.push({x,y:0,face:2,surface:0},{x,y:height,face:0,surface:1},
        {x:0,y,face:-1,surface:2},{x:width,y,face:1,surface:3});
    }
  }else for(let s=0;s<3+Math.floor(rng()*4);s++){
    const face=[0,1,-1,2][Math.floor(rng()*4)],x=rng()*width,y=rng()*height;
    for(let j=0;j<3;j++)layout.push({x:x+(Math.abs(face)===1?0:j*35),y:y+(Math.abs(face)===1?j*35:0),face,surface:s});
  }
  for(const name of train?['teacher']:['learned','unstable','random']){
    const r=episode(layout,name),m=metrics[name]??={strands:0,benefit:0,started:0};
    m.strands+=r.strands/nCourses;m.benefit+=r.benefit/nCourses;m.started+=+(r.strands>0);
  }
}
mkdirSync('runs/quiet-web',{recursive:true});
if(train)writeFileSync('runs/quiet-web/quiet-examples.f32',Buffer.from(new Float32Array(rows).buffer));
else writeFileSync('runs/quiet-web/courses.json',JSON.stringify({nCourses,metrics},null,2));
console.log({nCourses,examples:rows.length/15,metrics});
