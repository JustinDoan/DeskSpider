import {writeFileSync} from 'node:fs';
import {buildWorld,place,step,supportPoints} from '../dist/runner.js';
import {createSpiderBrain} from '../dist/spider-brain.js';
import {createSilkWeb} from '../dist/silk-web.js';
import {createFlyHabitat,flyRows} from '../dist/fly.js';
import {createMicaAnimator} from '../dist/mica-rig.js';
import {micaPose,micaPlacement} from '../dist/spider.js';
import {generator} from './spider_courses.mjs';

export function replay(seed,record=false){
  const w=buildWorld([],960,540,'spider'),b=place(w,{x:200,y:540},true);
  const brain=createSpiderBrain(),points=supportPoints(w,62),web=createSilkWeb(generator(713)),flies=createFlyHabitat(seed);
  web.request();
  for(let t=0;t<2200&&!web.hasHome;t++){
    const goal=web.goal(w,b,true);if(!web.riding)step(w,b,brain.act(w,b,goal,points,true));web.advance(w,b);
  }
  if(!web.hasHome)throw Error('fixture has no completed home');
  Object.assign(b,place(w,{x:145,y:540},true),{spiderFace:0});
  // Pick an encounter near the home for this demonstration.
  do{flies.clear();flies.release(w,b);}while(flies.fly.x>86 || flies.fly.y<463);
  const spawned={x:flies.fly.x,y:flies.fly.y},frames=[],animate=createMicaAnimator();
  let snag=null,pickup=null;
  for(let t=0;t<144*30;t++){
    const f=flies.fly,goal=web.goal(w,b,true,f);
    if(!web.carrying)flies.advance(w,b,false,web);
    if(f?.trapped)snag??=t;
    if(!web.riding)web.move(w,b,brain.act(w,b,goal,points,true,null,f));
    web.advance(w,b,f);
    if(!web.carrying && flies.collect(w,b)){pickup=t;web.catchFly(f);}
    if(record && t%4===0){
      const now=t/144*1000,tile=micaPose(b,now),rig=animate(w,b,tile,now,web.contactNodes);
      frames.push({t:t/144,sprite:{tile,...micaPlacement(w,b,tile),rig:rig?Array.from(rig):null,ox:rig?.offsetX,oy:rig?.offsetY},
        fly:flies.fly?{x:f.x,y:f.y,rows:flyRows(f),trapped:!!f.trapped}:null,
        lines:web.paths().map(s=>({kind:s.kind??(s.live?4:3),nodes:s.nodes.map(p=>[p.x,p.y])})),state:web.state});
    }
    if(web.stored || (pickup!==null && snag===null))return {seed,spawned,snag,pickup,stored:web.stored,finished:t,frames};
  }
  return {seed,spawned,snag,pickup,stored:web.stored,frames};
}
if(process.argv[1]?.endsWith('replay_snared_fly.mjs')){
  const forced=process.argv[2]?Number(process.argv[2]):null;
  for(let seed=forced??1;seed<=(forced??250);seed++){
    const r=replay(seed,forced!==null);
    if(r.stored && r.snag!==null && r.pickup-r.snag>55){
      const {frames,...summary}=r;console.log(summary);
      if(frames.length)writeFileSync('runs/foraging-silk/harvest-replay.json',JSON.stringify(r));
      break;
    }
  }
}
