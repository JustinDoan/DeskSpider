import {LEFT, RIGHT, JUMP, CUT_JUMP} from './controls.js';
import {touchesCoin} from './coins.js';
import {pixelCanvas} from './pixels.js';

const ink=1, umber=2, cinnamon=3, copper=4, tawny=5;
const buff=6, ivory=7, night=8, coal=9, glint=10, rose=11, moss=12;
const palette=[0,0x352b35,0x66414a,0x99584c,0xc57a54,0xe5a570,
  0xe9c39a,0xffe8ba,0x3f454b,0x282c36,0xfff8d8,0xc88075,0x9bad98];

// The same hook runs in live input, route search, and command replay. Airspeed
// supplies lift; opening the membrane slows an existing fall over several ticks.
function beforeMove(w,b,controls,dt){
  b.gliding=false;
  if(b.grounded || b.wall || b.vy<0)return;
  const steer=Number(Boolean(controls&RIGHT))-Number(Boolean(controls&LEFT));
  if(!steer || steer*b.vx<w.speed*.40)return;
  b.gliding=true;
  const reserve=Math.min(1,Math.abs(b.vx)/w.speed);
  const sink=w.speed*(.75-.37*reserve);
  if(b.vy>sink)b.vy=Math.max(sink,b.vy-w.gravity*3.2*dt);
}

// Test a launch and a walk-off using the shared swept physics. The approach
// lets go while there is still room to brake, folding the membranes for landing.
function directRoute(w,start,target,step){
  const half=w.bodyWidth/2, feet=start.y+w.bodyHeight, dx=target.x-start.x-half;
  const rise=feet-target.y, isCoin=target.coinId!=null;
  if(Math.abs(dx)<42 || Math.abs(dx)>w.speed*3.4 || start.wall ||
     start.grounded && rise>w.jump*w.jump/(2*w.gravity)+w.bodyHeight+4)return null;
  const horizon=Math.min(590,Math.ceil((Math.abs(dx)/w.speed+1.35)*144));
  const launches=!start.grounded?['air']:rise<15?['drop','jump','low']:['jump','low'];
  let best=null;
  for(const launch of launches){
    const b={...start},commands=[],trace=[];
    let airborne=!b.grounded,deployed=0;
    for(let i=0;i<horizon && (!best || i<best.commands.length);i++){
      const delta=target.x-b.x-half;
      const braking=b.vx*b.vx/(2*w.speed*(b.grounded?18:5));
      const coast=Math.sign(b.vx)===Math.sign(delta) && Math.abs(delta)<=braking+1.5;
      let command=coast || Math.abs(delta)<1.5?0:delta>0?RIGHT:LEFT;
      if(i===0&&(launch==='jump'||launch==='low'))command|=JUMP;
      if(i===12&&launch==='low')command|=CUT_JUMP;
      step(w,b,command);
      commands.push(command);
      if(i%6===0)trace.push([b.x+half,b.y+w.bodyHeight/2]);
      if(!b.grounded)airborne=true;
      if(b.gliding && !b.grounded && !b.wall)deployed++;
      const landed=airborne&&b.grounded;
      const reached=isCoin?touchesCoin(w,b,target):landed &&
        Math.abs(b.y+w.bodyHeight-target.y)<=4 && Math.abs(b.x+half-target.x)<=14;
      if(reached && deployed>=3){
        best={commands,trace,reached:true,navigation:'glide',expanded:0,destination:target,
          landing:{x:b.x+half,y:b.y+w.bodyHeight}};
        break;
      }
      if(landed || b.wall || !airborne && Math.abs(delta)<3 ||
         b.vy>0 && b.y>target.y+w.bodyHeight)break;
    }
  }
  return best;
}

// Art is authored facing right and reflected once per pose. Coordinates are
// local sprite pixels; both the grip and the rear feet use the shared foot anchor.
function head(p,x,y,blink,profile=false){
  const shift=points=>points.map(([a,b])=>[x+a,y+b]);
  const mask=(points,c)=>p.poly(shift(points),c);
  mask([[0,2],[0,-2],[2,-4],[4,-4],[6,-2],[6,0],[8,-1],[9,-4],[11,-4],[13,-2],[13,1],
    [14,1],[14,4],[17,5],[17,7],[14,8],[10,11],[3,10],[-1,7]],ink);
  mask([[1,2],[1,-1],[2,-3],[4,-3],[5,-1],[5,1],[9,0],[10,-3],[11,-3],[12,-1],[12,1],
    [14,3],[13,6],[14,7],[10,9],[4,9],[1,6]],copper);
  mask([[2,0],[2,-2],[4,-2],[4,0]],rose);
  mask([[0,3],[2,1],[4,1],[3,5],[1,7]],umber);
  mask([[3,7],[6,5],[10,6],[13,5],[16,5],[15,7],[11,8],[9,10],[5,9]],ivory);
  p.line(x+7,y,x+10,y-1,tawny);
  if(!profile) p.dot(x+5,y+3,umber);
  if(blink){p.line(x+8,y+4,x+12,y+4,umber);}
  else{
    p.ellipse(x+10,y+3,3,3,umber);
    p.ellipse(x+10,y+3,2,2,coal);
    p.dot(x+9,y+2,glint);
    p.dot(x+11,y+5,moss);
  }
  p.rect(x+15,y+4,2,2,coal);
  p.dot(x+12,y+8,umber);
}

function tail(p,points){
  // Build the plume in layers so joints stay soft while the outline remains
  // continuous. The narrow cream tuft trails behind the broadest section.
  const last=points.length-1;
  for(const layer of [0,1,2]){
    for(let i=1;i<=last;i++){
      const [ax,ay]=points[i-1],[bx,by]=points[i];
      const width=i===1?4:i===last?5:i===last-1?9:7;
      if(layer===2){
        if(i>1)p.line(ax,ay-1,bx,by-1,i===last?ivory:i===last-1?buff:tawny,2);
        continue;
      }
      const radius=(width-1)/2-layer, color=layer===0?ink:i===last?buff:i===last-1?tawny:cinnamon;
      p.line(ax,ay,bx,by,color,width-2*layer);
      p.ellipse(bx,by,radius,radius,color);
    }
  }
}

function resting(p,phase,blink,alert){
  const up=alert?2:phase===1?1:0;
  const tip=phase===1?-2:0;
  tail(p,[[22,32],[15,33],[10,30],[7,25],[7,20+tip],[10,16+tip],[13,16+tip]]);
  p.poly([[14,31],[15,25],[18,21],[23,20],[26,16-up],[31,18-up],[33,24],
    [30,29],[31,33],[28,35],[16,35]],ink);
  p.poly([[15,31],[17,25],[20,22],[24,21],[26,18-up],[30,19-up],[31,24],
    [28,29],[28,32],[25,34],[17,34]],cinnamon);
  p.poly([[22,23],[25,20],[30,20],[31,24],[28,31],[24,33],[22,30]],buff);
  p.ellipse(20,29,5,4,copper);
  p.line(17,28,20,25,tawny);
  p.line(21,32,17,34,umber,2);
  p.line(24,32,27,34,ink,2);
  p.line(26,34,30,34,buff,2);
  p.line(18,35,22,35,ink);p.line(27,35,31,35,ink);
  head(p,22,16-up,blink);
  p.line(27,26-up,30,27-up,umber,3);
  p.line(28,26-up,31,25-up,tawny,2);
  if(alert)p.dot(32,24-up,ivory);
}

function stride(p,phase,rising){
  const bob=rising?-3:phase%2;
  const stretch=rising?3:[3,1,-1,1][phase];
  tail(p,[[18,26+bob],[12,25+bob],[8,22+bob],[5,17+bob],[6,13+bob]]);
  p.poly([[13,24+bob],[17,20+bob],[22,19+bob],[26,17+bob],[33,20+bob],
    [33,25+bob],[28,30+bob],[17,30+bob],[13,28+bob]],ink);
  p.poly([[14,24+bob],[18,21+bob],[24,20+bob],[28,19+bob],[31,21+bob],
    [31,25+bob],[25,28+bob],[17,28+bob],[14,27+bob]],copper);
  p.line(17,23+bob,23,21+bob,tawny);
  p.line(20,28+bob,28,26+bob,buff,2);
  const rear=[16-stretch, rising?29:34],front=[28+stretch, rising?24:33];
  p.line(19,27+bob,...rear,ink,3);p.line(19,27+bob,...rear,cinnamon);
  p.line(...rear,rear[0]-2,rear[1],buff,2);
  p.line(27,26+bob,...front,ink,3);p.line(27,26+bob,...front,tawny);
  p.dot(front[0]+1,front[1],ivory);
  head(p,23,16+bob,false,true);
}

function soaring(p,phase){
  // Two membranes at different angles keep the silhouette legible from the side.
  const lift=phase===1?1:0;
  tail(p,[[16,25],[12,26],[8,24],[5,21],[4,17-lift]]);
  p.poly([[15,24],[11,13-lift],[15,15],[21,15],[27,12],[35,5-lift],[35,12],[33,16],
    [31,20],[28,25],[20,28]],ink);
  p.poly([[15,24],[13,15-lift],[19,17],[26,15],[34,7-lift],[34,11],[32,16],
    [28,20],[25,25],[19,26]],cinnamon);
  p.line(14,15-lift,18,18,copper);p.line(29,15,33,9-lift,tawny);
  p.poly([[12,26],[16,22],[24,19],[31,17],[36,18],[36,23],[31,27],
    [22,30],[15,29]],ink);
  p.poly([[14,26],[18,23],[25,21],[31,19],[34,20],[32,24],[24,28],[16,28]],copper);
  p.line(16,26,26,22,tawny,2);
  // Cream near membrane sweeps from the extended ankle to the wrist.
  p.poly([[8,37+lift],[14,29],[20,26],[29,24],[38,27],[43,33+lift],
    [34,31],[28,32],[22,32],[15,34]],ink);
  p.poly([[11,34+lift],[16,29],[23,27],[29,25],[36,28],[40,31+lift],
    [32,29],[25,31],[18,32]],buff);
  p.line(15,30,23,27,ivory);p.line(30,26,36,27,tawny);
  p.dot(8,37+lift,umber);p.rect(41,32+lift,3,2,umber);
  head(p,24,15,false,true);
}

function folded(p,phase,cling){
  const dy=phase===1?1:0;
  tail(p,[[19,31],[14,29],[11,24],[10,18],[13,13+dy],[16,12+dy]]);
  p.poly([[17,31],[18,23],[23,19],[27,19],[31,24],[28,30],[25,34],[19,34]],ink);
  p.poly([[18,30],[20,24],[24,20],[27,20],[29,24],[27,30],[24,32],[20,33]],copper);
  p.poly([[22,26],[26,23],[28,24],[25,31],[23,32]],buff);
  head(p,21,14+dy,false,true);
  p.line(21,31,cling?29:22,34,ink,3);
  p.line(22,31,cling?29:22,33,tawny,2);
  p.line(28,25,cling?33:31,cling?21:29,ink,3);
  p.line(29,24,cling?33:31,cling?21:28,buff,2);
}

const frames=new Map();
function art(pose,phase,face){
  const key=pose*16+phase*2+Number(face<0);
  if(frames.has(key))return frames.get(key);
  if(face<0){
    const right=art(pose,phase,1), left=new Uint8Array(right.length);
    for(let y=0;y<48;y++)for(let x=0;x<48;x++)left[y*48+x]=right[y*48+47-x];
    frames.set(key,left);
    return left;
  }
  const p=pixelCanvas();
  if(pose<3)resting(p,phase,pose===1,pose===2);
  else if(pose===3||pose===4)stride(p,phase,pose===4);
  else if(pose===5)soaring(p,phase);
  else folded(p,phase,pose===7);
  frames.set(key,p.pixels);
  return p.pixels;
}

function create(){
  return {frame(w,b,now,pointer){
    const phase=Math.floor(now/390)%2;
    const face=b.wall&&!b.grounded?b.wall:b.facing;
    if(!b.grounded){
      if(b.wall)return art(7,phase,face);
      if(b.vy<0)return art(4,0,face);
      return art(b.gliding?5:6,phase,face);
    }
    if(Math.abs(b.vx)>8)return art(3,Math.floor(Math.abs(b.x)/4)%4,face);
    const dx=pointer?pointer.x-b.x-w.bodyWidth/2:Infinity;
    const near=pointer && Math.hypot(dx,pointer.y-b.y-w.bodyHeight/2)<w.bodyWidth*3;
    return art(near?2:now%3370<130?1:0,phase,near?(dx<0?-1:1):face);
  }};
}

export const glider={
  id:'glider',name:'Kite',label:'Kite the flying squirrel',
  tip:'Steer forward on the way down to open the gliding membranes. Release or reverse to fold them and drop.',
  speed:148,jump:383,bodyWidth:18,bodyHeight:17,palette,create,beforeMove,directRoute
};
