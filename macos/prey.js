// Each insect keeps the playground's collision, silk and catch simulation.
// Only the selected target goes into the existing single-target route planner.
import {seesFly as preyVisible} from './fly.js';

function createPreyGroup(){
  const slots=Array.from({length:3},()=>createFlyHabitat());
  let target=null,issued=0,caught=0,lastCatch=null,wait=32,rescore=0;
  let hunger=.5,rest=0,pursuit=0;
  const full=()=>slots.every(slot=>slot.fly);
  const all=()=>slots.map(slot=>slot.fly).filter(Boolean);
  function clear(){
    for(const slot of slots)slot.clear();
    target=lastCatch=null;
    caught=rescore=rest=pursuit=0;wait=32;
  }
  function release(w,b,kind='',gift=true){
    const slot=slots.find(s=>!s.fly);
    if(!slot||!slot.release(w,b))return false;
    const f=slot.fly;
    // The brain indexes previous sightings by ID, not object identity.
    Object.assign(f,{id:++issued,kind,gift,hop:0});
    if(!target && (gift||rest<=0)){target=slot;pursuit=0;}
    if(gift)rest=0;
    rescore=0;
    wait=42+Math.random()*24;
    return true;
  }
  function select(w,b){
    const cx=b.x+w.bodyWidth/2,cy=b.y+w.bodyHeight/2,u=w.bodyHeight/13;
    let chosen=null,best=Infinity;
    for(const slot of slots){
      const f=slot.fly;
      if(!f||rest>0&&!f.gift)continue;
      const visible=preyVisible(w,b,f);
      // Give the last sighting a short grace period when a window obscures it.
      if(visible)f.lastSeen=f.age;
      if(!visible && !(slot===target && f.age-(f.lastSeen??0)<1.5))continue;
      const distance=Math.hypot(f.x-cx,(f.y-cy)*(f.y<cy?1.24:1))/u;
      const difficulty=Math.hypot(f.vx,f.vy)/u*.45+(f.kind==='cricket'?32:0);
      const value=f.kind==='moth'||f.kind==='cricket'?75:f.kind==='gnat'?15:42;
      const score=distance+difficulty*(1.25-hunger*.75)-value*hunger
        -(f.trapped?155:0)-(f.gift?90:0)+(visible?0:160)
        -(slot===target?Math.max(0,68-pursuit*4):0);
      if(score<best){chosen=slot;best=score;}
    }
    if(target!==chosen){target=chosen;pursuit=0;}
  }
  function advance(w,b,ambient,web,spawnRate=1){
    if(macQuiet||personality.sleeping)return;
    rest=Math.max(0,rest-DT);
    for(const slot of slots){
      const f=slot.fly;
      if(!f)continue;
      // Let inaccessible insects eventually leave, freeing a slot for a treat.
      if(f.age>(f.gift?120:65) && !f.trapped && !(slot===target && b.spiderFlight>0)){
        if(slot===target){target=null;rescore=0;}
        slot.clear();
        continue;
      }
      companion.steer(f);
      slot.advance(w,b,false,web);
    }
    if(ambient && !web.carrying && !full() && (wait-=DT*spawnRate)<=0){
      const kind=['','gnat','moth','cricket'][Math.floor(Math.random()*4)];
      if(!release(w,b,kind,false))wait=4;
    }
    // Allow the planned jump to finish before reconsidering its destination.
    pursuit+=DT;
    if((rescore-=DT)<=0 && !(target && b.spiderFlight>0)){
      rescore=.45;
      select(w,b);
    }
  }
  function collect(w,b){
    const targetKind=target?.fly?.kind||"fly";
    if(!target||!target.collect(w,b))return false;
    caught++;
    lastCatch=targetKind;
    target=null;rescore=pursuit=0;
    // A full pantry leaves room for exploring, grooming and weaving.
    rest=3+(1-hunger)*9+habitat.food*3;
    return true;
  }
  return {
    clear,release,advance,collect,
    get fly(){return target?.fly??null;},
    get all(){return all();},get full(){return full();},
    get caught(){return caught;},get lastCatch(){return lastCatch;},
    get hunger(){return hunger;},
    eat(){hunger=Math.max(0,hunger-.65);},
    digest(){hunger=Math.min(1,hunger+DT/270);},
    restore(value){if(Number.isFinite(value))hunger=clamp(value,0,1);}
  };
}
