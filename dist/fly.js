import {DT,firstContact} from './runner.js';

const eyes=new WeakMap();
function probe(world,size){
  let probes=eyes.get(world);
  if(!probes){probes=new Map();eyes.set(world,probes);}
  if(!probes.has(size))probes.set(size,{cells:world.cells,bodyWidth:size,bodyHeight:size});
  return probes.get(size);
}
export function seesFly(world,b,f){
  if(!f)return false;
  // Thin UI ledges carry weight; only the interior of a solid box hides prey.
  // Try the centre first, then the two sides of Mica's body at a corner.
  const cx=b.x+world.bodyWidth/2,cy=b.y+world.bodyHeight/2;
  function visible(x,y){
    const dx=f.x-x,dy=f.y-y;
    for(const [l,t,r,d] of world.solids){
      if(Math.max(x,f.x)<=l || Math.min(x,f.x)>=r || Math.max(y,f.y)<=t || Math.min(y,f.y)>=d)continue;
      const tx1=dx?(l-x)/dx:-Infinity,tx2=dx?(r-x)/dx:Infinity;
      const ty1=dy?(t-y)/dy:-Infinity,ty2=dy?(d-y)/dy:Infinity;
      if(Math.max(0,Math.min(tx1,tx2),Math.min(ty1,ty2)) <
         Math.min(1,Math.max(tx1,tx2),Math.max(ty1,ty2)))return false;
    }
    return true;
  }
  const side=Math.abs(b.spiderFace)===1;
  const ox=side?0:world.bodyWidth*.36,oy=side?world.bodyHeight*.36:0;
  return visible(cx,cy) || visible(cx-ox,cy-oy) || visible(cx+ox,cy+oy);
}
// Flight dynamics are shared with the short interception preview. The caller owns the clock.
export function moveFly(w,f){
  const u=w.bodyHeight/13;
  const t=f.age,p=f.phase;
  const tx=f.homeX+u*(43*Math.sin(1.37*t+p)+12*Math.sin(3.8*t+p));
  const ty=f.homeY+u*(18*Math.sin(1.92*t+p)+5*Math.cos(4.2*t));
  f.vx+=((tx-f.x)*16-f.vx*5)*DT;f.vy+=((ty-f.y)*16-f.vy*5)*DT;
  const size=5*u,dx=f.vx*DT,dy=f.vy*DT;
  const hit=firstContact(probe(w,size),{x:f.x-size/2,y:f.y-size/2},dx,dy);
  const fraction=hit?Math.max(0,hit.time-.001):1;
  f.x+=dx*fraction;f.y+=dy*fraction;
  if(hit){if(hit.axis==='x'){f.vx*=-.55;f.homeX-=hit.direction*4*u;}
    else{f.vy*=-.55;f.homeY-=hit.direction*4*u;}}
}
export function canCatchFly(w,b,f){
  const pouncing=b.spiderFlight>0 && !b.grounded && !b.spiderFace;
  if(!pouncing && !(f.trapped && (b.grounded || b.spiderFace || b.spiderOnSilk)))return false;
  const dx=Math.max(b.x-f.x,0,f.x-b.x-w.bodyWidth);
  const dy=Math.max(b.y-f.y,0,f.y-b.y-w.bodyHeight);
  if(Math.hypot(dx,dy)>w.bodyHeight*.30 || !seesFly(w,b,f))return false;
  const cx=b.x+w.bodyWidth/2,cy=b.y+w.bodyHeight/2;
  if(firstContact(probe(w,.25),{x:cx-.125,y:cy-.125},f.x-cx,f.y-cy))return false;
  return true;
}
export const flyColors=['','#cfede7','#587f80','#263139','#e38563'];
const wings=['01110001110','00010011000'];
export function flyRows(f){
  if(f.trapped){
    const tug=Math.sin((f.age-f.trapped.since)*13)>.65;
    return [tug?'00110001100':'00000000000','00011011000','00012221000','00233334400','00033334400',tug?'00020202200':'00002222000'];
  }
  const wing=Math.floor(f.age*21)%2;
  return [wings[wing],wing?'01111011110':'00111011100','00012221000','00233334400','00033334400','00020202200'];
}

// On a crowded map a small pocket can be missed by random point sampling.
// Between successive obstacle edges the free horizontal intervals are constant.
function openPocket(obstacles,margin,maxX,maxY,random,near){
  const levels=new Set([margin,maxY]);
  for(const [,t,,d] of obstacles){
    if(t>margin && t<maxY)levels.add(t);
    if(d>margin && d<maxY)levels.add(d);
  }
  const ys=[...levels].sort((a,b)=>a-b);
  let total=0,chosen,nearest=Infinity;
  for(let i=1;i<ys.length;i++){
    const top=ys[i-1],bottom=ys[i];
    const spans=obstacles.filter(([l,t,r,d])=>t<bottom && d>top && r>margin && l<maxX)
      .sort((a,b)=>a[0]-b[0]);
    let left=margin;
    function gap(right){
      const area=(right-left)*(bottom-top);
      if(area<=0)return;
      if(near){
        const x=Math.max(left,Math.min(right,near.x)),y=Math.max(top,Math.min(bottom,near.y));
        const distance=(x-near.x)**2+(y-near.y)**2;
        if(distance<nearest){nearest=distance;chosen={x,y};}
        return;
      }
      total+=area;
      if(random()*total<area)chosen={left,right,top,bottom};
    }
    for(const [l,,r] of spans){
      gap(l);
      left=Math.max(left,r);
      if(left>=maxX)break;
    }
    gap(maxX);
  }
  if(near)return chosen;
  if(chosen)return {x:chosen.left+random()*(chosen.right-chosen.left),
    y:chosen.top+random()*(chosen.bottom-chosen.top)};
}

const clamp01=v=>Math.max(0,Math.min(1,v));
function projection(p,a,dx,dy,dd){return clamp01(((p.x-a.x)*dx+(p.y-a.y)*dy)/(dd||1));}
// Sweep the fly's flight segment against the material, including grazing a bead.
export function snagSilk(w,from,f,strands){
  const u=w.bodyHeight/13,r=2.3*u,vx=f.x-from.x,vy=f.y-from.y,vv=vx*vx+vy*vy;
  const left=Math.min(from.x,f.x)-r,right=Math.max(from.x,f.x)+r;
  const top=Math.min(from.y,f.y)-r,bottom=Math.max(from.y,f.y)+r;
  let best=null,first=Infinity;
  for(const strand of strands){
    const nodes=strand.nodes;
    for(let i=1;i<nodes.length;i++){
      const a=nodes[i-1],b=nodes[i];
      if(Math.max(a.x,b.x)<left || Math.min(a.x,b.x)>right || Math.max(a.y,b.y)<top || Math.min(a.y,b.y)>bottom)continue;
      const dx=b.x-a.x,dy=b.y-a.y,dd=dx*dx+dy*dy,det=vx*dy-vy*dx;
      if(dd<.0001)continue;
      const offers=[[0,projection(from,a,dx,dy,dd)],[1,projection(f,a,dx,dy,dd)],
        [projection(a,from,vx,vy,vv),0],[projection(b,from,vx,vy,vv),1]];
      if(Math.abs(det)>.00001)offers.push([((a.x-from.x)*dy-(a.y-from.y)*dx)/det,
        ((a.x-from.x)*vy-(a.y-from.y)*vx)/det]);
      for(const [time,t] of offers){
        if(time<0 || time>1 || t<0 || t>1 || time>=first)continue;
        const x=a.x+t*dx,y=a.y+t*dy;
        if(Math.hypot(x-from.x-time*vx,y-from.y-time*vy)>r)continue;
        const hit=firstContact(probe(w,0),f,x-f.x,y-f.y);
        if(hit && hit.time<.999)continue;
        first=time;best={strand,index:i-1,t,since:f.age};
      }
    }
  }
  return best;
}
export function createFlyHabitat(seed=Math.floor(Math.random()*0xffffffff)){
  let active=null,caught=0,wait=32,issued=0,lastMap,stranded=false;
  function random(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;}
  function clear(){active=null;wait=32;caught=0;}
  function clearances(w,b,u){
    const blocked=[...w.solids,[b.x,b.y,b.x+w.bodyWidth,b.y+w.bodyHeight]];
    for(const axis of ['x','y']){
      for(const group of Object.values(w.cells[axis]))for(const {at,min,max} of group)
        blocked.push(axis==='x'?[at,min,at,max]:[min,at,max,at]);
    }
    // Keep the full sprite clear of solids, thin ledges and Mica herself.
    return blocked.map(([l,t,r,d])=>[l-5.5*u,t-3*u,r+5.5*u,d+3*u]);
  }
  function release(w,b){
    if(active)return true;
    const u=w.bodyHeight/13,margin=8*u,maxX=w.width-margin,maxY=w.height-margin;
    const obstacles=clearances(w,b,u);
    const spawn=(x,y)=>{
      lastMap=w;stranded=false;
      active={id:++issued,x,y,homeX:x,homeY:y,vx:(random()<.5?-1:1)*25*u,vy:0,age:0,phase:random()*2*Math.PI};
      return true;
    };
    if(margin<maxX && margin<maxY){
      for(let i=0;i<64;i++){
        const x=margin+random()*(maxX-margin),y=margin+random()*(maxY-margin);
        if(!obstacles.some(([l,t,r,d])=>x>l && x<r && y>t && y<d))return spawn(x,y);
      }
      const point=openPocket(obstacles,margin,maxX,maxY,random);
      if(point)return spawn(point.x,point.y);
    }
    wait=4;return false;
  }
  function advance(w,b,ambient,web=null,spawnRate=1){
    if(!active){
      if(ambient && (wait-=DT*spawnRate)<=0)release(w,b);
      return;
    }
    const f=active,u=w.bodyHeight/13;
    f.age+=DT;
    if(w!==lastMap){
      lastMap=w;
      const margin=8*u;
      const covered=f.x<margin || f.x>w.width-margin || f.y<margin || f.y>w.height-margin ||
        w.solids.some(([l,t,r,d])=>f.x+2.5*u>l && f.x-2.5*u<r && f.y+2.5*u>t && f.y-2.5*u<d);
      stranded=false;
      if(covered){
        f.trapped=null;f.sweep=null;
        const point=openPocket(clearances(w,b,u),margin,w.width-margin,w.height-margin,random,f);
        if(point)Object.assign(f,{...point,homeX:point.x,homeY:point.y,vx:0,vy:0});
        else stranded=true;
      }
    }
    if(stranded)return;
    if(f.trapped && !web?.holdsStrand(f.trapped.strand)){
      f.trapped=f.sweep=null;f.homeX=f.x;f.homeY=f.y;f.releaseAt=f.age+.25;
    }
    if(!f.trapped){
      if(web && !f.sweep)f.sweep={x:f.x,y:f.y,age:f.age};
      moveFly(w,f);
      if(!web || f.age-f.sweep.age<3*DT-1e-9)return;
      if(f.age>=(f.releaseAt??0))f.trapped=snagSilk(w,f.sweep,f,web.captureStrands());
      f.sweep=null;if(!f.trapped)return;
    }
    const {strand,index,t,since}=f.trapped,a=strand.nodes[index],z=strand.nodes[index+1];
    const beat=Math.sin((f.age-since)*13),dx=z.x-a.x,dy=z.y-a.y,span=Math.max(.01,Math.hypot(dx,dy));
    const tug=Math.max(0,beat)**3*u,nx=-dy/span,ny=dx/span;
    const mx=a.x+t*dx+nx*tug-f.x,my=a.y+t*dy+ny*tug-f.y,size=5*u;
    const hit=firstContact(probe(w,size),{x:f.x-size/2,y:f.y-size/2},mx,my);
    // Keep the insect on the exposed side when a floor or wall supports the strand.
    const fraction=hit?.time??1;
    f.x+=mx*fraction;f.y+=my*fraction;
    if(hit && fraction<1){
      const sx=hit.axis==='y'?mx*(1-fraction):0,sy=hit.axis==='x'?my*(1-fraction):0;
      const slide=firstContact(probe(w,size),{x:f.x-size/2,y:f.y-size/2},sx,sy)?.time??1;
      f.x+=sx*slide;f.y+=sy*slide;
    }
    f.vx=f.vy=0;
    for(const [p,weight] of [[a,1-t],[z,t]])if(!p.pinned){
      p.ox-=nx*tug*.025*weight;p.oy-=ny*tug*.025*weight;
    }
  }
  function collect(w,b){
    if(!active || stranded || !canCatchFly(w,b,active))return false;
    active=null;caught++;wait=42+random()*24;return true;
  }
  return {get fly(){return active;},get caught(){return caught;},release,advance,collect,clear};
}
