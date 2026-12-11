import {step,DT,JUMP,LEFT,RIGHT,CLIMB} from './runner.js';
import {encodePounce,STRIKE,DOWN_STRIKE,DESCEND,ROUND_EDGE} from './spider.js';
import {canCatchFly,moveFly,seesFly} from './fly.js';

import {huntWeights} from './hunt-weights.js';
import {recoveryAction} from './spider-recovery.js';
import {huntMotor,observeHunt} from './hunt-motor.js';

const learnedHunt=(w,b,f)=>recoveryAction(huntWeights,observeHunt(w,b,f));
const clip=v=>Math.min(1,Math.max(0,v));
const center=(w,b)=>({x:b.x+w.bodyWidth/2,y:b.y+w.bodyHeight/2});
function perchCost(p,f){
  return Math.hypot(p.x-f.x,(p.y-f.y)*(p.y>f.y?1.35:.83));
}
function commands(w,b,f){
  const c=center(w,b),aim=f.x>=c.x?RIGHT:LEFT,away=aim===RIGHT?LEFT:RIGHT;
  const moves=[];
  // Aim several flight times with the observed velocity. The replay verifies
  // actual contacts, ceiling launches, flight locks and the moving catch volume.
  for(const time of [.10,.17,.25,.34,.42,.55,.70]){
    const lead=Math.min(time,.32),dx=f.x+(f.vx||0)*lead-c.x;
    const vy=(f.y+(f.vy||0)*lead-c.y)/time-w.gravity*time*.5;
    const dir=dx<0?LEFT:RIGHT;
    moves.push([dir|JUMP|STRIKE|(vy>0?DOWN_STRIKE:0)|encodePounce(clip(Math.abs(dx)/(time*w.speed*2.2)),clip(Math.abs(vy)/w.jump)),dir,195]);
  }
  for(const dir of [aim,0,away])for(const [reach,lift] of [[.42,.55],[.72,.82],[1,1]]){
    moves.push([dir|JUMP|encodePounce(reach,lift),dir,208]);
  }
  for(const move of [aim,away,CLIMB|ROUND_EDGE|(b.wall===1?RIGHT:b.wall===-1?LEFT:aim),DESCEND|ROUND_EDGE]){
    moves.push([move,move,64]);
  }
  return moves;
}
function forecast(w,fly){
  const track=[],f={...fly};
  const simulated=[f.age,f.homeX,f.homeY,f.phase].every(Number.isFinite);
  for(let i=0;i<219;i++){
    if(f.trapped){track.push({x:f.x,y:f.y,trapped:true});continue;}
    if(simulated){f.age+=DT;moveFly(w,f);}
    else if(i<40){f.x+=(f.vx||0)*DT;f.y+=(f.vy||0)*DT;}
    track.push({x:f.x,y:f.y});
  }
  return track;
}
function evaluate(w,start,fly,move,fromSilk,track,offset){
  const [first,next,limit]=move,b={...start};
  if(fromSilk)b.coyote=.08;
  const jump=Boolean(first&JUMP),origin=center(w,b);
  let t=0;
  for(;t<limit;t++){
    step(w,b,t?next:first);
    const prey=track[t+offset];
    const p=center(w,b),gap=Math.hypot(p.x-prey.x,p.y-prey.y);
    if(gap<w.bodyWidth+w.bodyHeight && canCatchFly(w,b,prey))
      return {move,ticks:t+1,score:10000-t,attack:true};
    if(jump && (b.grounded || b.spiderFace))break;
  }
  if(fromSilk || !b.grounded && !b.spiderFace)return null;
  const perch=center(w,b),gain=perchCost(origin,fly)-perchCost(perch,fly);
  const score=gain-.10*t;
  return {move,ticks:Math.min(limit,t+1),score,attack:false};
}

export function createFlyRoute(policy=learnedHunt){
  let prey=null,age=0,unseen=0,wait=0,search=null,action=null,lastMap=null,known=null;
  let closest=Infinity,stalled=0;
  function stop(){closest=Infinity;stalled=0;prey=null;age=0;unseen=0;wait=0;search=action=known=null;}
  function update(w,b,fly){
    if(!fly){if(prey)stop();return;}
    if(prey!==fly){stop();prey=fly;}
    if(w!==lastMap){lastMap=w;action=search=null;closest=Infinity;stalled=0;}
    if(seesFly(w,b,fly)){known={...fly};unseen=0;}
    else if(++unseen>6*144){known=null;action=search=null;}
    else if(known && unseen===1){known={x:known.x,y:known.y,vx:0,vy:0};}
    if(known){
      const gap=perchCost(center(w,b),known);
      if(gap<closest-w.bodyHeight){closest=gap;stalled=0;}
      else stalled++;
    }
    age++;if(wait>0)wait--;
  }
  function choose(w,b,normal){
    if(!known || age<144)return normal;
    if(action){
      if(action.tick>=action.ticks || action.tick>0 && (action.move[0]&JUMP) && (b.grounded || b.spiderFace)){
        action=null;
      }else{action.tick++;return action.move[1];}
    }
    if(wait || !b.grounded && !b.spiderFace){search=null;return normal;}
    if(!search)search={body:{...b},fly:{...known},moves:commands(w,b,known),track:forecast(w,known),i:0,age:0,best:null};
    const s=search,offset=s.age++;
    // Spread expensive collision previews across motor ticks. Any movement
    // during this short pause is checked before committing the launch.
    for(let k=0;k<4 && s.i<s.moves.length;k++){
      const result=evaluate(w,b,s.fly,s.moves[s.i++],false,s.track,offset);
      if(result && (!s.best || result.score>s.best.score))s.best=result;
    }
    if(s.i<s.moves.length && !s.best?.attack)return 0;
    search=null;
    const candidate=s.best;
    if(Math.hypot(b.x-s.body.x,b.y-s.body.y)>w.bodyWidth*.5)return normal;
    if(!candidate || candidate.score<2){
      wait=24;
      if(policy && unseen===0 && stalled>=3*144){
        const move=huntMotor(w,b,known,policy(w,b,known));
        action={move,ticks:move[2],tick:1,attack:false};
        return move[0];
      }
      return normal;
    }
    action={...candidate,tick:1};
    return candidate.move[0];
  }
  function launchFromSilk(w,b){
    if(!known || age<144 || Math.hypot(b.x-known.x,b.y-known.y)>2*w.jump*w.jump/w.gravity)return null;
    const track=forecast(w,known);
    for(const move of commands(w,b,known).slice(0,7)){
      const result=evaluate(w,b,known,move,true,track,0);
      if(result?.attack)return move;
    }
    return null;
  }
  return {update,choose,launchFromSilk,stop,suspend(){action=search=null;},get target(){return known;},
    get staging(){return action && !action.attack && !!(action.move[0]&JUMP);},
    get state(){return search?'Looking for a hunting perch':action?(action.attack?'Pouncing at the fly':'Approaching a hunting perch'):null;}};
}
