// The planning graph uses body-scaled travel distances. Terrain travel includes
// the cost of an approach and ascent. Traversing existing silk has a measured speed.
import {silkPreference} from './silk-policy.js';
import {designWeights} from './design-weights.js';
export const designPreference=obs=>silkPreference(obs,designWeights);
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const unit=v=>Math.min(1,Math.max(0,v));
export function travelGraph(sites,links){
  const d=sites.map((a,i)=>sites.map((b,j)=>{
    if(i===j)return 0;
    const length=dist(a,b);
    if(!a.silk && !b.silk && a.surface!=null && a.surface===b.surface)return length*.80;
    return length*1.12+Math.max(0,a.y-b.y)*.95+(a.silk||b.silk?100:46);
  }));
  for(const [i,j,cost] of links){
    d[i][j]=Math.min(d[i][j],cost);d[j][i]=Math.min(d[j][i],cost);
  }
  for(let k=0;k<sites.length;k++)for(let i=0;i<sites.length;i++){
    const row=d[i],via=row[k];
    for(let j=0;j<sites.length;j++)if(row[j]>via+d[k][j])row[j]=via+d[k][j];
  }
  return d;
}
export function designObservation(sites,links,a,b,d=travelGraph(sites,links)){
  const start=sites[a],end=sites[b],length=dist(start,end),cost=length*1.08;
  let saved=0,weight=0,improved=0,largest=0,degreeA=0,degreeB=0;
  for(const [i,j] of links){degreeA+=+(i===a || j===a);degreeB+=+(i===b || j===b);}
  for(let i=0;i<sites.length;i++)for(let j=0;j<sites.length;j++){
    if(i===j || sites[i].aux || sites[j].aux)continue;
    const w=(1+(sites[i].heat||0))*(1+(sites[j].heat||0));
    const gain=Math.max(0,d[i][j]-Math.min(d[i][a]+cost+d[b][j],d[i][b]+cost+d[a][j]));
    saved+=gain*w;weight+=w;improved+=+(gain>8)*w;largest=Math.max(largest,gain);
  }
  // Sample the unserved space along the proposed strand. Split graph links
  // represent actual pieces of silk; short junction links add no new fabric.
  let clearance=0;
  for(const t of [.25,.5,.75]){
    const x=start.x+t*(end.x-start.x),y=start.y+t*(end.y-start.y);
    let nearest=120;
    for(const [i,j] of links){
      const p=sites[i],q=sites[j],dx=q.x-p.x,dy=q.y-p.y,dd=dx*dx+dy*dy;
      if(dd<1)continue;
      const u=unit(((x-p.x)*dx+(y-p.y)*dy)/dd);
      nearest=Math.min(nearest,Math.hypot(x-p.x-u*dx,y-p.y-u*dy));
    }
    clearance+=nearest/360;
  }
  return [unit(length/260),unit(Math.abs(end.y-start.y)/170),unit(d[a][b]/420),unit(d[b][a]/420),
    unit(saved/Math.max(1,weight)/35),unit(improved/Math.max(1,weight)),unit(largest/160),
    unit(degreeA/4),unit(degreeB/4),+!!start.silk,+!!end.silk,unit(links.length/(1+sites.length)),
    unit((start.heat||0)/5),unit((end.heat||0)/5),+(start.surface!=null && start.surface===end.surface),unit(sites.length/38),clearance,Math.abs(end.y-start.y)/Math.max(1,length)];
}
export function placementFeatures(w,threads,a,b,history,connections=[]){
  const u=w.bodyHeight/13,sites=[],links=[],ports=new Map();
  function site(p,surface,silk=false,aux=false){
    const x=p.x/u,y=p.y/u;
    const same=sites.findIndex(q=>q.surface===surface && Math.hypot(x-q.x,y-q.y)<3);
    if(same>=0)return same;
    const heat=history.reduce((h,v)=>h+Math.max(0,1-Math.hypot(v.x-p.x,v.y-p.y)/(60*u)),0);
    sites.push({x,y,surface,silk,aux,heat:Math.min(5,heat)});return sites.length-1;
  }
  const local=threads.filter(s=>s.end).map(s=>[s,Math.min(dist(a,s.anchor),dist(a,s.end),dist(b,s.anchor),dist(b,s.end))])
    .sort((x,y)=>x[1]-y[1]).slice(0,10).map(v=>v[0]);
  const idx=(s,i)=>{let m=ports.get(s);if(!m)ports.set(s,m=new Map());
    if(m.has(i))return m.get(i);
    const pin=i===0?s.anchor:i===s.nodes.length-1?s.end:null;
    const j=pin?.host?site(pin.host.nodes[pin.index],pin.host,true,true):
      site(s.nodes[i],pin?.edge??s,!pin,!pin);
    m.set(i,j);return j;};
  const endpoint=p=>p.host?idx(p.host,p.index):site(p,p.edge);
  const from=endpoint(a),to=endpoint(b);
  for(const s of local){
    idx(s,0);idx(s,Math.floor(s.nodes.length/2));idx(s,s.nodes.length-1);
    for(const pin of [s.anchor,s.end])if(pin.host)idx(pin.host,pin.index);
  }
  for(const [left,right] of connections){
    if(ports.has(left.strand) && ports.has(right.strand)){
      links.push([idx(left.strand,left.index),idx(right.strand,right.index),2]);
    }
  }
  for(const [s,m] of ports){
    const ordered=[...m].sort((x,y)=>x[0]-y[0]);
    for(let k=1;k<ordered.length;k++){
      const [lo,i]=ordered[k-1],[hi,j]=ordered[k];let len=0;
      for(let t=lo;t<hi;t++)len+=dist(s.nodes[t],s.nodes[t+1])/u;
      links.push([i,j,len]);
    }
  }
  // Include nearby as-yet-unserved destinations as well as the current web.
  const nearby=w.supports.map(e=>({edge:e,x:Math.min(e.max,Math.max(e.min,b.x)),y:e.at}))
    .filter(p=>dist(p,b)<280*u).sort((p,q)=>dist(p,b)-dist(q,b)).slice(0,6);
  for(const p of nearby)site(p,p.edge);
  for(const p of history.slice(-5))if(dist(p,a)<320*u)site(p,p.edge);
  return designObservation(sites,links,from,to);
}
