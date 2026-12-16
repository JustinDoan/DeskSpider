// A tie joins material points on two polylines. The four weights stay fixed as the silk moves.
function contact(left,right,w){
  for(let i=1;i<left.length;i++){
    const a=left[i-1],b=left[i],ux=b.x-a.x,uy=b.y-a.y;
    for(let j=1;j<right.length;j++){
      const c=right[j-1],d=right[j],vx=d.x-c.x,vy=d.y-c.y;
      if(Math.max(a.x,b.x)<Math.min(c.x,d.x)-.01 || Math.min(a.x,b.x)>Math.max(c.x,d.x)+.01 ||
         Math.max(a.y,b.y)<Math.min(c.y,d.y)-.01 || Math.min(a.y,b.y)>Math.max(c.y,d.y)+.01)continue;
      const det=ux*vy-uy*vx;
      if(Math.abs(det)<Math.max(.001,.13*Math.hypot(ux,uy)*Math.hypot(vx,vy)))continue;
      const dx=c.x-a.x,dy=c.y-a.y,t=(dx*vy-dy*vx)/det,q=(dx*uy-dy*ux)/det;
      if(t<-.0001 || t>1.0001 || q<-.0001 || q>1.0001)continue;
      const x=a.x+t*ux,y=a.y+t*uy;
      if(w.solids.some(([l,top,r,bot])=>x>l+.01 && x<r-.01 && y>top+.01 && y<bot-.01))continue;
      return {i,j,t:Math.max(0,Math.min(1,t)),q:Math.max(0,Math.min(1,q))};
    }
  }
}

export function createSilkNetwork(){
  const ties=new Set(),links=new Map();
  function join(w,s,others){
    for(const other of others){
      if(!other.end || other===s)continue;
      // A branch tied onto a moving bead keeps that exact attachment,
      // including when its first segment runs tangent to the supporting strand.
      const explicit=s.anchor.host===other?s.anchor:s.end.host===other?s.end:null;
      const hit=explicit?{i:explicit===s.anchor?1:s.nodes.length-1,t:explicit===s.anchor?0:1,
        j:Math.max(1,explicit.index),q:explicit.index===0?0:1}:contact(s.nodes,other.nodes,w);
      if(!hit)continue;
      const {i,j,t,q}=hit;
      const nodes=[s.nodes[i-1],s.nodes[i],other.nodes[j-1],other.nodes[j]];
      const weights=[1-t,t,q-1,-q];
      const mass=weights.reduce((sum,v,k)=>sum+(nodes[k].pinned?0:v*v),0);
      const tie={nodes,weights,mass,ends:[]};
      for(const [strand,index] of [[s,i-1+Math.round(t)],[other,j-1+Math.round(q)]]){
        if(!links.has(strand))links.set(strand,new Set());
        const port={strand,index,tie};
        tie.ends.push(port);links.get(strand).add(port);
      }
      ties.add(tie);
    }
  }
  function remove(strand){
    for(const port of links.get(strand)??[]){
      ties.delete(port.tie);
      for(const end of port.tie.ends){
        const set=links.get(end.strand);
        set.delete(end);if(!set.size)links.delete(end.strand);
      }
    }
  }
  function settle(u,constrainBridge){
    for(const tie of ties){
      if(tie.mass<.000001)continue;
      let dx=0,dy=0;
      for(let k=0;k<4;k++){
        dx+=tie.nodes[k].x*tie.weights[k];dy+=tie.nodes[k].y*tie.weights[k];
      }
      if(dx*dx+dy*dy<.000001*u*u)continue;
      const scale=Math.min(1,2*u*Math.sqrt(tie.mass)/Math.hypot(dx,dy));
      dx*=scale;dy*=scale;
      for(let k=0;k<4;k++){
        const p=tie.nodes[k];if(p.pinned)continue;
        p.x-=dx*tie.weights[k]/tie.mass;p.y-=dy*tie.weights[k]/tie.mass;
        // Junction corrections happen after each strand's collision pass.
        constrainBridge?.(p);
      }
      if(Math.abs(dx)+Math.abs(dy)>.08*u)for(const end of tie.ends)end.strand.quiet=0;
    }
  }
  // Search a few transfers ahead, scoring the distance along each branch as well
  // as the remaining distance to the target. A route finishes at a real dock.
  function route(s,dir,target,u,bodyPoint){
    if(!links.has(s))return null;
    const start=dir===1?0:s.nodes.length-1;
    const queue=[{strand:s,index:start,dir,steps:[],length:0}],seen=new Map();
    let best=null,bestCost=Infinity,directGap=Infinity;
    for(let head=0;head<queue.length;head++){
      const state=queue[head],strand=state.strand;
      let length=state.length;
      for(let i=state.index;i>=0 && i<strand.nodes.length;i+=state.dir){
        if(i!==state.index){
          const a=strand.nodes[i],b=strand.nodes[i-state.dir];length+=Math.hypot(a.x-b.x,a.y-b.y);
        }
        if(target){
          const p=bodyPoint(strand,i),gap=Math.hypot(p.x-target.x,p.y-target.y);
          if(!state.steps.length)directGap=Math.min(directGap,gap);
          else if(gap+12*u<directGap && gap<42*u && gap+.15*length<bestCost){
            bestCost=gap+.15*length;best={steps:state.steps,gap,length,advantage:directGap-gap};
          }
        }else if(state.steps.length && (i===0 || i===strand.nodes.length-1) && i!==state.index){
          const cost=(strand.visits??0)*60*u+Math.abs(length-145*u);
          if(cost<bestCost){bestCost=cost;best={steps:state.steps,length};}
        }
        if(state.steps.length>=3)continue;
        for(const port of links.get(strand)??[]){
          if(port.index!==i)continue;
          const to=port.tie.ends.find(end=>end!==port);
          if(to.strand===s || state.steps.some(h=>h.to.strand===to.strand))continue;
          for(const nextDir of [1,-1]){
            if(!to.strand.nodes[to.index+nextDir])continue;
            const key=nextDir===1?'forward':'reverse',cost=length+5*u;
            const costs=seen.get(to)??{};
            if(cost>=(costs[key]??Infinity))continue;
            costs[key]=cost;seen.set(to,costs);
            const hop={from:port,to,dir:nextDir};
            queue.push({strand:to.strand,index:to.index,dir:nextDir,length:cost,steps:[...state.steps,hop]});
          }
        }
      }
    }
    return best;
  }
  function marks(u){
    const marks=[];
    for(const {nodes,weights} of ties){
      const x=nodes[0].x*weights[0]+nodes[1].x*weights[1],y=nodes[0].y*weights[0]+nodes[1].y*weights[1];
      marks.push({kind:4,nodes:[{x:x-1.25*u,y},{x,y:y-.8*u},{x:x+1.25*u,y}]});
    }
    return marks;
  }
  return {join,remove,settle,route,marks,connections:()=>Array.from(ties,t=>t.ends),joinPriority(w,points,threads){
    let rank=0;
    for(const s of threads){
      if(!s.end)continue;
      const hit=contact(points,s.nodes,w);
      if(!hit)continue;
      const t=hit.i-1+hit.t,q=hit.j-1+hit.q;
      if(t>.08 && t<points.length-1-.08 && q>.5 && q<s.nodes.length-1.5)return 2;
      rank=1;
    }
    return rank;
  },get size(){return ties.size;}};
}
