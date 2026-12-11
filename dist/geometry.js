export const colors = { floor: '#c3ed87', wall: '#fcae9e', box: '#f4ce76' };
export const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
export const sides = ['top', 'right', 'bottom', 'left'];

export function shape(type, id, start, end, mode = 'solid') {
  const x1 = Math.min(start.x, end.x);
  const x2 = Math.max(start.x, end.x);
  const y1 = Math.min(start.y, end.y);
  const y2 = Math.max(start.y, end.y);
  if (type === 'floor') return { id, type, x1, x2, y1: start.y, y2: start.y };
  if (type === 'wall') return { id, type, x1: start.x, x2: start.x, y1, y2 };
  return { id, type, x1, x2, y1, y2, mode, sides: [] };
}

export function valid(label) {
  return (label.type === 'wall' || label.x2 - label.x1 >= 3) &&
    (label.type === 'floor' || label.y2 - label.y1 >= 3);
}

export function hit(label, point, distance) {
  const { x1, x2, y1, y2, type } = label;
  if (point.x < x1 - distance || point.x > x2 + distance ||
      point.y < y1 - distance || point.y > y2 + distance) return false;
  if (type !== 'box') return true;
  if(label.outline)return edges(label).some(e=>{
    const [cross,along]=e.axis==='x'?[point.x,point.y]:[point.y,point.x];
    return Math.abs(cross-e.at)<=distance && along>=e.min-distance && along<=e.max+distance;
  });
  return Math.min(Math.abs(point.x - x1), Math.abs(point.x - x2),
    Math.abs(point.y - y1), Math.abs(point.y - y2)) <= distance;
}

// Outline coordinates are thousandths of the parent box, so label moves and
// resizes keep every corner aligned. Old box labels have no outline field.
export function outlinePoints(label) {
  return label.outline.map(([x,y])=>[label.x1+x*(label.x2-label.x1)/1000,label.y1+y*(label.y2-label.y1)/1000]);
}

export function validOutline(points) {
  if(!Array.isArray(points) || points.length<4 || points.length>64 ||
     points.some(p=>!Array.isArray(p) || p.length!==2 || p.some(v=>!Number.isInteger(v) || v<0 || v>1000)))return false;
  const segments=points.map(([x,y],i)=>{
    const [u,v]=points[(i+1)%points.length];
    return {vertical:x===u,horizontal:y===v,l:Math.min(x,u),r:Math.max(x,u),t:Math.min(y,v),b:Math.max(y,v)};
  });
  for(let i=0;i<segments.length;i++){
    const a=segments[i];
    if(a.vertical===a.horizontal || a.vertical===segments[(i+1)%segments.length].vertical)return false;
    for(let j=i+2;j<segments.length;j++){
      if(i===0 && j===segments.length-1)continue;
      const b=segments[j];
      if(a.l<=b.r && a.r>=b.l && a.t<=b.b && a.b>=b.t)return false;
    }
  }
  return [0,1].every(axis=>Math.min(...points.map(p=>p[axis]))===0 && Math.max(...points.map(p=>p[axis]))===1000);
}

// Use the polygon perimeter for contacts. Horizontal slices supply filled
// volumes to spawn, line-of-sight, pickup and navigation queries.
export function solidRects(label) {
  if(label.type!=='box' || label.mode!=='solid')return [];
  if(!label.outline)return [[label.x1,label.y1,label.x2,label.y2]];
  const points=outlinePoints(label),levels=[...new Set(points.map(p=>p[1]))].sort((a,b)=>a-b),rects=[];
  for(let i=1;i<levels.length;i++){
    const top=levels[i-1],bottom=levels[i],y=(top+bottom)/2,xs=[];
    points.forEach(([x,a],j)=>{
      const [u,b]=points[(j+1)%points.length];
      if(x===u && Math.min(a,b)<y && y<Math.max(a,b))xs.push(x);
    });
    xs.sort((a,b)=>a-b);
    for(let j=0;j<xs.length;j+=2)rects.push([xs[j],top,xs[j+1],bottom]);
  }
  return rects;
}

export function edges(label) {
  const { x1, x2, y1, y2, type, mode } = label;
  if (type === 'floor') return [{ axis: 'y', at: y1, min: x1, max: x2, direction: 1 }];
  if (type === 'wall') return [{ axis: 'x', at: x1, min: y1, max: y2, direction: 0 }];
  if(label.outline && mode==='solid'){
    const points=outlinePoints(label);
    const winding=Math.sign(points.reduce((s,[x,y],i)=>{
      const [u,v]=points[(i+1)%points.length];return s+x*v-u*y;
    },0));
    return points.map(([x,y],i)=>{
      const [u,v]=points[(i+1)%points.length];
      return y===v?{axis:'y',at:y,min:Math.min(x,u),max:Math.max(x,u),direction:winding*Math.sign(u-x)}
        :{axis:'x',at:x,min:Math.min(y,v),max:Math.max(y,v),direction:winding*Math.sign(y-v)};
    });
  }
  const outline = {
    top: { axis: 'y', at: y1, min: x1, max: x2, direction: 1 },
    right: { axis: 'x', at: x2, min: y1, max: y2, direction: -1 },
    bottom: { axis: 'y', at: y2, min: x1, max: x2, direction: -1 },
    left: { axis: 'x', at: x1, min: y1, max: y2, direction: 1 },
  };
  if (mode === 'solid') return Object.values(outline);
  return label.sides.map(side => ({ ...outline[side], direction: 0 }));
}

export function spawn(x, y, item) {
  const scale = Math.min(item.width, item.height) / 540;
  const w = 15 * scale, h = 22 * scale;
  const left = clamp(x - w / 2, 0, item.width - w);
  const top = clamp(y - h / 2, 0, item.height - h);
  const blocked = item.labels.some(label=>solidRects(label).some(([l,t,r,b])=>left+w>l && left<r && top+h>t && top<b));
  if (blocked) return null;
  return { x: left, y: top, w, h, scale, vx: 0, vy: 0, grounded: false, wall: 0, kickTime: 0 };
}

export function walk(player, geometry, item, move, jump, dt) {
  const { w, h, scale } = player;
  if (jump && (player.grounded || player.wall)) {
    player.vy = -420 * scale;
    if (!player.grounded) {
      player.kickTime = 0.16;
      player.vx = -player.wall * 290 * scale;
    }
  }
  player.kickTime = Math.max(0, player.kickTime - dt);
  if (!player.kickTime) player.vx = move * 215 * scale;
  player.vy = Math.min(820 * scale, player.vy + 1080 * scale * dt);
  player.wall = 0;
  player.grounded = false;

  function axisMove(axis, length, cross, crossLength, delta) {
    if (!delta) return false;
    const sign = Math.sign(delta);
    const front = player[axis] + (sign > 0 ? length : 0);
    let next = front + delta;
    let collision = false;
    for (const edge of geometry) {
      if (edge.axis !== axis || (edge.direction && edge.direction !== sign) ||
          cross + crossLength <= edge.min || cross >= edge.max) continue;
      if ((edge.at - front) * sign >= -0.00001 && (edge.at - next) * sign <= 0) {
        next = edge.at;
        collision = true;
      }
    }
    player[axis] = next - (sign > 0 ? length : 0);
    return collision;
  }

  if (axisMove('x', w, player.y, h, player.vx * dt)) {
    player.wall = Math.sign(player.vx);
    player.vx = 0;
  }
  if (axisMove('y', h, player.x, w, player.vy * dt)) {
    player.grounded = player.vy > 0;
    player.vy = 0;
  }
  player.x = clamp(player.x, 0, item.width - w);
  if (player.y < 0) { player.y = 0; player.vy = 0; }
}

export function exampleScene() {
  const canvas = document.createElement('canvas');
  canvas.width = 940;
  canvas.height = 560;
  const context = canvas.getContext('2d');
  const rect = (x, y, w, h, color) => {
    context.fillStyle = color;
    context.fillRect(x, y, w, h);
  };
  const caption = (x, y, value, color = '#e4ebf6', size = 14) => {
    context.fillStyle = color;
    context.font = size + 'px Segoe UI, sans-serif';
    context.fillText(value, x, y);
  };
  const wallpaper = context.createLinearGradient(0, 0, 940, 560);
  wallpaper.addColorStop(0, '#26375c');
  wallpaper.addColorStop(1, '#10172e');
  rect(0, 0, 940, 560, wallpaper);
  rect(50, 46, 745, 447, '#101521');
  rect(55, 50, 735, 438, '#202a3a');
  rect(55, 50, 735, 38, '#151e2d');
  caption(70, 74, 'Project workspace');
  caption(720, 74, '−   □   ×');
  rect(55, 88, 160, 400, '#192333');
  caption(71, 119, 'Files', '#d4e5f6');
  for (const [index, entry] of ['Overview', 'Images', 'Layouts', 'Exports'].entries()) {
    if (index === 1) rect(67, 157, 129, 26, '#334764');
    caption(78, 146 + index * 29, entry, '#aebed5');
  }
  rect(215, 88, 575, 45, '#344563');
  caption(233, 114, 'Images                 Filter              Sort by date');
  rect(251, 207, 155, 99, '#415d7c');
  rect(426, 236, 133, 87, '#3b5578');
  rect(251, 362, 308, 75, '#151f2d');
  caption(263, 386, 'Recently opened', '#cadbf0');
  rect(265, 402, 150, 4, '#526783');
  rect(265, 414, 95, 4, '#526783');
  rect(580, 301, 301, 151, '#090e1b');
  rect(594, 293, 282, 150, '#394663');
  rect(594, 293, 282, 31, '#28334d');
  caption(608, 315, 'Export settings');
  caption(613, 353, 'Image format', '#d3ddef');
  rect(610, 366, 247, 28, '#172136');
  caption(622, 385, 'PNG');
  rect(773, 406, 85, 24, '#536fa1');
  caption(790, 423, 'Export');
  rect(0, 526, 940, 34, '#121a2a');
  caption(19, 548, 'Desktop', '#b9c6d9');
  caption(865, 548, '9:42 AM', '#b9c6d9');

  function annotation(type, x1, y1, x2, y2, mode, blocked = []) {
    const result = shape(type, crypto.randomUUID(), { x: x1, y: y1 }, { x: x2, y: y2 }, mode);
    if (type === 'box') result.sides = blocked;
    return result;
  }
  return {
    image: canvas,
    item: {
      id: 'demo', filename: 'Sample workspace', width: canvas.width, height: canvas.height,
      labels: [
        annotation('box', 215, 133, 790, 488, 'enterable', ['left', 'bottom']),
        annotation('floor', 251, 207, 406, 207),
        annotation('floor', 426, 236, 559, 236),
        annotation('floor', 251, 362, 559, 362),
        annotation('box', 594, 293, 876, 443, 'solid'),
        annotation('wall', 406, 207, 406, 306),
        annotation('floor', 0, 526, 940, 526),
      ],
    },
  };
}
