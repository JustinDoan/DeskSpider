import {readFileSync,writeFileSync} from 'node:fs';
import {createCoinPlanner} from '../dist/coin-planner.js';
import {adoptCoinRoute,coinLaunch,buildWorld,place,supportPoints} from '../dist/runner.js';
import {micaPose,micaPlacement} from '../dist/spider.js';
import {createSpiderBrain} from '../dist/spider-brain.js';
import {createFlyHabitat} from '../dist/fly.js';
import {createSilkWeb} from '../dist/silk-web.js';
import {chooseForaging} from '../dist/persistent-hunt.js';
import {generator} from './spider_courses.mjs';

const pause=Symbol('next policy decision');
// All delivery credit is issued by the real home's attach phase.
const rewards={
  harvest:{snag:.35,newSnagCell:0,pickup:.35,silkPickup:.7,delivery:3,silkDelivery:5,
    repeatDelivery:0,netDelivery:0,newCell:0,strandCost:.015},
  net:{snag:.4,newSnagCell:.7,pickup:.08,silkPickup:.7,delivery:.35,silkDelivery:6,
    repeatDelivery:1,netDelivery:2,newCell:.065,strandCost:.015}
};
const box=(id,x1,y1,x2,y2)=>({id,type:'box',mode:'solid',x1,y1,x2,y2});
function scene(seed,family){
  const rng=generator(seed),width=[1280,1600,1920,2560][Math.floor(rng()*4)],height=Math.round(width*(.49+.21*rng()));
  const labels=[];
  if(family===1 || family===2){
    const n=family===1?2+Math.floor(rng()*3):5+Math.floor(rng()*5);
    for(let i=0;i<n;i++){
      const x=width*(.06+.82*(i+rng()*.5)/n),y=height*(.12+.55*rng());
      labels.push(box('p'+i,x,y,Math.min(width-12,x+width*(.035+rng()*.10)),Math.min(height-16,y+height*(family===1?.45+rng()*.24:.03+rng()*.15))));
    }
  }else if(family===3){
    const a=.22+rng()*.18;
    for(let i=0;i<6;i++)labels.push(box('menu'+i,width*a,height*(.14+.12*i),width*(a+.10),height*(.16+.12*i)));
    labels.push(box('article',width*.64,height*.12,width*.94,height*.88));
  }else if(family===4 || family===5){
    // A centered reading column or a chat pane with an input bar.
    const chat=family===5,gutter=.14+.09*rng(),left=chat?gutter+.04:.2+.08*rng();
    if(chat){
      labels.push(box('rooms',0,0,width*gutter,height));
      labels.push(box('input',width*left,height*.84,width*.95,height*.94));
    }else labels.push(box('header',0,0,width,height*.08));
    const rows=12+Math.floor(rng()*12);
    for(let j=0;j<rows;j++){
      const y=height*(.14+j*(chat?.61:.73)/rows);
      labels.push({id:'text'+j,type:'floor',x1:left*width,x2:width*(left+(.74-left)*(.58+.42*rng())),y1:y,y2:y});
    }
  }
  return buildWorld(labels,width,height,'spider');
}

export function createSession(seed,family,seconds,training=false,onFrame=null,netReward=false,{detours=false,legacyClock=false,siteReward=false,animal=null}={}){
  const rng=generator(seed+73),w=scene(seed,family),b=place(w,{x:w.width*(.08+.84*rng()),y:w.height},true);
  const brain=createSpiderBrain(),points=supportPoints(w,77),flies=createFlyHabitat(seed+5099);
  let action=null,obs,tick=0,done=false,reward=0,snagged=0,picked=0,delivered=0,assisted=0,latency=0;
  let lastSnag=-1,firstSnagTick=null,fromWeb=false,order=null,nextRelease=0,issued=0;
  const plan=detours?createCoinPlanner():null;
  let commands=[],cursor=0,routes=0;
  const decisions=[0,0,0,0],web=createSilkWeb(generator(seed+401),undefined,undefined,undefined,undefined,features=>{
    if(animal){
      const mode=animal.mode();
      decisions[mode]++;
      return mode;
    }
    obs=features;
    if(action===null)throw pause;
    const selected=action;decisions[selected]++;action=null;return selected;
  });
  // Some training sessions begin with early insects. Evaluation uses the live
  // habitat's normal initial and subsequent release timers throughout.
  const busyAir=training && rng()<.65;
  const rewardFor=netReward?rewards.net:rewards.harvest;
  const snagCells=new Set(),explored=new Set(),occupied=new Set(),branched=new Set(),counted=new WeakSet();
  // Count a completed bridge once, even if swinging silk moves into another
  // zone. No credit for dangling tails, duplicate material or a moving body.
  function surveySites(){
    let bonus=0;
    for(const s of web.captureStrands()){
      if(!s.district || counted.has(s))continue;
      counted.add(s);
      const p=s.nodes[Math.floor(s.nodes.length/2)];
      const zone=Math.min(3,Math.max(0,Math.floor(4*p.x/w.width)))+
        4*Math.min(2,Math.max(0,Math.floor(3*p.y/w.height)));
      if(!occupied.has(zone)){occupied.add(zone);bonus+=.55;}
      if((s.anchor.host || s.end.host) && !branched.has(zone)){branched.add(zone);bonus+=.15;}
    }
    return bonus;
  }
  const cell=p=>Math.min(7,Math.max(0,Math.floor(p.x/w.width*8)))+8*Math.min(4,Math.max(0,Math.floor(p.y/w.height*5)));
  function surveyMaterial(cells){
    for(const s of web.captureStrands())for(const p of s.nodes)cells.add(cell(p));
    return cells.size;
  }
  let previousGoal=null,orbSnags=0;
  function run(choice=null){
    action=choice;reward=0;
    try{
      while(tick<seconds*144){
        if(animal && tick%animal.stride===0){
          if(action===null){
            obs=animal.observe(w,b,web,flies.fly,previousGoal,tick);
            throw pause;
          }
          animal.select(action);
          action=null;
        }
        if(!web.returning)cursor=commands.length;
        let replay=cursor<commands.length;
        const goal=web.goal(w,b,!replay,flies.fly);
        previousGoal=goal;
        if(plan && !replay && goal && web.returning){
          const target=web.detour();
          if(target){
            const launch=coinLaunch(w,b),q=brain.recoveryTarget(target,tick/144*1000);
            const answer=plan(w,launch.start,q,180,1);
            commands=adoptCoinRoute(w,b,target,answer,launch.lead)??[];cursor=0;
            if(commands.length){routes++;replay=true;}
          }
        }
        if(!web.carrying){
          if(busyAir && !flies.fly && tick>=nextRelease){
            flies.release(w,b);nextRelease=tick+144*(12+21*rng());
          }
          flies.advance(w,b,!legacyClock || !goal,web);
        }
        const f=flies.fly;
        if(f)issued=Math.max(issued,f.id);
        if(f?.trapped && lastSnag!==f.id){lastSnag=f.id;firstSnagTick=tick;snagged++;
          if(f.trapped.strand?.orb)orbSnags++;
          const location=cell(f);
          reward+=rewardFor.snag+(snagCells.has(location)?0:rewardFor.newSnagCell);
          snagCells.add(location);}
        if(plan || !web.riding){
          const input=brain.act(w,b,goal,points,true,null,f);
          if(!web.riding){
            const motor=animal?.command(w,b,web,goal,tick);
            web.move(w,b,replay?commands[cursor++]:motor??input,motor!=null);
          }
        }
        web.advance(w,b,f);
        if(!web.carrying && flies.collect(w,b)){
          fromWeb=!!f.trapped;if(fromWeb)latency+=tick-firstSnagTick;
          picked++;reward+=fromWeb?rewardFor.silkPickup:rewardFor.pickup;web.catchFly(f);
        }
        if(web.delivered>delivered){
          delivered=web.delivered;assisted+=+fromWeb;
          reward+=fromWeb?rewardFor.silkDelivery:rewardFor.delivery;
          if(fromWeb && netReward)reward+=rewardFor.repeatDelivery*Math.min(2,assisted-1)
            +rewardFor.netDelivery*surveyMaterial(new Set())/40;
        }
        tick++;
        if(onFrame && [60*144,180*144,300*144].includes(tick)){
          const tile=micaPose(b,tick/144*1000);
          onFrame({seconds:tick/144,width:w.width,height:w.height,solids:w.solids,delivered,assisted,
            fly:f && {x:f.x,y:f.y,trapped:!!f.trapped},sprite:{tile,...micaPlacement(w,b,tile)},
            lines:Array.from(web.captureStrands(),s=>s.nodes.map(p=>[p.x,p.y]))});
        }
        if(tick%144===0){
          if(netReward && tick%(6*144)===0){
            const before=explored.size;surveyMaterial(explored);reward+=rewardFor.newCell*(explored.size-before);
          }
          const stats=web.quietStats;
          if(stats.fastened>(order??0)){
            const bonus=surveySites();
            if(siteReward)reward+=bonus;
          }
          // Small material charge for completed construction. No reward for
          // simply requesting a strand, waiting, or repeating a fly contact.
          reward-=rewardFor.strandCost*Math.max(0,stats.fastened-(order??0));order=stats.fastened;
        }
      }
      done=true;
    }catch(e){if(e!==pause)throw e;}
    return {obs,reward,done};
  }
  function metrics(){
    const cells=new Set();let length=0;
    for(const s of web.captureStrands())for(let i=0;i<s.nodes.length;i++){
      const p=s.nodes[i];cells.add(cell(p));
      if(i)length+=Math.hypot(p.x-s.nodes[i-1].x,p.y-s.nodes[i-1].y);
    }
    return {seed,family,seconds,issued,snagged,picked,delivered,assisted,latencyTicks:latency,coverage:cells.size/40,length,quiet:web.travelStrands,sites:occupied.size,decisions,routes,
      orbs:web.quietStats.completedOrbs,orbStitches:web.quietStats.stitches,orbSnags};
  }
  return {run,metrics};
}

if(process.argv[1]?.endsWith('persistent_session.mjs')){
  const [which='baseline',start='7291',count='4',duration='300',output]=process.argv.slice(2);
  const sample=process.argv.includes('--sample');
  const controls={baseline:0,expand:1,hunt:2,perch:3};
  const control=controls[which],weights=control==null?JSON.parse(readFileSync(which,'utf8')):null;
  const results=[],frames=[];
  for(let i=0;i<Number(count);i++){
    const seed=+start+4099*i,session=createSession(seed,i%(process.argv.includes('--pages')?6:4),+duration,false,
      i===0 && process.argv.includes('--frames')?frame=>frames.push(frame):null,false,
      {detours:process.argv.includes('--desktop'),legacyClock:process.argv.includes('--legacy-clock')});
    const draws=sample?generator(seed+18307):null;
    let step=session.run();
    while(!step.done)step=session.run(weights?chooseForaging(step.obs,weights,draws,process.argv.includes('--available')):control);
    results.push(session.metrics());
  }
  if(output)writeFileSync(output,JSON.stringify(results,null,2));
  if(frames.length)writeFileSync(output+'.frames.json',JSON.stringify(frames));
  console.log(JSON.stringify(results));
}
