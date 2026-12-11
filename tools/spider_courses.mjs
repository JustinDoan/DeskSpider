import {buildWorld, place, supportPoints} from '../dist/runner.js';
export const families=['wall-pocket','under-shelf','over-lip','ceiling-turn','stairwell','wall-descent'];
export function generator(seed) {
  return () => {seed=(Math.imul(seed,1664525)+1013904223)>>>0; return seed/4294967296;};
}
export function course(random, family) {
  const flip=random()<.5, x=175+random()*155, h=75+random()*115;
  const len=85+random()*110, gap=36+random()*62, t=540-h;
  const boxes=[];
  const box=(l,top,r,bottom)=>boxes.push({id:'box'+boxes.length,type:'box',mode:'solid',
    x1:flip?960-r:l,x2:flip?960-l:r,y1:top,y2:bottom});
  let start,goal,face=0,ground=true;
  if (family==='wall-pocket') {
    box(x,t,x+len,540); start=[x-11.5,540];goal=[x+15+random()*(len-25),t-7];
  } else if (family==='under-shelf') {
    box(0,t,x,t+20);start=[13+random()*80,540];goal=[x-35-random()*70,t-7];
  } else if (family==='over-lip') {
    box(x,t,x+len,t+20);start=[x+30+random()*(len-50),t];goal=[x+len*.5,Math.min(534,t+50+random()*48)];
  } else if (family==='ceiling-turn') {
    box(0,t,x,t+20);start=[11.5,t+33];goal=[x+gap,t+12-random()*65];face=2;ground=false;
  } else if (family==='stairwell') {
    box(x,t+60,x+len,t+80);box(x+len+gap,t-32,x+2*len+gap,t-12);
    start=[x-35,540];goal=[x+len+gap+28,t-40];
  } else {
    box(0,t,x,t+20);start=[x-22,t];goal=[12+random()*33,530];
  }
  const w=buildWorld(boxes,960,540,'spider');
  const b=place(w,{x:flip?960-start[0]:start[0],y:start[1]});
  b.grounded=ground;b.spiderFace=face;b.coyote=ground?.075:0;
  return {w,b,goal:{x:flip?960-goal[0]:goal[0],y:goal[1],coinId:1},family};
}


export function desktopCourses(maps,split) {
  return maps.filter(m=>m.split===split).map(m=>{
    const w=buildWorld(m.labels,m.width,m.height,'spider');
    return {w,points:supportPoints(w,34)};
  }).filter(m=>m.points.length>1);
}
export function desktopCourse(layout,random) {
  const {w,points}=layout,pick=()=>points[Math.floor(random()*points.length)];
  const start=pick();
  let dest=pick();
  for(let j=0;j<16 && Math.hypot(dest.x-start.x,dest.y-start.y)<90;j++)dest=pick();
  const b=place(w,{x:start.x+w.bodyWidth/2,y:start.y+w.bodyHeight});
  b.grounded=true;b.coyote=.075;
  return {w,b,goal:{coinId:1,x:dest.x+w.bodyWidth/2,y:dest.y+w.bodyHeight/2}};
}
