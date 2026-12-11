import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {readFileSync} from 'node:fs';
import {course, families, generator, desktopCourses, desktopCourse} from './spider_courses.mjs';
import {recoveryWeights} from '../dist/spider-recovery-weights.js';
import {observeRecovery, recoveryAction, recoveryMove} from '../dist/spider-recovery.js';
import {createCoinPlanner} from '../dist/coin-planner.js';
import {createSpiderBrain,standardWeights} from '../dist/spider-brain.js';
import {spiderCoinRoute} from '../dist/spider-coin-route.js';
import {buildWorld,place,step} from '../dist/runner.js';
import {touchesCoin} from '../dist/coins.js';

const file=process.argv[2]??'runs/mica-corners/actor.json';
const weights=file==='shipped'?recoveryWeights:JSON.parse(readFileSync(file,'utf8').replace(/^\uFEFF/,''));
const samples=Number(process.argv[3]??64), seed=Number(process.argv[4]??482103);
const random=generator(seed), groups={};

function unseen(random,family) {
  const flip=random()<.5,t=340+random()*64,len=155+random()*110,l=160+random()*145,r=l+len;
  const boxes=[];
  function box(left,y,right,bottom) {
    boxes.push({id:'box'+boxes.length,type:'box',mode:'solid',x1:flip?960-right:left,
      x2:flip?960-left:right,y1:y,y2:bottom});
  }
  let start,goal,side=0;
  if(family==='far-face'){
    box(l,t,r,t+30);start=[r+11.5,t+33];goal=[l-3,t+19];side=flip?1:-1;
  } else {
    box(0,t+30,l+50,t+50);box(l-35,t-58,r+35,t-37);
    start=[15+random()*60,540];goal=[l+12,t-65];
  }
  const w=buildWorld(boxes,960,540,'spider');
  const b=place(w,{x:flip?960-start[0]:start[0],y:start[1]});
  b.spiderFace=side;b.grounded=!side;b.coyote=side?0:.075;
  return {w,b,goal:{x:flip?960-goal[0]:goal[0],y:goal[1],coinId:1}};
}

const split=process.argv[5]??'test';
const referenceDir=process.env.MICA_REFERENCE_DIST;
const reference=referenceDir ? (await import(pathToFileURL(resolve(referenceDir,'spider-coin-route.js')))).spiderCoinRoute : null;
const referenceStep=referenceDir ? (await import(pathToFileURL(resolve(referenceDir,'runner.js')))).step : null;
const desktops=desktopCourses(JSON.parse(readFileSync('runs/coin-navigation/maps.json','utf8')),split);
for(const family of [...families,'far-face','stacked-overhang','desktop']){
  const group={};
  for(const mode of ['direct','learned','prior','planner'])group[mode]={hits:0,ticks:0};
  if(reference)group.release={hits:0,ticks:0};
  group.paired={both:0,oldTicks:0,newTicks:0,gained:0,lost:0,recoveredOnRetry:0};
  group.actorSelected=0;
  groups[family]=group;
  for(let i=0;i<samples;i++){
    const {w,b,goal}=family==='desktop'?desktopCourse(desktops[i%desktops.length],random):families.includes(family)?course(random,family):unseen(random,family);
    const brain=createSpiderBrain(),direct={...b},learned={...b};
    for(let j=1;j<=1170;j++){
      step(w,direct,brain.act(w,direct,goal,[],false));
      if(touchesCoin(w,direct,goal)){group.direct.hits++;group.direct.ticks+=j;break;}
    }
    const commands=[];
    for(let j=0;j<65;j++){
      const action=recoveryAction(weights,observeRecovery(w,learned,goal));
      if(recoveryMove(w,learned,goal,action,commands)){group.learned.hits++;group.learned.ticks+=commands.length;break;}
    }
    let oldLength=0,newLength=0;
    for(const mode of reference?['release','prior','planner']:['prior','planner']){
      const planned=mode==='release'?reference(w,b,goal,undefined,180):
        spiderCoinRoute(w,b,goal,undefined,180,null,mode==='prior'?null:weights);
      if(planned.navigation==='spider-puffer')group.actorSelected++;
      if(planned.reached){
        const body={...b};
        const replayStep=mode==='release'?referenceStep:step;
        for(const cmd of planned.commands)replayStep(w,body,cmd);
        if(!touchesCoin(w,body,goal))throw Error('Planner returned a route that missed on replay');
        group[mode].hits++;group[mode].ticks+=planned.commands.length;
        if(mode===(reference?'release':'prior'))oldLength=planned.commands.length;
        if(mode==='planner')newLength=planned.commands.length;
      }
    }
    if(oldLength && newLength){
      group.paired.both++;group.paired.oldTicks+=oldLength;group.paired.newTicks+=newLength;
    } else if(oldLength){
      group.paired.lost++;
      const plan=createCoinPlanner();
      for(let misses=1;misses<=4;misses++){
        const answer=plan(w,b,{...goal,misses,spiderWeights:standardWeights},180,1);
        if(!answer.reached)continue;
        const ghost={...b};
        for(const cmd of answer.commands)step(w,ghost,cmd);
        if(!touchesCoin(w,ghost,goal))throw Error('Retry missed on replay');
        group.paired.recoveredOnRetry++;
        break;
      }
    }
    else if(newLength)group.paired.gained++;
  }
}
console.log(JSON.stringify({samples,seed,split,desktopLayouts:desktops.length,groups},null,2));
