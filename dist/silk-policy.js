// Mirrored, body-scaled observations shared by the desktop and the PufferLib court.
import {firstContact} from './runner.js';
import {junctionWeights} from './junction-weights.js';
import {silkWeights} from './silk-weights.js';

export function observeSilk(w,b,s,dir,target){
  const a=dir===1?s.anchor:s.end,z=dir===1?s.end:s.anchor;
  const x=b.x+w.bodyWidth/2,y=b.y+w.bodyHeight/2,u=w.bodyHeight/13;
  const dx=target.x-x,dy=target.y-y,ex=z.x+z.dx-x,ey=z.y+z.dy-y;
  const side=Math.sign(ex)||Math.sign(dx)||1;
  let nearest=Infinity,fraction=0;
  for(let i=0;i<s.nodes.length;i++){
    const p=s.nodes[i],t=i/(s.nodes.length-1);
    const gap=Math.hypot(p.x+s.anchor.dx*(1-t)+s.end.dx*t-target.x,p.y+s.anchor.dy*(1-t)+s.end.dy*t-target.y);
    if(gap<nearest){nearest=gap;fraction=dir===1?t:1-t;}
  }
  const normal=v=>Math.min(1,Math.max(-1,v/(180*u)));
  return [normal(side*dx),normal(dy),normal(side*ex),normal(ey),normal(dx*side-ex*side),
    normal(dy-ey),normal(nearest*3),fraction,normal(Math.hypot(dx,dy)-Math.hypot(dx-ex,dy-ey)),
    normal(2*Math.hypot(x-a.x-a.dx,y-a.y-a.dy)),a.wall?a.face*side:0,z.wall?z.face*side:0,
    +!!s.rim,+!!s.through,firstContact(w,b,dx,dy)?.time??1,normal(Math.hypot(ex,ey))];
}
export function silkPreference(obs,weights=silkWeights){
  let input=obs;
  for(let l=0;l<weights.length;l++){
    const {weight,bias}=weights[l];
    input=weight.map((row,i)=>{
      let value=bias[i];
      for(let j=0;j<row.length;j++)value+=row[j]*input[j];
      return l===0?Math.tanh(value):value;
    });
  }
  return input[1]-input[0];
}

export function junctionObservation(obs,route,u){
  return [...obs.slice(0,8),obs[8],obs[10],obs[12],obs[13],
    Math.min(1,route.length/(320*u)),Math.min(1,route.gap/(45*u)),
    Math.min(1,route.advantage/(120*u)),route.steps.length/3];
}
export const junctionPreference=obs=>silkPreference(obs,junctionWeights);
