import {forageWeights} from './forage-weights.js';
import {quietWeights} from './quiet-weights.js';
import {weaveScore,threadDistance} from './weave-policy.js';

export const travelScore=obs=>weaveScore(obs,quietWeights);
export const forageScore=(obs,open)=>travelScore(obs)+(open?3*weaveScore(obs,forageWeights):0);
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const cap=x=>Math.min(2,x);
export function routeGraph(pins,spans,u){
  const n=pins.length,d=Array.from({length:n},()=>new Float64Array(n));
  for(let i=0;i<n;i++)for(let j=0;j<i;j++){
    const a=pins[i],b=pins[j],len=dist(a,b)/u;
    // Terrain approach/pounce cost is a surrogate. Silk travel uses material distance.
    d[j][i]=d[i][j]=a.surface===b.surface?len:len*1.35+Math.abs(a.y-b.y)/u*.65+50;
  }
  for(const s of spans){
    const ports=pins.map((p,i)=>({i,t:p.host===s?p.index/(s.nodes.length-1):
      dist(p,s.anchor)<3*u?0:dist(p,s.end)<3*u?1:null})).filter(p=>p.t!=null).sort((a,b)=>a.t-b.t);
    for(let i=1;i<ports.length;i++){
      const a=ports[i-1],b=ports[i],len=dist(pins[a.i],pins[b.i])/u;
      d[a.i][b.i]=d[b.i][a.i]=Math.min(d[a.i][b.i],len);
    }
  }
  for(let k=0;k<n;k++)for(let i=0;i<n;i++)for(let j=0;j<n;j++)d[i][j]=Math.min(d[i][j],d[i][k]+d[k][j]);
  return d;
}
export function routeSaving(graph,a,b,cost,i,j){
  return Math.max(0,graph[i][j]-Math.min(graph[i][a]+cost+graph[b][j],graph[i][b]+cost+graph[a][j]));
}
// Estimate access from points in the opening to existing usable material.
export function accessField(pins,spans,u,samples=null){
  if(!samples){
    const xs=pins.map(p=>p.x),ys=pins.map(p=>p.y);
    const l=Math.min(...xs),t=Math.min(...ys),w=Math.max(...xs)-l,h=Math.max(...ys)-t;
    samples=[];
    for(let i=0;i<5;i++)for(let j=0;j<5;j++)samples.push({x:l+w*(i+.5)/5,y:t+h*(j+.5)/5});
  }
  return samples.map(p=>({p,gap:Math.min(...pins.map(a=>dist(a,p)/u),...spans.map(s=>threadDistance(p,{a:s.anchor,b:s.end})/u))}));
}
export function accessGain(field,a,b,u){
  let sum=0;
  for(const {p,gap} of field)sum+=Math.max(0,gap-threadDistance(p,{a,b})/u);
  return sum/field.length;
}
export function quietObservation(pins,spans,d,i,j,body,seconds,u,field){
  const a=pins[i],b=pins[j],len=dist(a,b)/u;
  let gain=0,count=0;
  // A small deterministic set of possible trips is observable. Training scores
  // the action on other, hidden trips after the strand has been added.
  for(let k=0;k<pins.length;k++){
    const z=(k*7+3)%pins.length;
    if(z===k)continue;
    gain+=routeSaving(d,i,j,len,k,z);count++;
  }
  const mid={x:(a.x+b.x)/2,y:(a.y+b.y)/2};
  const clearance=spans.reduce((min,s)=>Math.min(min,threadDistance(mid,{a:s.anchor,b:s.end})/u),200);
  return [cap(seconds/24),cap(len/200),cap(Math.abs(a.y-b.y)/u/130),cap(dist(body,a)/u/180),
    cap(Math.max(0,d[i][j]-len)/125),cap(gain/Math.max(1,count)/25),cap(clearance/80),
    +!!a.host,+!!b.host,Math.min(1,spans.length/14),Math.min(1,pins.length/36),
    Number(a.face!==b.face),cap(Math.abs(a.x-b.x)/u/160),cap(accessGain(field,a,b,u)/40)];
}
