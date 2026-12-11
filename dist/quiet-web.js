import {firstContact,LEFT,RIGHT,CLIMB} from './runner.js';
import {seekGapPin,atPin} from './gap-web.js';
import {dockPlan} from './silk-docking.js';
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
  return !firstContact({cells:w.cells,bodyWidth:0,bodyHeight:0},{x:a.x+.002*dx,y:a.y+.002*dy},.996*dx,.996*dy);
}
function key(a){
  return a.host?'s'+a.host.quietId+'/'+a.index:[Math.round(a.x),Math.round(a.y),a.face].join('/');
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
export function quietBuilder(travel,random=Math.random,score=forageScore){
  let tick=0,next=0,job=null,site=null,survey=null,serial=0,monitorStart=0,materialNodes=null;
  const stats={surveys:0,orders:0,landed:0,fastened:0,expired:0,invalid:0,interrupted:0};
  const bad=new Map();
  const changes=new Map();
  const tile=48;
  function noteDamage(w,changed){
    if(!changed){changes.clear();monitorStart=tick;return;}
    const size=tile*w.bodyHeight/13;
    for(let y=0;y*size<w.height;y++)for(let x=0;x*size<w.width;x++)
      if(changed({x1:x*size/w.scale,y1:y*size/w.scale,x2:(x+1)*size/w.scale,y2:(y+1)*size/w.scale}))
        changes.set(x+'/'+y,tick);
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
    if(tick-monitorStart<24*144)return null;
    const nearby=foreign.filter(s=>s.district!==r && occupies(s,r));
    const anchors=docks(w,r);
    if(anchors.length>28)anchors.splice(0,anchors.length,...Array.from({length:28},(_,i)=>anchors[Math.floor(i*anchors.length/28)]));
    const pins=anchors;
    for(const s of own.slice(-15)){
      const i=Math.floor(s.nodes.length/2),p=s.nodes[i];
      pins.push({x:p.x,y:p.y,dx:0,dy:0,host:s,index:i,face:null,surface:s});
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
      if(own.some(s=>dist(a,s.anchor)+dist(b,s.end)<27*u || dist(b,s.anchor)+dist(a,s.end)<27*u))continue;
      const pad=26*u;
      const patch={x1:Math.min(a.x,b.x)-pad,x2:Math.max(a.x,b.x)+pad,y1:Math.min(a.y,b.y)-pad,y2:Math.max(a.y,b.y)+pad};
      const seconds=age(w,patch,a,b);
      if(seconds<24 || nearby.some(s=>occupies(s,patch) && nearSpan(s,a,b,pad)))continue;
      const id=[key(a),key(b)].sort().join(':');
      if((bad.get(id)??0)>tick)continue;
      const obs=quietObservation(pins,own,graph,i,j,body,seconds,u,field);
      const q=score(obs,open)+(netScore?netScore(a,b,u,obs):0);
      if(q>value){best={a,b,id,r,patch};value=q;}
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
    if(keep && job?.trail)travel.keepLoose(job.trail.world,job.a,job.trail.nodes);
    if(job)stats.interrupted++;survey=null;job=null;materialNodes=null;next=tick+144;}
  function clear(){cancel(false);site=null;bad.clear();changes.clear();monitorStart=tick;}
  function seek(w,b,p){
    const u=w.bodyHeight/13;
    if(p.host){
      const route=job.route??=boardingPath(p,b,w,travel);
      if(!route)return null;
      if(!route.docked && !atPin(w,b,route.dock))return seek(w,b,route.dock);
      route.docked=true;
      const port=route.walk[0];
      if(!port)return true;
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
  function fail(){bad.set(job.id,tick+144*35);cancel();}
  function goal(w,b,allowed,foreign,netScore){
    materialNodes=null;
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
      stats.orders++;site=best.r;job={...best,phase:0,hold:0,motion:{},expires:tick+144*(18+dist(center(w,b),best.a)/w.speed*2)};
    }
    if(!alive(w,job.a,travel.threads) || !alive(w,job.b,travel.threads)){stats.invalid++;fail();return null;}
    for(const p of [job.a,job.b])if(p.host){p.x=p.host.nodes[p.index].x;p.y=p.host.nodes[p.index].y;}
    if(!exposed(w,job.a,job.b) || (!job.phase && foreign.some(s=>s.district!==site && occupies(s,job.patch) &&
      nearSpan(s,job.a,job.b,26*w.bodyHeight/13)))){stats.invalid++;fail();return null;}
    if(!allowed){job.expires++;job.motion={};job.route=null;return null;}
    if(job.phase){
      const remaining=dist(center(w,b),job.b),beads=job.route?.walk.length??Infinity;
      if(remaining<job.bestGap-w.bodyHeight*.4 || beads<job.beads){
        job.bestGap=Math.min(job.bestGap,remaining);job.beads=Math.min(job.beads,beads);
        job.expires=Math.max(job.expires,tick+144*14);
      }
    }
    if(tick>job.expires){stats.expired++;fail();return null;}
    const reached=seek(w,b,job.phase?job.b:job.a);
    if(reached===null){fail();return null;}
    if(reached!==true){job.hold=0;return reached;}
    materialNodes=(job.phase?job.b:job.a).host?.nodes??null;
    if(++job.hold>=18){
      if(job.phase){stats.fastened++;attach(w,travel,job.a,job.b,site,++serial);job=null;next=tick+1;}
      else{stats.landed++;job.phase=1;job.bestGap=job.beads=Infinity;job.hold=0;job.route=null;job.motion={};job.expires=tick+144*(14+dist(job.a,job.b)/w.speed*2);}
    }
    return {fasten:true,weaveMotor:0};
  }
  return {goal,noteDamage,clear,cancel,ageAt(w,b){
    const c=center(w,b),pad=2*w.bodyHeight;
    return age(w,{x1:c.x-pad,y1:c.y-pad,x2:c.x+pad,y2:c.y+pad});
  },get stats(){return {...stats,elapsed:Math.floor((tick-monitorStart)/144)};},advance(){tick++;},get busy(){return !!job;},get riding(){return !!materialNodes;},get contactNodes(){return materialNodes;},
    path(w,b){
      if(!job?.phase)return null;
      const trail=job.trail={world:w,nodes:[job.a,center(w,b)]};
      return {live:true,kind:4,nodes:trail.nodes};
    }};
}
