import {mkdirSync,writeFileSync} from 'node:fs';
import {step,JUMP,CUT_JUMP} from '../dist/runner.js';
import {wallObservation,actionClass} from '../dist/coin-policy.js';
import {wallCourse} from './wall_courses.mjs';
import {seeded} from './detour_challenges.mjs';
const root='runs/wall-hop',meta=[];
mkdirSync(root,{recursive:true});
for(const [split,parts,seed] of [['train',18,20237],['validation',2,43218]]){
  const random=seeded(seed);
  for(let part=0;part<parts;part++){
    const rows=[];let kicks=0;
    for(let i=0;i<200;i++){
      let course;do{course=wallCourse(random,i%2===1,random()<.55);}while(!course);
      const {world,body,coin,commands,kickTicks}=course;
      kicks+=kickTicks.length;
      for(let t=0;t<commands.length;){
        const input=commands[t],ground=body.grounded,wall=body.wall;
        rows.push(...wallObservation(world,body,coin),actionClass(world,body,coin,input));
        const stop=Math.min(commands.length,t+4);
        do {step(world,body,commands[t++]);
          if(body.grounded!==ground||body.wall!==wall||body.coyote>0&&body.coyote<=3/144)break;
        }while(t<stop && !(commands[t]&(JUMP|CUT_JUMP)) &&
          (commands[t]&~(JUMP|CUT_JUMP))===(input&~(JUMP|CUT_JUMP)));
      }
    }
    const file=root+'/'+split+'-'+part+'.f32';
    writeFileSync(file,Buffer.from(Float32Array.from(rows).buffer));
    meta.push({split,file,courses:200,kicks,examples:rows.length/41});
  }
}
writeFileSync(root+'/data.json',JSON.stringify(meta,null,2));
console.log(meta.reduce((n,r)=>n+r.examples,0),'decisions');
