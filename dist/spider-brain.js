import {LEFT, RIGHT, JUMP, CLIMB} from './controls.js';

import {buriedCoin,COIN_RADIUS} from './coins.js';
import {seesFly} from './fly.js';
import {ROUND_EDGE,DESCEND,STRIKE,DOWN_STRIKE,encodePounce} from './spider.js';

// Every row is a clipped linear neuron. Rows read this sample's activities;
// memory reads the previous sample of "sight". Numbers here are the program.
const inputs=['bias','bearing','velocity','distance','rise','ground','edge','wall','goal','memory','ledge','covered','escape','restMemory','restPulse',
  'seen','flyX','flyUp','flyVx','flyVy','flyDist','lastFocus','lastRecovery','flight','onWall','below','inverted','invertedX','invertedUp','spanX','exitDir','alongWall','dropBelow','climbRim','lowerRim','walkOnly','roamLeap','threadX','threadY'];
const circuit={
  // Sight nearby ledges from a standstill. Elevation and distance recruit more leg extension.
  explore: {restMemory:1, restPulse:.001},
  near: {bias:1.8, distance:-1.8},
  inspect: {bias:1.25, distance:-.28},
  far: {distance:4, bias:-.55},
  above: {rise:4, bias:-.45},
  interest: {far:1, above:1},
  prey: {near:2, interest:2, bias:-2.32},
  stimulus: {prey:1, edge:1, wall:1, ledge:1.4, inspect:.35, interest:.35, bias:-.35},
  goingAround: {exitDir:1},
  goingBack: {exitDir:-1},
  sight: {roamLeap:.19,walkOnly:-2,goingAround:-2,goingBack:-2,alongWall:-2,dropBelow:-2,memory:1, stimulus:.105, covered:-1, ground:1, goal:1, bias:-2.018},
  brace: {walkOnly:-8,prey:2, edge:2, ledge:2, ground:2, goal:2, bias:-5},
  right: {exitDir:11,alongWall:-12,bearing:3, escape:9, velocity:-.26, brace:-4, goal:4, bias:-4.08},
  left: {exitDir:-11,alongWall:-12,bearing:-3, escape:-9, velocity:.26, brace:-4, goal:4, bias:-4.08},
  // Retinal evidence accumulates over several samples. A missed strike inhibits
  // immediate relaunch. Signed pairs implement positive/negative motor channels.
  recovery: {lastRecovery:.965,flight:.22,bias:-.012},
  focus: {lastFocus:.87,seen:.17,bias:-.023},
  closeFly: {bias:1.7,flyDist:-1},
  wideDrop: {inverted:2,spanX:3,bias:-2.95},
  strikeCharge: {wideDrop:-2,focus:1.45,closeFly:1,seen:1,recovery:-2,bias:-2.05},
  drive: {sight:1,strikeCharge:1},
  jump: {drive:1.4, ground:1, bias:-1.5},
  stalkR: {onWall:-4,flyX:2,focus:2,seen:1,closeFly:-2.6,bias:-2.65},
  stalkL: {onWall:-4,flyX:-2,focus:2,seen:1,closeFly:-2.6,bias:-2.65},
  ceilingR: {invertedX:4,focus:2,inverted:1,seen:1,bias:-4.75},
  ceilingL: {invertedX:-4,focus:2,inverted:1,seen:1,bias:-4.75},
  stalkUp: {flyUp:2,focus:2,seen:1,onWall:1,closeFly:-2,bias:-3.55},
  stalkDown: {flyUp:-2,focus:2,seen:1,onWall:1,closeFly:-2,bias:-3.55},
  // A 0.40 s intercept, using current displacement and the fly's velocity.
  // The vertical bias supplies the lift lost to gravity during the strike.
  throwR: {flyX:1.028,invertedX:.685,flyVx:.257}, throwL: {flyX:-1.028,invertedX:-.685,flyVx:-.257},
  throwUp: {flyUp:.588,invertedUp:.392,inverted:-.10,flyVy:-.147,bias:.306},
  throwDown: {flyUp:-.588,invertedUp:-.392,inverted:.10,flyVy:.147,bias:-.306},
  wallUp: {climbRim:5,lowerRim:-5,rise:3,goal:1,onWall:1,bias:-2.08},
  weaveLeft:{threadX:-1}, weaveRight:{threadX:1}, weaveUp:{threadY:-1}, weaveDown:{threadY:1},
  round: {goingAround:1,goingBack:1,climbRim:1,lowerRim:1},
  release: {dropBelow:1},
  wallDown: {lowerRim:5,climbRim:-5,below:3,goal:1,onWall:1,bias:-2.08},
  reach: {distance:.34},
  lift: {bias:.48, distance:.14, rise:.68},
  climb: {wall:1, above:1, goal:1, bias:-2}
};
export const connections=[
  {id:'retention',row:'sight',col:'memory',label:'Sighting memory',min:.80,max:1,step:.01},
  {id:'excitation',row:'sight',col:'stimulus',label:'Sighting speed',min:.03,max:.22,step:.005},
  {id:'launch',row:'jump',col:'drive',label:'Pounce drive',min:0,max:2.5,step:.05},
  {id:'curiosity',row:'explore',col:'restPulse',label:'Roaming drive',min:0,max:.004,step:.00025},
  {id:'attention',row:'focus',col:'seen',label:'Prey attention',min:0,max:.32,step:.01},
  {id:'lead',row:'throwR',col:'flyVx',label:'Motion lead',min:0,max:.50,step:.001}
];
export const standardWeights=Object.fromEntries(connections.map(w=>[w.id,circuit[w.row][w.col]]));
// Earlier saved programs have the three hunting connections.
export function readWeights(obj){
  if(obj && !Object.hasOwn(obj,'curiosity'))obj={...obj,curiosity:standardWeights.curiosity};
  if(obj && !Object.hasOwn(obj,'attention'))obj={...obj,attention:standardWeights.attention};
  if(obj && !Object.hasOwn(obj,'lead'))obj={...obj,lead:standardWeights.lead};
  return validWeights(obj)?obj:null;
}
export function validWeights(obj){
  return obj && typeof obj==='object' && Object.keys(obj).length===connections.length &&
    connections.every(w=>Number.isFinite(obj[w.id]) && obj[w.id]>=w.min && obj[w.id]<=w.max);
}
const names=[...inputs,...Object.keys(circuit)];
const at=Object.fromEntries(names.map((name,i)=>[name,i]));
const clip=x=>Math.max(0,Math.min(1,x));
const signed=x=>Math.max(-1,Math.min(1,x));

export function createSpiderBrain(weights=standardWeights){
  let currentWeights;
  const activity=new Float64Array(names.length);
  const rows=Object.entries(circuit).map(([name,edges])=>({
    to:at[name], sources:Object.keys(edges).map(key=>at[key]), weights:Object.values(edges)
  }));
  function program(values){
    values=readWeights(values);
    if(!values)throw new RangeError('Invalid Mica weights');
    currentWeights={...values};
    function write(rowName,col,value){
      const row=rows[at[rowName]-inputs.length];
      row.weights[row.sources.indexOf(at[col])]=value;
    }
    for(const knob of connections)write(knob.row,knob.col,values[knob.id]);
    // Mirror the velocity synapse into the other three direction channels.
    write('throwL','flyVx',-values.lead);
    write('throwUp','flyVy',-values.lead*.147/.257);
    write('throwDown','flyVy',values.lead*.147/.257);
  }
  program(weights);
  let sample=0, held=0, perch=null, lifetime=0, history=[], lastWorld, previousGoal=null;
  let followPoint=null,stationaryTicks=0,flyId=null,huntState=null;
  let previousSighting=null,unseenSamples=0,lookout=null,nextLookout=0;
  let bout=0,pulse=18,wasFlying=false,restCount=0,lastPointer=null,orientTicks=0;
  function settle(b){
    perch=null;lifetime=0;wasFlying=false;activity[at.explore]=0;
    // Vary the interval between bouts on a reproducible replay.
    const seed=Math.sin((++restCount)*17.13+b.x*.073+b.y*.041)*43758.5453;
    pulse=restCount%15===0?9:80+(seed-Math.floor(seed))*72;
  }
  let attentionId=null, bestGap=Infinity, lastProgress=0, lastSearch=-Infinity;
  // A queued, unreachable coin should eventually yield attention to the next coin.
  function nextCoin(world,b,coins,now){
    let coin=coins.next(now);
    while(coin && buriedCoin(world,coin)){
      coin.retryAt=Infinity;
      coin=coins.next(now);
    }
    if(!coin){attentionId=null;return null;}
    const gap=Math.hypot(coin.x-b.x-world.bodyWidth/2,coin.y-b.y-world.bodyHeight/2);
    if(coin.coinId!==attentionId || gap<bestGap-8){
      attentionId=coin.coinId;bestGap=gap;lastProgress=now;
    } else if(now-lastProgress>4800 && coins.items.length>1){
      coins.defer(coin.coinId,now);
      attentionId=null;return coins.next(now);
    }
    return coin;
  }
  function needsRoute(coin,now){
    return coin && coin.coinId===attentionId && now-lastProgress>=1100 && now-lastSearch>=700;
  }
  function recoveryTarget(coin,now){
    lastSearch=now;
    return {...coin,spiderWeights:currentWeights};
  }
  function reset(){
    attentionId=null;lastSearch=-Infinity;flyId=null;previousSighting=null;huntState=null;followPoint=null;stationaryTicks=0;pulse=18;bout=0;restCount=0;wasFlying=false;lastPointer=null;orientTicks=0;
    unseenSamples=0;lookout=null;nextLookout=0;activity.fill(0);sample=0;held=0;perch=null;lifetime=0;history=[];previousGoal=null;
  }
  // Perch nomination uses collision geometry. It has no access to motor outputs.
  function nominate(world,body,points,prey=null){
    const cx=body.x+world.bodyWidth/2, feet=body.y+world.bodyHeight;
    const unit=world.bodyHeight/13;
    let best,high=-Infinity;
    function consider(x,y,face=0){
      if(x<world.bodyWidth/2 || x>world.width-world.bodyWidth/2 || y<world.bodyHeight || y>world.height)return;
      if(world.solids.some(([l,t,r,d])=>x+world.bodyWidth/2>l+.01 && x-world.bodyWidth/2<r-.01 && y>t+.01 && y-world.bodyHeight<d-.01))return;
      const dx=(x-cx)/unit,up=(feet-y)/unit,d=Math.hypot(dx,up);
      if(d<28 || Math.abs(dx)>355 || up>world.jump**2/(2*world.gravity*unit)-5 || up< -130)return;
      const visited=history.some(q=>Math.hypot(q.x-x,q.y-y)<39*unit);
      let score=(face && face!==body.spiderFace?18:0)+up*.75-Math.abs(d-165)*.48+(Math.sign(dx)===body.facing?12:0)-(visited?180:0);
      if(!prey && !face && up>18 && Math.abs(dx)>35)score+=38;
      if(!prey && face && face===body.spiderFace)score-=48;
      if(prey){
        const before=Math.hypot(prey.x-cx,prey.y-feet+world.bodyHeight/2);
        const after=Math.hypot(prey.x-x,prey.y-y+world.bodyHeight/2);
        if(before-after<25*unit || Math.abs(up)<12) return;
        score=(before-after)/unit-.18*d;
      }
      if(score>high){high=score;best={x,y,face};}
    }
    for(const p of points)consider(p.x+world.bodyWidth/2,p.y+world.bodyHeight);
    for(const edge of world.clingEdges){
      if(edge.max-edge.min<world.bodyHeight*1.5)continue;
      if(edge.axis==='y'){
        if(feet<edge.at)continue;
        const x=Math.max(edge.min+world.bodyWidth/2,Math.min(edge.max-world.bodyWidth/2,cx));
        consider(x,edge.at+world.bodyHeight,2);
      } else {
        const side=edge.direction || (cx<edge.at?1:-1);
        if((edge.at-cx)*side<0)continue;
        const y=Math.max(edge.min+world.bodyHeight,Math.min(edge.max,feet-60*unit));
        consider(edge.at-side*world.bodyWidth/2,y,side);
      }
    }
    if(best && !prey){history.push(best);if(history.length>8)history.shift();}
    return best;
  }
  function act(world,b,goal,points,roam,pointer=null,fly=null){
    if(world!==lastWorld){
      lookout=null;nextLookout=0;
      if(perch && !perch.walkOnly && !perch.face && !world.supports.some(e=>Math.abs(e.at-perch.y)<3 && perch.x>=e.min && perch.x<=e.max))settle(b);
      lastWorld=world;
    }
    if(goal?.weaveMotor!=null){held=0;return goal.weaveMotor;}
    if(sample++%4)return held; // 36 neural samples per second, 144 physics steps.
    const cx=b.x+world.bodyWidth/2, feet=b.y+world.bodyHeight,unit=world.bodyHeight/13;
    if(pointer && goal===pointer && !roam){
      if(!followPoint || Math.hypot(pointer.x-followPoint.x,pointer.y-followPoint.y)>6*unit){
        followPoint={...pointer};stationaryTicks=0;
      } else stationaryTicks++;
      if(stationaryTicks>=108 && b.grounded)goal=null;
    } else {followPoint=null;stationaryTicks=0;}
    const attached=b.grounded || Boolean(b.spiderFace);
    const seen=!goal && seesFly(world,b,fly);
    if(fly?.id!==flyId || goal){activity[at.focus]=0;previousSighting=null;unseenSamples=0;lookout=null;nextLookout=0;flyId=fly?.id;}
    const consecutive=seen && unseenSamples===0;
    unseenSamples=seen?0:unseenSamples+1;
    const remembered=!seen && !goal && fly && previousSighting && unseenSamples<=45;
    const distant=seen && Math.hypot(fly.x-cx,fly.y-feet+world.bodyHeight/2)>175*unit;
    const tracking=currentWeights.attention>0 && (remembered || (distant && activity[at.focus]>.16));
    if(tracking){
      const sighting=seen?fly:previousSighting;
      if(seen && Math.abs(sighting.y-feet)>138*unit && attached){
        if(sample>=nextLookout || (lookout && Math.hypot(cx-lookout.x,feet-lookout.y)<15*unit)){
          lookout=nominate(world,b,points,sighting);
          nextLookout=sample+144;
        }
      }else lookout=null;
      goal={x:lookout?.x??sighting.x,y:lookout?.y??sighting.y,coinWaypoint:true};
    }else lookout=null;
    const resting=roam && !goal && !seen && attached;
    const pointerMoved=pointer && (!lastPointer || Math.hypot(pointer.x-lastPointer.x,pointer.y-lastPointer.y)>2*unit);
    if(resting && !perch && pointerMoved && Math.hypot(pointer.x-cx,pointer.y-feet)<105*unit){
      orientTicks=35;
      if(Math.abs(pointer.x-cx)>6*unit)b.facing=Math.sign(pointer.x-cx);
    } else orientTicks=Math.max(0,orientTicks-1);
    lastPointer=pointer;
    b.spiderWatching=Boolean(resting && !perch && orientTicks && pointer);
    if(!goal && roam && !seen){
      if(perch){
        wasFlying ||= !attached;
        lifetime--;
        if(attached && (wasFlying || lifetime<=0 || Math.hypot(cx-perch.x,feet-perch.y)<(perch.walkOnly?4:12)*unit))settle(b);
      } else if(resting && activity[at.explore]>=.98 && !orientTicks){
        settle(b);
        bout++;
        if(bout%3===0){
          perch=nominate(world,b,points);
          if(perch)perch.roamHop=true;
          lifetime=95;
        }else{
          const vertical=Math.abs(b.spiderFace)===1;
          const edge=(vertical || b.spiderFace===2?world.clingEdges:world.supports).find(e=>
            e.axis===(vertical?'x':'y') && Math.abs(e.at-(vertical?(b.spiderFace>0?b.x+world.bodyWidth:b.x):b.spiderFace===2?b.y:feet))<unit &&
            (vertical?feet:cx)>=e.min && (vertical?b.y:cx)<=e.max);
          if(edge){
            const position=vertical?feet:cx,inset=vertical?world.bodyHeight:world.bodyWidth/2;
            const lower=edge.min+inset,upper=edge.max-(vertical?0:inset);
            let dir=(bout%4===2?-1:1)*(vertical?(b.spiderAlong||-1):b.facing);
            if((dir<0?position-lower:upper-position)<12*unit)dir=-dir;
            const to=Math.max(lower,Math.min(upper,position+dir*(18+5*(bout%4))*unit));
            if(upper>=lower)perch={x:vertical?cx:to,y:vertical?to:feet,walkOnly:true};
          }
          lifetime=23;
        }
      }
      goal=perch;
    } else if(perch || activity[at.explore]>0){settle(b);}
    activity[at.restMemory]=resting && !goal?activity[at.explore]:0;
    activity[at.restPulse]=resting && !goal && !orientTicks?pulse:0;
    const dx=goal?(goal.x-cx)/unit:0,up=goal?(feet-goal.y)/unit:0;
    if(previousGoal && (!goal || Math.hypot(goal.x-previousGoal.x,goal.y-previousGoal.y)>55*unit))activity[at.sight]=0;
    previousGoal=goal;
    const probe=cx+Math.sign(dx)*17*unit;
    const gap=Boolean(goal && b.grounded && Math.abs(dx)>18 && !world.supports.some(e=>
      Math.abs(e.at-feet)<4*unit && probe>=e.min && probe<=e.max));
    // Sense the near lip and the underside of a solid between Mica and a higher goal.
    let ledge=0,escape=0;
    if(goal && b.grounded && up>12){
      for(const [left,top,right] of world.solids){
        if(top>=feet-4*unit || goal.y>top+5*unit || goal.x<left || goal.x>right)continue;
        const margin=world.bodyWidth/2+12*unit;
        if(cx>left-margin && cx<right+margin){
          const openLeft=left>=world.bodyWidth,openRight=world.width-right>=world.bodyWidth;
          if(openLeft || openRight)escape=!openRight || (openLeft && cx-left<right-cx)?-1:1;
          break;
        }
        if(Math.min(Math.abs(cx-left),Math.abs(cx-right))<63*unit)ledge=1;
      }
    }
    // If the target is on the far side of the surface under our feet, walk
    // the entire body past an open end before trying another pounce.
    const coinGoal=!!(goal?.coinId || goal?.coinWaypoint);
    let exitDir=0;
    if(coinGoal && (b.grounded && up < -8 || b.spiderFace===2 && up>world.bodyHeight/unit)){
      const underside=b.spiderFace===2;
      const contactY=underside?b.y:feet;
      const edges=underside?world.clingEdges:world.supports;
      for(const edge of edges){
        if(edge.axis!=='y' || Math.abs(edge.at-contactY)>.1*unit ||
           b.x+world.bodyWidth<=edge.min || b.x>=edge.max)continue;
        const left=edge.min-world.bodyWidth/2-2*unit,right=edge.max+world.bodyWidth/2+2*unit;
        const costL=left>=world.bodyWidth/2?Math.abs(cx-left)+Math.abs(goal.x-left):Infinity;
        const costR=right<=world.width-world.bodyWidth/2?Math.abs(cx-right)+Math.abs(goal.x-right):Infinity;
        // When the coin is beside the far vertical face, turning back around
        // the near lip immediately returns to the wall we just left.
        const nearLeft=goal.x<=edge.min+COIN_RADIUS;
        const nearRight=goal.x>=edge.max-COIN_RADIUS;
        if(nearLeft && Number.isFinite(costL))exitDir=-1;
        else if(nearRight && Number.isFinite(costR))exitDir=1;
        else if(Number.isFinite(Math.min(costL,costR)))exitDir=costL<=costR?-1:1;
        break;
      }
    }
    activity[at.exitDir]=exitDir;
    let rim=0;
    if(coinGoal && Math.abs(b.spiderFace)===1){
      const contactX=b.spiderFace===1?b.x+world.bodyWidth:b.x;
      for(const [l,t,r,d] of world.solids){
        if(Math.abs(contactX-(b.spiderFace===1?l:r))>.2*unit || b.y>=d || feet<=t)continue;
        if(b.spiderFace===1?goal.x<=l:goal.x>=r)continue;
        // A coin behind a wall may require climbing above it or descending
        // below it, including when both Mica and the coin are at mid-height.
        const top=t-world.bodyHeight/2,bottom=d+world.bodyHeight/2,cy=b.y+world.bodyHeight/2;
        const viaTop=t>=world.bodyHeight?Math.abs(cy-top)+Math.abs(goal.y-top):Infinity;
        const viaBottom=world.height-d>=world.bodyHeight?Math.abs(cy-bottom)+Math.abs(goal.y-bottom):Infinity;
        if(Number.isFinite(Math.min(viaTop,viaBottom)))rim=viaTop<=viaBottom?-1:1;
        break;
      }
    }
    activity[at.roamLeap]=Number(!!goal?.roamHop && Math.hypot(dx,up)>62);
    activity[at.threadX]=goal?.threadX||0;
    activity[at.threadY]=goal?.threadY||0;
    activity[at.walkOnly]=Number(!!goal?.walkOnly);
    activity[at.climbRim]=Number(rim===-1);activity[at.lowerRim]=Number(rim===1);
    activity[at.alongWall]=Number(!!rim || coinGoal && Math.abs(b.spiderFace)===1 &&
      (Math.abs(dx)<24 || Math.abs(up)>65) && Math.abs(up)>6);
    activity[at.dropBelow]=Number(coinGoal && b.spiderFace===2 && up< -4 && Math.abs(dx)<32);
    activity[at.ledge]=ledge;
    activity[at.escape]=escape;
    activity[at.covered]=Math.abs(escape);
    activity[at.bias]=1;
    activity[at.bearing]=signed(dx/40);
    activity[at.velocity]=signed(b.vx/world.speed);
    activity[at.distance]=Math.min(5,Math.abs(dx)/100);
    activity[at.rise]=signed(up/165);
    activity[at.ground]=Number(attached);
    activity[at.seen]=Number(seen);
    activity[at.flyX]=seen?signed((fly.x-cx)/(160*unit)):0;
    activity[at.flyUp]=seen?signed((feet-world.bodyHeight/2-fly.y)/(160*unit)):0;
    // Resume velocity prediction after two consecutive visible samples.
    activity[at.flyVx]=consecutive && previousSighting?signed((fly.x-previousSighting.x)*36/(100*unit)):0;
    activity[at.flyVy]=consecutive && previousSighting?signed((fly.y-previousSighting.y)*36/(100*unit)):0;
    if(seen)previousSighting={x:fly.x,y:fly.y};
    else if(!remembered)previousSighting=null;
    activity[at.flyDist]=seen?Math.hypot(fly.x-cx,fly.y-feet+world.bodyHeight/2)/(112*unit):3;
    activity[at.inverted]=Number(b.spiderFace===2);
    activity[at.invertedX]=activity[at.inverted]*activity[at.flyX];
    activity[at.invertedUp]=activity[at.inverted]*activity[at.flyUp];
    activity[at.spanX]=Math.abs(activity[at.flyX]);
    activity[at.lastFocus]=activity[at.focus];
    activity[at.lastRecovery]=activity[at.recovery];
    activity[at.flight]=Number(b.spiderFlight>0 && !attached);
    activity[at.onWall]=Number(Math.abs(b.spiderFace)===1);
    activity[at.below]=clip(-up/90);
    activity[at.edge]=Number(gap);
    activity[at.wall]=Number(Boolean(b.wall && b.wall===Math.sign(dx)));
    activity[at.goal]=Number(Boolean(goal));
    activity[at.memory]=activity[at.sight];
    for(const row of rows){
      let sum=0;
      for(let i=0;i<row.sources.length;i++)sum+=activity[row.sources[i]]*row.weights[i];
      activity[row.to]=clip(sum);
    }
    held=(activity[at.left]>.12?LEFT:0)|(activity[at.right]>.12?RIGHT:0)|(activity[at.climb]>.4?CLIMB:0);
    if(goal?.fasten){
      held=(activity[at.weaveLeft]>.1?LEFT:0)|(activity[at.weaveRight]>.1?RIGHT:0)|
        (activity[at.weaveUp]>.1?CLIMB:0)|(activity[at.weaveDown]>.1?DESCEND:0);
      b.spiderSight=0;huntState=null;return held;
    }
    if(activity[at.round]>.5)held|=ROUND_EDGE;
    if(activity[at.wallUp]>.12)held|=CLIMB;
    if(activity[at.wallDown]>.12 || activity[at.release]>.5)held|=DESCEND;
    huntState=null;
    if(seen && !tracking && activity[at.focus]>.16){
      held=(Math.max(activity[at.stalkL],activity[at.ceilingL])>.18?LEFT:0)|(Math.max(activity[at.stalkR],activity[at.ceilingR])>.18?RIGHT:0)|
        (activity[at.stalkUp]>.16?CLIMB:0)|(activity[at.stalkDown]>.16?DESCEND:0);
      const horizontal=activity[at.throwR]-activity[at.throwL];
      const vertical=activity[at.throwUp]-activity[at.throwDown];
      if(attached && Math.abs(horizontal)>.02)b.spiderLook=Math.sign(horizontal);
      if(Math.abs(b.spiderFace)===1)b.spiderAlong=fly.y<feet-world.bodyHeight/2?-1:1;
      b.spiderSight=activity[at.strikeCharge];
      huntState=!attached?'In flight':held?'Stalking fly':b.spiderSight>.15?'Crouching':'Watching fly';
      if(activity[at.jump]>.25 && attached){
        const aim=horizontal<0?LEFT:RIGHT;
        return JUMP|STRIKE|aim|(vertical<0?DOWN_STRIKE:0)|encodePounce(Math.abs(horizontal),Math.abs(vertical));
      }
      return held;
    }
    if(tracking)huntState=seen?'Stalking fly':'Checking last sighting';
    b.spiderSight=tracking?Math.max(activity[at.sight],activity[at.focus]*.28):activity[at.sight];
    if(goal && attached && Math.abs(dx)>4)b.spiderLook=Math.sign(dx);
    else b.spiderLook=0;
    if(activity[at.jump]<=.25)return held;
    const aim=Math.abs(dx)<3?0:dx>0?RIGHT:LEFT;
    return (held&~(LEFT|RIGHT))|aim|JUMP|encodePounce(activity[at.reach],activity[at.lift]);
  }
  return {act,program,reset,nextCoin,needsRoute,recoveryTarget,get focus(){return previousGoal;},get sight(){return activity[at.sight];},
    get hunt(){return huntState;},get jump(){return activity[at.jump];}};
}
