import {firstContact,step,JUMP,LEFT,RIGHT,CLIMB} from './runner.js';
import {DESCEND,ROUND_EDGE,encodePounce} from './spider.js';

const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const vertical=w=>w.clingEdges.filter(e=>e.axis==='x');

// The frame sits in negative space. The solver can bow the threads without
// drawing them across a card, a line of text, or an intervening platform.
function empty(w,l,r,t,d){
  if(w.solids.some(([x,y,z,v])=>x<r && z>l && y<d && v>t))return false;
  return !w.clingEdges.concat(w.supports).some(e=>e.axis==='x'?
    e.at>l && e.at<r && e.min<d && e.max>t:e.at>t && e.at<d && e.min<r && e.max>l);
}
export function gapSupported(w,s){
  if(s.shelves){
    const covers=(edges,y)=>edges.some(e=>Math.abs(e.at-y)<1 && e.min<=s.x+1 && e.max>=s.x+s.width-1);
    return covers(w.supports,s.y) && covers(w.clingEdges.filter(e=>e.axis==='y'),s.y-s.height) &&
      empty(w,s.x+1,s.x+s.width-1,s.y-s.height+1,s.y-1);
  }
  const walls=vertical(w);
  return [0,1].every(side=>{
    const x=side?s.x+s.width:s.x,face=side?1:-1;
    return walls.some(e=>Math.abs(e.at-x)<1 && (!e.direction || e.direction===face) &&
      e.min<=s.y-s.height+1 && e.max>=s.y-1);
  }) && empty(w,s.x+1,s.x+s.width-1,s.y-s.height+1,s.y-1);
}
export function gapSite(w,b,avoided){
  const u=w.bodyHeight/13,cx=b.x+w.bodyWidth/2,cy=b.y+w.bodyHeight/2;
  const walls=vertical(w).filter(e=>Math.abs(e.at-cx)<340*u && e.max-e.min>=65*u)
    .sort((a,b)=>a.at-b.at);
  let best=null;
  for(let i=0;i<walls.length;i++){
    const left=walls[i];if(left.direction>0)continue;
    for(let j=i+1;j<walls.length;j++){
      const right=walls[j],width=right.at-left.at;
      if(width>173*u)break;
      if(width<74*u || right.direction<0 || left.owner===right.owner)continue;
      const top=Math.max(left.min,right.min)+9*u,bottom=Math.min(left.max,right.max)-9*u;
      const height=Math.min(width*.87,bottom-top,126*u);
      if(height<58*u)continue;
      const desired=clamp(cy+height*.45,top+height,bottom);
      // An intermediate shelf can split the opening. Try both ends too.
      for(const y of new Set([desired,top+height,bottom])){
        const firstRight=Math.abs(right.at-cx)<Math.abs(left.at-cx);
        const s={gap:true,x:left.at,y,width,height,side:1,firstRight};
        if(avoided.some(a=>a.gap && Math.abs(a.x-s.x)<2 && Math.abs(a.y-s.y)<12*u))continue;
        const approach=Math.hypot((firstRight?right.at:left.at)-cx,y-height*.8-cy);
        const score=approach+Math.abs(width/u-113)*.26*u+(left.owner && right.owner?0:22*u);
        if(best && score>=best.score || !empty(w,s.x+1,right.at-1,y-height+1,y-1))continue;
        best={...s,score};
      }
    }
  }
  // The underside of a card can also suspend a web above a shelf. Sliding
  // the window along the overlap finds a free pocket beside nearby content.
  const ceilings=w.clingEdges.filter(e=>e.axis==='y' && Math.abs(e.at-cy)<280*u);
  for(const roof of ceilings)for(const floor of w.supports){
    const height=floor.at-roof.at;
    if(height<52*u || height>110*u || roof.owner===floor.owner)continue;
    const l=Math.max(roof.min,floor.min)+3*u,r=Math.min(roof.max,floor.max)-3*u;
    const width=Math.min(height*1.48,152*u,r-l);
    if(width<70*u || cx<l-250*u || cx>r+250*u)continue;
    for(const x of new Set([clamp(cx-width*.5,l,r-width),l,r-width])){
      const sameFloor=b.grounded && Math.abs(b.y+w.bodyHeight-floor.at)<2*u && cx>=floor.min && cx<=floor.max;
      const entryX=x+width*(cx>x+width*.5?.92:.08);
      const score=Math.hypot(entryX-cx,floor.at-cy)+(sameFloor?0:46*u)+Math.abs(width/u-110)*.24*u+
        (floor.owner && roof.owner?0:23*u);
      if(best && score>=best.score || avoided.some(a=>a.shelves && Math.abs(a.x-x)<3 && Math.abs(a.y-floor.at)<8*u))continue;
      if(empty(w,x+1,x+width-1,roof.at+1,floor.at-1)){
        best={gap:true,shelves:true,x,y:floor.at,width,height,side:1,firstRight:cx>x+width*.5,score};
      }
    }
  }
  return best;
}
export function gapPins(s){
  return s.frame.map(({s:across,t:along})=>{
    if(s.shelves)return {x:s.x+s.width*(s.firstRight?1-along:along),y:s.y-s.height*across,face:across?2:0};
    const right=s.firstRight?!across:across;
    return {x:s.x+(right?s.width:0),y:s.y-s.height*(1-along),face:right?1:-1};
  });
}
export function atPin(w,b,p){
  if(p.face===0 || p.face===2)return (p.face===0?b.grounded:b.spiderFace===2) &&
    Math.abs((p.face===0?b.y+w.bodyHeight:b.y)-p.y)<1 && Math.abs(b.x+w.bodyWidth/2-p.x)<3*w.bodyHeight/13;
  const x=b.x+(p.face===1?w.bodyWidth:0);
  return b.spiderFace===p.face && Math.abs(x-p.x)<1 && Math.abs(b.y+w.bodyHeight/2-p.y)<3*w.bodyHeight/13;
}
// Dispatch a wall-to-wall pounce only if the desktop physics reaches the
// intended face. On landing she crawls the rest of the way to the pin.
export function seekGapPin(w,b,p,motion){
  const cx=b.x+w.bodyWidth/2,cy=b.y+w.bodyHeight/2,u=w.bodyHeight/13;
  const dx=p.x-cx,dir=dx<0?LEFT:RIGHT,press=p.face===1?RIGHT:LEFT;
  const motor=weaveMotor=>({x:p.x,y:p.y,fasten:true,weaveMotor});
  if(p.face===0 || p.face===2){
    const roof=p.face===2;
    if((roof?b.spiderFace===2:b.grounded) && Math.abs((roof?b.y:b.y+w.bodyHeight)-p.y)<u){
      const surface=(roof?w.clingEdges:w.supports).some(e=>e.axis==='y' && Math.abs(e.at-p.y)<u &&
        e.min<=Math.min(cx,p.x)+u && e.max>=Math.max(cx,p.x)-u);
      if(surface)return motor(Math.abs(dx)>u?dir:0);
    }
    if(roof && b.grounded && b.y>p.y && b.y-p.y<120*u){
      if(Math.abs(dx)>3*u)return motor(dir);
      return motor(JUMP|encodePounce(0,1));
    }
    if(!roof && b.spiderFace===2 && cy<p.y)return motor(JUMP|dir|encodePounce(.22,.26));
    if(b.spiderFace && b.spiderFace!==2 && p.y>cy)return motor(DESCEND|ROUND_EDGE);
    return {x:p.x,y:p.y+(roof?w.bodyHeight:0),coinWaypoint:true};
  }
  if(b.spiderFace===p.face && Math.abs(cx+p.face*w.bodyWidth/2-p.x)<u){
    return motor(press|(Math.abs(p.y-cy)<1.4*u?0:p.y<cy?CLIMB:DESCEND));
  }
  if(!b.grounded && !b.spiderFace)return motor(dir);
  if(b.grounded && Math.abs(dx)<w.bodyWidth*.65 && cy>p.y && firstContact(w,b,p.face*1.2*u,0))return motor(press|CLIMB);
  // Round the top lip if approaching across the back of the target box.
  if(b.grounded && dx*p.face<0 && Math.abs(dx)<128*u && cy<p.y)return motor(dir|ROUND_EDGE);
  if((b.spiderFace===-p.face || b.grounded) && Math.abs(dx)<195*u &&
      (motion.pin!==p.y || motion.face!==b.spiderFace || Math.hypot(cx-motion.x,cy-motion.y)>8*u)){
    Object.assign(motion,{pin:p.y,face:b.spiderFace,x:cx,y:cy});
    let best=null;
    for(const lift of [.32,.57,.82,1])for(const reach of [1,.65]){
      const cmd=dir|JUMP|encodePounce(reach,lift),ghost={...b};
      for(let t=0;t<182;t++){
        step(w,ghost,t?dir:cmd);
        if(!ghost.spiderFace && !ghost.grounded)continue;
        if(ghost.spiderFace===p.face && Math.abs(ghost.x+(p.face===1?w.bodyWidth:0)-p.x)<u){
          const cost=Math.abs(ghost.y+w.bodyHeight/2-p.y)+t*.12*u;
          if(!best || cost<best.cost)best={cmd,cost};
        }
        break;
      }
    }
    if(best)return motor(best.cmd);
  }
  if(b.grounded && cy>p.y){
    // Back out from under a floating panel to gain headroom and a runway.
    const runway=p.x-p.face*clamp((cy-p.y)*.36,28*u,69*u);
    if(Math.abs(cx-runway)>4*u)return motor(cx<runway?RIGHT:LEFT);
    return {x:p.x-p.face*w.bodyWidth/2,y:p.y+w.bodyHeight/2,coinWaypoint:true};
  }
  if(b.grounded && Math.abs(dx)<170*u)return motor(dir|ROUND_EDGE);
  return {x:p.x-p.face*w.bodyWidth*.5,y:p.y+w.bodyHeight*.5,coinWaypoint:true};
}
