import {weaveScore} from './weave-policy.js';
import {orbWeights} from './orb-weights.js';

// An orb hangs between two established travel strands. Only the crossbars
// use the navigation planner. Every other knot lives on the resulting frame.
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const mix=(a,b,t)=>({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t});
const clamp=(x,a,b)=>Math.max(a,Math.min(x,b));
const overlaps=(a,b)=>a.x2>b.x1 && a.x1<b.x2 && a.y2>b.y1 && a.y1<b.y2;
const normalOffsets=[[.14],[.5],[.86]];
const tightOffsets=[[.08],[.28],[.5],[.72],[.92],[.5,true],[.31,true],[.69,true]];

export function pocketFree(w,box){
  if(!w.workAreas.some(r=>box.x1>=r.x1 && box.y1>=r.y1 && box.x2<=r.x2 && box.y2<=r.y2))return false;
  if(w.solids.some(([x1,y1,x2,y2])=>overlaps(box,{x1,y1,x2,y2})))return false;
  const blocked=e=>e.axis==='x'?
    e.at>box.x1 && e.at<box.x2 && e.min<box.y2 && e.max>box.y1:
    e.at>box.y1 && e.at<box.y2 && e.min<box.x2 && e.max>box.x1;
  return !w.supports.some(blocked) && !w.clingEdges.some(blocked);
}

function knot(host,index){
  const {x,y}=host.nodes[index];
  return {host,index,x,y,face:null,dx:0,dy:0,surface:host};
}

// Project both rails onto a common axis. Try several locations along the
// overlap, since a flashing toolbar can invalidate just one end of a gap.
export function choosePocket(w,body,threads,age,occupied=[],reject=()=>false,traffic=()=>0,compact=null){
  const u=w.bodyHeight/13;
  const rails=threads.filter(s=>(s.district || compact && s.anchor && s.lengths && !s.rim) &&
    s.end && s.nodes.length>=(compact?9:11) &&
    !s.brace && !reject(s)).slice(-32);
  let best=null;
  for(let i=0;i<rails.length;i++){
    const left=rails[i],a=left.nodes[0],b=left.nodes.at(-1),len=dist(a,b);
    if(len<(compact?76:96)*u)continue;
    const dx=(b.x-a.x)/len,dy=(b.y-a.y)/len;
    const along=p=>(p.x-a.x)*dx+(p.y-a.y)*dy;
    const across=p=>(p.y-a.y)*dx-(p.x-a.x)*dy;
    for(let j=0;j<i;j++){
      const right=rails[j],c=right.nodes[0],d=right.nodes.at(-1);
      if(Math.abs(along(c)-along(d))<.77*dist(c,d))continue;
      const inset=(compact?17:19)*u;
      const lo=Math.max(0,Math.min(along(c),along(d)))+inset;
      const hi=Math.min(len,Math.max(along(c),along(d)))-inset;
      if(hi-lo<(compact?42:67)*u)continue;
      const pin=(rail,pos)=>{
        const nodes=rail.nodes;
        const t=(pos-along(nodes[0]))/(along(nodes.at(-1))-along(nodes[0]));
        return knot(rail,clamp(Math.round(t*(nodes.length-1)),1,nodes.length-2));
      };
      for(const [f,trim] of compact?tightOffsets:normalOffsets){
        const mid=lo+f*(hi-lo),wide=Math.abs(across(pin(right,mid))-across(pin(left,mid)));
        if(wide<(compact?42:62)*u || wide>(compact?168:370)*u)continue;
        // A shorter section leaves space for body clearance at text tips.
        const h=trim?Math.min((hi-lo)*.77,wide*.86):Math.min(hi-lo,wide*1.19,340*u);
        if(h<40*u)continue;
        const start=clamp(mid-h/2,lo,hi-h);
        const pins=[pin(left,start),pin(right,start),pin(right,start+h),pin(left,start+h)];
        const [p,q,r,s]=pins;
        const near=across(p)-across(q),far=across(s)-across(r);
        if(near*far<=0 || Math.min(Math.abs(near),Math.abs(far))<(compact?39:55)*u)continue;
        const short=Math.min(dist(p,q),dist(r,s),dist(p,s),dist(q,r));
        if(short<(compact?40:61)*u || Math.max(wide,h)>short*1.95)continue;
        const xs=pins.map(k=>k.x),ys=pins.map(k=>k.y),pad=15*u;
        const box={x1:Math.min(...xs)-pad,y1:Math.min(...ys)-pad,
          x2:Math.max(...xs)+pad,y2:Math.max(...ys)+pad};
        if(occupied.some(o=>overlaps(o,box)) || !pocketFree(w,box))continue;
        const seconds=age(box);
        if(seconds<70 || Math.max(wide,h)/u>90+.99*(seconds-70))continue;
        const center=mix(mix(p,r,.5),mix(q,s,.5),.5);
        // Prefer an uninterrupted flight path. A crossing through the hub
        // competes with the capture spiral for the same space.
        const radius=short*.35;
        if(threads.some(t=>t!==left && t!==right && t.nodes.some(v=>
          Math.abs(v.x-center.x)<radius && dist(v,center)<radius)))continue;
        const gap=Math.min(...pins.map(k=>dist(k,body)));
        if(Math.min(dist(body,r),dist(body,s))<Math.min(dist(body,p),dist(body,q)))pins.reverse();
        if(dist(body,pins[1])<dist(body,pins[0]))pins.splice(0,4,pins[1],pins[0],pins[3],pins[2]);
        const context=(1+Math.min(seconds/600,.4)+.25*traffic(p,r,u))/
          (1+gap/(700*u)+Math.abs(near-far)/short*.5);
        for(const style of [-1,0,1]){
          const value=weaveScore(orbFeatures(pins,u,short,style),compact??orbWeights);
          const score=value*context;
          if(score>0 && (!best || best.score<score))best={pins,box,score,seconds,short,style};
        }
      }
    }
  }
  return best;
}

export function railWalk(a,b){
  const walk=[];
  for(let i=a.index;i!==b.index;i+=Math.sign(b.index-a.index))walk.push({s:a.host,i});
  walk.push({s:a.host,i:b.index});
  return {docked:true,walk};
}

export function pattern(short,style){
  if(short<61)return {turns:clamp(3+style,2,4),count:2*(6+style)};
  return {turns:clamp(Math.round(short/19)+style,3,12),
    count:2*clamp(Math.round(short/18)+3+style,7,14)};
}

export function orbFeatures(pins,u,short,style){
  const [a,b,c,d]=pins;
  const {turns,count}=pattern(short/u,style);
  const width=(dist(a,b)+dist(c,d))/(2*u),height=(dist(b,c)+dist(a,d))/(2*u);
  return [width/200,height/200,short/(200*u),Math.abs(dist(a,b)-dist(c,d))/(200*u),
    Math.abs(dist(a,c)-dist(b,d))/(200*u),Math.abs(a.x-b.x)/dist(a,b),
    width*height/40000,turns/10,count/20,short/(turns*u*20)];
}

function slice(a,b){
  return railWalk(a,b).walk.map(({s,i})=>s.nodes[i]);
}

// Spokes meet actual frame beads. Their shared spiral knots are material
// points, so a tug on a capture turn displaces the adjacent radial too.
export function designOrb(plan,first,second,u){
  const [a,b,c,d]=plan.pins;
  const rim=[...second.nodes.slice().reverse().slice(0,-1),...slice(c,b).slice(0,-1),
    ...first.nodes.slice().reverse().slice(0,-1),...slice(a,d).slice(0,-1)];
  const size=plan.short/u;
  const {turns,count}=pattern(size,plan.style??0);
  const seed=(a.index*13+c.index*17+first.quietId*31)%101;
  const noise=i=>Math.sin(i*73.4+seed)*.5+Math.sin(i*18.7+seed*3)*.5;
  const center=mix(mix(a,b,.46+.04*noise(1)),mix(d,c,.46+.04*noise(1)),.46+.035*noise(2));
  const spokes=[];
  // Select angularly spaced rays, not uniform distances along the perimeter.
  const angle=p=>Math.atan2(p.y-center.y,p.x-center.x);
  const base=angle(rim[0]),sign=Math.sign(Math.sin(angle(rim[2])-base))||1;
  for(let i=0;i<count;i++){
    const theta=base+sign*(i+.115*noise(i+11))*2*Math.PI/count;
    let index=0,closest=Infinity;
    for(let k=0;k<rim.length;k++){
      const delta=1-Math.cos(angle(rim[k])-theta);
      if(delta<closest){index=k;closest=delta;}
    }
    if(i===0)index=0;
    if(!spokes.some(s=>s.index===index))spokes.push({index,tip:rim[index]});
  }
  spokes.sort((l,r)=>l.index-r.index);
  const n=spokes.length,hub={...center,pinned:false},points=[hub],steps=[];
  const point=(p,t,bend)=>{
    const q={...mix(center,p,t),tip:p,t,bend,pinned:false};
    q.y+=bend;points.push(q);return q;
  };
  const range=Math.min(...spokes.map(s=>dist(center,s.tip)));
  // Let the capture area round off inside its irregular support polygon.
  // Intersect each ray with an ellipse aligned to the two crossbars.
  const vx=b.x-a.x+c.x-d.x,vy=b.y-a.y+c.y-d.y,len=Math.hypot(vx,vy);
  const rx=.25*(dist(a,b)+dist(c,d)),ry=.25*(dist(b,c)+dist(a,d));
  for(let k=0;k<n;k++){
    const s=spokes[k],reach=dist(center,s.tip);
    const dx=s.tip.x-center.x,dy=s.tip.y-center.y;
    const ellipse=len/Math.hypot((dx*vx+dy*vy)/rx,(dy*vx-dx*vy)/ry);
    const edge=Math.min(.93,.81*(.18+.82*ellipse))*(1+.055*noise(k+9));
    s.knots=[];
    for(let j=0;j<turns;j++){
      const fraction=(j+k/n+.115*noise(j*37+k+3))/turns;
      const t=.062*range/reach+(edge-.062*range/reach)*fraction;
      const bend=Math.sin(t*Math.PI)*dx*dx/reach*(.012+.008*noise(k+13));
      s.knots.push(point(s.tip,t,bend));
    }
    s.nodes=[hub,...s.knots,s.tip];
  }
  // Walk the frame paying out the first diameter. Return to the hub
  // along the new line, then follow alternate radii and short rim sections.
  const walk=to=>steps.push({to});
  const lay=(nodes,kind)=>steps.push({to:nodes.at(-1),line:{nodes,kind,orb:true}});
  const rimWalk=(lo,hi)=>{for(let i=lo+1;i<=hi;i++)walk(rim[i]);};
  const opposite=Math.floor(n/2);
  rimWalk(0,spokes[opposite].index);
  for(const step of steps)step.pay=rim[0];
  const diameter=[...spokes[0].nodes].reverse().concat(spokes[opposite].nodes.slice(1));
  steps.at(-1).line={nodes:diameter,kind:8,orb:true};
  for(let i=1;i<n;i++){
    if(i===opposite)continue;
    if(i===1)walk(hub);
    const from=i===opposite+1?opposite:i-1;
    walk(spokes[from].tip);
    rimWalk(spokes[from].index,spokes[i].index);
    lay([...spokes[i].nodes].reverse(),8);
  }
  // A single outward spiral, gently scalloped toward the hub under tension.
  let last=spokes[0].knots[0];walk(last);
  for(let i=1;i<turns*n;i++){
    const next=spokes[i%n].knots[Math.floor(i/n)];
    const sag=.023+.012*noise(i);
    const arc=t=>{
      const p={...mix(mix(last,next,t),hub,sag),a:last,b:next,t,sag,pinned:false};
      points.push(p);return p;
    };
    lay([last,arc(.33),arc(.67),next],9);last=next;
  }
  for(const p of points){p.ox=p.x;p.oy=p.y;}
  return {box:plan.box,frame:[a.host,b.host,first,second],rim,hub,hubX:.46+.04*noise(1),hubY:.46+.035*noise(2),points,steps,
    lines:[],radius:range,spokes:n,turns,at:0,attempt:0,wait:0,from:rim[0],plan};
}

export function settleOrb(o,u,fly){
  const ends=o.plan.pins.map(p=>p.host.nodes[p.index]);
  const center=mix(mix(ends[0],ends[1],o.hubX),mix(ends[3],ends[2],o.hubX),o.hubY);
  const tug=fly?.trapped?.strand?.orb && o.lines.includes(fly.trapped.strand)?fly:null;
  for(const p of o.points){
    let x,y;
    if(p===o.hub){x=center.x;y=center.y;}
    else if(p.tip){x=o.hub.x+(p.tip.x-o.hub.x)*p.t;y=o.hub.y+(p.tip.y-o.hub.y)*p.t+p.bend;}
    else{x=p.a.x+(p.b.x-p.a.x)*p.t;y=p.a.y+(p.b.y-p.a.y)*p.t;
      x+=(o.hub.x-x)*p.sag;y+=(o.hub.y-y)*p.sag+.24*u;}
    const force=tug?Math.max(0,1-dist(p,tug)/(32*u))*Math.sin(tug.age*27)*.3*u:0;
    const vx=(p.x-p.ox)*.78,vy=(p.y-p.oy)*.78;
    p.ox=p.x;p.oy=p.y;
    p.x+=vx+(x-p.x)*.28;
    p.y+=vy+(y-p.y)*.28+force;
  }
}
