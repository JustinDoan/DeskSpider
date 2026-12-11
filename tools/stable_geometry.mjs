const coords=['x1','y1','x2','y2'];

// The scanner sends four tile-local coordinates per tile. Within a changed
// tile the recorded rectangle can be smaller than the tile itself.
export function changedRegion(damage,width,height){
  if(!damage || damage.width!==width || damage.height!==height ||
     damage.tile!==32 || typeof damage.bounds!=='string')return null;
  const tile=damage.tile,cols=Math.ceil(width/tile),rows=Math.ceil(height/tile);
  const bytes=typeof Buffer!=='undefined'?Buffer.from(damage.bounds,'base64'):
    Uint8Array.from(atob(damage.bounds),c=>c.charCodeAt(0));
  if(bytes.length!==cols*rows*4)return null;
  return box=>{
    // Include both sides of the silhouette and allow for rounded model coordinates.
    const pad=Math.max(2,Math.ceil(width/960));
    const left=Math.max(0,box.x1-pad),right=Math.min(width,box.x2+pad+1);
    const top=Math.max(0,box.y1-pad),bottom=Math.min(height,box.y2+pad+1);
    for(let y=Math.floor(top/tile)*tile;y<bottom;y+=tile){
      for(let x=Math.floor(left/tile)*tile;x<right;x+=tile){
        const i=4*((y/tile)*cols+x/tile);
        if(bytes[i+3] && x+bytes[i]<right && x+bytes[i+2]>left &&
           y+bytes[i+1]<bottom && y+bytes[i+3]>top)return true;
      }
    }
    return false;
  };
}

export function stableGeometry(previous,proposals,width,accept,changed=null){
  const tolerance=Math.max(1,width/640);
  // A line can change material when only its neighboring wrap changes.
  // Re-evaluate the small source group on both sides of that transition.
  const dirtyGroups=changed?[...previous,...proposals].map(b=>b.sourceBounds).filter(b=>b && changed(b)):[];
  const dirty=b=>changed(b) || dirtyGroups.some(g=>b.x1>=g.x1-4 && b.x2<=g.x2+4 && b.y1>=g.y1-4 && b.y2<=g.y2+4);
  const frozen=[],active=[];
  for(const box of previous){
    if(changed && !dirty(box))frozen.push(box);
    else active.push(box);
  }
  const result=[...frozen],used=new Set();
  for(const box of proposals){
    // Reuse both positive and negative decisions in clean regions. A near
    // duplicate grazing a dirty boundary must not double a frozen collider.
    if(changed && (!dirty(box) || frozen.some(prior=>coords.every(k=>Math.abs(box[k]-prior[k])<=tolerance))))continue;
    let best,bestDelta=Infinity;
    for(const prior of active){
      if(used.has(prior) || box.mode!==prior.mode || box.type!==prior.type)continue;
      const delta=Math.max(...coords.map(k=>Math.abs(box[k]-prior[k])));
      if(delta>tolerance || delta>=bestDelta)continue;
      const intersection=Math.max(0,Math.min(box.x2,prior.x2)-Math.max(box.x1,prior.x1)) *
                         Math.max(0,Math.min(box.y2,prior.y2)-Math.max(box.y1,prior.y1));
      const area=(box.x2-box.x1)*(box.y2-box.y1)+(prior.x2-prior.x1)*(prior.y2-prior.y1);
      if(intersection<.65*(area-intersection))continue;
      best=prior;bestDelta=delta;
    }
    if(best){
      used.add(best);
      // Keep the identity of the collider and refresh its support-tracking crop.
      const sameOutline=box.outline?.length===best.outline?.length && (!box.outline || box.outline.every(([x,y],i)=>
        Math.abs(x-best.outline[i][0])*(best.x2-best.x1)/1000<=tolerance &&
        Math.abs(y-best.outline[i][1])*(best.y2-best.y1)/1000<=tolerance));
      if(box.appearance || box.sourceBounds || best.sourceBounds || !sameOutline){
        const next={...box,id:best.id,x1:best.x1,y1:best.y1,x2:best.x2,y2:best.y2};
        if(sameOutline && best.outline)next.outline=best.outline;
        result.push(next);
      }else result.push(best);
    } else if(box.confidence>=accept)result.push(box);
  }
  return result;
}

// Compare scanner-cleaned pixels to detect when a new web site is still changing.
// Repeated scrolling or playback also counts, while sparse cursor/caret
// updates stay below the noise floor even if they continue indefinitely.
export function sceneActivity(){
  let accumulated=0,last=0;
  return (fraction,now)=>{
    accumulated=accumulated*Math.exp(-Math.max(0,now-last)/6000)+Math.max(0,fraction-.012);
    last=now;
    if(fraction<.065 && accumulated<.09)return false;
    accumulated=0;
    return true;
  };
}
