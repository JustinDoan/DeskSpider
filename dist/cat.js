import {JUMP, LEFT, RIGHT, CUT_JUMP, step} from './runner.js';

// All distances are in the same 960-wide coordinate system as the physics.
export function catPerch(world, b) {
  if (!b.grounded) return false;
  const feet=b.y+world.bodyHeight;
  return world.supports.some(s=>Math.abs(s.at-feet)<.5 && b.x>=s.min+3 && b.x+world.bodyWidth<=s.max-3);
}

export function catBehavior(random=Math.random) {
  let since=null, restFor=0, loafAt=0, sleepAt=0, lastAir=-Infinity, lastPoint=null, swatAt=-Infinity, facing=1, settledOn=null;
  let perchWorld=null,comfortable=false,lowShelf=false;
  const mind={state:'stand',ready:false,facing:1,
    reset(){
      since=null;lastPoint=null;swatAt=-Infinity;lastAir=-Infinity;settledOn=null;perchWorld=null;mind.state='stand';mind.ready=false;
    },
    update(world,b,now,pointer,busy=false) {
      const feet=b.y+world.bodyHeight;
      if(!b.grounded)lastAir=now;
      if(busy || !b.grounded || Math.abs(b.vx)>5) {
        since=null;settledOn=null;mind.state='stand';mind.ready=false;swatAt=-Infinity;return;
      }
      // A moving or disappearing shelf interrupts a nap. Also handle a respawn.
      if(since===null || !settledOn || Math.abs(feet-settledOn.y)>1 || Math.abs(b.x-settledOn.x)>3){
        since=now;settledOn={x:b.x,y:feet};perchWorld=null;
        loafAt=1500+random()*900;sleepAt=loafAt+720+random()*1000;
        restFor=random()<.40?2600+random()*2250:6100+random()*8300;
      }
      const age=now-since, x=b.x+world.bodyWidth/2;
      if(perchWorld!==world){
        perchWorld=world;comfortable=catPerch(world,b);
        lowShelf=feet>world.height*.78 && world.supports.some(s=>
          s.at<feet-18 && s.at>=feet-100 && s.max>=x-185 && s.min<=x+185);
      }
      const near=pointer && Math.hypot(pointer.x-x,pointer.y-(feet-world.bodyHeight*.65))<world.bodyHeight*2.3;
      if(!near)lastPoint=null;
      if(near && now-swatAt>950 && (!lastPoint || Math.hypot(pointer.x-lastPoint.x,pointer.y-lastPoint.y)>5)){
        lastPoint={...pointer};swatAt=now;facing=pointer.x>=x?1:-1;
      }
      const swipe=now-swatAt;
      mind.facing=near||swipe<480?facing:b.facing;
      mind.state=swipe<100?'watch':swipe<210?'reach':swipe<330?'swat':swipe<480?'reach':
        near?'watch':now-lastAir<100?'land':!comfortable||age<290?'stand':age<loafAt?'sit':age<sleepAt?'loaf':'sleep';
      // The bottom edge is a departure point; broad elevated shelves are resting places.
      const floor=feet>=world.height-1;
      mind.ready=age>=(floor?850:!comfortable?460:lowShelf?Math.min(restFor,2000):restFor) && swipe>=480;
    }};
  return mind;
}

export function catFrame(b,now,mind){
  if(!b.grounded)return b.wall?10:b.vy<0?8:9;
  if(Math.abs(b.vx)>5)return 4+(Math.floor(Math.abs(b.x)/4)%4);
  switch(mind.state){
    case 'land':return 11;
    case 'watch':return 12;
    case 'reach':return 13;
    case 'swat':return 14;
    case 'sit':return now%2750<140?3:Math.floor(now/440)%2?18:2;
    case 'loaf':return 15;
    case 'sleep':return Math.floor(now/680)%2?17:16;
    default:return now%3100<150?1:0;
  }
}

// Prefer local changes in height; every selected point still goes through the planner.
export function catDestination(world,b,points,random=Math.random){
  let best=null,high=-Infinity;
  for(const p of points){
    const dx=p.x-b.x,dy=p.y-b.y;
    if(Math.abs(dx)<30 || Math.abs(dx)>190 || dy< -105 || dy>125)continue;
    const score=random()*70 + (Math.abs(dy)>14?50:0)-Math.abs(Math.abs(dx)-95)*.2;
    if(score>high){high=score;best=p;}
  }
  if(!best)return null;
  return {x:best.x+world.bodyWidth/2,y:best.y+world.bodyHeight};
}

// A short pounce ends on a real support. Reject it if its landing misses the goal.
export function catPounce(world,start,target){
  if(!start.grounded || target.coinId!=null)return null;
  const cx=start.x+world.bodyWidth/2, feet=start.y+world.bodyHeight;
  if(Math.abs(target.x-cx)>180 || Math.abs(target.x-cx)<24 || Math.abs(target.y-feet)>125)return null;
  const direction=target.x>cx?RIGHT:LEFT;
  let best=null,bestError=Infinity;
  for(const cut of [12,28,144]){
    const b={...start},commands=[],trace=[];
    for(let t=0;t<205;t++){
      const x=b.x+world.bodyWidth/2;
      const crossing=direction===RIGHT?x>=target.x-5:x<=target.x+5;
      const cmd=(crossing?0:direction)|(t===0?JUMP:0)|(t===cut?CUT_JUMP:0);
      step(world,b,cmd);commands.push(cmd);
      if(t%6===0)trace.push([b.x+world.bodyWidth/2,b.y+world.bodyHeight/2]);
      if(t<2 || !b.grounded)continue;
      const landing={x:b.x+world.bodyWidth/2,y:b.y+world.bodyHeight};
      const dx=Math.abs(landing.x-target.x),dy=Math.abs(landing.y-target.y);
      if(dx<=16 && dy<=3 && dx<bestError){
        bestError=dx;best={reached:true,navigation:'pounce',commands,trace,landing,destination:target,expanded:0};
      }
      break;
    }
  }
  return best;
}
