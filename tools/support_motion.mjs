import {edges} from '../dist/geometry.js';
// Compare two screenshot crops only when the box could be a modest translation.
const thumbnails = new WeakMap();
function pixels(box) {
  if (!thumbnails.has(box)){
    const hex=box.appearance;
    const values=typeof Buffer!=='undefined'?Buffer.from(hex,'hex'):
      Uint8Array.from({length:hex.length/2},(_,i)=>parseInt(hex.slice(i*2,i*2+2),16));
    thumbnails.set(box,values);
  }
  return thumbnails.get(box);
}

export function pairFeatures(a,b,width) {
  if (a.mode!=='solid'||b.mode!=='solid'||!a.appearance||!b.appearance) return null;
  const dx=(b.x1-a.x1)*960/width, dy=(b.y1-a.y1)*960/width;
  if (Math.hypot(dx,dy)>100) return null;
  const dw=Math.abs(Math.log((b.x2-b.x1)/(a.x2-a.x1)));
  const dh=Math.abs(Math.log((b.y2-b.y1)/(a.y2-a.y1)));
  if (dw>.30||dh>.32) return null;
  const before=pixels(a),after=pixels(b);
  if (!before.length||before.length!==after.length) return null;
  let error=0, changed=0;
  for(let i=0;i<before.length;i++) {
    const delta=Math.abs(before[i]-after[i]);
    error+=delta;
    if(delta>18) changed++;
  }
  return [1,Math.hypot(dx,dy)/40,dw*8,dh*8,error/(before.length*12),changed*4/before.length];
}

function rank(box,candidates,width,weights) {
  let best, first=-Infinity, second=-Infinity;
  for(const candidate of candidates) {
    const features=pairFeatures(box,candidate,width);
    if(!features) continue;
    const score=features.reduce((sum,x,i)=>sum+x*weights[i],0);
    if(score>first) { second=first; first=score; best=candidate; }
    else if(score>second) second=score;
  }
  return first>=1.5 && first-second>=1.0 ? best : null;
}

export function matchSupport(box,previous,current,width,weights) {
  const best=rank(box,current,width,weights);
  return best && rank(best,previous,width,weights)===box ? best : null;
}

export function supportRide(body,world,previous,current,width,weights) {
  if(!body.grounded) return null;
  const foot=(body.y+world.bodyHeight)/world.scale;
  const left=body.x/world.scale,right=(body.x+world.bodyWidth)/world.scale;
  let source, overlap=0;
  for(const box of previous) {
    if(box.mode!=='solid')continue;
    for(const edge of edges(box)){
      if(edge.axis!=='y' || edge.direction!==1 || Math.abs(edge.at-foot)>.05)continue;
      const span=Math.min(right,edge.max)-Math.max(left,edge.min);
      if(span>overlap){overlap=span;source=box;}
    }
  }
  if(!source) return null;
  const target=matchSupport(source,previous,current,width,weights);
  if(!target) return null;
  return {dx:(target.x1-source.x1)*world.scale,dy:(target.y1-source.y1)*world.scale,owner:target.id};
}
