// Opposing solid faces can carry two real bridges before an orb exists.
// Floor-only text supports a landing but has no underside to attach to.
import {firstContact} from './runner.js';
import {clearSpan} from './open-space.js';
import {pocketFree} from './orb-web.js';
import {weaveScore} from './weave-policy.js';

const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const partitions=new WeakMap();
// A solid divider that joins a header to the bottom of the screen may
// isolate entire panes. Only exclude paths with a proven full-height cut.
export function reachablePane(w,x){
  let cuts=partitions.get(w);
  if(!cuts){
    cuts=[];
    for(const [l,t,r,d] of w.solids){
      if(d-t<w.height*.25)continue;
      const at=(l+r)/2;
      const intervals=w.solids.filter(([left,,right])=>left<at && right>at).sort((a,b)=>a[1]-b[1]);
      let end=0;
      for(const [,top,,bottom] of intervals){
        if(top-end>=w.bodyHeight)break;
        end=Math.max(end,bottom);
      }
      if(w.height-end<w.bodyHeight)cuts.push(at);
    }
    partitions.set(w,cuts);
  }
  let left=0,right=w.width;
  for(const at of cuts){
    if(at<x)left=Math.max(left,at);
    else right=Math.min(right,at);
  }
  return {left,right};
}
function pin(edge,v,side,w){
  const wall=edge.axis==='x',face=wall?side:side===1?0:2;
  return {edge,surface:edge,face,wall,ceiling:face===2,dir:wall?-face:0,
    x:wall?edge.at:v,y:wall?v:edge.at,dx:wall?-face*w.bodyWidth/2:0,dy:wall?0:-side*w.bodyHeight/2};
}

// Cache only the fixed screen geometry. Quiet time, reachability and
// interference from existing strands must be checked at the decision.
const cache=new WeakMap();
export function scaffoldSites(w){
  if(cache.has(w))return cache.get(w);
  const u=w.bodyHeight/13,sites=[];
  const edges=[...w.clingEdges,...w.supports].filter(e=>e.max-e.min>=57*u);
  const lows=edges.filter(e=>e.direction===-1),highs=edges.filter(e=>e.direction===1);
  for(const low of lows)for(const high of highs){
    const gap=high.at-low.at;
    if(low.axis!==high.axis || gap<79*u || gap>740*u)continue;
    const wall=low.axis==='x',margin=(wall?w.bodyHeight:w.bodyWidth)*.55;
    const start=Math.max(low.min,high.min)+margin,end=Math.min(low.max,high.max)-margin;
    if(end-start<45*u)continue;
    const lengths=[...new Set([Math.min(end-start,gap*.79,156*u),Math.min(end-start,55*u)])];
    for(const length of lengths){
      const count=Math.min(32,1+Math.ceil((end-start-length)/(30*u)));
      for(let i=0;i<count;i++){
        const a=start+(end-start-length)*i/Math.max(1,count-1),b=a+length;
        const pins=[pin(low,a,-1,w),pin(high,a,1,w),pin(high,b,1,w),pin(low,b,-1,w)];
        const pad=(wall?w.bodyHeight:w.bodyWidth)*.51;
        const box=wall?{x1:low.at,y1:a-pad,x2:high.at,y2:b+pad}:
          {x1:a-pad,y1:low.at,x2:b+pad,y2:high.at};
        if(!pocketFree(w,box))continue;
        sites.push({pins,box,gap,length});
      }
    }
  }
  // In a column of text the two supports facing a gutter may be the
  // *tops* of different rows. Leave from above each row toward a side
  // wall. The two rails need not have identical lengths.
  const rows=w.supports.filter(e=>e.oneWayFloor && e.max-e.min>=w.bodyWidth);
  for(const edge of w.clingEdges){
    if(edge.axis!=='x' || !edge.direction || edge.max-edge.min<65*u)continue;
    const side=edge.direction;
    const docks=[];
    for(const floor of rows){
      const tip=side>0?floor.max:floor.min;
      const width=(edge.at-tip)*side;
      if(width<73*u || width>350*u || floor.at<edge.min+16*u || floor.at>edge.max-9*u)continue;
      const a=pin(floor,tip-side*w.bodyWidth/2,1,w),b=pin(edge,floor.at-6*u,side,w);
      if(!clearSpan(w,a,b) || w.solids.some(([l,t,r,d])=>a.x+w.bodyWidth/2>l+.01 &&
          a.x-w.bodyWidth/2<r-.01 && a.y>t+.01 && a.y-w.bodyHeight<d-.01))continue;
      docks.push({a,b,width});
    }
    for(let i=0;i<docks.length && sites.length<192;i++)for(let j=0;j<i;j++){
      const p=docks[i],q=docks[j],length=Math.abs(p.a.y-q.a.y);
      const gap=Math.min(p.width,q.width);
      if(length<44*u || length>Math.min(152*u,gap*1.4))continue;
      const far=edge.at-side*gap;
      const box={x1:Math.min(far,edge.at),x2:Math.max(far,edge.at),
        y1:Math.min(p.a.y,q.a.y)-13*u,y2:Math.max(p.a.y,q.a.y)+9*u};
      if(!pocketFree(w,box))continue;
      sites.push({pins:[p.a,p.b,q.b,q.a],box,gap,length});
      if(sites.length>=192)break;
    }
  }
  cache.set(w,sites);
  return sites;
}

export function scaffoldFeatures(w,b,site,pins){
  const u=w.bodyHeight/13,p=pins[0],x=b.x+w.bodyWidth/2,y=b.y+w.bodyHeight/2;
  const dx=p.x+p.dx-x,dy=p.y+p.dy-y;
  const hit=firstContact(w,b,dx,dy);
  const face=b.grounded?0:b.spiderFace;
  const reach=distance({x,y},p)/u;
  const count=w.solids.reduce((n,[l,t,r,d])=>n+Number(Math.min(x,p.x)<r && Math.max(x,p.x)>l &&
    Math.min(y,p.y)<d && Math.max(y,p.y)>t),0);
  return [site.gap/u/200,site.length/u/150,+p.wall,+p.ceiling,+!!p.edge.oneWayFloor,
    Math.abs(dx)/w.width,dy/w.height,Math.min(2,reach/300),+(face===p.face),
    +!!b.grounded,+!!b.spiderFace,Math.min(1,count/6),Math.min(1,w.supports.length/80),
    Math.min(1,w.clingEdges.length/120),hit?.time??1,Math.min(1,(p.edge.max-p.edge.min)/(300*u)),
    +!!pins[1].edge.oneWayFloor,Math.sign(p.dx*dx),+(p.wall!==pins[1].wall),
    Math.abs(distance(p,pins[1])-distance(pins[2],pins[3]))/(200*u)];
}

export function orientations({pins:[a,b,c,d]}){
  return [[a,b,c,d],[b,a,d,c],[d,c,b,a],[c,d,a,b]];
}

export function chooseScaffold(w,b,weights,available){
  let best=null;
  const {left,right}=reachablePane(w,b.x+w.bodyWidth/2);
  for(const site of scaffoldSites(w)){
    if(site.box.x1<left || site.box.x2>right)continue;
    if(!available(site))continue;
    for(const pins of orientations(site)){
      const features=scaffoldFeatures(w,b,site,pins);
      const value=weaveScore(features,weights);
      if(!Number.isFinite(value) || value<.18)continue;
      // Prefer a useful opening over a very small or expensive first trip.
      const score=value*Math.min(1,site.length/(88*w.bodyHeight/13))/
        (1+.25*features[7]+.07*features[0]);
      if(!best || score>best.score)best={score,pins:pins.map(p=>({...p})),box:{...site.box}};
    }
  }
  return best;
}
