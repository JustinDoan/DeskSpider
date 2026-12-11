import {octopus} from './octopus.js';
import {glider} from './glider.js';
import {spider} from './spider.js';
import {spring} from './spring.js';
import {catBehavior,catFrame,catPounce} from './cat.js';
import {animator} from './pip-pose.js';

export const supportingCast={catBehavior,catFrame,catPounce,animator,creatureAnimation};

export const creatures={spider,octopus,glider,spring};
export const characterNames=Object.freeze({
  pip:'Pip',cat:'Clover the cat',
  ...Object.fromEntries(Object.entries(creatures).map(([id,spec])=>[id,spec.label])),
});
export function characterId(id){
  return id==='cat'||Object.hasOwn(creatures,id)?id:'pip';
}

// Quantize art updates separately from physics and sprite translation.
// Hold an independent copy because each painter reuses its pixel buffer.
export function creatureAnimation(spec){
  const painter=spec.create(),last=new Uint8Array(48*48);
  let next=-Infinity,first=true;
  return function sample(world,b,now,pointer){
    if(now<next)return null;
    next=now+1000/30-.5;
    const frame=painter.frame(world,b,now,pointer);
    if(!first && !frame.some((v,i)=>v!==last[i]))return null;
    first=false;last.set(frame);
    return last;
  };
}
