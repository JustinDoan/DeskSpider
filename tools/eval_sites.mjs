import {writeFileSync} from 'node:fs';
import {buildWorld,place,supportPoints} from '../dist/runner.js';
import {createSilkWeb} from '../dist/silk-web.js';
import {createSpiderBrain} from '../dist/spider-brain.js';
import {generator} from './spider_courses.mjs';

const box=(id,x1,y1,x2,y2)=>({id,type:'box',mode:'solid',x1,y1,x2,y2});
const text=(x,y,width,n)=>Array.from({length:n},(_,i)=>({
  id:'line'+x+'-'+i,type:'floor',x1:x,x2:x+width-(i%3)*14,y1:y+16*i,y2:y+16*i}));
export const pages={
  blank:[],
  article:[box('nav',0,0,960,42),...text(260,86,420,24),box('photo',704,75,896,230)],
  dashboard:[box('tools',0,0,124,540),...Array.from({length:6},(_,i)=>{
    const x=180+260*(i%3),y=55+235*Math.floor(i/3);return box('tile'+i,x,y,x+185,y+132);
  })],
  chat:[box('rooms',0,0,204,540),...text(240,70,290,14),box('compose',232,455,925,504),...text(760,65,150,10)],
  columns:[box('left',180,85,236,470),box('right',572,60,650,510),...text(700,96,200,18)]
};
export function measure(labels,seed,seconds=160,sample=null,width=960,height=540,interval=48){
  const w=buildWorld(labels,width,height,'spider'),b=place(w,{x:350,y:w.height},true);
  const web=createSilkWeb(generator(seed)),brain=createSpiderBrain(),pts=supportPoints(w,62);
  for(let t=0;t<144*seconds;t++){
    const g=web.goal(w,b,true);
    if(!web.riding)web.move(w,b,brain.act(w,b,g,pts,true));
    web.advance(w,b);
    if(sample && (t+1)%interval===0)sample(w,b,web,(t+1)/144);
  }
  const strands=web.paths().filter(s=>s.district),cells=new Set(),sites=new Set();
  let blocked=0,crossings=0,loose=0;
  const bin=(v,n,size)=>Math.max(0,Math.min(n-1,Math.floor(v/size)));
  for(const s of strands){
    for(const [pin,tip] of [[s.anchor,s.nodes[0]],[s.end,s.nodes.at(-1)]]){
      if(!pin.host)continue;
      const knot=pin.host.nodes[pin.index];
      if(Math.hypot(knot.x-tip.x,knot.y-tip.y)>.01)loose++;
    }
    const p=s.nodes[Math.floor(s.nodes.length/2)];
    sites.add(bin(p.x,4,w.width/4)+4*bin(p.y,3,w.height/3));
    for(const p of s.nodes)cells.add(bin(p.x,8,w.width/8)+8*bin(p.y,5,w.height/5));
    if(labels.some(l=>l.type==='floor' && s.nodes.some((b,i)=>{
      if(!i)return false;
      const a=s.nodes[i-1],t=(l.y1*w.scale-a.y)/(b.y-a.y),x=a.x+t*(b.x-a.x);
      return t>=0 && t<=1 && x>l.x1*w.scale && x<l.x2*w.scale && (i>1 || t>.001) && (i<s.nodes.length-1 || t<.999);
    })))crossings++;
    if(s.nodes.some(p=>w.solids.some(([l,t,r,d])=>p.x>l+.1 && p.x<r-.1 && p.y>t+.1 && p.y<d-.1)))blocked++;
  }
  const double=strands.filter(s=>s.anchor.host && s.end.host).length;
  return {seed,double,loose,strands:strands.length,sites:sites.size,cells:cells.size,blocked,crossings,branches:strands.filter(s=>s.anchor.host||s.end.host).length,expired:web.quietStats.expired};
}
if(process.argv[1]?.endsWith('eval_sites.mjs')){
  const rows=[],start=Number(process.argv[3]??17);
  for(const [name,labels] of Object.entries(pages))for(let seed=start;seed<start+3;seed++){
    const row={name,...measure(labels,seed)};rows.push(row);console.log(JSON.stringify(row));
  }
  if(process.argv[2])writeFileSync(process.argv[2],JSON.stringify(rows,null,2));
}
