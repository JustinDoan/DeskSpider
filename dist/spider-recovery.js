import {firstContact, step, LEFT, RIGHT, CLIMB, JUMP} from './runner.js';
import {DESCEND, ROUND_EDGE, encodePounce} from './spider.js';
import {touchesCoin} from './coins.js';

const clamp = x => Math.max(-1, Math.min(1, x));
export const observationSize = 16, actionCount = 12, stride = 18;
export function observeRecovery(w, b, goal) {
  const u = w.bodyHeight / 13;
  const dx = (goal.x - b.x - w.bodyWidth / 2) / u;
  const dy = (goal.y - b.y - w.bodyHeight / 2) / u;
  const sense = (x,y) => firstContact(w,b,x*u,y*u)?.time ?? 1;
  return [clamp(dx/300), clamp(dy/240), clamp(dx/48), clamp(dy/48),
    clamp(b.vx/(2.2*w.speed)), clamp(b.vy/w.jump), +b.grounded,
    +(b.spiderFace===-1), +(b.spiderFace===1), +(b.spiderFace===2),
    sense(-95,0), sense(95,0), sense(0,-105), sense(0,105),
    sense(-85,-85), sense(85,-85)];
}

// Each motor choice is held for an eighth of a second. A pounce gets one launch pulse.
export function recoveryMove(w, b, goal, action, replay) {
  const direction = action%2 ? RIGHT : LEFT;
  const kind = Math.floor(action/2);
  const hold = direction | (kind===0 ? ROUND_EDGE : kind===1 ? CLIMB|ROUND_EDGE : kind===2 ? DESCEND|ROUND_EDGE : 0);
  const pulse = kind<3 ? 0 : JUMP | (kind===3 ? encodePounce(.48,.48) : kind===4 ? encodePounce(.87,.77) : encodePounce(1,1));
  for (let i=0; i<stride; i++) {
    const cmd = hold | (i===0 ? pulse : 0);
    replay?.push(cmd);
    step(w,b,cmd);
    if (touchesCoin(w,b,goal)) return true;
  }
  return false;
}

export function recoveryAction(layers, obs) {
  for (let i=0; i<layers.length; i++) {
    const {weight,bias} = layers[i];
    obs = bias.map((base,j) => {
      const row=weight[j];
      for (let k=0; k<row.length; k++) base+=row[k]*obs[k];
      return i===layers.length-1 ? base : Math.tanh(base);
    });
  }
  return obs.indexOf(Math.max(...obs));
}
