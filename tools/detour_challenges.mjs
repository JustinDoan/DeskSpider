import {buildWorld,place,step,LEFT,RIGHT,JUMP,SPRINT} from '../dist/runner.js';

export const families=['run-up','side-shelf','switchback','sprint-gap','relay'];
export function challenge(family,random) {
  const mirror=random()<.5,shift=Math.round(random()*70-35),up=Math.round(random()*45);
  const X=x=>mirror?960-x-shift:x+shift, Y=y=>y-up;
  const box=(a,t,b,d)=>({type:'box',mode:'solid',x1:Math.min(X(a),X(b)),x2:Math.max(X(a),X(b)),y1:Y(t),y2:Y(d)});
  const floor=(a,b,y)=>({...box(a,y,b,y),type:'floor'});
  const at=(x,y)=>({x:X(x),y:Y(y)});
  const span=Math.round(random()*80-40), gap=Math.round(random()*36-18);
  const single=family==='run-up'||family==='sprint-gap';
  const labels=family==='relay'?[floor(85,275,305),floor(465+gap/3,545,305),floor(735+gap/3,855,305)]:
    single?[floor(200,400,285)]:
    family==='side-shelf'?[box(215+span,360,780+gap,384),box(139+span-gap,327,172+span-gap,580)]:
    [box(-100,405,650+span,429),box(330+gap,281,1060,305),box(690+span,373,722+span,580),box(256+gap,251,288+gap,405)];
  const world=buildWorld(labels,960,540);
  const foot=single?at(406.7,285):family==='relay'?at(249,305):{x:X(family==='side-shelf'?500:470),y:540};
  const body=place(world,foot,true);
  body.x=foot.x-world.bodyWidth/2;body.y=foot.y-world.bodyHeight;
  const coin=single?at(0,0):family==='relay'?at(771,291):at(family==='side-shelf'?515:475,family==='side-shelf'?340:261);
  if(single){
    // Place the coin on a witnessed running leap near the far end of its arc.
    const b={...body},dir=(mirror?LEFT:RIGHT)|(family==='sprint-gap'?SPRINT:0),away=mirror?RIGHT:LEFT;
    for(let i=0;i<(family==='sprint-gap'?52:32);i++)step(world,b,away);
    while(b.grounded)step(world,b,dir);
    for(let i=0;i<8;i++)step(world,b,dir);
    step(world,b,dir|JUMP);
    const flight=101+Math.floor(random()*13);
    for(let i=0;i<flight;i++)step(world,b,dir);
    coin.x=b.x+(mirror?-4:world.bodyWidth+4);coin.y=b.y+2;
  }
  return {world,body,coin:{...coin,coinId:1},family,labels,mirror,age:0};
}
export function seeded(seed) {
  return ()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
}
