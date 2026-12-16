import {ROUND_EDGE} from './spider.js';
import {clearSpan,openings} from './open-space.js';
import {firstContact,LEFT,RIGHT,CLIMB} from './runner.js';
import {seekGapPin,atPin} from './gap-web.js';
import {dockPlan} from './silk-docking.js';
import {choosePocket,designOrb,pocketFree,railWalk,settleOrb} from './orb-web.js';
import {chooseScaffold,reachablePane} from './scaffold.js';
import {scaffoldWeights} from './scaffold-weights.js';
import {compactOrbWeights} from './compactOrb-weights.js';
import {accessField,quietObservation,routeGraph,forageScore} from './quiet-policy.js';

const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const center=(w,b)=>({x:b.x+w.bodyWidth/2,y:b.y+w.bodyHeight/2});
function intersects(a,b,r){
  let lo=0,hi=1;
  for(const [p,d,l,h] of [[a.x,b.x-a.x,r.x1,r.x2],[a.y,b.y-a.y,r.y1,r.y2]]){
    if(Math.abs(d)<.0001){if(p<l || p>h)return false;continue;}
    lo=Math.max(lo,Math.min((l-p)/d,(h-p)/d));
    hi=Math.min(hi,Math.max((l-p)/d,(h-p)/d));
  }
  return lo<=hi;
}
const occupies=(s,r)=>s.nodes.some((p,i)=>i && intersects(s.nodes[i-1],p,r));
function nearSpan(s,a,b,pad){
  const length=dist(a,b);
  const axis=p=>({x:((p.x-a.x)*(b.x-a.x)+(p.y-a.y)*(b.y-a.y))/length,
    y:((p.y-a.y)*(b.x-a.x)-(p.x-a.x)*(b.y-a.y))/length});
  const band={x1:-pad,x2:length+pad,y1:-pad,y2:pad};
  let previous=axis(s.nodes[0]);
  for(let i=1;i<s.nodes.length;i++){
    const current=axis(s.nodes[i]);
    if(intersects(previous,current,band))return true;
    previous=current;
  }
  return false;
}
function docks(w,region){
  const u=w.bodyHeight/13,out=[];
  for(const e of [...w.supports,...w.clingEdges]){
    const vertical=e.axis==='x',faces=vertical?(e.direction?[e.direction]:[-1,1]):[w.supports.includes(e)?0:2];
    const normal=vertical?'x':'y',along=vertical?'y':'x';
    if(e.at<region[normal+'1'] || e.at>region[normal+'2'])continue;
    const half=(vertical?w.bodyHeight:w.bodyWidth)/2;
    const lo=Math.max(e.min+half,region[along+'1']),hi=Math.min(e.max-half,region[along+'2']);
    if(hi<lo)continue;
    const count=clamp(Math.ceil((hi-lo)/(54*u)),1,5);
    for(const face of faces)for(let i=0;i<=count;i++){
      const p={[along]:lo+(hi-lo)*(i+.12)/(count+.24),[normal]:e.at,face,wall:vertical,ceiling:face===2,
        dir:vertical?-face:0,dx:vertical?-face*w.bodyWidth/2:0,dy:vertical?0:face===2?w.bodyHeight/2:-w.bodyHeight/2,
        edge:e,surface:e};
      const x=p.x+p.dx,y=p.y+p.dy;
      if(w.solids.some(([l,t,r,d])=>x+w.bodyWidth/2>l+.01 && x-w.bodyWidth/2<r-.01 &&
        y+w.bodyHeight/2>t+.01 && y-w.bodyHeight/2<d-.01))continue;
      out.push(p);
    }
  }
  return out;
}
function exposed(w,a,b){
  const dx=b.x-a.x,dy=b.y-a.y;
  for(const [p,s] of [[a,1],[b,-1]]){
    if(p.host)continue;
    if(p.wall?dx*s*p.dir<-.01:dy*s*(p.ceiling?1:-1)<-.01)return false;
  }
  return clearSpan(w,a,b);
}
const travelIds=new WeakMap();
let nextTravelId=0;
function key(a){
  if(!a.host)return [Math.round(a.x),Math.round(a.y),a.face].join('/');
  if(!a.host.quietId && !travelIds.has(a.host))travelIds.set(a.host,--nextTravelId);
  return 's'+(a.host.quietId??travelIds.get(a.host))+'/'+a.index;
}
function alive(w,p,threads){
  if(p.host)return threads.includes(p.host);
  const e=(p.wall || p.ceiling?w.clingEdges:w.supports).find(e=>e.axis===p.edge.axis && e.direction===p.edge.direction &&
    e.oneWayFloor===p.edge.oneWayFloor && Math.abs(e.at-p.edge.at)<.1 && (p.wall?p.y:p.x)>=e.min && (p.wall?p.y:p.x)<=e.max);
  if(!e)return false;
  p.surface=p.edge=e;return true;
}
function attach(w,travel,a,b,site,id){
  const n=clamp(Math.ceil(dist(a,b)/(9*w.bodyHeight/13)),4,72),nodes=[];
  for(let i=0;i<=n;i++){
    const t=i/n,x=a.x+(b.x-a.x)*t,y=a.y+(b.y-a.y)*t;
    nodes.push({x,y,ox:x,oy:y,pinned:i===0?!a.host:i===n?!b.host:false});
  }
  const strand={anchor:a,end:b,edge:a.edge,nodes,rest:dist(a,b)*1.008/n,quiet:0,live:false,district:site,quietId:id};
  travel.addBridge(w,strand);
  return strand;
}
// Follow the material back to a real dock. Parents are older completed lines,
// so the ancestry is acyclic even when the visual mesh contains several loops.
function boardingPath(pin,b,w,travel){
  let best=null,bestCost=Infinity;
  function visit(p,tail,cost){
    if(cost>=bestCost)return;
    if(!p.host){
      const total=cost+dist(center(w,b),{x:p.x+p.dx,y:p.y+p.dy});
      if(total<bestCost){bestCost=total;best={dock:p,walk:tail};}return;
    }
    const s=p.host;
    for(const end of [0,s.nodes.length-1]){
      const points=[];
      for(let i=end;i!==p.index;i+=Math.sign(p.index-end))points.push({s,i});
      points.push({s,i:p.index});
      visit(end?s.end:s.anchor,points.concat(tail),cost+dist(s.nodes[end],s.nodes[p.index]));
    }
  }
  visit(pin,[],0);
  // Already at a bead on the chosen path, including after tying the previous strand.
  if(best){
    const c=center(w,b);let index=-1,radius=2*w.bodyHeight/13;
    best.walk.forEach(({s,i},k)=>{const d=dist(c,travel.ridePoint(w,s,i));if(d<=radius){index=k;radius=d;}});
    if(index>=0){best.docked=true;best.walk=best.walk.slice(index);}
  }
  return best;
}
// Beneath a floating panel, a jump toward an anchor above it just
// reacquires the underside. Follow the nearest clear lip onto the wall.
export function roundOverhang(w,b,p,m){
  if(m.lip && Math.abs(b.spiderFace)===1 && b.spiderFace===-m.lip.dir){
    const x=b.x+(b.spiderFace===1?w.bodyWidth:0);
    if(Math.abs(x-m.lip.x)<.1 && b.y>=m.lip.top-w.bodyHeight)
      return CLIMB|ROUND_EDGE|(b.spiderFace===1?RIGHT:LEFT);
  }
  if(b.spiderFace!==2 || p.y>=b.y)return 0;
  const panel=w.solids.find(([l,t,r,d])=>Math.abs(b.y-d)<.1 && b.x<r && b.x+w.bodyWidth>l && p.y<=t);
  if(!panel)return 0;
  const [l,top,r]=panel;
  const exits=[{x:l,dir:-1,top},{x:r,dir:1,top}];
  exits.sort((a,z)=>Math.abs(a.x-b.x-w.bodyWidth/2)-Math.abs(z.x-b.x-w.bodyWidth/2));
  for(const exit of exits){
    const x=exit.dir<0?l-w.bodyWidth:r;
    if(firstContact(w,b,x-b.x,0)?.time<.999 ||
       firstContact(w,{x,y:b.y},0,top-w.bodyHeight-b.y)?.time<.999)continue;
    m.lip=exit;
    return ROUND_EDGE|(exit.dir<0?LEFT:RIGHT);
  }
  return 0;
}

export function quietBuilder(travel,random=Math.random,score=forageScore){
  let tick=0,next=0,job=null,site=null,survey=null,serial=0,monitorStart=0,materialNodes=null;
  let recoverUntil=0;
  const orbs=[],rest=new WeakMap();
  let frame=null,working=null,checkAt=70*144,orbTrail=null,lastWorld=null;
  let foundation=null,nextFoundation=0;
  const stats={surveys:0,orders:0,landed:0,fastened:0,expired:0,invalid:0,interrupted:0};
  const bad=new Map();
  const changes=new Map();
  const tile=48;
  function noteDamage(w,changed){
    if(!changed){
      changes.clear();monitorStart=tick;
      if(working || frame || foundation || job?.resume)cancel(false);
      return;
    }
    const size=tile*w.bodyHeight/13;
    for(let y=0;y*size<w.height;y++)for(let x=0;x*size<w.width;x++)
      if(changed({x1:x*size/w.scale,y1:y*size/w.scale,x2:(x+1)*size/w.scale,y2:(y+1)*size/w.scale}))
        changes.set(x+'/'+y,tick);
    const area=working?.box??frame?.box??foundation?.box??job?.resume?.box;
    if(area && age(w,area)===0)cancel(false);
  }
  function age(w,r,a=null,b=null){
    const size=tile*w.bodyHeight/13;
    let since=monitorStart;
    for(let y=Math.floor(r.y1/size);y<=Math.floor(r.y2/size);y++)
      for(let x=Math.floor(r.x1/size);x<=Math.floor(r.x2/size);x++){
        const changed=changes.get(x+'/'+y)??0;
        if(changed>since && (!a || intersects(a,b,{x1:x*size-8,x2:(x+1)*size+8,y1:y*size-8,y2:(y+1)*size+8})))since=changed;
      }
    return (tick-since)/144;
  }
  function options(w,b,r,foreign,netScore){
    const u=w.bodyHeight/13,body=center(w,b),own=travel.threads.filter(s=>s.district===r && s.end);
    const face=b.grounded?0:b.spiderFace;
    if(tick-monitorStart<24*144)return null;
    const nearby=foreign.filter(s=>s.district!==r && occupies(s,r));
    const {left,right}=reachablePane(w,body.x);
    if(r.x2<left || r.x1>right)return null;
    const anchors=docks(w,r).filter(p=>p.x>=left && p.x<=right);
    if(anchors.length>28)anchors.splice(0,anchors.length,...Array.from({length:28},(_,i)=>anchors[Math.floor(i*anchors.length/28)]));
    const pins=anchors;
    for(const s of own.slice(-15)){
      const n=s.nodes.length-1;
      // Long bridges can support a pair of well-separated branch points.
      const stops=n>=16?[Math.round(n/3),Math.round(2*n/3)]:[Math.floor(n/2)];
      for(const i of stops){
        const p=s.nodes[i];
        pins.push({x:p.x,y:p.y,dx:0,dy:0,host:s,index:i,face:null,surface:s});
      }
    }
    if(pins.length<2)return null;
    const graph=routeGraph(pins,own,u),field=accessField(pins,own,u);
    // The fly-placement estimator trained inside unobstructed openings.
    // Use the navigation score alone where UI surfaces divide the interior.
    const inset=Math.min(22*u,(r.x2-r.x1)*.15,(r.y2-r.y1)*.15);
    const blocked=e=>e.axis==='x'?e.at>r.x1+inset && e.at<r.x2-inset && e.max>r.y1+inset && e.min<r.y2-inset:
      e.at>r.y1+inset && e.at<r.y2-inset && e.max>r.x1+inset && e.min<r.x2-inset;
    const open=!w.supports.some(blocked) && !w.clingEdges.some(blocked);
    let best=null,value=0;
    for(let k=0;k<Math.min(240,pins.length**2);k++){
      const i=Math.floor(random()*pins.length),j=Math.floor(random()*pins.length);
      const a=pins[i],b=pins[j],length=dist(a,b);
      if(a.surface===b.surface || length<30*u || !exposed(w,a,b))continue;
      if(orbs.some(o=>intersects(a,b,o.box)))continue;
      if(own.some(s=>dist(a,s.anchor)+dist(b,s.end)<27*u || dist(b,s.anchor)+dist(a,s.end)<27*u))continue;
      const pad=26*u;
      const patch={x1:Math.min(a.x,b.x)-pad,x2:Math.max(a.x,b.x)+pad,y1:Math.min(a.y,b.y)-pad,y2:Math.max(a.y,b.y)+pad};
      const seconds=age(w,patch,a,b);
      if(seconds<24 || nearby.some(s=>occupies(s,patch) && nearSpan(s,a,b,pad)))continue;
      const id=[key(a),key(b)].sort().join(':');
      if((bad.get(id)??0)>tick || (bad.get(key(a))??0)>tick || (bad.get(key(b))??0)>tick)continue;
      const obs=quietObservation(pins,own,graph,i,j,body,seconds,u,field);
      const q=score(obs,open)+(netScore?netScore(a,b,u,obs):0);
      let rank=a.host || b.host?q*1.25:q;
      // After stalling, prefer a bridge we can start on the current surface.
      // Return to the normal long-range survey once we have a foothold.
      if(tick<recoverUntil){
        const gap=dist(body,a)/u;
        rank/=1+gap/90+length/(450*u);
        if(!a.host && a.face===face)rank*=1.4;
      }
      if(rank>value){best={a,b,id,r,patch};value=rank;}
    }
    return best && {...best,value};
  }
  function regions(w,b){
    const u=w.bodyHeight/13,c=center(w,b),size=220*u;
    const list=[];
    for(let y=Math.max(0,Math.floor(c.y/size)-2);y<=Math.min(Math.ceil(w.height/size)-1,Math.floor(c.y/size)+2);y++)
      for(let x=Math.max(0,Math.floor(c.x/size)-2);x<=Math.min(Math.ceil(w.width/size)-1,Math.floor(c.x/size)+2);x++)
        list.push({x1:Math.max(0,(x-.18)*size),x2:Math.min(w.width,(x+1.18)*size),
          y1:Math.max(0,(y-.18)*size),y2:Math.min(w.height,(y+1.18)*size)});
    // Whole openings offer long boundary-to-boundary spans. Half-display
    // windows can still see the empty middle when another corner is occupied.
    const display=w.workAreas.find(r=>c.x>=r.x1 && c.x<=r.x2 && c.y>=r.y1 && c.y<=r.y2);
    if(display)list.push(...openings(w,display));
    if(display && (display.x2-display.x1>2*size || display.y2-display.y1>2*size)){
      list.push({...display});
      for(const axis of ['x','y']){
        const low=axis+'1',high=axis+'2',middle=(display[low]+display[high])/2;
        list.push({...display,[high]:middle+.16*size},{...display,[low]:middle-.16*size});
      }
    }
    return list.sort((r,s)=>dist(c,{x:(r.x1+r.x2)/2,y:(r.y1+r.y2)/2})-dist(c,{x:(s.x1+s.x2)/2,y:(s.y1+s.y2)/2}));
  }
  function cancel(keep=true){
    if(frame || foundation || working || job?.resume)site=null;
    if(foundation){foundation=null;nextFoundation=tick+18*144;}
    if(working){working.wait=0;working=null;orbTrail=null;}
    frame=null;
    if(keep && job?.trail)travel.keepLoose(job.trail.world,job.a,job.trail.nodes);
    if(job)stats.interrupted++;survey=null;job=null;materialNodes=null;next=tick+144;}
  function clear(){cancel(false);site=null;bad.clear();changes.clear();monitorStart=tick;recoverUntil=0;
    orbs.length=0;lastWorld=null;checkAt=tick+70*144;nextFoundation=0;}
  function seek(w,b,p){
    const u=w.bodyHeight/13;
    if(p.host){
      const route=job.route??=boardingPath(p,b,w,travel);
      if(!route)return null;
      if(!route.docked && !atPin(w,b,route.dock))return seek(w,b,route.dock);
      route.docked=true;
      const port=route.walk[0];
      if(!port){b.vx=b.vy=0;return true;}
      const target=travel.ridePoint(w,port.s,port.i),c=center(w,b),d=dist(target,c),fraction=Math.min(1,80*u/144/Math.max(.001,d));
      const dx=(target.x-c.x)*fraction,dy=(target.y-c.y)*fraction;
      if(firstContact(w,b,dx,dy)?.time<.999)return null;
      materialNodes=port.s.nodes;b.x+=dx;b.y+=dy;b.vx=dx*144;b.vy=dy*144;b.grounded=false;b.spiderFace=b.wall=0;b.spiderFlight=0;
      b.spiderStride=((b.spiderStride??0)+Math.hypot(dx,dy)/(w.bodyHeight*3.75))%1;
      if(fraction===1)route.walk.shift();
      return {fasten:true,weaveMotor:0};
    }
    if(atPin(w,b,p))return true;
    // Keep the short control tape through unrelated map refreshes. The actuator
    // still collides with current geometry and both docks are validated every tick.
    const m=job.motion;
    const c=center(w,b);
    if(m.age>144 && !m.tape?.length){
      const turn=roundOverhang(w,b,p,m);
      if(turn){m.plan=null;return {fasten:true,weaveMotor:turn};}
    }
    // Approach a high ceiling through a wall that actually meets it. The
    // dock is unchanged; this is a movement primitive for reaching it.
    if(p.ceiling && !b.spiderFace && c.y-p.y>115*u && !m.ceilingWall){
      const edges=w.clingEdges.filter(e=>e.axis==='x' && e.min<=p.y+2*u && e.max>p.y+80*u &&
        e.at>=p.edge.min-u && e.at<=p.edge.max+u);
      const wall=edges.sort((a,z)=>Math.abs(a.at-c.x)+Math.abs(a.at-p.x)-Math.abs(z.at-c.x)-Math.abs(z.at-p.x))[0];
      if(wall){
        const face=wall.direction || (p.x<wall.at?1:-1);
        m.ceilingWall={x:wall.at,y:p.y+w.bodyHeight/2+2*u,face,wall:true,edge:wall,
          dx:-face*w.bodyWidth/2,dy:0};
      }
    }
    if(p.ceiling && m.ceilingWall){
      if(b.spiderFace===2 && Math.abs(b.y-p.y)<u)m.ceilingWall=null;
      else if(b.spiderFace===m.ceilingWall.face && Math.abs(c.x+b.spiderFace*w.bodyWidth/2-m.ceilingWall.x)<u)
        return {fasten:true,weaveMotor:(b.spiderFace>0?RIGHT:LEFT)|CLIMB};
      else return seek(w,b,m.ceilingWall);
    }
    if(m.target!==p){m.target=p;m.age=0;m.tape=null;m.plan=null;}
    if(++m.age>72 && !m.tape?.length){
      m.plan??=dockPlan(w,b,p);
      const next=m.plan.next();
      if(!next.done)return {fasten:true,weaveMotor:0};
      m.tape=next.value??[];m.plan=null;m.age=m.tape.length?73:0;
    }
    if(m.tape?.length){
      const leg=m.tape[0],cmd=leg.begun?leg.held:leg.first;
      leg.begun=true;if(--leg.n<=0)m.tape.shift();
      return {fasten:true,weaveMotor:cmd};
    }
    if(p.wall && b.grounded && b.y+w.bodyHeight/2>p.y && Math.abs(b.x+w.bodyWidth/2-p.x)>w.bodyWidth*.51){
      const direction=b.x+w.bodyWidth/2<p.x?RIGHT:LEFT;
      if((direction===RIGHT)===(p.face===1))return {fasten:true,weaveMotor:direction|CLIMB};
    }
    return seekGapPin(w,b,p,job.motion);
  }
  function fail(){
    if(frame)rest.set(frame.pins[0].host,tick+45*144);
    bad.set(job.id,tick+144*35);
    if(++site.failures>=2)site=null;
    cancel();
  }
  function reconcile(w){
    const changed=lastWorld!==w;
    lastWorld=w;
    if(foundation && (foundation.first && !travel.threads.includes(foundation.first) ||
        changed && (!pocketFree(w,foundation.box) || !foundation.pins.every(p=>alive(w,p,travel.threads)))))cancel(false);
    for(let i=orbs.length-1;i>=0;i--){
      const o=orbs[i];
      if(o.frame.every(s=>travel.threads.includes(s)) && (!changed || pocketFree(w,o.box)))continue;
      if(o===working || job?.resume===o)cancel(false);
      orbs.splice(i,1);
    }
    if(frame && (!frame.pins.every(p=>travel.threads.includes(p.host)) ||
      frame.first && !travel.threads.includes(frame.first) || changed && !pocketFree(w,frame.box)))cancel(false);
  }
  function cut(from,to,radius,crosses){
    let hit=false;
    for(const o of [...orbs]){
      const removed=o.lines.filter(s=>crosses(from,to,s,radius));
      if(!removed.length)continue;
      hit=true;
      if(o===working || job?.resume===o)cancel(false);
      if(removed.some(s=>s.kind===8))orbs.splice(orbs.indexOf(o),1);
      else o.lines=o.lines.filter(s=>!removed.includes(s));
    }
    reconcile(lastWorld);
    return hit;
  }
  function order(a,b,r,route=null){
    site=r;site.failures??=0;
    stats.orders++;
    job={a,b,r,route,id:[key(a),key(b)].sort().join(':'),patch:r,phase:0,hold:0,
      motion:{},bestGap:Infinity,beads:Infinity,expires:tick+144*9};
  }
  function startDesign(w,b,foreign,traffic){
    if(tick<checkAt)return;
    checkAt=tick+5*144;
    const resting=orbs.find(o=>o.at<o.steps.length && age(w,o.box)>=30 && (o.retry??0)<=tick);
    if(resting){
      const entry=resting.plan.pins[3];
      survey=null;order(entry,entry,resting.box);
      job.resume=resting;resting.retry=tick+30*144;
      return;
    }
    if(orbs.length>=2 || tick-monitorStart<70*144)return;
    const {left,right}=reachablePane(w,b.x+w.bodyWidth/2);
    const args=[w,center(w,b),foreign,box=>box.x1<left || box.x2>right?0:age(w,box),orbs.map(o=>o.box),
      s=>(rest.get(s)??0)>tick,traffic];
    const dense=w.supports.length+w.clingEdges.length>=24;
    const choice=choosePocket(...args) ?? (dense?choosePocket(...args,compactOrbWeights):null);
    if(!choice && dense && !orbs.length && tick>=nextFoundation){
      // If no pair of rails exists yet, choose a reachable four-dock
      // foundation. Its two bridges must still be built by the actual body.
      foundation=chooseScaffold(w,b,scaffoldWeights,({box,pins,length})=>{
        if(age(w,box)<Math.max(75,length/(w.bodyHeight/13)+14))return false;
        if(pins.some(p=>(bad.get(key(p))??0)>tick))return false;
        // A perpendicular crossing ties into the existing network. Only
        // reject nearby parallel silk that would duplicate a support.
        const pad=12*w.bodyHeight/13;
        return !foreign.some(s=>{
          if(!s.end || !s.anchor || !occupies(s,box))return false;
          const x=s.end.x-s.anchor.x,y=s.end.y-s.anchor.y;
          return [0,2].some(i=>{
            const a=pins[i],z=pins[i+1];
            return Math.abs(x*(z.x-a.x)+y*(z.y-a.y))>.90*Math.hypot(x,y)*dist(a,z) &&
              nearSpan(s,a,z,pad);
          });
        });
      });
      if(foundation){
        survey=null;
        order(foundation.pins[0],foundation.pins[1],foundation.box);
      }
      return;
    }
    if(!choice)return;
    // Save the second site for a larger opening as the desktop settles.
    if(orbs.length && choice.seconds<300 && choice.short<orbs[0].plan.short*1.25)return;
    frame=choice;survey=null;
    order(frame.pins[0],frame.pins[1],frame.box);
  }
  function weave(w,b){
    const o=working,step=o.back?.length?o.back[0]:o.steps[o.at];
    const u=w.bodyHeight/13,c=center(w,b),distance=dist(c,step.to);
    const t=Math.min(1,(step.line?.kind===9?67:97)*u/144/Math.max(.001,distance));
    const dx=(step.to.x-c.x)*t,dy=(step.to.y-c.y)*t;
    if(firstContact(w,b,dx,dy)?.time<.999 || ++o.attempt>6*144){
      o.retry=tick+20*144;cancel(false);return null;
    }
    b.x+=dx;b.y+=dy;b.vx=dx*144;b.vy=dy*144;b.grounded=false;
    b.spiderFace=b.wall=b.spiderFlight=0;
    if(Math.abs(b.vx)>8*u)b.facing=Math.sign(b.vx);
    b.spiderStride=((b.spiderStride??0)+Math.hypot(dx,dy)/(w.bodyHeight*3.75))%1;
    materialNodes=step.line?.nodes??o.rim;
    const start=step.pay??step.line?.nodes[0];
    orbTrail=start?{live:true,kind:4,nodes:[start,center(w,b)]}:null;
    if(distance<1.2*u && (!step.line || ++o.wait>=(step.line.kind===9?9:17))){
      o.attempt=0;
      if(o.back?.length)o.back.shift();
      else{
        if(step.line)o.lines.push(step.line);
        o.wait=0;o.from=step.to;o.at++;orbTrail=null;
        if(o.at===o.steps.length){working=null;site=null;next=tick+144;checkAt=tick+60*144;}
      }
    }
    return {fasten:true,weaveMotor:0};
  }
  function goal(w,b,allowed,foreign,netScore,traffic){
    materialNodes=null;
    reconcile(w);
    if(working){
      if(!allowed){cancel(false);return null;}
      return weave(w,b);
    }
    if(!job && allowed && !travel.inTransit && tick>=next)startDesign(w,b,foreign,traffic);
    if(!allowed && !job?.phase){if(job || survey)cancel();return null;}
    if(!job){
      if(travel.active)return null;
      if(!survey){
        if(tick<next)return null;
        for(const [id,t] of bad)if(t<tick)bad.delete(id);
        stats.surveys++;survey={areas:site?[site]:regions(w,b),best:null};
      }
      // Bound construction inference per animation tick on dense multi-display maps.
      const proposal=options(w,b,survey.areas.shift(),foreign,netScore);
      if(proposal && (!survey.best || proposal.value>survey.best.value))survey.best=proposal;
      if(survey.areas.length)return null;
      const best=survey.best;survey=null;next=tick+2*144;
      if(!best){site=null;return null;}
      stats.orders++;site=best.r;site.failures??=0;job={...best,phase:0,hold:0,motion:{},bestGap:Infinity,beads:Infinity,expires:tick+144*9};
    }
    if(!alive(w,job.a,travel.threads) || !alive(w,job.b,travel.threads)){stats.invalid++;fail();return null;}
    for(const p of [job.a,job.b])if(p.host){p.x=p.host.nodes[p.index].x;p.y=p.host.nodes[p.index].y;}
    if(!job.resume && (!exposed(w,job.a,job.b) || (!frame && !foundation && !job.phase && foreign.some(s=>s.district!==site && occupies(s,job.patch) &&
      nearSpan(s,job.a,job.b,26*w.bodyHeight/13))))){stats.invalid++;fail();return null;}
    if(!allowed){job.expires++;job.motion={};job.route=null;return null;}
    const target=job.phase?job.b:job.a;
    const remaining=dist(center(w,b),target),beads=job.route?.walk.length??Infinity;
    if(remaining<job.bestGap-w.bodyHeight*.4 || beads<job.beads){
      job.bestGap=Math.min(job.bestGap,remaining);job.beads=Math.min(job.beads,beads);
      job.expires=Math.max(job.expires,tick+144*(job.phase?14:9));
    }
    if(tick>job.expires){
      // Don't spend another survey on the same inaccessible dock paired
      // with a different endpoint. Let it recover after a short detour.
      recoverUntil=tick+144*35;
      bad.set(key(target),recoverUntil);stats.expired++;fail();site=null;return null;
    }
    const reached=seek(w,b,target);
    if(reached===null){fail();return null;}
    if(reached!==true){job.hold=0;return reached;}
    materialNodes=(job.phase?job.b:job.a).host?.nodes??null;
    if(++job.hold>=18){
      if(job.resume){
        working=job.resume;working.attempt=0;job=null;
        working.back=working.lines.length?[{to:working.hub},{to:working.from}]:
          working.rim.slice(1,working.at+1).map(to=>({to}));
      }else if(job.phase){
        stats.fastened++;const strand=attach(w,travel,job.a,job.b,site,++serial);
        site.failures=0;job=null;next=tick+1;recoverUntil=0;
        if(foundation){
          if(!foundation.first){
            foundation.first=strand;
            order(foundation.pins[2],foundation.pins[3],foundation.box);
          }else{
            // Let the rails settle before evaluating the actual opening.
            foundation=null;site=null;checkAt=next=tick+144;nextFoundation=tick+45*144;
          }
        }else if(frame){
          strand.brace=true;strand.kind=8;
          if(!frame.first){
            frame.first=strand;
            const [,b,c,d]=frame.pins;
            order(c,d,frame.box,railWalk(b,c));
          }else{
            working=designOrb(frame,frame.first,strand,w.bodyHeight/13);
            orbs.push(working);frame=null;
          }
        }
        // Give a cluster time to develop branches, then look for bare space.
        if(!frame && !foundation && travel.threads.filter(s=>s.district===site).length>=8)site=null;
      }
      else{stats.landed++;job.phase=1;job.bestGap=job.beads=Infinity;job.hold=0;job.route=null;job.motion={};job.expires=tick+144*(14+dist(job.a,job.b)/w.speed*2);}
    }
    return {fasten:true,weaveMotor:0};
  }
  return {goal,noteDamage,clear,cancel,cut,reconcile,orbs,
    settle(w,fly){for(const o of orbs)settleOrb(o,w.bodyHeight/13,fly);},
    get weaving(){return !!working || !!frame || !!foundation;},
    ageAt(w,b){
    const c=center(w,b),pad=2*w.bodyHeight;
    return age(w,{x1:c.x-pad,y1:c.y-pad,x2:c.x+pad,y2:c.y+pad});
  },get stats(){return {...stats,elapsed:Math.floor((tick-monitorStart)/144),
    orbs:orbs.length,completedOrbs:orbs.filter(o=>o.at===o.steps.length).length,
    stitches:orbs.reduce((n,o)=>n+o.lines.length,0)};},advance(){tick++;},get busy(){return !!job || !!working;},get tying(){return !!job?.hold || !!working?.wait;},get riding(){return !!materialNodes;},get contactNodes(){return materialNodes;},
    path(w,b){
      if(working)return orbTrail;
      if(!job?.phase)return null;
      const trail=job.trail={world:w,nodes:[job.a,center(w,b)]};
      return {live:true,kind:4,nodes:trail.nodes};
    }};
}
