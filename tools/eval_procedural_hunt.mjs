import {readFileSync,writeFileSync} from 'node:fs';
import {huntCourse,families,hunts} from './procedural_hunt.mjs';
import {generator} from './spider_courses.mjs';
import {huntStep,observeHunt} from '../dist/hunt-motor.js';
import {recoveryAction} from '../dist/spider-recovery.js';
import {canCatchFly,moveFly} from '../dist/fly.js';
import {createFlyRoute} from '../dist/fly-route.js';
import {DT,supportPoints,step} from '../dist/runner.js';
import {createSpiderBrain} from '../dist/spider-brain.js';
import {createSilkWeb} from '../dist/silk-web.js';

const [out,actorFile,mode='motor',rounds='8',seed='9823771',split='test']=process.argv.slice(2);
if(!['train','test'].includes(split))throw Error('Choose train or test seed partition');
const actor=actorFile==='bundled'?(await import('../dist/hunt-weights.js')).huntWeights:JSON.parse(readFileSync(actorFile,'utf8'));
const random=generator(+seed);
const select=(w,b,f)=>recoveryAction(actor,observeHunt(w,b,f));
const results=[];
for(let i=0;i<+rounds*families.length*hunts.length;i++){
  const courseSeed=(split==='test'?0x80000000:0)+Math.floor(random()*0x80000000);
  const family=i%families.length,placement=Math.floor(i/families.length)%hunts.length;
  for(const policy of mode==='motor'?['random','aim','learned']:mode==='silk'?['withoutSilk','combined']:['planner','combined']){
    const {w,b,fly:f,labels}=huntCourse(courseSeed,family,placement),rng=generator(courseSeed^7993);
    let tick=0,hit=false,spans=0,rode=false,branched=false;
    if(mode==='motor'){
      for(;tick<65 && !hit;tick++){
        const action=policy==='learned'?select(w,b,f):policy==='random'?Math.floor(rng()*12):10;
        hit=huntStep(w,b,f,action);
      }
    }else{
      const web=createSilkWeb(rng,undefined,undefined,policy==='planner'?null:select);
      const brain=createSpiderBrain(),points=supportPoints(w,77);
      const dry=policy==='withoutSilk'?createFlyRoute(select):null;
      for(;tick<24*144;tick++){
        if(dry)dry.update(w,b,f);
        const goal=dry?null:web.goal(w,b,true,f,true);
        f.age+=DT;moveFly(w,f);
        const cmd=brain.act(w,b,goal,points,true,null,f);
        if(dry)step(w,b,dry.choose(w,b,cmd));
        else{
          if(!web.riding)web.move(w,b,cmd);
          web.advance(w,b,f);
        }
        if(tick%18===0){
          const paths=web.paths().filter(s=>s.end);
          spans=Math.max(spans,paths.length);
          branched ||= paths.some(s=>s.anchor.host || s.end.host);
        }
        rode ||= !!b.spiderOnSilk;
        if(canCatchFly(w,b,f)){hit=true;break;}
      }
    }
    results.push({seed:courseSeed,family:families[family],placement:hunts[placement],boxes:labels.length,policy,hit,spans,rode,branched,tick});
  }
}
const summary={};
for(const v of results){
  const s=summary[v.policy]??={caught:0,trials:0,built:0,rode:0,branched:0,chargedTicks:0};
  s.caught+=+v.hit;s.built+=+(v.spans>0);s.chargedTicks+=v.tick;s.trials++;s.rode+=+v.rode;s.branched+=+v.branched;
}
const cases={};
if(mode==='silk'){
  for(let i=0;i<results.length;i+=2){
    const [dry,web]=results.slice(i,i+2);
    if(dry.hit && web.hit)continue;
    const bucket=web.hit?'recoveredWithSilk':dry.hit?'slowerWithSilk':'bothTimedOut';
    (cases[bucket]??=[]).push({seed:web.seed,family:web.family,placement:web.placement,
      rode:web.rode,branched:web.branched});
  }
}
writeFileSync(out,JSON.stringify({seed:+seed,split,mode,summary,cases,results},null,2));
console.log(summary);
