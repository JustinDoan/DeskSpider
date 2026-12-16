import {weaveWeights} from './weave-weights.js';

const mix=(a,b,t)=>({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t});
const length=(a,b)=>Math.hypot(b.x-a.x,b.y-a.y);
const cross=(x,y,u,v)=>x*v-y*u;
export function threadDistance(p,{a,b}){
  const dx=b.x-a.x,dy=b.y-a.y;
  const t=Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy || 1)));
  return Math.hypot(p.x-a.x-t*dx,p.y-a.y-t*dy);
}
function intersects(a,b,line){
  const dx=b.x-a.x,dy=b.y-a.y,ux=line.b.x-line.a.x,uy=line.b.y-line.a.y;
  const den=cross(dx,dy,ux,uy);
  if(Math.abs(den)<1e-7)return false;
  const x=line.a.x-a.x,y=line.a.y-a.y,t=cross(x,y,ux,uy)/den,s=cross(x,y,dx,dy)/den;
  return t>.015 && t<.985 && s>-.001 && s<1.001;
}
// A pin refers to a material bead on an existing thread. No target shape or
// prescribed knot order is supplied. Coordinates are in units of site extent.
export function candidates(lines,random,limit=64){
  const pool=[],seen=new Set(),n=lines.length;
  for(let tries=0;tries<limit*12 && pool.length<limit;tries++){
    const i=Math.floor(random()*n),j=Math.floor(random()*n);
    if(i===j)continue;
    const k=1+Math.floor(random()*9),h=1+Math.floor(random()*9);
    const key=i<j?[i,k,j,h].join():[j,h,i,k].join();
    if(seen.has(key))continue;
    seen.add(key);
    const l=lines[i],r=lines[j],a=mix(l.a,l.b,k/10),b=mix(r.a,r.b,h/10);
    const len=length(a,b);
    if(len<.055 || lines.some((s,m)=>m!==i && m!==j && intersects(a,b,s)))continue;
    const dx=(b.x-a.x)/len,dy=(b.y-a.y)/len;
    const angle=s=>Math.abs(cross(dx,dy,s.b.x-s.a.x,s.b.y-s.a.y))/Math.max(.0001,length(s.a,s.b));
    const angleA=angle(l),angleB=angle(r);
    if(Math.min(angleA,angleB)<.12)continue;
    const clearance=[.25,.5,.75].map(t=>{
      const p=mix(a,b,t);
      return Math.min(...lines.map(s=>threadDistance(p,s)));
    });
    if(Math.min(...clearance)<.007)continue;
    const countScale=Math.sqrt(n),cmin=Math.min(...clearance),cmax=Math.max(...clearance);
    let continuation=0,neighbors=0,parallel=0;
    for(let m=4;m<lines.length;m++){
      const s=lines[m],sx=s.b.x-s.a.x,sy=s.b.y-s.a.y,span=Math.hypot(sx,sy);
      if(span<.001)continue;
      const dot=Math.abs((dx*sx+dy*sy)/span);
      parallel+=dot*dot;
      if(length(a,s.a)<.006 || length(a,s.b)<.006 || length(b,s.a)<.006 || length(b,s.b)<.006){
        neighbors++;continuation=Math.max(continuation,dot);
      }
    }
    const variety=n>4?1-parallel/(n-4):.5;
    const features=[len,Math.min(angleA,angleB),Math.max(angleA,angleB),
      cmin*countScale,cmax*countScale,clearance[1]*countScale,(clearance[0]+clearance[2])*countScale/2,
      len*countScale,Math.abs(dx),Math.min(k,10-k,h,10-h)/5,1/countScale,continuation,variety,Math.min(1,neighbors/3)];
    pool.push({i,j,k,h,a,b,features});
  }
  return pool;
}
export function weaveScore(features,weights=weaveWeights){
  let value=weights.bias;
  for(let i=0;i<weights.hidden.length;i++){
    const row=weights.hidden[i];
    let activation=row.at(-1);
    for(let j=0;j<features.length;j++)activation+=features[j]*row[j];
    value+=weights.out[i]*Math.tanh(activation);
  }
  return value;
}
export function bestWeave(lines,random){
  let best=null,score=-Infinity;
  for(const action of candidates(lines,random,96)){
    const value=weaveScore(action.features);
    if(value>score){score=value;best=action;}
  }
  return best;
}

// A crossed frame already supplies four rays. Extend the actual junction
// toward both transverse spans, then wind inward over the six living rays.
// Return material indices so a paused growth pass resumes at the same knot.
export function spiralWeave(lines,ties){
  const count=lines.length-4;
  if(count<0 || count>=20 || !ties.length)return null;
  const [a,b]=ties[0];
  const hubIndex=line=>line.nodes.findIndex(p=>p===a || p===b);
  const left=hubIndex(lines[1]),right=hubIndex(lines[3]);
  if(left<4 || left>6 || right<4 || right>6)return null;

  // Follow the skew of the frame instead of forcing the hub to dead center.
  const middle=Math.round((20-left-right)/2);
  if(count===0)return {i:0,k:middle,j:1,h:left};
  if(count===1)return {i:3,k:right,j:2,h:middle};

  // Each tuple is [strand, hub bead, rim bead] in winding order.
  const rays=[[5,0,10],[3,right,0],[1,left,0],[4,10,0],[3,right,10],[1,left,10]];
  function knot(step){
    const [i,hub,rim]=rays[step%rays.length];
    // Reach farther along the shorter, transverse spokes to round the turns.
    const radius=i>=4?.94-.67*step/18:.77-.62*step/18;
    // Short half-diagonals have just three interior beads. Use each once.
    const span=Math.abs(rim-hub);
    const offset=span===4?3-Math.floor(step/6):Math.round(radius*span);
    return [i,hub+Math.sign(rim-hub)*offset];
  }
  const [i,k]=knot(count-2),[j,h]=knot(count-1);
  return {i,k,j,h};
}
