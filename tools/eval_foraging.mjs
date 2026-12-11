import {readFileSync,writeFileSync} from 'node:fs';
import {buildWorld,place,supportPoints} from '../dist/runner.js';
import {createSpiderBrain} from '../dist/spider-brain.js';
import {createSilkWeb} from '../dist/silk-web.js';
import {createFlyHabitat} from '../dist/fly.js';
import {travelScore} from '../dist/quiet-policy.js';
import {weaveScore} from '../dist/weave-policy.js';
import {silkPreference} from '../dist/silk-policy.js';
import {generator} from './spider_courses.mjs';

const [policy,seedText='40081',dir='runs/foraging-silk']=process.argv.slice(2);
const read=p=>JSON.parse(readFileSync(p,'utf8'));
const design=read(policy==='baseline' || policy==='quiet'?'runs/mica-design/actor.json':dir+'/actor.json');
const forage=read(dir+'/forage-actor.json');
const quiet=policy==='baseline' || policy==='pounce'?travelScore:(obs,open)=>travelScore(obs)+(policy!=='open' || open?3*weaveScore(obs,forage):0);
const box=(id,x1,y1,x2,y2)=>({id,type:'box',mode:'solid',x1,y1,x2,y2});
const scenes=[['open',1920,1080,[]],['panels',960,540,[box('left',130,90,185,490),box('middle',378,150,422,498),box('right',655,100,740,460)]],
  ['notched',960,540,read('runs/stepped-geometry/replay.json').labels],
  ['notebook',1160,680,read('runs/optimization-data/text/test/notebook-013/labels.json').labels]];
const results=[];
for(const [scene,width,height,labels] of scenes)for(let i=0;i<4;i++){
  const seed=+seedText+i*239,world=buildWorld(labels,width,height,'spider'),body=place(world,{x:world.width*(.13+.19*i),y:world.height-1},true);
  const points=supportPoints(world,77),brain=createSpiderBrain(),web=createSilkWeb(generator(seed),undefined,x=>silkPreference(x,design),undefined,quiet);
  for(let t=0;t<144*120;t++){
    const goal=web.goal(world,body,true);
    if(!web.riding)web.move(world,body,brain.act(world,body,goal,points,true));
    web.advance(world,body);
  }
  const strands=[...web.captureStrands()],snapshot={captureStrands:()=>strands,holdsStrand:s=>strands.includes(s)};
  if(process.argv.includes('--snapshot') && i===0 && (scene==='open' || scene==='panels')){
    const snapshot={width:world.width,height:world.height,solids:world.solids,
      webs:strands.map(s=>s.nodes.map(p=>[p.x,p.y]))};
    writeFileSync(dir+'/snapshot-'+scene+'-'+policy+'.json',JSON.stringify(snapshot));
  }
  let caught=0,launched=0;
  // Identical starts for each policy. Independently released flies traverse
  // frozen, settled geometry; no spider removes prey or changes the next trial.
  const spawn=place(world,{x:world.width*.13,y:world.height},true);
  for(let j=0;j<240;j++){
    const flies=createFlyHabitat(generator(seed+j*8191+973811)()*4294967296);
    if(!flies.release(world,spawn))continue;
    launched++;
    for(let k=0;k<432;k++){
      flies.advance(world,spawn,false,snapshot);
      if(flies.fly.trapped){caught++;break;}
    }
  }
  const length=strands.reduce((sum,s)=>sum+s.nodes.slice(1).reduce((v,p,j)=>v+Math.hypot(p.x-s.nodes[j].x,p.y-s.nodes[j].y),0),0);
  results.push({scene,seed,launched,caught,strands:strands.length,length,home:web.hasHome,quiet:web.travelStrands,branches:strands.filter(s=>s.anchor?.host || s.end?.host).length});
}
writeFileSync(dir+'/desktop-'+policy+'-'+seedText+'.json',JSON.stringify(results,null,2));
console.log(policy,results.reduce((v,r)=>v+r.caught,0),'of',results.reduce((v,r)=>v+r.launched,0),'intercepted');
