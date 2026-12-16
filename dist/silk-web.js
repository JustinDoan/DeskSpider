import {clearSpan,bindBridge,constrainBridge} from './open-space.js';
import {DT,firstContact,step,JUMP,LEFT,RIGHT} from './runner.js';
import {encodePounce} from './spider.js';
import {designPreference,placementFeatures} from './web-design.js';
import {chooseFrame,chooseCorner} from './weave-frame.js';
import {desktopForaging,persistentHunt,EXPAND,HUNT,PERCH} from './persistent-hunt.js';
import {quietBuilder} from './quiet-web.js';
import {bestWeave,spiralWeave} from './weave-policy.js';
import {gapSite,gapSupported,gapPins,seekGapPin,atPin} from './gap-web.js';
import {createFlyRoute} from './fly-route.js';
import {createSilkNetwork} from './silk-network.js';
import {junctionObservation,junctionPreference,observeSilk,silkPreference} from './silk-policy.js';
import {seesFly} from './fly.js';

// Mica lays a small corner web along two real contact surfaces. Distances are
// world units; the rope solver runs at 72 Hz alongside 144 Hz animal physics.
const maxExtensions=12;
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const clamp=(x,lo,hi)=>Math.max(lo,Math.min(hi,x));
function clearSite(w,s){
  const end=s.x+s.side*s.width;
  const l=Math.min(s.x,end)+1,r=Math.max(s.x,end)-1,t=s.y-s.height,d=s.y-1;
  if(w.solids.some(([a,b,c,e])=>a<r && c>l && b<d && e>t))return false;
  const crosses=e=>e.axis==='x'?e.at>l && e.at<r && e.min<d && e.max>t:
    e.at>t && e.at<d && e.min<r && e.max>l;
  return !w.clingEdges.some(crosses) && !w.supports.some(crosses);
}

function pickSite(w,b,used){
  const unit=w.bodyHeight/13,cx=b.x+w.bodyWidth/2,feet=b.y+w.bodyHeight;
  let best,cost=Infinity;
  const walls=w.clingEdges.filter(e=>e.axis==='x' && e.max-e.min>26*unit);
  for(const floor of w.supports){
    if(floor.max-floor.min<42*unit)continue;
    for(const wall of walls){
      const x=wall.at,y=floor.at;
      if(wall.min>y-26*unit || wall.max<y-1 || x<floor.min-1 || x>floor.max+1)continue;
      for(const side of wall.direction?[-wall.direction]:[-1,1]){
        for(const [span,rise] of [[54,36],[46,28],[42,26]]){
          const width=Math.min(span*unit,side>0?floor.max-x:x-floor.min),height=Math.min(rise*unit,y-wall.min);
          if(width<42*unit || height<26*unit)continue;
          const sameFloor=b.grounded && Math.abs(feet-y)<2*unit && cx>=floor.min && cx<=floor.max;
          const score=Math.hypot(x+side*width-cx,y-feet)+Math.abs(y-feet)*1.2+
            (sameFloor?0:205*unit)+(54*unit-width)*.65+(36*unit-height)*.4+
            (used.some(s=>Math.abs(s.x-x)+Math.abs(s.y-y)<8*unit)?2000*unit:0);
          if(score>=cost)continue;
          const site={x,y,width,height,side};
          if(clearSite(w,site)){best=site;cost=score;}
        }
      }
    }
  }
  const gap=used.filter(s=>s.gap).length>=2?null:gapSite(w,b,used);
  // A nearby opening between elements is worth a short detour. Keep a
  // reachable corner when the only opening is far across the desktop.
  return gap && (!best || gap.score<cost+68*unit)?gap:best;
}

function supported(w,s){
  if(s.gap)return gapSupported(w,s);
  return w.supports.some(e=>Math.abs(e.at-s.y)<1 && e.min<=Math.min(s.x,s.x+s.side*s.width)+1 && e.max>=Math.max(s.x,s.x+s.side*s.width)-1) &&
    w.clingEdges.some(e=>e.axis==='x' && Math.abs(e.at-s.x)<1 && e.min<=s.y-s.height+1 && e.max>=s.y-1) && clearSite(w,s);
}
// An extension starts on the last wall knot and follows the real perimeter.
function extension(w,h){
  const u=w.bodyHeight/13,previous=h.outer.nodes.at(-1);
  let width=h.width,height=h.height,best=width*height;
  for(const dx of [25,12,0])for(const dy of [17,8,0]){
    const proposed={...h,width:h.width+dx*u,height:h.height+dy*u};
    const area=proposed.width*proposed.height;
    if(area>best && supported(w,proposed)){
      width=proposed.width;height=proposed.height;best=area;
    }
  }
  // If a ledge runs out, choose a different attachment inside its free span.
  const inset=.54+.38*((h.growth*7+3)%13)/12;
  const floor=width>h.width?width:width*inset;
  const wall=height>h.height?height:height*inset;
  return {width,height,anchors:[[0,h.y-previous.y],[floor,0],[0,wall]],start:previous,
    baseLines:h.lines.length,baseTies:h.ties.length};
}
function bead(x,y,pinned=false){return {x,y,ox:x,oy:y,pinned};}
function rope(a,b,unit){
  const nodes=[a];
  for(let i=1;i<10;i++)nodes.push(bead(a.x,a.y));
  nodes.push(b);
  return {nodes,rest:unit,live:true};
}
function constrain(a,b,rest){
  const dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy);
  if(len<.0001 || a.pinned && b.pinned)return;
  const pull=(len-rest)/len*(a.pinned || b.pinned?1:.5);
  if(!a.pinned){a.x+=dx*pull;a.y+=dy*pull;}
  if(!b.pinned){b.x-=dx*pull;b.y-=dy*pull;}
}
function couple(web,line,unit){
  // Only tie strands that actually cross between distinct boundary anchors.
  // Nearby parallel fibers should retain their own tension and silhouette.
  const start=line.nodes[0],end=line.nodes.at(-1);
  if(!start.pinned || !end.pinned)return;
  const ux=end.x-start.x,uy=end.y-start.y;
  for(const other of web.lines){
    if(other===line)continue;
    const a=other.nodes[0],b=other.nodes.at(-1),vx=b.x-a.x,vy=b.y-a.y;
    const determinant=ux*vy-uy*vx;
    if(Math.abs(determinant)<unit*unit)continue;
    const dx=a.x-start.x,dy=a.y-start.y;
    const t=(dx*vy-dy*vx)/determinant,q=(dx*uy-dy*ux)/determinant;
    if(t<.1 || t>.9 || q<.1 || q>.9)continue;
    web.ties.push([line.nodes[Math.round(t*10)],other.nodes[Math.round(q*10)]]);
  }
}
// Swept pointer against the actual bowed strand, with a small hit radius.
function nearStroke(a,b,c,d,r){
  if(Math.max(a.x,b.x)+r<Math.min(c.x,d.x) || Math.min(a.x,b.x)-r>Math.max(c.x,d.x) ||
     Math.max(a.y,b.y)+r<Math.min(c.y,d.y) || Math.min(a.y,b.y)-r>Math.max(c.y,d.y))return false;
  const dx=b.x-a.x,dy=b.y-a.y,ex=d.x-c.x,ey=d.y-c.y,det=dx*ey-dy*ex;
  if(det){
    const x=c.x-a.x,y=c.y-a.y,t=(x*ey-y*ex)/det,s=(x*dy-y*dx)/det;
    if(t>=0 && t<=1 && s>=0 && s<=1)return true;
  }
  function within(p,start,vx,vy){
    const len=vx*vx+vy*vy;
    const t=len?clamp(((p.x-start.x)*vx+(p.y-start.y)*vy)/len,0,1):0;
    return (p.x-start.x-t*vx)**2+(p.y-start.y-t*vy)**2<=r*r;
  }
  return within(a,c,ex,ey) || within(b,c,ex,ey) || within(c,a,dx,dy) || within(d,a,dx,dy);
}
export function crossesStrand(from,to,strand,radius){
  return strand.nodes.some((node,i,nodes)=>i>0 && nearStroke(from,to,nodes[i-1],node,radius));
}
function spinner(w,b){
  return {x:b.x+w.bodyWidth/2-(b.spiderFace?0:b.facing||1)*w.bodyWidth*.3,y:b.y+w.bodyHeight*.63};
}

// Follow the material between knots. Cross-links connect the two bead chains.
function silkPath(web,start,end){
  const neighbors=new Map();
  function link(a,b){
    if(!neighbors.has(a))neighbors.set(a,[]);
    if(!neighbors.has(b))neighbors.set(b,[]);
    neighbors.get(a).push(b);neighbors.get(b).push(a);
  }
  for(const s of web.lines)if(!s.live)for(let i=1;i<s.nodes.length;i++)link(s.nodes[i-1],s.nodes[i]);
  for(const [a,b] of web.ties)link(a,b);
  const previous=new Map([[start,null]]),cost=new Map([[start,0]]),open=new Set([start]);
  while(open.size){
    let node=null;
    for(const p of open)if(node===null || cost.get(p)<cost.get(node))node=p;
    if(node===end)break;
    open.delete(node);
    for(const next of neighbors.get(node)||[]){
      const total=cost.get(node)+distance(node,next);
      if(total>=(cost.get(next)??Infinity))continue;
      cost.set(next,total);previous.set(next,node);open.add(next);
    }
  }
  if(!previous.has(end))return null;
  const path=[];
  for(let n=end;n;n=previous.get(n))path.push(n);
  return path.reverse();
}

export function createForagingWeb(enabled=false){
  const web=createSilkWeb(Math.random,silkPreference,designPreference,undefined,undefined,desktopForaging);
  web.useLearnedForaging(enabled);
  return web;
}

export function createSilkWeb(random=Math.random,scoreSilk=silkPreference,scoreDesign=designPreference,huntPolicy,quietScore,sessionPolicy){
  const pinMotion={};
  let avoided=[],webs=[],site=null,index=0,hold=0,deadline=0,delay=24*144,asked=false,map=null,tick=0;
  let lastAnchor=null,line=null,lastPointer=null,rider=null,job=null;
  const travel=createDragline(scoreSilk,junctionPreference,scoreDesign,huntPolicy);
  const quiet=quietBuilder(travel,random,quietScore);
  const session=persistentHunt(sessionPolicy);
  const expandScore=(a,b,u,obs)=>obs[13]+session.traffic(a,b,u,tick);
  let activeTrail=null,tendingFly=false;
  let lastFoodKnot=null,home=null,cargo=null,bundles=[],extras=[],returnId=0;
  let lastDrag=null,homeSupported=true,starterPaused=false;
  // The Mac overlay owns a persistent corner nest. Keep its material out of
  // world (which is structured-cloned into the route planner).
  let cornerStrands=null;
  function dragPointer(w,point,left){
    const from=lastDrag;
    lastDrag=left?point:null;
    if(!lastDrag || !from || from.x===point.x && from.y===point.y)return false;
    const radius=2*w.bodyHeight/13;
    const cutTravel=travel.cut(from,point,radius);
    const cut=quiet.cut(from,point,radius,crossesStrand) || cutTravel;
    const interrupted=!!activeTrail && crossesStrand(from,point,activeTrail,radius);
    if(interrupted){quiet.cancel(false);activeTrail=null;}
    if(cut)extras=extras.filter(path=>!path.tether || travel.active);
    if(webs.some(mesh=>material(mesh).some(s=>crossesStrand(from,point,s,radius)))){
      removeHome();
      // Continue the same stroke through any other threads along the drag.
      lastDrag=point;return true;
    }
    return cut || interrupted;
  }
  function material(mesh){
    return mesh.remnants?.length?mesh.lines.concat(mesh.remnants.flatMap(group=>group.lines)):mesh.lines;
  }
  function stop(keep=true){
    if(keep && job && !starterPaused && supported(map,{...site,width:job.width,height:job.height})){
      if(site!==home)travel.keepMesh(map,site.lines,site);
      else if(site.lines.length>job.baseLines){
        // Keep the actual beads: interior braces share endpoints with the
        // permanent web. Only the business of growing/storing prey rolls back.
        // A gap pass can resume from the last completed spoke or stitch.
        // Keep only the unfinished tail outside the construction graph.
        if(home.gap)job.baseLines=site.lines.length-Number(!!line?.live);
        const lines=site.lines.slice(job.baseLines);
        for(const s of lines)if(s.live){s.live=false;s.nodes.at(-1).pinned=false;}
        if(lines.length)(home.remnants??=[]).push({width:job.width,height:job.height,lines,ties:site.ties.slice(job.baseTies)});
      }
    }
    if(job && site===home){
      site.lines.length=job.baseLines;
      site.ties.length=job.baseTies;
      site.particleCount=-1;
    }
    webs=webs.filter(s=>s===home);
    site=null;job=null;line=null;rider=null;lastAnchor=null;hold=0;starterPaused=false;asked=false;delay=(home?2:55)*144;
  }
  function finish(){
    if(site===home){
      home.width=job.width;home.height=job.height;home.outer=job.outer;home.growth++;home.tendingTicks=0;
      bundles.shift();
      if(home.growth===(home.gap?3:maxExtensions))bundles.length=0;
    }else{
      home=site;home.outer=home.lines.at(-1);
    }
    job=null;stop();
  }
  function clearNest(){
    stop(false);home=null;lastFoodKnot=null;cargo=null;bundles=[];extras=[];webs=[];avoided=[];
    lastPointer=null;lastDrag=null;homeSupported=true;preyVisible=false;delay=24*144;
  }
  // Only a full scene reset releases the world. Cutting a home can leave
  // travel junctions that the desktop paints before the next physics tick.
  function clear(){clearNest();session.clear();quiet.clear();activeTrail=null;travel.clear();map=null;}
  function removeSilk(){removeHome();session.clear();quiet.clear();activeTrail=null;travel.clear();}
  function removeHome(){
    const carried=cargo;
    clearNest();
    if(carried){
      if(['return','walk','attach'].includes(carried.phase)){
        carried.phase='feed';carried.wait=0;delete carried.knot;
      }
      cargo=carried;
    }
  }
  function request(){if(!site && !home){quiet.cancel();activeTrail=null;travel.cancel();asked=true;avoided=[];delay=0;}}
  function sceneChanged(){
    if(!home && !site && !asked)delay=24*144;
  }
  function reconcile(w){
    if(w===map)return;
    travel.reconcile(w);
    quiet.reconcile(w);
    // World width is normalized. Keep the same screen-relative placement
    // when switching between work areas of different aspect ratios.
    if(map && map.height!==w.height){
      const ratio=w.height/map.height;
      for(const mesh of webs){
        const beads=new Set();
        for(const strand of material(mesh)){
          const a=strand.nodes[0],b=strand.nodes.at(-1),dx=b.x-a.x,dy=b.y-a.y;
          const span=Math.hypot(dx,dy);
          if(span>.001)strand.rest*=Math.hypot(dx,dy*ratio)/span;
          for(const bead of strand.nodes)beads.add(bead);
        }
        for(const p of beads){p.y*=ratio;p.oy*=ratio;}
        mesh.y*=ratio;mesh.height*=ratio;
        for(const group of mesh.remnants??[])group.height*=ratio;
      }
      if(job){job.height*=ratio;for(const anchor of job.anchors??[])anchor[1]*=ratio;}
      lastDrag=null;
    }
    map=w;
    homeSupported=!home || supported(w,home);
    if(!w.preserveSilk && home?.remnants?.length){
      const kept=home.remnants.filter(g=>supported(w,{...home,width:g.width,height:g.height}));
      if(kept.length!==home.remnants.length){home.remnants=kept;home.particleCount=-1;}
    }
    if(!homeSupported && cargo && ['return','walk','attach'].includes(cargo.phase)){
      cargo.phase='feed';cargo.wait=0;delete cargo.knot;
    }
    if(site){
      const usable=supported(w,{...site,width:job.width,height:job.height});
      if(!usable && home && !w.preserveSilk){stop(false);delay=3*144;}
      else {
        if(starterPaused && usable && w.preserveSilk)deadline=144*12;
        starterPaused=!usable;
      }
    }
  }
  let preyVisible=false;
  function constructionGoal(w,b,allowed,fly=null,auto=true){
    if(cornerStrands)return null;
    // Immediately after tying a pass she can stay on the web. Once she
    // dismounts, a later visit must approach via a real anchor again.
    const resume=home?.stitchTick===tick-1 && home.lastStitch;
    if(!homeSupported)return null;
    if(starterPaused){
      if(w.preserveSilk)return null;
      // A temporary occlusion may clear. If it lasts, look for another site.
      if(allowed && --deadline<=0){const requested=asked;stop();asked=requested;delay=144;}
      return null;
    }
    if(!allowed){if(site)stop();return null;}
    if(!asked && !auto && !home){if(site)stop();return null;}
    if(!site){
      if(home){
        if(home.growth>=(home.gap?3:maxExtensions))return null;
        // A delivery buys an immediate pass. Without prey, only tend a
        // nearby home during free roaming, leaving time to explore between visits.
        if(!bundles.length){
          if(!auto || fly || home.growth>=3)return null;
          if(distance(center(w,b),home.lines[0].nodes[0])>16*w.bodyHeight)return null;
          if(!resume){
            if(home.lastVisitTick===tick)return null;
            home.lastVisitTick=tick;
            if(++home.tendingTicks<144*(18+6*home.growth) || quiet.busy || travel.inTransit)return null;
          }
        }
      }
      if(!resume && --delay>0)return null;
      // Let her finish the current strand or dismount before picking a homesite.
      if(!asked && !home && (quiet.busy || travel.inTransit))return null;
    }
    if(!fly)preyVisible=false;
    else if(!asked && (site || delay<=1) && tick%16===0)preyVisible=seesFly(w,b,fly);
    // Hunting gets a short head start. Once a starter is under construction,
    // a passing fly can no longer discard the knots she has already tied.
    if(fly && preyVisible && !asked && (home || (!site && delay>-6*144))){
      if(site)stop();return null;
    }
    if(!site){
      if(home){
        home.tendingTicks=0;
        site=home;job=home.gap?{...home,baseLines:home.lines.length,baseTies:home.ties.length}:extension(w,home);
      }else{
        const next=pickSite(w,b,avoided);
        if(!next){delay=5*144;return null;}
        if(next.gap)next.frame=chooseFrame(random,next.shelves?next.height/next.width:next.width/next.height);
        site={...next,lines:[],ties:[],growth:0,delivered:0,tendingTicks:0};webs.push(site);
        job=next.gap?{...next}:{...next,anchors:chooseCorner(random,next.width/next.height).map(([x,y])=>[x*next.width,y*next.height])};
      }
      travel.cancel();
      index=0;hold=0;delete pinMotion.pin;deadline=144*12;
      if(resume){
        beginInterior(resume);
        if(!rider)return null;
        Object.assign(rider,{pause:144,path:[resume],leg:1,travel:0});
      }
    }
    if(--deadline<=0){
      const retry=asked && avoided.filter(s=>!s.gap).length<2;
      avoided.push(site);if(avoided.length>4)avoided.shift();
      stop();asked=retry;delay=retry?1:10*144;return null;
    }
    if(rider)return {x:b.x+w.bodyWidth/2,y:b.y+w.bodyHeight,fasten:true,walkOnly:true};
    if(site.gap)return buildGap(w,b);
    const [across,up]=job.anchors[index],unit=w.bodyHeight/13;
    const x=site.x+site.side*across,y=site.y-up;
    const cx=b.x+w.bodyWidth/2,feet=b.y+w.bodyHeight,face=-site.side;
    const wall=b.spiderFace===face && Math.abs(cx-(site.x+site.side*w.bodyWidth/2))<2*unit;
    const floor=b.grounded && Math.abs(feet-site.y)<2*unit;
    const touch=up?wall && Math.abs(b.y+w.bodyHeight/2-y)<4*unit:floor && Math.abs(cx-x)<5*unit;
    // Hold at the attachment while the spinnerets fasten it. Start paying out
    // the next strand only once that knot exists.
    if(hold && !(up?wall:floor))hold=0;
    if(touch || hold>0){
      if(++hold>=26){
        const pin=index===0 && job.start?job.start:bead(up?site.x:x,up?y:site.y,true);
        if(line){
          line.nodes[line.nodes.length-1]=pin;line.live=false;
          line.rest=distance(lastAnchor,pin)*1.035/10;
          couple(site,line,unit);
        }
        lastAnchor=pin;index++;hold=0;deadline=144*10;
        if(index===job.anchors.length){
          line=null;
          if(!home)finish();
          else{
            job.outer=site.lines.at(-1);
            // Continue the previous brace from its real knot, sweeping
            // back and forth across the newly added rim as the fan grows.
            const previous=site.lines[job.baseLines-1].nodes[0];
            const inner=home.outer.nodes.includes(previous) && !previous.pinned?previous:home.outer.nodes[4];
            const reach=Math.round(5+2*Math.sin((home.growth+1)*1.2));
            rider={stops:[job.outer.nodes[reach],inner],path:null,next:0,travel:0,wait:0,from:pin};
            deadline=144*30;
          }
        }
        else{const tip=spinner(w,b);line=rope(pin,bead(tip.x,tip.y,true),unit);site.lines.push(line);}
      }
      return {x:cx,y:feet,fasten:true,walkOnly:true};
    }
    let threadX=0,threadY=0;
    if(wall && !floor){
      if(up)threadY=Math.sign(y-b.y-w.bodyHeight/2);
      else threadY=1;
    }else if(floor){
      if(up){
        // Approach the near face of a walk-through monitor seam. Arm the
        // grip before the next 36 Hz motor sample can carry her past it.
        const clearance=(cx-site.x)*site.side-w.bodyWidth/2;
        threadX=clearance<-.01*unit?site.side:face;
        threadY=threadX===face && clearance<3*unit+w.speed/36?-1:0;
      }
      else threadX=Math.sign(x-cx);
    }else return {x:up?site.x+site.side*w.bodyWidth/2:x,y:up?y+w.bodyHeight/2:y,coinWaypoint:true};
    return {x,y,fasten:true,walkOnly:true,threadX,threadY};
  }
  // Use rest coordinates for the design decision. The attachment still refers
  // to the live moving bead, so loads and cuts propagate through the web.
  function chooseStrand(){
    const spiral=spiralWeave(site.lines,site.ties);
    if(spiral)return spiral;
    const extent=Math.max(job.width,job.height), spans=[];
    const local=p=>({x:(p.x-site.x)/extent,y:(p.y-site.y)/extent});
    const along=(span,i)=>({x:span.a.x+(span.b.x-span.a.x)*i/10,y:span.a.y+(span.b.y-span.a.y)*i/10});
    for(const strand of site.lines){
      const parents=strand.parents;
      spans.push(parents?{a:along(spans[parents.i],parents.k),b:along(spans[parents.j],parents.h)}:
        {a:local(strand.nodes[0]),b:local(strand.nodes.at(-1))});
    }
    return bestWeave(spans,random);
  }
  function nextStrand(from){
    const choice=chooseStrand();
    if(!choice)return false;
    const {i,j,k,h}=choice;
    const a=site.lines[i].nodes[k],z=site.lines[j].nodes[h];
    rider={stops:[a,z],from,next:0,path:null,wait:0,parents:{i,j,k,h}};
    return true;
  }
  function beginInterior(pin){
    job.remaining=5-(site.lines.length-4)%5;
    job.outer=site.lines[3];deadline=144*100;
    if(!nextStrand(pin))finish();
  }
  function buildGap(w,b){
    const pins=gapPins(site),p=pins[index%4];
    if(!atPin(w,b,p)){hold=0;return seekGapPin(w,b,p,pinMotion);}
    if(++hold>=26){
      const u=w.bodyHeight/13;
      const pin=index===4 || home?site.lines[0].nodes[0]:bead(p.x,p.y,true);
      if(line){
        line.nodes[10]=pin;line.live=false;
        line.rest=distance(lastAnchor,pin)*1.015/10;
        couple(site,line,u);
      }
      lastAnchor=pin;hold=0;index++;deadline=144*12;
      if(home || index===5){
        line=null;
        // The four boundary spans give her something to walk on. Each
        // subsequent strand is chosen from the web completed so far.
        beginInterior(pin);
      }else{
        const tip=spinner(w,b);line=rope(pin,bead(tip.x,tip.y,true),u);site.lines.push(line);
      }
    }
    return {x:b.x+w.bodyWidth/2,y:b.y+w.bodyHeight,fasten:true,weaveMotor:0};
  }
  function walkSilk(w,b,u){
    const r=rider;
    if(!r.path){
      r.path=silkPath(site,r.from,r.stops[r.next]);
      if(!r.path){stop();return;}
      r.travel=0;r.leg=1;
    }
    let a=r.path[Math.max(0,r.leg-1)],z=r.path[r.leg]||a;
    const length=Math.max(.01,distance(a,z));
    if(r.leg<r.path.length)r.travel=Math.min(1,r.travel+68*u/(144*length));
    const t=r.travel,x=a.x+(z.x-a.x)*t,feet=a.y+(z.y-a.y)*t;
    // Apply the spider's weight to the same material points supporting her.
    if(!a.pinned)a.y+=.23*u*(1-t);
    if(!z.pinned)z.y+=.23*u*t;
    const oldX=b.x,oldY=b.y;
    const cx=site.x+site.side*Math.max(w.bodyWidth/2,(x-site.x)*site.side);
    b.x=site.gap?clamp(x-w.bodyWidth/2,site.x,site.x+site.width-w.bodyWidth):
      clamp(cx-w.bodyWidth/2,0,w.width-w.bodyWidth);
    b.y=clamp(feet-w.bodyHeight,site.shelves?site.y-site.height:0,(site.gap && !site.shelves?w.height:site.y)-w.bodyHeight);
    b.vx=(b.x-oldX)*144;b.vy=(b.y-oldY)*144;b.grounded=false;b.wall=0;b.spiderFace=0;
    b.spiderFlight=0;b.spiderAnchorX=undefined;b.spiderLand=0;
    b.spiderStride=((b.spiderStride||0)+Math.hypot(b.x-oldX,b.y-oldY)/(w.bodyHeight*3.75))%1;
    if(Math.abs(z.x-a.x)>u)b.facing=Math.sign(z.x-a.x);
    if(r.leg<r.path.length && t>=1){r.leg++;r.travel=0;}
    if(r.pause){
      if(--r.pause===0)r.path=null;
      return;
    }
    if(r.leg<r.path.length || ++r.wait<26)return;
    const knot=r.stops[r.next++];
    if(line){
      line.nodes[line.nodes.length-1]=knot;line.live=false;
      line.rest=Math.max(.2*u,distance(lastAnchor,knot)*(site.gap?1.012:1.035)/10);
      couple(site,line,u);
    }
    lastAnchor=knot;line=null;
    if(r.next===r.stops.length){
      if(!site.gap)finish();
      else if(--job.remaining<=0){
        site.lastStitch=knot;site.stitchTick=tick;
        finish();
      }else if(!nextStrand(knot))finish();
      b.vx=0;b.vy=0;return;
    }
    const tip=spinner(w,b);
    line=rope(knot,bead(tip.x,tip.y,true),u);
    if(r.parents)line.parents=r.parents;
    site.lines.push(line);
    r.from=knot;r.path=null;r.wait=0;
  }
  // Carry food along the connected material from the original floor entrance.
  function chooseFoodSite(w){
    const entrance=home.lines[0].nodes[0];
    const recent=[...bundles,lastFoodKnot].filter(Boolean);
    const candidates=[...new Set(home.lines.flatMap(s=>s.nodes.slice(2,-2)))];
    const spaced=candidates.filter(k=>!k.pinned && recent.every(p=>distance(k,p)>w.bodyWidth*.7));
    const pool=spaced.length?spaced:candidates.filter(k=>!recent.includes(k) && !k.pinned);
    const knot=pool[Math.floor(random()*pool.length)]??entrance;
    return {entrance,knot,path:silkPath(home,entrance,knot),leg:0};
  }
  function catchFly(prey=null){
    if(cargo)return;
    quiet.cancel();activeTrail=null;travel.cancel();
    if(site && !starterPaused)stop();
    cargo={origin:prey && {x:prey.x,y:prey.y},age:0,phase:'wrap',wrap:0,wait:0,best:Infinity,stalled:0,misses:0,id:--returnId};
  }
  function preyGoal(w,b){
    const cx=b.x+w.bodyWidth/2,feet=b.y+w.bodyHeight;
    if(cargo.phase!=='return')return {x:cx,y:feet,fasten:true,walkOnly:true};
    const n=cargo.entrance,dx=n.x-cx;
    const sameFloor=b.grounded && Math.abs(feet-home.y)<w.bodyHeight*.4;
    const gap=Math.hypot(dx,n.y-(feet-w.bodyHeight/2));
    if(gap<cargo.best-w.bodyHeight*.5){cargo.best=gap;cargo.stalled=0;}
    else cargo.stalled++;
    if(home.gap)return seekGapPin(w,b,gapPins(home)[0],pinMotion);
    if(sameFloor && Math.abs(dx)<2*w.bodyWidth)
      return {x:n.x,y:home.y,fasten:true,walkOnly:true,threadX:Math.sign(dx)};
    return {x:n.x,y:n.y,coinWaypoint:true};
  }
  function detour(){
    if(cargo?.phase!=='return' || cargo.stalled<220)return null;
    cargo.stalled=0;
    return {x:cargo.entrance.x,y:cargo.entrance.y,coinId:cargo.id,home:true,misses:++cargo.misses};
  }
  function goal(w,b,allowed,fly=null,auto=true,destination=null){
    reconcile(w);
    tendingFly=!!fly?.trapped && allowed && auto;
    if(cargo){
      travel.cancel();
      return allowed?preyGoal(w,b):null;
    }
    // A prey-storage home can be requested explicitly. Proactive travel silk
    // has its own policy, and is independent of home growth and deliveries.
    const mode=allowed && auto && !destination?session.decide(w,b,fly,tick,home,captureStrands,quiet.ageAt):0;
    const weave=constructionGoal(w,b,allowed,fly,auto);
    const invest=mode!==HUNT && mode!==PERCH;
    const exploration=quiet.goal(w,b,allowed && auto && !tendingFly && !asked && !site && !weave && (invest || quiet.busy),
      [...travel.threads,...webs.flatMap(material)],mode===EXPAND?expandScore:null,
      (a,b,u)=>session.traffic(a,b,u,tick));
    activeTrail=quiet.path(w,b);
    if(exploration)return exploration;
    const free=!asked && !site && !weave;
    // An ambush holds a stable perch while distant prey can enter the net.
    // Nearby and trapped insects still engage the existing strike and retrieval motors.
    if(mode===PERCH && free && !destination && !tendingFly && !quiet.busy && !travel.inTransit &&
      (b.grounded || b.spiderFace) && (!fly || distance(center(w,b),fly)>150*w.bodyHeight/13)){
      travel.goal(w,b,false,null,null);
      return {fasten:true,weaveMotor:0};
    }
    const target=destination ?? (allowed && auto?fly:null);
    const traverse=travel.goal(w,b,free && allowed && auto,free?target:null,free && allowed && auto?fly:null);
    return weave ?? traverse;
  }
  function updateCargo(w,b){
    if(!cargo)return;
    const u=w.bodyHeight/13,grip=b.grounded || b.spiderFace;
    cargo.age++;
    if(cargo.phase==='wrap' && grip && ++cargo.wrap>=170){
      if(home && homeSupported){
        Object.assign(cargo,chooseFoodSite(w));cargo.phase='return';
      }else cargo.phase='feed';
    }else if(cargo.phase==='return' && grip && home &&
      (home.gap?atPin(w,b,gapPins(home)[0]):distance({x:b.x+w.bodyWidth/2,y:b.y+w.bodyHeight},cargo.entrance)<w.bodyWidth*.8)){
      cargo.phase='walk';cargo.travel=0;
    }else if(cargo.phase==='walk' || cargo.phase==='attach'){
      const n=cargo.path[cargo.leg],next=cargo.path[cargo.leg+1]??n;
      const t=cargo.travel=Math.min(1,cargo.travel+72*u/(144*Math.max(.1,distance(n,next))));
      const footX=n.x+(next.x-n.x)*t,footY=n.y+(next.y-n.y)*t;
      const x=home.gap?clamp(footX-w.bodyWidth/2,home.x,home.x+home.width-w.bodyWidth):clamp(footX-w.bodyWidth/2,0,w.width-w.bodyWidth),y=clamp(footY-w.bodyHeight,home.shelves?home.y-home.height:0,(home.shelves?home.y:w.height)-w.bodyHeight);
      b.vx=(x-b.x)*144;b.vy=(y-b.y)*144;b.x=x;b.y=y;b.spiderFace=0;b.wall=0;b.grounded=false;
      b.spiderFlight=0;b.spiderOnSilk=true;
      b.spiderStride=((b.spiderStride||0)+Math.hypot(b.vx,b.vy)/(144*w.bodyHeight*3.75))%1;
      if(Math.abs(next.x-n.x)>u)b.facing=Math.sign(next.x-n.x);
      if(!n.pinned)n.y+=.065*u*(1-t);
      if(!next.pinned)next.y+=.065*u*t;
      if(cargo.phase==='walk'){
        if(t===1 && cargo.leg<cargo.path.length-1){cargo.leg++;cargo.travel=0;}
        if(cargo.leg===cargo.path.length-1){cargo.phase='attach';cargo.wait=0;}
      }else if(++cargo.wait>=65){
        lastFoodKnot=cargo.knot;home.delivered++;
        bundles.push(cargo.knot);if(bundles.length>3)bundles.shift();
        cargo.knot.y+=u;cargo=null;delay=2*144;b.vx=0;b.vy=0;b.spiderOnSilk=false;
      }
    }else if(cargo.phase==='feed' && grip && ++cargo.wait>=220)cargo=null;
  }
  function packagePaths(x,y,u,progress,angle=0,beat=0,working=false){
    const paths=[],c=Math.cos(angle),s=Math.sin(angle);
    function ink(kind,points){
      paths.push({kind,nodes:points.map(([a,b])=>({x:x+(a*c-b*s)*u,y:y+(a*s+b*c)*u}))});
    }
    // Charcoal body and copper eyes remain visible between early passes.
    for(let k=-2;k<=2;k++){
      const half=3.8-.44*k*k;
      ink(5,[[-half,k],[half,k]]);
    }
    if(progress<.79)ink(6,[[1.9,-.7],[3.3,-.7],[3.3,.6]]);
    const open=Math.max(0,1-progress*1.65);
    if(open){
      const lift=(2.1+Math.sin(beat)*1.3)*open;
      ink(7,[[.5,-.9],[-2,-1.7-lift],[-4.7,-1.4-lift],[-3,-1],[.5,-.9]]);
      ink(3,[[-2,1],[-3,1+open],[-4.5,1.7+open]]);
    }
    const turns=progress*6;
    for(let i=0;i<Math.ceil(turns);i++){
      const k=-3+i*1.12,h=2.45-.096*k*k,t=Math.min(1,turns-i);
      ink(i%2===0?4:7,[[k-.65,-h],[k-.65+1.3*t,-h+2*h*t]]);
    }
    if(progress>.75)ink(3,[[-3.9,-.2],[-3.1,1.6],[-1.1,2.5],[1.6,2.45],[3.4,1.4]]);
    if(working && progress>.06 && progress<.98){
      const sweep=Math.sin(beat);
      ink(4,[[-5.6,-1.9],[-4.3,-3.1+sweep],[-2+progress*4,-2.1]]);
    }
    return paths;
  }
  function advance(w,b,fly,pointer=null){
    reconcile(w);quiet.advance();
    b.spiderOnSilk=!!rider;
    const u=w.bodyHeight/13;
    if(rider)walkSilk(w,b,u);
    b.spiderOnSilk=!!rider;
    travel.advance(w,b);
    b.spiderOnSilk=!!rider || travel.climbing || quiet.riding;
    if(!travel.climbing)b.spiderSilkSide=0;
    // Track the weaving pose independently from the next pounce direction.
    if(!quiet.riding)b.spiderWeavePose=null;
    else if(Math.hypot(b.vx,b.vy)>5){
      const steep=Math.abs(b.vy)>Math.abs(b.vx)*(b.spiderWeavePose>=4?1.05:1.6);
      b.spiderWeavePose=steep?(b.facing<0?6:4)+Number(b.vy>0):Number(b.vx<0);
    }
    b.spiderDragline=travel.suspended;
    b.spiderBridgeSilk=travel.paying;
    updateCargo(w,b);
    b.spiderWrapping=!!cargo && ['wrap','attach','feed'].includes(cargo.phase);
    b.spiderHandling=cargo?.phase==='wrap'?Math.min(1,cargo.wrap/170):
      cargo?.phase==='attach'?Math.min(1,cargo.wait/65):null;
    if(++tick%2)return;
    travel.settle(w,b,fly,pointer,quiet.riding && quiet.weaving);
    quiet.settle(w,fly);
    extras=[];
    const tether=travel.path(w,b);
    if(tether)extras.push(tether);
    if(cargo){
      const p=Math.min(1,cargo.wrap/170),beat=p*Math.PI*8;
      const face=b.spiderFace,side=Math.abs(face)===1;
      const direction=(b.grounded || face===2?b.spiderLook:0)||b.facing||1;
      const along=side?(b.spiderAlong>0?1:-1):0;
      const forward=side?{x:0,y:along}:{x:direction,y:0};
      const outward=side?{x:-face,y:0}:{x:0,y:face===2?1:-1};
      const rolling=cargo.phase==='wrap'?Math.sin(beat)*Math.sin(Math.PI*p):0;
      let x=b.x+w.bodyWidth*.5+forward.x*(w.bodyWidth*.69+rolling*u)+outward.x*(2+rolling)*u;
      let y=b.y+w.bodyHeight*.5+forward.y*w.bodyHeight*.62+outward.y*(2+rolling)*u;
      if(cargo.origin && cargo.age<12){
        const t=cargo.age/12;x=cargo.origin.x+(x-cargo.origin.x)*t;y=cargo.origin.y+(y-cargo.origin.y)*t;
      }
      let angle=Math.atan2(forward.y,forward.x)+rolling*.62;
      if(cargo.phase==='attach'){
        const reach=Math.min(1,cargo.wait/48);
        x+=(cargo.knot.x-x)*reach;y+=(cargo.knot.y+2*u-y)*reach;
        angle+=Math.atan2(Math.sin(.42-angle),Math.cos(.42-angle))*reach;
      }
      extras.push(...packagePaths(x,y,u,p,angle,beat+cargo.age*.27,cargo.phase==='wrap'));
    }
    for(const knot of bundles){
      knot.y+=.025*u;
      extras.push(...packagePaths(knot.x,knot.y+2*u,u,1,.42));
    }
    const body=spinner(w,b);
    if(line && !starterPaused){
      const tip=line.nodes.at(-1);tip.x=body.x;tip.y=body.y;
      line.rest=Math.max(1.2*u,distance(line.nodes[0],tip)*1.035/10);
    }
    const visitors=[body,fly?.trapped?null:fly];
    const movingPointer=pointer && lastPointer && distance(pointer,lastPointer)>.4*u;
    lastPointer=pointer && {x:pointer.x,y:pointer.y};
    if(movingPointer)visitors.push(pointer);
    for(const web of webs){
      // Cross threads share free endpoints with their supporting strands.
      const strands=material(web);
      if(web.particleCount!==strands.length || web.lastTip!==web.lines.at(-1)?.nodes.at(-1)){
        web.particleCount=strands.length;web.lastTip=web.lines.at(-1)?.nodes.at(-1);
        web.particles=new Set(strands.flatMap(s=>s.nodes));
      }
      for(const p of web.particles){
        if(p.pinned)continue;
        const dx=(p.x-p.ox)*.95,dy=(p.y-p.oy)*.95;
        p.ox=p.x;p.oy=p.y;p.x+=dx;p.y+=dy+.025*u;
        for(const visitor of visitors){
          if(rider && visitor===body && web===site)continue;
          if(!visitor)continue;
          const rx=p.x-visitor.x,ry=p.y-visitor.y,d=Math.hypot(rx,ry),r=(visitor===pointer?11:visitor===body?5:3)*u;
          if(d>.001 && d<r){p.x+=rx/d*(r-d)*.65;p.y+=ry/d*(r-d)*.65;}
        }
      }
      for(let pass=0;pass<6;pass++){
        for(const strand of strands){
          const nodes=strand.nodes;
          if(web.gap && !strand.live && pass===0){
            for(let j=1;j<nodes.length-1;j++){
              const p=nodes[j],a=nodes[j-1],z=nodes[j+1];
              p.x+=((a.x+z.x)*.5-p.x)*.16;
              p.y+=((a.y+z.y)*.5-p.y)*.16;
              // Taut foundation fibers distribute a point load along their
              // full span. Secondary fibers keep more of their local sag.
              const first=nodes[0],last=nodes.at(-1),t=j/(nodes.length-1);
              const tension=strand.parents ? .032 : .048;
              p.x+=(first.x+(last.x-first.x)*t-p.x)*tension;
              p.y+=(first.y+(last.y-first.y)*t-p.y)*tension;
            }
          }
          for(let j=1;j<nodes.length;j++)constrain(nodes[j-1],nodes[j],strand.rest);
          for(const p of nodes)if(!p.pinned){
            p.y=web.gap?clamp(p.y,web.y-web.height,web.y):Math.min(web.y,p.y);
            if(web.gap)p.x=Math.min(web.x+web.width,p.x);
            if((p.x-web.x)*web.side<0)p.x=web.x;
          }
        }
        for(const [a,b] of web.ties)constrain(a,b,0);
        for(const group of web.remnants??[])for(const [a,b] of group.ties)constrain(a,b,0);
      }
    }
  }
  function* captureStrands(){
    if(cornerStrands)yield* cornerStrands;
    for(const o of quiet.orbs)yield* o.lines;
    for(const mesh of webs)for(const strand of material(mesh))if(!strand.live)yield strand;
    for(const strand of travel.threads)if(strand.end)yield strand;
  }
  function holdsStrand(strand){
    return cornerStrands?.includes(strand) || travel.threads.includes(strand) || quiet.orbs.some(o=>o.lines.includes(strand)) || webs.some(mesh=>material(mesh).includes(strand));
  }
  function paths(){
    return webs.flatMap(web=>material(web).map((s,i)=>({live:s.live,nodes:s.nodes,kind:web.gap && !s.live?(i<4?8:9):undefined}))).concat(travel.threads,quiet.orbs.flatMap(o=>o.lines),activeTrail?[activeTrail]:[],travel.junctions?travel.marks(map.bodyHeight/13):[],extras);
  }
  return {request,clear,removeHome,removeSilk,useLearnedForaging:session.setEnabled,sceneChanged,dragPointer,goal,advance,paths,captureStrands,holdsStrand,catchFly,detour,
    useCornerStrands(strands){cornerStrands=strands;},
    leaveTravel(){quiet.cancel();activeTrail=null;travel.cancel();},
    move(w,b,cmd,directMotor=false){
      if(!asked && !site && !cargo){
        if(!directMotor && (!quiet.busy || tendingFly))cmd=travel.huntCommand(w,b,cmd);
        if(!quiet.busy)travel.watchJump(w,b,cmd);
      }
      step(w,b,cmd);
    },
    observeChange(w,changed){quiet.noteDamage(w,changed);session.change(w,changed);},
    get state(){return cargo?({wrap:'Wrapping the fly',return:'Carrying the fly home',walk:'Walking the bundle onto silk',attach:'Securing the bundle',feed:'Feeding'})[cargo.phase]:site && home?'Extending her web':site?.gap?'Weaving between anchors':site?'Building her home web':quiet.weaving?'Weaving a capture web':quiet.busy?'Building a travel web':travel.state;},
    get contactNodes(){return travel.contactNodes ?? quiet.contactNodes ?? rider?.path ?? (cargo?.phase==='walk'?cargo.path:null);},
    get quietStats(){return quiet.stats;},
    get travelStrands(){return travel.threads.reduce((n,s)=>n+Number(!!s.district),0);},
    get homeStrands(){return job && site===home?job.baseLines:home?.lines.length??0;},
    get growth(){return home?.growth??0;},get delivered(){return home?.delivered??0;},get hasHome(){return !!home;},get carrying(){return !!cargo;},get stored(){return bundles.length;},
    get returning(){return cargo?.phase==='return';},get building(){return quiet.busy || !!site && !starterPaused;},
    get leaps(){return travel.leaps;},get catches(){return travel.catches;},get transfers(){return travel.transfers;},get junctions(){return travel.junctions;},get riding(){return !!rider || quiet.riding || travel.active || cargo?.phase==='walk' || cargo?.phase==='attach';},get tying(){return quiet.tying || hold>0 || (rider?.wait||0)>0;},get knots(){return webs.reduce((n,s)=>n+s.ties.length,0);}};
}

const center=(w,b)=>({x:b.x+w.bodyWidth/2,y:b.y+w.bodyHeight*.5});

// A finite thread pays out under load. When it goes taut, remove only
// outward radial velocity, leaving gravity and tangential momentum intact.
export function createDragline(scoreSilk=silkPreference,scoreJunction=junctionPreference,scoreDesign=designPreference,huntPolicy){
  let line=null,approach=null,cooldown=5*144,bouts=0;
  let probeWorld,threadProbe,looseWorld,lastMouse;
  const threads=[],network=createSilkNetwork(),hunt=createFlyRoute(huntPolicy),history=[];
  let branchDelay=144,leaps=0,catches=0,tripGoal=null,roaming=false;
  const design=(w,a,z)=>scoreDesign(placementFeatures(w,threads,a,z,history,network.connections()));
  function remember(p){
    if(history.length && distance(history.at(-1),p)<20)return;
    history.push({x:p.x,y:p.y,edge:p.edge});if(history.length>12)history.shift();
  }
  function pinOn(w,b,host,index){
    const p=host.nodes[index],c=center(w,b);
    return {x:p.x,y:p.y,dx:c.x-p.x,dy:c.y-p.y,host,index,face:null};
  }
  function refresh(pin){
    if(pin.host){const p=pin.host.nodes[pin.index];pin.x=p.x;pin.y=p.y;}
  }
  // Keep detached bridges out of pathfinding until both anchors return.
  const detached=[];
  function closeKnot(s,pin,tip,u){
    if(!pin.host)return;
    if(distance(pin,tip)>.045*u)s.quiet=0;
    tip.x=pin.x;tip.y=pin.y;
  }
  function forget(index,archive=false){
    const strand=threads[index];
    for(let j=threads.length-1;j>index;j--){
      if(threads[j].anchor.host===strand || threads[j].end?.host===strand)forget(j,archive);
    }
    if(looseTail?.strand===strand)looseTail=null;
    if(crossing?.start.host===strand)crossing=null;
    if(crossing?.receiver===strand)crossing.receiver=null;
    if(ride?.strand===strand)releaseRide();
    else if(ride?.steps?.some(h=>h.to.strand===strand))ride.steps=[];
    network.remove(strand);threads.splice(index,1);
    if(archive && strand.end){
      detached.unshift(strand);
      if(detached.length>128)detached.pop();
    }
  }
  let looseTail=null,crossing=null,ride=null,spinDelay=0,mountDelay=0,extendTicks=0,transfers=0;
  function edgeAt(w,a,match=null){
    const edges=a.ceiling || a.wall?w.clingEdges:w.supports;
    const at=a.wall?a.x:a.y,along=a.wall?a.y:a.x;
    const offset=.3*w.bodyHeight/13;
    const airX=a.x+(a.wall?a.dir*offset:0),airY=a.y+(a.wall?0:a.ceiling?offset:-offset);
    if(w.solids.some(([l,t,r,b])=>airX>l && airX<r && airY>t && airY<b))return null;
    return edges.find(e=>e.axis===(a.wall?'x':'y') && Math.abs(e.at-at)<.1 &&
      e.min<=along+.1 && e.max>=along-.1 && (!e.direction || e.direction===(a.wall?-a.dir:a.ceiling?-1:1)) && (!match || e.direction===match.direction && e.oneWayFloor===match.oneWayFloor));
  }
  function obstructed(w,s){
    return s.district && s.nodes.some((p,j)=>j && !clearSpan(w,s.nodes[j-1],p,j===1,j===s.nodes.length-1));
  }
  function reconcile(w){
    if(w===looseWorld)return;
    looseWorld=w;
    for(let i=threads.length-1;i>=0;i--){
      const s=threads[i];
      const anchor=s.anchor.host || edgeAt(w,s.anchor,s.edge),end=s.end && (s.end.host || edgeAt(w,s.end,s.end.edge));
      const lostRim=s.rim && (s.rim.side<0?end?.min:end?.max)!==s.rim.x;
      // A newly opened panel may cover the middle while both docks survive.
      const blocked=obstructed(w,s);
      if(blocked || !anchor || s.end && !end || lostRim || s.through && !end?.oneWayFloor){
        forget(i,w.preserveSilk);continue;
      }
      if(s.district)bindBridge(w,s);
      if(!s.anchor.host){s.edge=anchor;s.anchor.edge=anchor;}
      if(s.end && !s.end.host)s.end.edge=end;
      s.quiet=0;
    }
    for(let i=0;i<detached.length;){
      const s=detached[i];
      const resolve=p=>p.host ? threads.includes(p.host) && p.host : edgeAt(w,p,p.edge);
      const a=resolve(s.anchor),z=resolve(s.end);
      if(!a || !z || obstructed(w,s) || (s.rim && (s.rim.side<0?z.min:z.max)!==s.rim.x) ||
         (s.through && !z.oneWayFloor)){i++;continue;}
      if(!s.anchor.host)s.edge=s.anchor.edge=a;
      if(!s.end.host)s.end.edge=z;
      s.quiet=0;
      detached.splice(i,1);
      addBridge(w,s);
    }
  }
  function leaveThread(follow){
    if(!line || line.age<DT || !line.edge || !edgeAt(looseWorld??line.w,line,line.edge))return;
    const {w,b,length}=line,shape=path(w,b),u=w.bodyHeight/13;
    const count=clamp(Math.ceil(length/(9*u)),4,22),nodes=[];
    for(let i=0;i<=count;i++){
      const t=i/count,k=t<.5?0:1,q=t*2-k;
      const a=shape.nodes[k],z=shape.nodes[k+1];
      const p=bead(a.x+(z.x-a.x)*q,a.y+(z.y-a.y)*q,!i);
      p.ox-=line.releaseVx*t/72;p.oy-=line.releaseVy*t/72;
      nodes.push(p);
    }
    const a={x:line.x,y:line.y,wall:line.wall,ceiling:line.ceiling,dir:line.dir,edge:line.edge,
      face:line.wall?-line.dir:line.ceiling?2:0,
      dx:line.wall?line.dir*w.bodyWidth/2:line.ceiling?0:-line.dir*w.bodyWidth/2,
      dy:line.wall?0:line.ceiling?w.bodyHeight/2:-w.bodyHeight/2};
    const strand={nodes,rest:length/count,anchor:a,edge:line.edge,quiet:0,live:false};
    threads.push(strand);
    if(follow)looseTail={strand,last:center(w,b)};

  }
  // When an activity ends, silk already paid out still belongs to the scene.
  // A strand with one real anchor can sag, be plucked, and be cut normally.
  function keepLoose(w,a,points){
    w=looseWorld??w;
    if(!w || points.length<2 || (a.host?!threads.includes(a.host):!edgeAt(w,a,a.edge)))return;
    const u=w.bodyHeight/13,nodes=[bead(a.x,a.y,true)],lengths=[];
    for(const p of points.slice(1)){
      const from=nodes.at(-1),span=distance(from,p);
      if(span<.01*u)continue;
      const count=clamp(Math.ceil(span/(9*u)),1,72);
      for(let i=1;i<=count;i++){
        nodes.push(bead(from.x+(p.x-from.x)*i/count,from.y+(p.y-from.y)*i/count,false));
        lengths.push(span/count);
      }
    }
    if(lengths.reduce((sum,v)=>sum+v,0)<w.bodyHeight*.35)return;
    threads.push({anchor:a,edge:a.edge,nodes,lengths,quiet:0,live:false});
  }
  function keepMesh(w,lines,site){
    const ports=new Map();
    function pin(p){
      const attached=ports.get(p);
      if(!p.pinned)return attached?{...attached,dx:0,dy:0,face:null,x:p.x,y:p.y}:null;
      const wallFace=site.gap?(p.x<site.x+site.width/2?-1:1):-site.side;
      for(const face of [0,wallFace,2]){
        const wall=Math.abs(face)===1,a={x:p.x,y:p.y,face,wall,ceiling:face===2,dir:wall?-face:0,
          dx:wall?-face*w.bodyWidth/2:0,dy:wall?0:(face===2?1:-1)*w.bodyHeight/2};
        const edge=edgeAt(w,a);if(edge)return {...a,edge};
      }
      return null;
    }
    for(const s of lines){
      const a=pin(s.nodes[0]);if(!a)continue;
      const end=!s.live && pin(s.nodes.at(-1));
      if(!end){keepLoose(w,a,s.nodes);continue;}
      const nodes=s.nodes.map((p,i)=>({...p,pinned:i===0?!a.host:i===s.nodes.length-1?!end.host:false}));
      const strand={nodes,rest:s.rest,anchor:a,end,edge:a.edge,live:false,quiet:0};
      addBridge(w,strand);
      s.nodes.forEach((p,index)=>{if(!ports.has(p))ports.set(p,{host:strand,index});});
    }
  }
  function cut(from,to,radius){
    let hit=false;
    for(let i=threads.length-1;i>=0;i--)if(crossesStrand(from,to,threads[i],radius)){
      forget(i);hit=true;
    }
    if(crossing && crossing.silk!==false && crossesStrand(from,to,crossingPath(crossing.w,crossing.b),radius)){
      if(crossing.midair){crossing.silk=false;crossing.paidPath=null;}else crossing=null;
      spinDelay=144;hit=true;
    }
    if(line && crossesStrand(from,to,path(line.w,line.b),radius)){cancel(false);hit=true;}
    return hit;
  }
  function clear(){detached.length=0;cancel(false);while(threads.length)forget(threads.length-1);lastMouse=null;history.length=0;branchDelay=144;}
  function settle(w,b,fly,pointer,weaving=false){
    reconcile(w);
    if(w.preserveSilk){
      // Retract abandoned single-ended tails after a short fade at 72 Hz.
      for(let i=threads.length-1;i>=0;i--){
        const s=threads[i];
        if(s.end || s===looseTail?.strand || s===ride?.strand ||
           threads.some(t=>t.anchor.host===s || t.end?.host===s))continue;
        s.looseAge=(s.looseAge??0)+1;
        s.opacity=Math.min(1,(360-s.looseAge)/144);
        if(s.opacity<=0)forget(i);
      }
    }
    if(!threads.length){lastMouse=pointer;return;}
    const u=w.bodyHeight/13,body=center(w,b);
    const visitors=[weaving?null:body,fly];
    if(pointer && lastMouse && distance(pointer,lastMouse)>.25*u)visitors.push(pointer);
    lastMouse=pointer;
    const probe={cells:w.cells,bodyWidth:0,bodyHeight:0};
    for(const s of threads){
      const nodes=s.nodes;
      if(!s.end && s.anchor.host){
        const host=s.anchor.host.nodes[s.anchor.index],p=nodes[0];
        if(distance(p,host)>.01*u)s.quiet=0;
        p.ox=p.x=host.x;p.oy=p.y=host.y;
      }
      if(s.quiet>=72 && !visitors.some(v=>v && nodes.some((p,i)=>i && distance(p,v)<10*u)))continue;
      for(let i=s.anchor.host?0:1;i<nodes.length;i++){
        const p=nodes[i];
        if(p.pinned)continue;
        const vx=(p.x-p.ox)*.982,vy=(p.y-p.oy)*.982;
        p.ox=p.x;p.oy=p.y;p.x+=vx;p.y+=vy+w.gravity/(72*72);
        for(const v of visitors){
          if(!v || v===fly && fly.trapped?.strand===s || v===body && ride?.strand===s)continue;
          const dx=p.x-v.x,dy=p.y-v.y,d=Math.hypot(dx,dy),r=(v===fly?3:9)*u;
          if(d<r && d>.001){p.x+=dx/d*(r-d)*.55;p.y+=dy/d*(r-d)*.55;}
        }
      }
      let motion=0;
      for(let pass=0;pass<6;pass++){
        for(let i=1;i<nodes.length;i++)constrain(nodes[i-1],nodes[i],s.lengths?.[i-1]??s.rest);
      }
      if(s.district){
        const a=nodes[0],z=nodes.at(-1);
        for(let i=1;i<nodes.length-1;i++){
          const p=nodes[i],t=i/(nodes.length-1);
          p.x+=(a.x+(z.x-a.x)*t-p.x)*.009;
          p.y+=(a.y+(z.y-a.y)*t-p.y)*.009;
        }
      }
      for(let i=s.anchor.host?0:1;i<nodes.length;i++){
        const p=nodes[i];
        if(p.pinned)continue;
        const dx=p.x-p.ox,dy=p.y-p.oy;
        const hit=firstContact(probe,{x:p.ox,y:p.oy},dx,dy);
        if(hit)p[hit.axis]=hit.at-hit.direction*.002*u;
        if(s.district)constrainBridge(p);
        motion=Math.max(motion,Math.abs(p.x-p.ox),Math.abs(p.y-p.oy));
      }
      s.quiet=motion<.045*u?s.quiet+1:0;
    }
    network.settle(u,constrainBridge);
    for(const s of threads){
      refresh(s.anchor);if(s.end)refresh(s.end);
      if(!s.district)continue;
      // A later junction can move a bead already tied to another strand.
      // Close explicit knots after all load sharing, in parent-first order.
      closeKnot(s,s.anchor,s.nodes[0],u);
      closeKnot(s,s.end,s.nodes.at(-1),u);
    }
  }
  function crossesBarrier(w,anchor,end){
    if(probeWorld!==w){probeWorld=w;threadProbe={bodyWidth:0,bodyHeight:0,cells:w.cells};}
    const dx=end.x-anchor.x,dy=end.y-anchor.y;
    const inside=.002;
    const hit=firstContact(threadProbe,{x:anchor.x+inside*dx,y:anchor.y+inside*dy},dx*(1-2*inside),dy*(1-2*inside));
    return !!hit;
  }
  // Anchor at the actual cuticle contact. Keep the body's docking offset so
  // crawling to a pin on a vertical wall never puts her centre inside it.
  function grip(w,b){
    const c=center(w,b),face=b.grounded?0:b.spiderFace;
    if(!b.grounded && !face)return null;
    const wall=Math.abs(face)===1,ceiling=face===2;
    const a={x:wall?b.x+(face>0?w.bodyWidth:0):c.x,y:wall?c.y:b.y+(ceiling?0:w.bodyHeight),
      wall,ceiling,dir:wall?-face:0,face};
    let edge=edgeAt(w,a);
    if(!edge && b.grounded){
      // A landing can be supported by just the front feet across a lip.
      const support=w.supports.find(e=>Math.abs(e.at-a.y)<.1 && b.x<e.max && b.x+w.bodyWidth>e.min);
      if(support){a.x=clamp(c.x,support.min,support.max);edge=edgeAt(w,a,support);}
    }
    return edge?{...a,edge,dx:c.x-a.x,dy:c.y-a.y}:null;
  }
  function ledgeRim(w,a,edge){
    if(!a.host && a.face!==0 || edge.at>=a.y || edge.oneWayFloor)return null;
    const side=a.x<edge.min?-1:a.x>edge.max?1:0;
    if(!side)return null;
    const rim={x:side<0?edge.min:edge.max,y:edge.at,side};
    return !crossesBarrier(w,a,rim)?rim:null;
  }
  function openSpan(w,a,z,rim=null){
    const through=a.face===0 && z.face===0 && z.y<a.y && z.edge.oneWayFloor;
    const length=distance(a,z),u=w.bodyHeight/13;
    if((a.host?a.host===z.host:a.edge===z.edge) || length<(rim || through?13:42)*u || crossesBarrier(w,rim??a,z))return false;
    // A ray starting on a solid and heading inward can miss its entry face.
    const dx=z.x-a.x,dy=z.y-a.y;
    for(const [p,sign] of [[a,1],[z,-1]]){
      if(p.host || p===z && (rim || through))continue;
      if(p.wall && dx*sign*p.dir<-.01 || !p.wall && dy*sign*(p.ceiling?1:-1)<-.01)return false;
    }
    return !threads.some(s=>s.end && ((distance(a,s.anchor)<19*u && distance(z,s.end)<19*u) ||
      (distance(z,s.anchor)<19*u && distance(a,s.end)<19*u)));
  }
  function catchPin(w,b,start,hosts,age){
    if(age<7)return null;
    const c=center(w,b),radius=w.bodyHeight*.64;
    if(distance(start,c)<3*w.bodyHeight)return null;
    let closest=null,best=radius;
    for(const s of hosts){
      if(!s?.end || s===start.host)continue;
      for(let i=1;i<s.nodes.length-1;i++){
        const p=s.nodes[i],gap=distance(c,p);
        if(gap>=best || crossesBarrier(w,c,p))continue;
        best=gap;closest=pinOn(w,b,s,i);
      }
    }
    return closest;
  }
  // Include ascent, acceleration to terminal velocity, and a descent across
  // the full map. This also covers vertical monitor stacks.
  function flightTicks(w){return Math.ceil((2*w.jump/w.gravity+w.height/(w.jump*1.5)+.5)/DT);}
  function preview(w,b,start,cmd,dir,hosts){
    const ghost={...b};
    if(start.host)ghost.coyote=.08;
    for(let i=0,limit=flightTicks(w);i<limit;i++){
      step(w,ghost,i?dir:cmd);
      if(ghost.grounded || ghost.spiderFace)return grip(w,ghost);
      if(hosts?.length){
        const z=catchPin(w,ghost,start,hosts,i+1);
        if(z)return z;
      }
    }
    return null;
  }
  function watchJump(w,b,cmd){
    if(!(cmd&JUMP) || looseTail || spinDelay && !hunt.staging || line || crossing || ride)return;
    spinDelay=18;
    const start=grip(w,b);
    if(!start)return;
    const z=preview(w,b,start,cmd,cmd&(LEFT|RIGHT));
    if(!z)return;
    const rim=z.face===0?ledgeRim(w,start,z.edge):null;
    if(openSpan(w,start,z,rim) && design(w,start,z)>0)
      crossing={start,w,b,steps:0,driven:false};
  }
  function planCrossing(w,b){
    const start=grip(w,b);
    if(!start)return false;
    let attempts;
    if(start.wall){
      const dir=start.dir>0?RIGHT:LEFT;
      attempts=[[dir,.95,.60],[dir,.95,.94]];
    }else{
      // Preview only when there is a higher surface within a pounce. A shelf
      // directly overhead can be reached vertically if it is one-way.
      const u=w.bodyHeight/13;
      let nearest=null,cost=Infinity;
      for(const e of w.supports){
        const rise=start.y-e.at,gap=Math.max(e.min-start.x,start.x-e.max,0);
        if(rise<12*u || rise>218*u || gap>250*u || !gap && !e.oneWayFloor)continue;
        if(gap+rise*.35<cost){nearest=e;cost=gap+rise*.35;}
      }
      if(!nearest)return false;
      const dir=start.x<nearest.min?RIGHT:start.x>nearest.max?LEFT:0;
      attempts=[[dir,.55,.65],[dir,.85,.88],[dir,.55,1]];
      if(!dir && threads.some(s=>s.end))attempts.push([LEFT,.62,.72],[RIGHT,.62,.72]);
    }
    const weaving=threads.some(s=>s.end);
    if(weaving && start.wall){
      const dir=start.dir>0?RIGHT:LEFT;
      attempts.push([dir,.85,.27],[dir,.52,.49]);
    }
    let choice=null,priority=-1;
    for(const [dir,reach,lift] of attempts){
      const launch=dir|JUMP|encodePounce(reach,lift),ghost={...b};
      for(let i=0,limit=flightTicks(w);i<limit;i++){
        step(w,ghost,i?dir:launch);
        if(!ghost.grounded && !ghost.spiderFace)continue;
        const end=grip(w,ghost);
        if(end && (start.wall?end.y!==w.height || end.wall:end.face===0 && end.y<start.y) &&
            openSpan(w,start,end,end.face===0?ledgeRim(w,start,end.edge):null)){
          const rim=end.face===0?ledgeRim(w,start,end.edge):null,span=rim?[start,rim,end]:[start,end];
          const preference=design(w,start,end);
          if(preference<=0)break;
          const rank=preference+(weaving?network.joinPriority(w,span,threads):0);
          if(rank>priority){priority=rank;choice={start,w,b,steps:0,driven:true,dir,launch};}
          if(!weaving){crossing=choice;return true;}
        }
        break;
      }
    }
    crossing=choice;return !!choice;
  }
  function planFromSilk(w,b,r){
    const start=pinOn(w,b,r.strand,r.index),u=w.bodyHeight/13;
    // A reachable point on this strand already has a cheap route.
    if(tripGoal && r.strand.nodes.some(p=>distance(p,tripGoal)<16*u))return false;
    const side=tripGoal?Math.sign(tripGoal.x-start.x)||1:b.facing||1;
    const hosts=threads.filter(s=>s.end && s!==start.host &&
      s.nodes.some(p=>distance(start,p)<235*u));
    let best=null,score=0;
    for(const [heading,reach,lift] of [[side,.68,.52],[-side,.68,.52],[side,.93,.80],[-side,.93,.80],[0,0,.72]]){
      const dir=heading>0?RIGHT:heading<0?LEFT:0,launch=dir|JUMP|encodePounce(reach,lift);
      const z=preview(w,b,start,launch,dir,hosts);
      if(!z || distance(start,z)<32*u)continue;
      const rim=z.face===0?ledgeRim(w,start,z.edge):null;
      const clear=openSpan(w,start,z,rim);
      const value=clear?design(w,start,z):-Infinity;
      const gain=tripGoal?(distance(start,tripGoal)-distance(z,tripGoal))/u:0;
      if(tripGoal && gain<26)continue;
      const shortcut=z.host && (gain>26 || !tripGoal && z.host!==r.lastHost);
      if(value<=0 && !shortcut)continue;
      const merit=(value>0?Math.min(12,value):0)+(z.host?3:0)+Math.max(0,gain)/16;
      if(merit>score){score=merit;best={start,w,b,steps:0,dir,launch,driven:true,midair:true,
        receiver:z.host,silk:value>0,rim:null};}
    }
    if(!best)return false;
    b.coyote=.08;ride=null;crossing=best;leaps++;branchDelay=2*144;
    return true;
  }
  function boardFromAir(w,b,pin,previous){
    const s=pin.host,i=pin.index,n=s.nodes.length-1;
    let dir=i<n/2?1:-1;
    if(tripGoal){
      let closest=i,best=Infinity;
      for(let j=0;j<=n;j++){
        const gap=distance(ridePoint(w,s,j),tripGoal);
        if(gap<best){best=gap;closest=j;}
      }
      if(closest!==i)dir=Math.sign(closest-i);
    }
    ride={strand:s,index:i,dir,steps:[],lastHost:previous};
    Object.assign(b,{grounded:false,spiderFace:0,wall:0,lock:0,spiderFlight:0,spiderAnchorX:undefined});
  }
  function crossingPath(w,b){
    return {live:true,tether:true,nodes:crossing.rim?[crossing.start,crossing.rim,center(w,b)]:[crossing.start,center(w,b)]};
  }
  function dropCrossing(){
    const c=crossing;
    if(c?.paidPath)keepLoose(c.w,c.start,c.paidPath);
    crossing=null;
  }
  function advanceCrossing(w,b){
    const c=crossing;
    c.w=w;c.b=b;refresh(c.start);
    if(c.driven)step(w,b,c.steps?c.dir:c.launch);
    c.steps++;
    const tip=center(w,b);
    c.rim=null;
    const blocked=crossesBarrier(w,c.start,tip);
    if((c.start.face===0 || c.start.host) && blocked){
      // The paid-out thread comes to rest on the corner as she clears it.
      for(const edge of w.supports){
        if(edge.at<tip.y || tip.x<edge.min || tip.x>edge.max)continue;
        const rim=ledgeRim(w,c.start,edge);
        if(rim && !crossesBarrier(w,rim,tip)){c.rim=rim;break;}
      }
    }
    if(!c.start.host && !edgeAt(w,c.start,c.start.edge) || c.steps>flightTicks(w) || blocked && !c.rim && !c.midair){
      dropCrossing();return;
    }
    if(blocked && !c.rim){
      if(c.paidPath){keepLoose(w,c.start,c.paidPath);c.paidPath=null;}
      c.silk=false;
    }else if(c.silk!==false)c.paidPath=c.rim?[c.start,c.rim,tip]:[c.start,tip];
    const caught=c.midair && c.receiver && !b.grounded && !b.spiderFace?
      catchPin(w,b,c.start,[c.receiver],c.steps):null;
    if(!caught && !b.grounded && !b.spiderFace)return;
    const a=c.start,z=caught??grip(w,b);
    const rim=z?.face===0?ledgeRim(w,a,z.edge):null;
    if(c.silk!==false && z && openSpan(w,a,z,rim)){
      fasten(w,a,z,rim);
      mountDelay=110;spinDelay=3*144;
      // Linger around a new anchorage long enough to launch a second strand.
      // An explicit destination can still board the existing line immediately after landing recovery.
      if(!network.size || bouts%3===1){
        spinDelay=144;cooldown=Math.min(cooldown,144);extendTicks=2*144;
      }
    }else{spinDelay=30;dropCrossing();}
    crossing=null;
    if(z)remember(z);
    if(caught){catches++;boardFromAir(w,b,caught,a.host);}

  }
  function fasten(w,a,z,rim){
      const nodes=[bead(a.x,a.y,!a.host)],lengths=[];
      let last=a,rimIndex=0;
      for(const pin of rim?[rim,z]:[z]){
        const length=distance(last,pin);
        const count=clamp(Math.ceil(length/(9*w.bodyHeight/13)),1,72);
        for(let i=1;i<=count;i++){
          nodes.push(bead(last.x+(pin.x-last.x)*i/count,last.y+(pin.y-last.y)*i/count,i===count && !pin.host));
          lengths.push(length*1.012/count);
        }
        if(pin===rim)rimIndex=nodes.length-1;
        last=pin;
      }
      const strand={nodes,lengths,anchor:a,edge:a.edge,end:z,rim,rimIndex,
        through:a.face===0 && z.face===0 && z.y<a.y && z.edge.oneWayFloor,quiet:0,live:false};
      addBridge(w,strand);
  }
  function addBridge(w,strand){
    if(strand.district)bindBridge(w,strand);
    network.join(w,strand,threads);threads.push(strand);
  }
  function finishTail(w,b){
    const tail=looseTail;if(!tail)return;
    const s=tail.strand,a=s.anchor,c=center(w,b),u=w.bodyHeight/13;
    const z=grip(w,b);
    if(distance(tail.last,c)>w.bodyWidth*2 || !edgeAt(w,a,s.edge)){
      looseTail=null;return;
    }
    tail.last=c;
    if(z){
      // Store a descent over a ledge in the same low-to-high order as an
      // ascent. The same lip and docking offsets then work in either direction.
      const reverse=a.face===0 && a.y<z.y;
      const low=reverse?z:a,high=reverse?a:z;
      const rim=high.face===0?ledgeRim(w,low,high.edge):null;
      if(openSpan(w,low,high,rim)){
        forget(threads.indexOf(s));fasten(w,low,high,rim);mountDelay=110;
      }
      looseTail=null;return;
    }
    if(crossesBarrier(w,a,c)){looseTail=null;return;}
    const nodes=s.nodes,tip=nodes.at(-1),length=distance(a,c);
    const paid=s.rest*(nodes.length-1);
    if(length>(nodes.length-1)*11*u && nodes.length<73)
      nodes.splice(-1,0,bead((nodes.at(-2).x+tip.x)/2,(nodes.at(-2).y+tip.y)/2,false));
    tip.ox=tip.x;tip.oy=tip.y;tip.x=c.x;tip.y=c.y;
    s.rest=Math.max(paid,length*1.008)/(nodes.length-1);s.quiet=0;
  }
  function releaseRide(){
    ride=null;mountDelay=144;
  }
  function mount(w,b,target){
    if(!b.grounded && !b.spiderFace)return;
    mountDelay=18;
    const c=center(w,b),u=w.bodyHeight/13;
    let best=0;
    for(const s of threads){
      if(!s.end)continue;
      for(const dir of [1,-1]){
        const a=dir===1?s.anchor:s.end,z=dir===1?s.end:s.anchor;
        if(a.host || a.face!==(b.grounded?0:b.spiderFace))continue;
        const gap=Math.hypot(c.x-a.x-a.dx,c.y-a.y-a.dy);
        const normal=a.wall?c.x-a.dx-a.x:c.y-a.dy-a.y;
        const along=a.wall?c.y:c.x;
        const reach=a.face===0?w.bodyWidth/2:0;
        if(Math.abs(normal)>.5*u || along<a.edge.min-reach || along>a.edge.max+reach || gap>(target?58:19)*u)continue;
        const obs=target && observeSilk(w,b,s,dir,target);
        let score=target?scoreSilk(obs):distance(a,z)*.25-gap;
        const itinerary=network.route(s,dir,target,u,(strand,i)=>ridePoint(w,strand,i));
        let steps=[];
        if(itinerary){
          const preference=target?scoreJunction(junctionObservation(obs,itinerary,u)):1;
          if(preference>0){
            score=Math.max(0,score)+preference;steps=itinerary.steps;
          }
        }
        if(score<=best)continue;
        best=score;ride={strand:s,dir,index:dir===1?0:s.nodes.length-1,steps};
      }
    }
  }
  function ridePoint(w,s,index){
    const n=s.nodes.length-1,p=s.nodes[index],t=index/n;
    let x=p.x+s.anchor.dx*(1-t)+s.end.dx*t;
    if(s.rim){
      // Bring the whole body around the solid corner before stepping onto the top.
      const lipOffset=s.rim.side*w.bodyWidth*.5;
      const onSlope=index<=s.rimIndex;
      const blend=onSlope?index/s.rimIndex:(n-index)/(n-s.rimIndex);
      x=p.x+lipOffset*blend+(onSlope?s.anchor.dx:s.end.dx)*(1-blend);
      if(onSlope){
        // Clear the whole face, including its underside on a long vertical rappel.
        const side=s.rim.side,clearance=(s.rim.x+lipOffset-x)*side;
        const leavingDock=clamp(distance(s.anchor,p)/w.bodyWidth,0,1);
        x+=side*Math.max(0,clearance)*leavingDock;
      }
    }
    let y=p.y+s.anchor.dy*(1-t)+s.end.dy*t;
    // Her legs straddle a shelf lip before the centre reaches it. Bring the
    // body up gradually over the last bead instead of driving it into the rim.
    for(const pin of [s.anchor,s.end]){
      if(pin.face!==0 || pin===s.end && (s.through || s.rim && index<s.rimIndex))continue;
      const gap=Math.max(pin.edge.min-x,x-pin.edge.max,0)-w.bodyWidth/2;
      const clearance=Math.max(0,gap-w.bodyHeight)*.6;
      y=Math.min(y,pin.y-w.bodyHeight/2+clearance);
    }
    return {x,y};
  }
  function climb(w,b){
    const r=ride,s=r.strand,n=s.nodes.length-1,p=s.nodes[r.index];
    const {x,y}=ridePoint(w,s,r.index);
    const dx=x-(b.x+w.bodyWidth/2),dy=y-(b.y+w.bodyHeight/2);
    const gap=Math.hypot(dx,dy),speed=80*w.bodyHeight/13,frac=Math.min(1,speed*DT/Math.max(.0001,gap));
    const ignore=s.through?s.end.edge:null;
    let moveX=dx*frac,moveY=dy*frac;
    const hit=firstContact(w,b,moveX,moveY,null,ignore);
    if(hit && hit.time<.999){
      if(!s.rim){releaseRide();return;}
      // A sagging bead can graze a solid. Slide along the face first.
      // Round a buried bead only if the next one has a clear swept-body path.
      if(hit.axis==='x')moveX*=hit.time;else moveY*=hit.time;
      const slide=firstContact(w,b,moveX,moveY,null,ignore);
      if(slide){moveX*=slide.time;moveY*=slide.time;}
      if(Math.hypot(moveX,moveY)<.015*w.bodyHeight/13){
        const next=r.index+r.dir;
        if(next>=0 && next<=n && r.steps[0]?.from.index!==r.index){
          const ahead=ridePoint(w,s,next),ax=ahead.x-b.x-w.bodyWidth/2,ay=ahead.y-b.y-w.bodyHeight/2;
          if(Math.hypot(ax,ay)<w.bodyWidth && !firstContact(w,b,ax,ay,null,ignore)){r.index=next;return;}
        }
        releaseRide();return;
      }
    }
    b.x+=moveX;b.y+=moveY;b.vx=moveX/DT;b.vy=moveY/DT;
    b.grounded=false;b.wall=b.spiderFace=0;b.spiderLand=0;b.spiderFlight=0;b.spiderAnchorX=undefined;
    b.spiderStride=((b.spiderStride||0)+gap*frac/(w.bodyHeight*3.75))%1;
    if(gap>w.bodyHeight*.015){
      const steep=Math.abs(dy)>Math.abs(dx)*(b.spiderSilkSide?1.05:1.6);
      if(!steep && Math.abs(dx)>.03)b.facing=Math.sign(dx);
      b.spiderSilkSide=steep?(b.spiderSilkSide || b.facing || 1):0;
      if(steep)b.spiderAlong=Math.sign(dy);
    }
    if(!p.pinned){p.y+=.032*w.bodyHeight/13;constrainBridge(p);}
    if(frac<1 || (hit && hit.time<.999))return;
    if(hunt.target && r.index%3===0){
      const strike=hunt.launchFromSilk(w,b);
      if(strike){
        const start=pinOn(w,b,s,r.index);
        crossing={start,w,b,steps:0,dir:strike[1],launch:strike[0],driven:true,midair:true,silk:false};
        ride=null;b.coyote=.08;leaps++;return;
      }
    }
    const hop=r.steps[0];
    if(hop && r.index===hop.from.index){
      r.steps.shift();transfers++;s.visits=(s.visits??0)+1;
      r.strand=hop.to.strand;r.index=hop.to.index;r.dir=hop.dir;
      return;
    }
    if(!r.steps.length && !branchDelay && (roaming || tripGoal) && r.index>=n*.32 && r.index<=n*.68){
      branchDelay=90;
      if(planFromSilk(w,b,r))return;
    }
    r.index+=r.dir;
    if(r.index>=0 && r.index<=n)return;
    s.visits=(s.visits??0)+1;
    const z=r.dir===1?s.end:s.anchor;
    if(z.host){boardFromAir(w,b,z,s);return;}
    remember(z);
    b.spiderFace=z.face;b.wall=z.wall?z.face:0;b.grounded=!z.face;b.vx=b.vy=b.lock=0;
    releaseRide();mountDelay=3*144;
  }
  function cancel(keep=true,follow=false){hunt.stop();if(keep){leaveThread(follow);dropCrossing();}line=null;approach=null;crossing=null;if(ride)releaseRide();cooldown=5*144;}
  function supported(w,a){
    const edges=a.ceiling||a.wall?w.clingEdges:w.supports;
    return !!edgeAt(w,a);
  }
  function launch(w,b,a){
    const u=w.bodyHeight/13,c=center(w,b);
    const swinging=a.swing;
    line={...a,w,b,edge:edgeAt(w,a),releaseVx:0,releaseVy:0,age:0,length:Math.max(8*u,Math.hypot(c.x-a.x,c.y-a.y)),
      limit:swinging?72*u:Math.hypot(w.width,w.height)+w.bodyWidth};
    b.vx=a.dir*(swinging?180:a.wall?34:a.ceiling?0:74)*u;
    b.vy=a.ceiling?16*u:a.wall?8*u:-12*u;
    Object.assign(b,{grounded:false,wall:0,spiderFace:0,spiderAnchorX:undefined,lock:0});
    approach=null;bouts++;
  }
  function candidate(w,b){
    const u=w.bodyHeight/13,c=center(w,b),feet=b.y+w.bodyHeight;
    if(w.height-feet<46*u)return null;
    if(b.spiderFace===2){
      const e=w.clingEdges.find(e=>e.axis==='y' && Math.abs(e.at-b.y)<u && e.min<=c.x && e.max>=c.x);
      if(!e)return null;
      const dir=e.max-c.x>=c.x-e.min?1:-1;
      const x=clamp(c.x+dir*56*u,e.min,e.max);
      const swing=bouts%2===0 && Math.abs(x-c.x)>24*u;
      return {x:swing?x:c.x,y:e.at,dir,swing,ceiling:true};
    }
    if(Math.abs(b.spiderFace)===1){
      const face=b.spiderFace;
      return {x:face>0?b.x+w.bodyWidth:b.x,y:c.y,dir:-face,wall:true,swing:bouts%2===1};
    }
    if(!b.grounded)return null;
    const e=w.supports.find(e=>Math.abs(e.at-feet)<u && e.min<=c.x && e.max>=c.x);
    if(!e)return null;
    const dir=e.max-c.x<c.x-e.min?1:-1,x=dir>0?e.max:e.min;
    if(x<2*w.bodyWidth || x>w.width-2*w.bodyWidth || Math.abs(x-c.x)>185*u)return null;
    // Test the whole body on the far side of the lip before committing.
    const outside={x:dir>0?x+.05:x-w.bodyWidth-.05,y:b.y};
    if(firstContact(w,outside,0,38*u) || w.solids.some(([l,t,r,d])=>
      outside.x+w.bodyWidth>l && outside.x<r && feet>t && b.y<d))return null;
    return {x,y:e.at,dir,swing:bouts%2===1};
  }
  function goal(w,b,allowed,destination=null,prey=null){
    reconcile(w);hunt.update(w,b,prey);
    if(prey)destination=hunt.target;
    roaming=allowed;tripGoal=destination;
    if(destination && (!history.length || distance(history.at(-1),destination)>35*w.bodyHeight/13))remember(destination);
    if(branchDelay>0)branchDelay--;
    if(spinDelay>0)spinDelay--;
    if(mountDelay>0)mountDelay--;
    if(extendTicks>0)extendTicks--;
    if(ride && !allowed && !destination)releaseRide();
    if(looseTail)return null;
    if(!ride && !crossing && !line && !mountDelay && (destination || allowed && !extendTicks))mount(w,b,destination);
    if(ride){hunt.suspend();return {fasten:true,x:b.x,y:b.y};}
    if(crossing){
      if(crossing.driven && !allowed && !(crossing.midair && destination))dropCrossing();
      else return null;
    }
    if(!allowed || prey){if(line||approach)cancel();return null;}
    if(line){if(!edgeAt(w,line,line.edge)){cancel(false);return null;}return {fasten:true,x:b.x,y:b.y};}
    if(!approach){
      if(--cooldown>0)return null;
      if(!spinDelay && (Math.abs(b.spiderFace)===1 || b.grounded) && planCrossing(w,b)){
        approach=null;bouts++;cooldown=5*144;return null;
      }
      const a=candidate(w,b);
      if(!a){cooldown=72;return null;}
      if(a.ceiling||a.wall){launch(w,b,a);return {fasten:true,x:b.x,y:b.y};}
      approach={...a,wait:4*144};
    }
    const a=approach,c=center(w,b);
    if(!supported(w,a)||--a.wait<=0||Math.abs(b.y+w.bodyHeight-a.y)>w.bodyHeight*.55){cancel();return null;}
    if((c.x-a.x)*a.dir>=w.bodyWidth/2-.9 && !firstContact(w,b,a.dir*2,0)){
      launch(w,b,a);return {fasten:true,x:c.x,y:c.y};
    }
    return {x:a.x+a.dir*w.bodyWidth,y:a.y,fasten:true,threadX:a.dir,walkOnly:true};
  }
  function advance(w,b){
    if(ride){climb(w,b);return;}
    if(crossing){advanceCrossing(w,b);return;}
    if(!line){finishTail(w,b);return;}
    line.w=w;line.b=b;
    const a=line,u=w.bodyHeight/13,c=center(w,b);
    a.age+=DT;
    a.length=Math.min(a.limit,a.length+(a.swing?18:66)*u*DT);
    b.vy+=w.gravity*DT;
    let dx=b.vx*DT,dy=b.vy*DT;
    const rx=c.x+dx-a.x,ry=c.y+dy-a.y,d=Math.hypot(rx,ry);
    if(d>a.length){
      const nx=rx/d,ny=ry/d;
      dx-=nx*(d-a.length);dy-=ny*(d-a.length);
    }
    let hit=firstContact(w,b,dx,dy);
    // The return force pulls a rappelling spider back against the vertical
    // face. Slide down that face while keeping both feet outside the solid.
    if(hit?.axis==='x' && !a.swing && hit.direction===-a.dir &&
       Math.abs(hit.at-a.x)<u && dy>0){
      dx*=hit.time;hit=firstContact(w,b,0,dy);
    }
    const t=hit?hit.time:1;
    b.x+=dx*t;b.y+=dy*t;b.vx=dx/DT;b.vy=dy/DT;
    a.releaseVx=b.vx;a.releaseVy=b.vy;
    if(Math.abs(b.vx)>8*u)b.facing=Math.sign(b.vx);
    if(hit){
      if(hit.axis==='x'){b.wall=b.spiderFace=hit.direction;b.vx=0;}
      else{b.grounded=hit.direction>0;b.spiderFace=b.grounded?0:2;b.vy=0;}
      cancel(true,true);finishTail(w,b);return;
    }
    if(crossesBarrier(w,a,center(w,b))){cancel();return;}
    // Let go on the far side of the pivot while the line is still carrying
    // her forward. A rappel pays out until touchdown or the end of the spool.
    const passed=(b.x+w.bodyWidth/2-a.x)*a.dir>13*u;
    if(a.swing && ((passed && a.age>.36 && b.vy<30*u) || a.age>1.22) ||
       !a.swing && a.length>=a.limit && a.age>1.4){
      b.lock=.23;b.spiderFlight=.65;cancel(true,true);
    }
  }
  function path(w,b){
    if(crossing)return crossing.silk===false?null:crossingPath(w,b);
    if(!line)return null;
    const c=center(w,b),a=line;
    const slack=Math.max(0,a.length-Math.hypot(c.x-a.x,c.y-a.y));
    return {live:true,tether:true,nodes:[{x:a.x,y:a.y},{x:(a.x+c.x)/2,y:(a.y+c.y)/2+Math.min(7,slack*.3)},c]};
  }
  return {goal,advance,path,cancel,clear,cut,settle,reconcile,threads,watchJump,addBridge,keepMesh,keepLoose,huntCommand:hunt.choose,
    ridePoint,get contactNodes(){return ride?.strand.nodes;},get inTransit(){return !!(line || ride || crossing || looseTail);},get active(){return !!(line || ride || crossing?.driven);},get climbing(){return !!ride;},
    marks:network.marks,get transfers(){return transfers;},get junctions(){return network.size;},get suspended(){return !!line;},get paying(){return !!crossing && crossing.silk!==false;},get leaps(){return leaps;},get catches(){return catches;},
    get state(){return ride?'Climbing silk':crossing?(crossing.silk===false?'Pouncing between perches':'Laying a crossing'):line?(line.swing?'Swinging':'Lowering on silk'):approach?'Approaching the ledge':hunt.state;}};
}
