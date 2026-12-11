import {buildWorld,place,step,JUMP,CLIMB,SPRINT,LEFT,RIGHT} from '../dist/runner.js';
import {touchesCoin} from '../dist/coins.js';

// Build witnessed levels. A runway ends at a chasm. The first wall hangs above
// the chasm, and the higher return wall in the double-kick course has an open bottom.
export function wallCourse(random,double,wide=false,novel=false) {
  const direction=random()<.5?-1:1;
  const X=u=>direction>0?u:960-u;
  const runway=260+Math.round(random()*105),y=340+Math.round(random()*90);
  const gap=(wide?190:171)+Math.round(random()*(wide?32:34)),wall=runway+gap;
  const second=wall-78-Math.round(random()*22);
  const floor=(l,r,h)=>({type:'floor',x1:Math.min(X(l),X(r)),x2:Math.max(X(l),X(r)),y1:h,y2:h});
  const post=(u,top,bottom,width)=>({type:'box',mode:'solid',sides:[],
    x1:Math.min(X(u),X(u+width)),x2:Math.max(X(u),X(u+width)),y1:top,y2:bottom});
  const labels=[floor(runway-145-Math.round(random()*55),runway,y),
    post(wall,15+random()*28,y-14+random()*10,9+random()*20)];
  if(double)labels.push(post(second-14,8+random()*18,y-146-random()*12,14));
  if(wide){
    if(random()<.88)labels.push(floor(runway+22+random()*23,runway+82+random()*26,y+53+random()*38));
    if(random()<.88)labels.push(post(runway-138-random()*18,y-56-random()*41,y+5,9+random()*12));
  }
  if(novel)labels.push(floor(wall+38,wall+100+random()*45,y-50-random()*50));
  const world=buildWorld(labels,960,540),foot={x:X(runway-40-random()*65),y};
  const body=place(world,foot,true);body.x=foot.x-world.bodyWidth/2;body.y=y-world.bodyHeight;
  body.vx=direction*random()*world.speed*.3;
  const ghost={...body},commands=[],kickTicks=[];
  function act(cmd){step(world,ghost,cmd);commands.push(cmd);}
  const toward=direction>0?RIGHT:LEFT,back=direction>0?LEFT:RIGHT;
  while(ghost.grounded && commands.length<180)act(toward|SPRINT|CLIMB);
  const grace=3+Math.floor(random()*6);
  for(let i=0;i<grace;i++)act(toward|SPRINT|CLIMB);
  act(toward|SPRINT|CLIMB|JUMP);
  while(ghost.wall!==direction && commands.length<250 && ghost.y<y+15)act(toward|CLIMB|SPRINT);
  if(ghost.wall!==direction)return null;
  const kickHeight=y-(double?99:81)-random()*24;
  while(ghost.y+world.bodyHeight>kickHeight && commands.length<510)act(toward|CLIMB);
  if(ghost.wall!==direction)return null;
  kickTicks.push(commands.length);act(back|CLIMB|JUMP);
  if(double){
    while(ghost.wall!==-direction && commands.length<660 && ghost.y<y-50)act(back|CLIMB);
    if(ghost.wall!==-direction)return null;
    const targetHeight=y-181-random()*22;
    while(ghost.y+world.bodyHeight>targetHeight && commands.length<740)act(back|CLIMB);
    if(ghost.wall!==-direction)return null;
    kickTicks.push(commands.length);act(toward|CLIMB|JUMP);
  }
  const hold=24+Math.floor(random()*21);
  for(let i=0;i<hold;i++)act((double?toward:back)|CLIMB);
  const coin={x:ghost.x+world.bodyWidth/2,y:ghost.y+world.bodyHeight*.38,coinId:1};
  if(coin.y<6 || world.solids.some(([l,t,r,b])=>coin.x>=l&&coin.x<=r&&coin.y>=t&&coin.y<=b))return null;
  const check={...body};
  for(let i=0;i<commands.length;i++){
    step(world,check,commands[i]);
    if(touchesCoin(world,check,coin)){
      if(i<=kickTicks.at(-1))return null;
      commands.length=i+1;break;
    }
  }
  return {world,body,coin,commands,kickTicks,direction,labels,double,runwayEnd:X(runway)};
}
