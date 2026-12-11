import {generator} from './spider_courses.mjs';
import {buildWorld,supportPoints,place} from '../dist/runner.js';
import {createFlyHabitat,seesFly} from '../dist/fly.js';

export const families=['sparse','chat','stairs','alcoves','columns','scatter'];
export const hunts=['near','overhead','sheltered','distant','free'];
// Split on the seed's high bit. Each episode owns its generator, independent
// of worker count, trajectory length, or how many spawn candidates it tries.
export function huntCourse(seed,familyIndex,placementIndex){
  const random=generator(seed),r=(lo,hi)=>lo+(hi-lo)*random();
  const pick=n=>Math.floor(random()*n);
  const family=families[familyIndex??pick(families.length)];
  const placement=hunts[placementIndex??pick(hunts.length)];
  const width=960,height=Math.round(r(390,900)),flip=random()<.5,labels=[];
  function add(kind,x,y,ww,hh){
    const a=Math.max(0,Math.min(952,x)),b=Math.min(960,a+ww);
    const t=Math.max(8,Math.min(height-8,y)),d=Math.min(height,t+hh);
    const id='s'+labels.length,x1=flip?960-b:a,x2=flip?960-a:b;
    const label={id,type:'box',mode:'solid',x1,x2,y1:t,y2:d};
    if(kind==='floor')Object.assign(label,{type:'floor',y2:t});
    if(kind==='wall')Object.assign(label,{type:'wall',x2:x1});
    if(kind==='open'){
      const skip=pick(4),sides=['top','left','bottom','right'];
      label.mode='enterable';label.sides=sides.filter((s,i)=>i!==skip && random()<.8);
      if(!label.sides.length)label.sides=[sides[(skip+1)%4]];
    }
    if(kind==='step'){
      const cut=Math.round(r(230,775)),lip=Math.round(r(230,775));
      label.outline=[[0,0],[cut,0],[cut,lip],[1000,lip],[1000,1000],[0,1000]];
      if(flip)label.outline=label.outline.map(([px,py])=>[1000-px,py]).reverse();
    }
    labels.push(label);
  }
  const kinds=['floor','wall','solid','open','step'];
  if(family==='chat'){
    const sidebar=r(75,230),rows=3+pick(19);
    add('open',0,10,sidebar,height-20);
    for(let i=0;i<rows;i++){
      const y=height*(i+.65)/(rows+1),x=sidebar+r(10,60);
      add('floor',x,y,r(60,795-x),1);
      if(random()<.37)add(random()<.5?'solid':'open',x,y+5,r(80,270),r(12,65));
    }
  }else if(family==='stairs'){
    const count=3+pick(10);
    for(let i=0;i<count;i++)add(random()<.5?'floor':'step',40+850*i/count+r(-24,24),
      height*(.89-.73*i/count)+r(-25,25),r(48,190),r(17,90));
  }else if(family==='alcoves'){
    const n=1+pick(6);
    for(let i=0;i<n;i++){
      const x=r(20,810),y=r(20,height*.76),len=r(65,180),depth=r(38,160);
      add('solid',x,y,len,r(9,25));add('wall',random()<.5?x:x+len,y,1,depth);
      if(random()<.65)add('floor',x,y+depth,len*.75,1);
    }
  }else if(family==='columns'){
    const n=2+pick(8);
    for(let i=0;i<n;i++)add(random()<.6?'wall':'solid',(i+.4)*width/n+r(-16,16),
      r(12,height*.46),r(10,65),r(height*.18,height*.66));
  }else{
    const n=family==='sparse'?pick(5):5+pick(32);
    for(let i=0;i<n;i++)add(kinds[pick(kinds.length)],r(0,922),r(12,height*.94),
      r(18,235),r(12,Math.min(170,height*.35)));
  }
  const w=buildWorld(labels,width,height,'spider'),points=supportPoints(w,42);
  const start=points[pick(points.length)],b=place(w,{x:start.x+w.bodyWidth/2,y:start.y+w.bodyHeight});
  b.grounded=true;b.coyote=.08;
  let fly=null,best=-Infinity;
  const cx=b.x+w.bodyWidth/2,cy=b.y+w.bodyHeight/2;
  for(let j=0;j<(placement==='free'?1:12);j++){
    const habitat=createFlyHabitat(Math.floor(random()*2**32));
    if(!habitat.release(w,b))continue;
    const f=habitat.fly,distance=Math.hypot(cx-f.x,cy-f.y);
    const score=placement==='near'?-Math.abs(distance-92):placement==='overhead'?cy-f.y-.35*Math.abs(cx-f.x):
      placement==='sheltered'?(!seesFly(w,b,f)?400:0)-Math.abs(distance-260):distance;
    if(score>best){best=score;fly=f;}
  }
  if(!fly)throw Error('No fly spawn on procedural map '+seed);
  return {w,b,fly,goal:fly,labels,width,height,family,placement,seed,age:0};
}
