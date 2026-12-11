import {LEFT, RIGHT, JUMP, CLIMB} from './controls.js';
import {pixelCanvas} from './pixels.js';

// Coral flapjack octopus. Coordinates in the raster are offsets from the
// middle of its feet. Feet stay in world space while the mantle travels.
const INK=1, DEEP=2, PLUM=3, CORAL=4, ROSE=5, APRICOT=6;
const PEARL=7, MINT=8, IRIS=9, PUPIL=10;
const palette=[0,0x302239,0x5c3756,0x965474,0xd87181,0xef9290,0xffb392,
  0xffe9ca,0x9de4cf,0x6da8ad,0x2c3146];
const toes=[-16,11,-7,17,-12,5,-3,13];
const roots=[-5,3,-3,6,-6,2,-2,5];
const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));
const mix=(a,b,t)=>a+(b-a)*t;

// Compare the candidate to the arm's root as well as the intended footfall.
// Clamping to the actual span keeps the outer arms on a narrow icon.
function surface(edges,axis,rx,ry,tx,ty,size,wallDirection=0){
  let nearest=null, best=Infinity;
  const vertical=axis==='x',reach=17*size;
  for(const e of edges){
    if(vertical && e.direction && e.direction!==wallDirection)continue;
    const along=vertical?ty:tx;
    const a=clamp(along,e.min,e.max);
    const x=vertical?e.at:a, y=vertical?a:e.at;
    if(vertical && (x-rx)*wallDirection < -size)continue;
    if(!vertical && y<ry-2*size)continue;
    const rootGap=(x-rx)**2+(y-ry)**2;
    if(rootGap>reach*reach)continue;
    const error=(x-tx)**2+(y-ty)**2;
    if(error>=best || error>90*size*size)continue;
    best=error;nearest={x,y,axis};
  }
  return nearest;
}

function newArm(){
  return {x:0,y:0,plant:null,depart:null,goal:null,until:0};
}

function moveArm(arm,i,world,b,m,now){
  const s=m.size,side=Math.sign(toes[i]),wall=b.wall&&!b.grounded?b.wall:0;
  const rootX=m.cx+s*roots[i], rootY=m.feet-s*(7.5+(i%3)*.6);
  const stride=wall?m.dy:m.dx;
  const drive=Math.abs(stride)>.07;
  const tx=wall?m.cx+wall*world.bodyWidth/2:m.cx+s*(toes[i]+(drive?Math.sign(stride)*3:0));
  const ty=wall?m.feet+s*(-11+toes[i]*.74+(drive?Math.sign(stride)*3:0)):m.feet;
  const edges=wall?m.walls:world.supports,axis=wall?'x':'y';
  const pulling=Boolean(wall||b.grounded);

  // Detach if the contact is gone or the body has pulled past this foot.
  if(arm.plant){
    const stretch=Math.hypot(rootX-arm.plant.x,rootY-arm.plant.y)/s;
    const travel=wall?Math.abs(arm.plant.y-ty)/s:Math.abs(arm.plant.x-tx)/s;
    const phase=(m.travel/16+i*.381966)%1;
    if(!pulling || arm.plant.axis!==axis || stretch>17.5 || drive&&travel>5&&phase<.37){
      arm.plant=null;arm.goal=null;arm.depart={x:arm.x,y:arm.y};
    }
  }
  if(arm.plant){
    arm.x=arm.plant.x;arm.y=arm.plant.y;return;
  }

  if(pulling && (!arm.goal || arm.goal.axis!==axis)){
    arm.goal=surface(edges,axis,rootX,rootY,tx,ty,s,wall);
    if(arm.goal){
      arm.until=now+(m.snap?0:drive?66:95);
      arm.depart??={x:arm.x,y:arm.y};
    }
  }
  if(pulling && arm.goal){
    const duration=drive?66:95;
    const t=clamp(1-(arm.until-now)/duration,0,1);
    const arc=Math.sin(t*Math.PI)*3.1*s;
    arm.x=mix(arm.depart.x,arm.goal.x,t)-(wall?wall*arc:0);
    arm.y=mix(arm.depart.y,arm.goal.y,t)-(wall?0:arc);
    if(t>=1){arm.plant=arm.goal;arm.goal=null;arm.depart=null;}
    return;
  }

  // Free arms stream back in a jet and curl toward the belly on descent.
  const wave=Math.sin(now*.009+i*1.9);
  const drag=clamp(b.vx/world.speed,-1,1);
  const up=clamp(-b.vy/world.jump,-1,1);
  const dx=side*(9+3*Math.sin(i+now*.004)) - 5*drag;
  const dy=wall?-10+wave*3:pulling?-3-(i%3):3+up*5+wave*2-Math.abs(toes[i])*.28;
  arm.x=m.cx+dx*s;arm.y=m.feet+dy*s;
  arm.goal=null;arm.depart=null;
}

// Analytic two-link inverse kinematics. Interpolating the bend between two
// shorter strokes gives each soft arm a taper while keeping the tip exact.
function drawArm(c,i,arm,m,rear){
  const side=Math.sign(toes[i]);
  const rx=24+roots[i],ry=28-(i%3)*.6+m.bob;
  const tx=24+(arm.x-m.cx)/m.size,ty=36+(arm.y-m.feet)/m.size;
  const dx=tx-rx,dy=ty-ry,d=Math.max(.01,Math.hypot(dx,dy));
  const bend=Math.sqrt(Math.max(0,8.7**2-d*d*.25));
  let kx=(rx+tx)*.5+side*dy/d*bend, ky=(ry+ty)*.5-side*dx/d*bend;
  if(arm.plant?.axis==='x')kx=arm.plant.x<m.cx?Math.max(tx+1,kx):Math.min(tx-1,kx);
  if(arm.plant?.axis==='y')ky=Math.min(ky,ty-1);
  const x1=(rx+kx)*.5,y1=(ry+ky)*.5,x2=(kx+tx)*.5,y2=(ky+ty)*.5;
  const ax=(x1+2*kx+x2)/4,ay=(y1+2*ky+y2)/4;
  const outer=rear?DEEP:INK, skin=rear?PLUM:CORAL;
  // The floor contact's outline is one pixel high so its footprint ends at the ledge.
  c.line(rx,ry,x1,y1,outer,5);c.line(x1,y1,ax,ay,outer,4);
  c.line(ax,ay,x2,y2,outer,3);c.line(x2,y2,tx,ty-.7,outer,2);
  c.line(rx,ry,x1,y1,skin,3);c.line(x1,y1,ax,ay,skin,3);
  c.line(ax,ay,x2,y2,skin,1);c.line(x2,y2,tx,ty-.8,skin,1);
  if(!rear){
    c.dot(ax,ay+.5,APRICOT);c.dot(x2,y2,PEARL);
    if(!arm.plant){
      const tipX=tx+2*side;
      c.line(tx,ty-1,tipX,ty-2,skin);
      c.line(tipX,ty-2,tipX,ty-4,skin);
    }
    c.dot(tx,ty-1,arm.plant?MINT:ROSE);
  }
}

function mantle(c,m,b,now,pointer){
  const rise=!b.grounded&&!b.wall && b.vy< -35;
  const sink=!b.grounded&&!b.wall && b.vy>50;
  const face=b.wall||b.facing||1;
  const lean=rise?-Math.sign(b.vx):b.wall?b.wall:0;
  const cx=24+lean,cy=22+m.bob,rx=rise?7:sink?10:8,ry=rise?10:sink?7:8;
  const fin=Math.round(Math.sin(now*(rise?.026:.009))*1.4);
  // Flapjack fins: the pale folds contrast with the dark back of the mantle.
  for(const side of [-1,1]){
    const x=cx+side*5;
    c.poly([[x,cy-4],[x+side*3,cy-8+fin],[x+side*6,cy-7+fin],
      [x+side*7,cy-5+fin],[x+side*5,cy-2],[x,cy]],INK);
    c.poly([[x,cy-3],[x+side*3,cy-7+fin],[x+side*5,cy-6+fin],[x+side*4,cy-3]],CORAL);
    c.dot(x+side*4,cy-6+fin,APRICOT);
  }
  c.ellipse(cx,cy,rx+1,ry+1,INK);c.ellipse(cx,cy,rx,ry,CORAL);
  c.ellipse(cx-1,cy-2,rx-2.1,ry-2.6,ROSE);
  c.line(cx-4,cy-ry+3,cx-1,cy-ry+2,APRICOT,1);
  c.dot(cx+3,cy-ry+3,PEARL);c.dot(cx+5,cy-ry+5,APRICOT);
  // The web spans the proximal arms and breaks into scallops near their tips.
  const hem=cy+7;
  c.poly([[cx-7,cy+2],[cx+7,cy+2],[cx+9,hem+2],[cx+6,hem+1],[cx+4,hem+3],
    [cx+1,hem+2],[cx-2,hem+3],[cx-5,hem+1],[cx-9,hem+2]],DEEP);
  c.poly([[cx-7,cy+2],[cx+7,cy+2],[cx+8,hem+1],[cx+5,hem],[cx+3,hem+2],
    [cx+1,hem+1],[cx-2,hem+2],[cx-5,hem],[cx-8,hem+1]],CORAL);
  const blink=now%2830>2700, py=cy+2;
  const lookX=pointer?clamp(Math.round((pointer.x-m.cx)/(14*m.size)),-1,1):face;
  const lookY=pointer?clamp(Math.round((pointer.y-m.feet+14*m.size)/(15*m.size)),-1,1):rise?-1:0;
  for(const dir of [-1,1]){
    const ex=cx+dir*3;
    if(blink){c.line(ex-2,py,ex+1,py,DEEP,1);continue;}
    c.ellipse(ex,py,2.5,3.2,INK);c.ellipse(ex,py,1.8,2.3,PEARL);
    c.line(ex+lookX*.6,py+lookY*.5,ex+lookX*.6,py+1+lookY*.5,PUPIL,2);
    c.dot(ex+lookX*.6-.6,py+lookY*.5-1,PEARL);
    c.dot(ex+dir*2,py+1,IRIS);
  }
  c.dot(cx,cy+6,PLUM);
}

function createOctopus(){
  const c=pixelCanvas(), arms=Array.from({length:8},newArm);
  const m={world:null,walls:[],size:1,cx:0,feet:0,dx:0,dy:0,travel:0,bob:0,snap:true};
  let last=-Infinity;
  return {frame(world,b,now,pointer=null){
    const cx=b.x+world.bodyWidth/2,feet=b.y+world.bodyHeight;
    const size=world.bodyHeight/19;
    m.dx=(cx-m.cx)/size;m.dy=(feet-m.feet)/size;
    m.snap=m.world!==world || now<last || now-last>260 || Math.hypot(m.dx,m.dy)>25;
    if(m.world!==world){m.world=world;m.walls=Object.values(world.cells.x).flat();}
    m.cx=cx;m.feet=feet;m.size=size;
    if(m.snap){
      for(const arm of arms){arm.x=cx;arm.y=feet-5*size;arm.plant=arm.depart=arm.goal=null;}
      m.travel=0;m.dx=m.dy=0;
    }else m.travel+=Math.min(12,Math.hypot(m.dx,m.dy));
    m.bob=b.grounded?Math.round(Math.sin(m.travel*.5+now*.003)*.75):0;
    last=now;c.clear();
    for(let i=0;i<arms.length;i++){
      moveArm(arms[i],i,world,b,m,now);
      drawArm(c,i,arms[i],m,i<4);
    }
    mantle(c,m,b,now,pointer);
    if(b.wall){
      const edge=24+b.wall*world.bodyWidth/(2*size);
      if(b.wall>0)c.rect(Math.floor(edge)+1,0,48,48,0);
      else c.rect(0,0,Math.ceil(edge),48,0);
    }
    return c.pixels;
  }};
}

export const octopus={
  id:'octopus',name:'Inky',label:'Inky the octopus',
  tip:'Press into a wall to latch on. Hold climb to pull upward, or jump to jet away.',
  bodyWidth:18,bodyHeight:19,speed:124,jump:390,palette,create:createOctopus,
  beforeMove(world,b,controls){
    const direction=Number(Boolean(controls&RIGHT))-Number(Boolean(controls&LEFT));
    if(!b.wall || b.grounded || direction!==b.wall || controls&JUMP || b.lock>0)return;
    if(controls&CLIMB){
      // Position-driven pull and recovery also replay identically in the planner.
      const progress=(b.y+world.bodyHeight)/world.bodyHeight;
      const pull=.85+.30*Math.cos(progress*2*Math.PI);
      if(b.vy>=-world.speed*1.3)b.vy=-world.speed*pull;
    }else b.vy=Math.min(0,b.vy);
  },
};
