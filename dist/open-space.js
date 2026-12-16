// A jump can pass up through a text baseline. A permanent bridge should
// respect that same line in either construction direction.
import {firstContact} from './runner.js';

export function clearSpan(w,a,b,start=true,end=true){
  const probe={cells:w.cells,bodyWidth:0,bodyHeight:0};
  const dx=b.x-a.x,dy=b.y-a.y;
  const lo=start?.00002:0,hi=end?.99998:1;
  return !firstContact(probe,{x:a.x+lo*dx,y:a.y+lo*dy},(hi-lo)*dx,(hi-lo)*dy) &&
    !firstContact(probe,{x:a.x+hi*dx,y:a.y+hi*dy},(lo-hi)*dx,(lo-hi)*dy);
}

// Find wide gutters and pockets between UI elements. The grid only proposes
// survey windows. Docks and line of sight still use exact collision edges.
export function openings(w,area){
  const u=w.bodyHeight/13,step=16*u;
  const cols=Math.ceil((area.x2-area.x1)/step),rows=Math.ceil((area.y2-area.y1)/step);
  const mask=new Uint8Array(cols*rows);
  function mark(l,t,r,b){
    if(r<=area.x1 || l>=area.x2 || b<=area.y1 || t>=area.y2)return;
    const x=Math.max(0,Math.floor((l-area.x1)/step)),end=Math.min(cols,Math.floor((r-area.x1)/step)+1);
    for(let y=Math.max(0,Math.floor((t-area.y1)/step));y<rows && y*step<=b-area.y1;y++)
      mask.fill(1,y*cols+x,y*cols+end);
  }
  for(const rect of w.solids)mark(...rect);
  for(const e of [...w.supports,...w.clingEdges]){
    if(e.axis==='x')mark(e.at,e.min,e.at,e.max);
    else mark(e.min,e.at,e.max,e.at);
  }
  if(!mask.includes(1))return [];
  const heights=new Uint16Array(cols+1),choices=[];
  // At each row a monotone stack enumerates maximal histogram rectangles.
  for(let y=0;y<rows;y++){
    const stack=[];
    for(let x=0;x<=cols;x++){
      if(x<cols)heights[x]=mask[y*cols+x]?0:heights[x]+1;
      while(stack.length && heights[stack.at(-1)]>heights[x]){
        const h=heights[stack.pop()],left=(stack.at(-1)??-1)+1;
        if(h<4 || x-left<4)continue;
        choices.push({l:left,t:y+1-h,r:x,b:y+1,size:h*(x-left)});
      }
      stack.push(x);
    }
  }
  const picked=[];
  for(const p of choices.sort((a,b)=>b.size-a.size)){
    if(picked.some(q=>Math.max(0,Math.min(q.r,p.r)-Math.max(q.l,p.l))*
      Math.max(0,Math.min(q.b,p.b)-Math.max(q.t,p.t))>.6*p.size))continue;
    picked.push(p);
    if(picked.length===6)break;
  }
  // Include the surfaces that bound the opening as possible anchors.
  return picked.map(p=>({x1:Math.max(area.x1,area.x1+(p.l-1)*step),
    y1:Math.max(area.y1,area.y1+(p.t-1)*step),x2:Math.min(area.x2,area.x1+(p.r+1)*step),
    y2:Math.min(area.y2,area.y1+(p.b+1)*step)}));
}

// Bound the movement of a bead on the side of the surface where it was
// attached. This keeps sag, junction forces and a rider's load from pushing
// a bead through a ledge even if its previous position already penetrated it.
export function bindBridge(w,s){
  const margin=9*w.bodyHeight/13,pad=.002*w.bodyHeight/13;
  const edges=[...w.supports,...w.clingEdges];
  for(const [i,p] of s.nodes.entries()){
    if(p.pinned)continue;
    p.left=p.top=-Infinity;p.right=p.bottom=Infinity;
    for(const e of edges){
      const vertical=e.axis==='x',v=vertical?p.y:p.x;
      if(v<e.min-margin || v>e.max+margin)continue;
      // Keep a segment that skirts the tip of a text line on the same
      // side of the tip, even when its two beads sag by different amounts.
      if(e.oneWayFloor){
        for(const q of [s.nodes[i-1],s.nodes[i+1]]){
          if(!q || (p.y-e.at)*(q.y-e.at)>0)continue;
          if(v>e.max && q.x>e.max)p.left=Math.max(p.left,e.max+pad);
          if(v<e.min && q.x<e.min)p.right=Math.min(p.right,e.min-pad);
          // One bead can be over the text while its neighbor is outside.
          // Preserve a separating line parallel to the original segment.
          // Split its clearance between horizontal drift and vertical sag.
          if(q.y===p.y)continue;
          const slope=(q.x-p.x)/(q.y-p.y),cross=p.x+(e.at-p.y)*slope;
          const side=cross>e.max?1:cross<e.min?-1:0;
          if(!side)continue;
          const tip=side>0?e.max:e.min;
          if((p.x-tip)*(q.x-tip)>0)continue;
          const slack=Math.max(0,Math.abs(cross-tip)-pad)*.5;
          if(side>0)p.left=Math.max(p.left,p.x-slack);
          else p.right=Math.min(p.right,p.x+slack);
          if(side*slope>0)p.bottom=Math.min(p.bottom,p.y+slack/Math.abs(slope));
          if(side*slope<0)p.top=Math.max(p.top,p.y-slack/Math.abs(slope));
        }
      }
      if(vertical){
        if(p.x<e.at || p.x===e.at && e.direction>0)p.right=Math.min(p.right,e.at-pad);
        else if(p.x>e.at || e.direction<0)p.left=Math.max(p.left,e.at+pad);
      }else{
        if(p.y<e.at || p.y===e.at && e.direction>0)p.bottom=Math.min(p.bottom,e.at-pad);
        else if(p.y>e.at || e.direction<0)p.top=Math.max(p.top,e.at+pad);
      }
    }
  }
}

export function constrainBridge(p){
  if(p.left===undefined)return;
  p.x=Math.max(p.left,Math.min(p.right,p.x));
  p.y=Math.max(p.top,Math.min(p.bottom,p.y));
}
