import {readFileSync,writeFileSync} from 'node:fs';
import {generator} from '../spider_courses.mjs';
import {createSession} from '../persistent_session.mjs';
import {chooseForaging} from '../../dist/persistent-hunt.js';
import {foragingActor} from '../../dist/persistent-weights.js';
import {actor,desktopMotor} from './desktop.mjs';

const [path,output,count='12',seconds='120',start='183039']=process.argv.slice(2);
const model=JSON.parse(readFileSync(path,'utf8')),results=[];
for(let i=0;i<+count;i++){
  const seed=+start+4099*i,family=i%6;
  for(const name of ['shipped','sampled','greedy','remember']){
    const rng=generator(seed+18307);
    const animal=name==='shipped'?null:desktopMotor({rememberBuild:name==='remember'});
    const choose=animal?actor(model,name==='greedy'?null:rng):
      obs=>chooseForaging(obs,foragingActor.layers,foragingActor.sample?rng:null,foragingActor.available);
    const session=createSession(seed,family,+seconds,false,null,false,{animal});
    let step=session.run();
    while(!step.done)step=session.run(choose(step.obs));
    const m=session.metrics();
    results.push({name,...m,actions:animal?.counts});
    console.log(seed,family,name,m.issued,m.picked,m.delivered,m.assisted,m.sites);
  }
}
writeFileSync(output,JSON.stringify(results,null,2));
