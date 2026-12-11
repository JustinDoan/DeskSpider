import {observeRecovery,recoveryAction,recoveryMove} from './spider-recovery.js';
import {recoveryWeights} from './spider-recovery-weights.js';
import {createSpiderBrain} from './spider-brain.js';
import {touchesCoin} from './coins.js';
import {Queue,step,LEFT,RIGHT,CLIMB,JUMP,SPRINT} from './runner.js';
import {ROUND_EDGE,DESCEND,STRIKE,DOWN_STRIKE,encodePounce} from './spider.js';

const grip=b=>b.grounded || Boolean(b.spiderFace);
const center=(w,b)=>({x:b.x+w.bodyWidth/2,y:b.y+w.bodyHeight/2});
const stateKey=(w,b)=>[Math.round(b.x/w.bodyWidth),Math.round(b.y/w.bodyHeight),b.spiderFace||0,
  Number(b.grounded),Math.round(b.vx/80),Math.round(b.vy/120)].join('/');

// Generate possible motor goals at landings and to either side of an overhang.
// The search only keeps states that Mica's programmed network can actually reach.
function waypoints(w,b,coin){
  const u=w.bodyHeight/13,c=center(w,b),feet=b.y+w.bodyHeight,points=new Map();
  function add(x,y,walkOnly=false){
    if(x<w.bodyWidth/2 || x>w.width-w.bodyWidth/2 || y<0 || y>w.height ||
       Math.abs(x-c.x)>370*u || Math.abs(y-feet)>245*u || Math.hypot(x-c.x,y-feet)<12*u)return;
    const key=[Math.round(x/(14*u)),Math.round(y/(10*u)),walkOnly].join('/');
    const distance=Math.hypot(x-coin.x,y-coin.y)+.24*Math.hypot(x-c.x,y-feet);
    if(!points.has(key))points.set(key,{x,y,coinWaypoint:true,walkOnly,distance});
  }
  for(const edge of w.supports){
    const {min:l,max:r,at:y}=edge;
    if(r-l<w.bodyWidth*.55 || y<feet-245*u || y>feet+245*u || l>c.x+375*u || r<c.x-375*u)continue;
    const inset=Math.min((r-l)/2,Math.max(w.bodyWidth/2,24*u));
    add(Math.max(l+inset,Math.min(r-inset,coin.x)),y-3*u);
    add(l+inset,y-3*u);add(r-inset,y-3*u);
    if(coin.misses && Math.abs(feet-y)<4*u && l<=c.x && c.x<=r){
      add(l-w.bodyWidth,feet,true);add(r+w.bodyWidth,feet,true);
    }
    if(y<feet-10*u && l-w.bodyWidth<c.x && c.x<r+w.bodyWidth){
      add(l-62*u,feet,true);add(r+62*u,feet,true);
    }
  }
  // A screen edge can connect levels even when the nearest shelf is overhead.
  const walls=[];
  for(const x of coin.misses ? [w.bodyWidth/2,w.width-w.bodyWidth/2] : []){
    if(Math.abs(x-c.x)>330*u)continue;
    if(Math.abs(c.x-x)>w.bodyWidth)walls.push({x,y:feet,coinWaypoint:true,walkOnly:true});
    else if(Math.abs(feet-coin.y)>18*u)walls.push({x,y:Math.max(w.bodyHeight,Math.min(w.height,coin.y)),coinWaypoint:true,walkOnly:true});
  }
  const all=[...points.values()].sort((a,b)=>a.distance-b.distance);
  // Reserve both directions, even if the coin is directly behind a barrier.
  const left=all.filter(p=>p.x<c.x),right=all.filter(p=>p.x>=c.x);
  return [...new Set([...all.filter(p=>p.walkOnly).slice(0,4),...all.slice(0,6),...left.slice(0,3),...right.slice(0,3),...walls])];
}

// Run to a real desktop side, climb to a launch height, and test a pounce
// against the same contacts and pickup radius used by the live character.
function desktopClimb(w,start,coin){
  const u=w.bodyHeight/13,edges=(w.desktopEdges??[]).filter(e=>
    Math.abs(e.at-coin.x)<180*u && coin.y>=e.min-80*u && coin.y<=e.max+80*u)
    .sort((a,b)=>Math.abs(a.at-coin.x)-Math.abs(b.at-coin.x));
  for(const e of edges){
    const face=e.direction || (coin.x>=e.at?-1:1);
    const b={...start},inputs=[];
    const press=face>0?RIGHT:LEFT;
    let still=0,previousHeight=Infinity;
    // Cross the open seam before gripping it when the coin is on its far side.
    let crossing=!e.direction && (b.x+w.bodyWidth/2-e.at)*face>0;
    const limit=Math.ceil(144*(3+(Math.abs(b.x-e.at)+Math.abs(b.y-coin.y))/(w.speed*.65)));
    for(let t=0;t<limit && still<90;t++){
      const cx=b.x+w.bodyWidth/2,cy=b.y+w.bodyHeight/2;
      const on=b.spiderFace===face && Math.abs(cx+face*w.bodyWidth/2-e.at)<u;
      if(on && Math.abs(cy-coin.y)<145*u && Math.abs(cy-previousHeight)>7*u){
        previousHeight=cy;
        const dir=face>0?LEFT:RIGHT;
        for(const time of [.12,.21,.32,.46,.62]){
          const dx=Math.abs(coin.x-cx),vy=(coin.y-cy)/time-w.gravity*time*.5;
          const pulse=JUMP|dir|STRIKE|(vy>0?DOWN_STRIKE:0)|encodePounce(Math.min(1,dx/(time*w.speed*2.2)),Math.min(1,Math.abs(vy)/w.jump));
          const ghost={...b},jump=[];
          for(let j=0;j<120;j++){
            const cmd=j?dir:pulse;jump.push(cmd);step(w,ghost,cmd);
            if(touchesCoin(w,ghost,coin))return inputs.concat(jump);
            if(ghost.grounded || ghost.spiderFace)break;
          }
        }
      }
      const x=b.x,y=b.y,near=Math.abs(cx-e.at)<w.bodyWidth+3*u;
      let cmd=on?press|(cy>coin.y?CLIMB:DESCEND):(cx<e.at?RIGHT:LEFT)|SPRINT;
      if(!on && (near || b.wall || b.spiderFace))cmd|=CLIMB|ROUND_EDGE;
      // A card can leave less than a body width against the screen edge.
      // Follow its underside away from the wall, round its far lip and ascend.
      if(b.spiderFace===2 && cy>coin.y)cmd=(face>0?LEFT:RIGHT)|ROUND_EDGE;
      if(crossing){
        cmd=(face>0?LEFT:RIGHT)|SPRINT;
        if((cx-e.at)*face < -w.bodyWidth*1.5)crossing=false;
      }
      inputs.push(cmd);step(w,b,cmd);
      if(touchesCoin(w,b,coin))return inputs;
      still=Math.abs(b.x-x)+Math.abs(b.y-y)<.025*u?still+1:0;
    }
  }
  return null;
}

export function spiderCoinRoute(w,start,coin,weights,budget=180,estimate=null,actor=recoveryWeights){
  const pending=new Queue(),seen=new Set([stateKey(w,start)]);
  const unit=w.bodyHeight/13;
  const retries=Math.min(4,coin.misses||0);
  const limit=Math.min(1200,Math.max(55,budget)*(1+retries));
  const brain=createSpiderBrain(weights);
  let runs=0;
  function simulate(node,goal,direct){
    const b={...node.body},inputs=[];
    brain.reset();
    let still=0,departed=false;
    const travel=direct && node.depth===0 && w.width>960
      ? Math.ceil(144*Math.abs(coin.x-b.x)/w.speed) : 0;
    const horizon=direct?440+travel:255;
    for(let i=0;i<horizon;i++){
      const x=b.x,y=b.y;
      const cmd=brain.act(w,b,goal,[],false);
      inputs.push(cmd);step(w,b,cmd);
      if(touchesCoin(w,b,coin))return {body:b,parent:node,inputs,hit:true};
      if(!grip(b))departed=true;
      const arrived=Math.hypot(b.x+w.bodyWidth/2-goal.x,b.y+w.bodyHeight-goal.y)<10*unit;
      if(!direct && grip(b) && (arrived || departed))break;
      still=Math.abs(b.x-x)+Math.abs(b.y-y)<.02*unit?still+1:0;
      if(still>72)break;
    }
    return {body:b,parent:node,inputs};
  }
  // Try the actor from the start and a few intermediate landings. Keep the
  // geometric search budget intact. Only an actual simulated pickup qualifies.
  function learnedRoute(node,tickLimit){
    const body={...node.body},inputs=[];
    for(let i=0;i<65 && inputs.length<tickLimit;i++){
      const action=recoveryAction(actor,observeRecovery(w,body,coin));
      if(recoveryMove(w,body,coin,action,inputs))
        return {body,parent:node,inputs,learned:true};
    }
    return null;
  }
  let learned=null,policyTries=0;
  const ticks=end=>end.parent.cost+end.inputs.length;
  function result(end){
    if(learned && (!end || ticks(learned)<ticks(end)))end=learned;
    const legs=[];
    for(let n=end;n.parent;n=n.parent)legs.push(n.inputs);
    const commands=legs.reverse().flat(),trace=[],ghost={...start};
    for(let i=0;i<commands.length;i++){
      step(w,ghost,commands[i]);
      if(i%8===0)trace.push([ghost.x+w.bodyWidth/2,ghost.y+w.bodyHeight/2]);
    }
    return {commands,trace,reached:true,navigation:end.learned?'spider-puffer':end.edge?'spider-edge':'spider-detour',destination:coin,expanded:runs};
  }
  pending.add({body:start,depth:0,cost:0,priority:0});
  while(pending.nodes.length && runs<limit){
    const node=pending.take();
    runs++;
    const direct=simulate(node,coin,true);
    if(actor && policyTries<4 && (node.depth===0 || !direct.hit)){
      const bound=Math.min(learned?ticks(learned):Infinity,direct.hit?ticks(direct):Infinity);
      if(node.cost<bound){
        policyTries++;
        const proposal=learnedRoute(node,bound-node.cost);
        if(proposal && ticks(proposal)<bound)learned=proposal;
      }
    }
    if(direct.hit)return result(direct);
    if(node.depth===0 || node.depth<=2 && !learned && runs<25){
      const inputs=desktopClimb(w,node.body,coin);
      if(inputs)return result({parent:node,inputs,edge:true});
    }
    if(node.depth>=4+retries)continue;
    for(const goal of waypoints(w,node.body,coin)){
      if(runs>=limit)break;
      runs++;
      const next=simulate(node,goal,false);
      if(next.hit)return result(next);
      const key=stateKey(w,next.body);
      if(seen.has(key) || !grip(next.body))continue;
      seen.add(key);
      const c=center(w,next.body);
      next.depth=node.depth+1;next.cost=node.cost+next.inputs.length;
      const remaining=estimate?estimate(next.body):Math.hypot(c.x-coin.x,(c.y-coin.y)*1.15);
      next.priority=remaining/unit+next.cost*.19;
      pending.add(next);
    }
  }
  if(learned)return result(learned);
  return {commands:[],trace:[],reached:false,navigation:'no-spider-route',destination:coin,expanded:runs};
}
