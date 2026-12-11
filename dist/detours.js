import {DT,LEFT,RIGHT,JUMP,CLIMB,SPRINT,step,Queue} from './runner.js';
import {precisionRoute} from './precision.js';
import {touchesCoin} from './coins.js';

function finish(world,start,coin,commands,expanded) {
  const b={...start},trace=[];
  for(let i=0;i<commands.length;i++){
    step(world,b,commands[i]);
    if(i%12===0 || i===commands.length-1)trace.push([b.x+world.bodyWidth/2,b.y+world.bodyHeight/2]);
    if(touchesCoin(world,b,coin))return {reached:true,navigation:'detour',commands:commands.slice(0,i+1),
      trace,destination:coin,expanded,landing:{x:b.x+world.bodyWidth/2,y:b.y+world.bodyHeight}};
  }
  return null;
}

// If the coin is on a shelf above Pip, run clear of its edge, jump back
// towards the exposed face and keep climbing until his feet clear the top.
export function shelfRoute(world,start,coin) {
  if(!start.grounded)return null;
  const x=start.x+world.bodyWidth/2;
  let best=null;
  for(const [left,top,right,bottom] of world.solids){
    if(x<left || x>right || coin.x<left || coin.x>right || start.y<bottom ||
        coin.y>top+4 || top-coin.y>world.bodyHeight*1.8 || right-left<world.bodyWidth*4)continue;
    const exits=[left,right].sort((a,b)=>Math.abs(a-x)-Math.abs(b-x));
    for(const edge of exits){
      const sign=edge===left?-1:1,out=sign===1?RIGHT:LEFT,back=sign===1?LEFT:RIGHT;
      const b={...start},commands=[];
      const gate=edge+sign*(world.bodyWidth/2+4);
      if(gate<world.bodyWidth/2 || gate>world.width-world.bodyWidth/2)continue;
      for(let i=0;i<850 && sign*(gate-b.x-world.bodyWidth/2)>0;i++){
        commands.push(out|SPRINT);step(world,b,out|SPRINT);
        if(b.wall)break;
      }
      if(sign*(gate-b.x-world.bodyWidth/2)>0 || !b.grounded)continue;
      // Brake on the floor first; reversing in the air would carry Pip too
      // far from the vertical face at the precise height where he can grab it.
      for(let i=0;i<16 && Math.abs(b.vx)>1;i++){step(world,b,0);commands.push(0);}
      let aboveUnderside=false;
      for(let i=0;i<1000;i++){
        if(b.y<bottom-1)aboveUnderside=true;
        const input=(aboveUnderside ? back|CLIMB|SPRINT : 0)|(i===0?JUMP:0);
        step(world,b,input);commands.push(input);
        if(touchesCoin(world,b,coin)){
          if(!best || commands.length<best.commands.length)best=finish(world,start,coin,commands,0);
          break;
        }
        if(i>6 && b.grounded && b.y>=bottom)break;
        if(best && commands.length>=best.commands.length)break;
      }
    }
  }
  return best;
}

// Sample takeoff timing, including the last supported and coyote-time ticks.
export function runningLeap(world,start,coin) {
  if(!start.grounded || coin.y < start.y-world.jump**2/(2*world.gravity)-8 ||
      Math.abs(coin.x-start.x)>world.speed*4)return null;
  const toward=coin.x>=start.x+world.bodyWidth/2?RIGHT:LEFT, away=toward===RIGHT?LEFT:RIGHT;
  for(const sprint of [SPRINT,0])for(const retreat of [0,16,32,52]){
    const forward=toward|sprint;
    const b={...start},prefix=[];
    for(let t=0;t<retreat;t++){step(world,b,away);prefix.push(away);}
    for(let t=0;t<155;t++){
      if(!b.grounded&&b.coyote<=DT)break;
      if(t%3===0 || !b.grounded){
        const air={...b},arc=[];
        let relays=0, crossed=false;
        for(let i=0;i<450;i++){
          const kick=i===0 || (crossed && air.coyote>0 && air.coyote<=3*DT && relays<2);
          if(i>0 && kick){relays++;crossed=false;}
          const control=forward|(kick?JUMP:0);
          step(world,air,control);arc.push(control);
          if(touchesCoin(world,air,coin))return finish(world,start,coin,prefix.concat(arc),0);
          if(air.grounded && i>0)crossed=true;
          if((air.vy>0 && air.y>coin.y+world.bodyHeight) || (air.wall && i>0) ||
              (air.x-coin.x)*(toward===RIGHT?1:-1)>world.bodyWidth)break;
        }
      }
      step(world,b,forward);prefix.push(forward);
      if(b.wall)break;
    }
  }
  return null;
}

function key(b) {
  return [Math.round(b.x/15),Math.round(b.y/12),Math.round(b.vx/90),Math.round(b.vy/160),
    b.wall,+b.grounded,Number(b.coyote>DT)].join('/');
}

// Extend each held input across an entire corridor or wall. A branch may begin
// at a takeoff, landing, wall contact, or intermediate point along the run.
export function detourRoute(world,start,coin,estimate,limit) {
  const leap=runningLeap(world,start,coin);
  if(leap)return leap;
  const direct=new Queue(),breadth=new Queue(),seen=new Map(),expandedKeys=new Set();
  const first={b:start,ticks:0,depth:0,priority:0};
  direct.add(first);seen.set(key(start),0);
  let expanded=0;
  while(direct.nodes.length && expanded<limit){
    const node=expanded%5===4 && breadth.nodes.length ? breadth.take().node : direct.take();
    const state=key(node.b);
    if(expandedKeys.has(state) || node.ticks!==seen.get(state))continue;
    expandedKeys.add(state);expanded++;
    const toward=coin.x>=node.b.x+world.bodyWidth/2?RIGHT:LEFT;
    for(const dir of [toward,toward===LEFT?RIGHT:LEFT]){
      for(const style of [0,JUMP,SPRINT,SPRINT|JUMP]){
        const pulse=style&JUMP, b={...node.b},held=dir|CLIMB|(style&SPRINT);
        if((style&SPRINT) && !b.grounded && Math.abs(b.vx)<=world.speed)continue;
        if(pulse && !(b.grounded || b.wall || b.coyote>DT))continue;
        // Bound straight-line simulation by the larger screen dimension.
        const maxTicks=Math.min(1150,Math.ceil(Math.max(world.width,world.height)/(world.speed*.56*DT))+32);
        for(let k=1;k<=maxTicks;k++){
          const x=b.x,y=b.y,wall=b.wall,ground=b.grounded,coyote=b.coyote;
          step(world,b,k===1?held|pulse:held);
          if(touchesCoin(world,b,coin)){
            const segments=[{parent:node,held,pulse,k}];
            for(let n=node;n.parent;n=n.parent)segments.push(n);
            const inputs=[];
            for(const s of segments.reverse()){
              inputs.push(s.held|s.pulse);
              for(let t=1;t<s.k;t++)inputs.push(s.held);
            }
            return finish(world,start,coin,inputs,expanded);
          }
          if(x===b.x && y===b.y && b.grounded && k>1)break;
          const event=wall!==b.wall || ground!==b.grounded || (coyote>2*DT && b.coyote<=2*DT);
          if(!event && k%44!==0 && k!==16)continue;
          const id=key(b),ticks=node.ticks+k;
          if(expandedKeys.has(id) || (seen.get(id)??Infinity)<=ticks)continue;
          seen.set(id,ticks);
          const child={b:{...b},parent:node,held,pulse,k,ticks,depth:node.depth+1,
            priority:estimate(b)+ticks*DT*world.speed*.21};
          direct.add(child);
          breadth.add({node:child,priority:child.depth*world.width+estimate(b)*.7+ticks*.09});
        }
      }
    }
  }
  return null;
}


// Try new grounded launch positions after a full search fails. Reject short
// hops that land back at the start, and positions already tried for this coin.
export function approachRoute(world,start,coin,estimate) {
  const foot=b=>({x:b.x+world.bodyWidth/2,y:b.y+world.bodyHeight});
  const origin=foot(start), visited=[origin,...(coin.triedFrom??[])], choices=[];
  const toward=coin.x>=origin.x ? RIGHT : LEFT;
  for(const dir of [toward,toward===RIGHT?LEFT:RIGHT]){
    for(const jump of [0,JUMP]){
      for(const duration of [48,100,175]){
        const body={...start},inputs=[];
        for(let t=0;t<duration+210;t++){
          const control=t<duration ? dir|CLIMB|(t===0?jump:0) : 0;
          step(world,body,control);inputs.push(control);
          if(touchesCoin(world,body,coin))return finish(world,start,coin,inputs,0);
          if(t>=duration && body.grounded && Math.abs(body.vx)<.01)break;
        }
        if(!body.grounded || Math.abs(body.vx)>=.01)continue;
        const end=foot(body);
        if(visited.some(p=>Math.abs(p.y-end.y)<world.bodyHeight*.7 &&
                            Math.abs(p.x-end.x)<world.bodyWidth*3))continue;
        const rank=estimate(body)+inputs.length*DT*world.speed*.22;
        choices.push({body,inputs,end,rank});
      }
    }
  }
  choices.sort((a,b)=>a.rank-b.rank);
  const checked=[];
  for(const option of choices){
    if(checked.some(p=>Math.hypot(p.x-option.end.x,p.y-option.end.y)<world.bodyWidth))continue;
    checked.push(option.end);
    const next=precisionRoute(world,option.body,coin,100,estimate);
    if(next.reached)return finish(world,start,coin,option.inputs.concat(next.commands),next.expanded);
    if(checked.length===3)break;
  }
  if(!choices.length)return null;
  const {inputs,body,end}=choices[0];
  return {reached:false,navigation:'approach',commands:inputs,landing:end,departure:origin,
    trace:[[origin.x,origin.y-world.bodyHeight/2],[end.x,body.y+world.bodyHeight/2]],destination:coin,expanded:0};
}
