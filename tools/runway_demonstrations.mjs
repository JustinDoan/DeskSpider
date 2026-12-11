import {mkdirSync,writeFileSync} from 'node:fs';
import {challenge,seeded} from './detour_challenges.mjs';
import {runningLeap} from '../dist/detours.js';
import {step,JUMP,CUT_JUMP,LEFT,RIGHT} from '../dist/runner.js';
import {runwayObservation,actionClass} from '../dist/coin-policy.js';

const dir='runs/runway';mkdirSync(dir,{recursive:true});
const meta=[];
for(const [split,count,seed] of [['train',1500,58113],['validation',160,78521]]){
  const random=seeded(seed),rows=[];let pickups=0;
  for(let i=0;i<count;i++){
    const family=['run-up','sprint-gap','relay'][i%3];
    const {body,world,coin,mirror}=challenge(family,random);
    // Vary approach space, entry momentum, and the point the jump intercepts.
    const away=mirror?1:-1;
    body.x+=away*Math.floor(random()*65);
    body.vx=(random()-.5)*world.speed;
    coin.x+=away*(random()*49-5);coin.y+=random()*28-15;
    const result=runningLeap(world,body,coin);
    if(!result)continue;
    pickups++;
    const cmds=result.commands;
    for(let t=0;t<cmds.length;){
      const input=cmds[t],g=body.grounded;
      rows.push(...runwayObservation(world,body,coin),actionClass(world,body,coin,input));
      const stop=Math.min(t+4,cmds.length);
      do {
        step(world,body,cmds[t++]);
        if(g!==body.grounded||body.coyote>0&&body.coyote<=3/144)break;
      }while(t<stop && !(cmds[t]&(JUMP|CUT_JUMP)) && (cmds[t]&~(JUMP|CUT_JUMP))===(input&~(JUMP|CUT_JUMP)));
    }
  }
  const file=dir+'/'+split+'.f32';writeFileSync(file,Buffer.from(Float32Array.from(rows).buffer));
  meta.push({file,split,attempts:count,pickups,examples:rows.length/33});
}
writeFileSync(dir+'/data.json',JSON.stringify(meta,null,2));console.log(meta);
