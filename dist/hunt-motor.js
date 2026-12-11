import {step,DT,JUMP,CLIMB,LEFT,RIGHT} from './runner.js';
import {encodePounce,STRIKE,DOWN_STRIKE,DESCEND,ROUND_EDGE} from './spider.js';
import {observeRecovery,stride} from './spider-recovery.js';
import {moveFly,canCatchFly} from './fly.js';

export function observeHunt(w,b,f){
  const lead=.16;
  return observeRecovery(w,b,{x:f.x+(f.vx||0)*lead,y:f.y+(f.vy||0)*lead});
}
export function huntMotor(w,b,f,action){
  const dx=f.x+(f.vx||0)*.16-b.x-w.bodyWidth/2;
  const dy=f.y+(f.vy||0)*.16-b.y-w.bodyHeight/2;
  const aim=dx<0?LEFT:RIGHT,away=dx<0?RIGHT:LEFT;
  const dir=[1,3,5,7].includes(action)?away:aim;
  if(action<6){
    const hold=dir|ROUND_EDGE|(action<2?0:action<4?CLIMB:DESCEND);
    return [hold,hold,stride];
  }
  if(action<9)return [JUMP|dir|encodePounce(action===8?.48:1,action===8?.55:1),dir,stride];
  const time=[.15,.32,.55][action-9],vy=dy/time-w.gravity*time*.5;
  const clamp=v=>Math.min(1,Math.abs(v));
  return [aim|JUMP|STRIKE|(vy>0?DOWN_STRIKE:0)|encodePounce(clamp(dx/(time*w.speed*2.2)),clamp(vy/w.jump)),aim,stride];
}
export function huntStep(w,b,f,action){
  const [first,hold,ticks]=huntMotor(w,b,f,action);
  for(let i=0;i<ticks;i++){
    f.age+=DT;moveFly(w,f);
    step(w,b,i?hold:first);
    if(canCatchFly(w,b,f))return true;
  }
  return false;
}
