import { DT, LEFT, RIGHT, JUMP, CUT_JUMP, CLIMB, step, firstContact, Queue } from './runner.js';
import { touchesCoin } from './coins.js';

// Reverse distances through free space provide detours around blocked panels.
// Only the input search decides whether a move is physically possible.
export function buildFlightGuide(world) {
  const spacing = Math.max(10, Math.ceil(world.height / 100));
  const cols = Math.ceil(world.width / spacing), rows = Math.ceil(world.height / spacing);
  const cells = new Array(cols * rows);
  for (let i = 0; i < cells.length; i++) {
    const x = Math.max(0, Math.min(world.width-world.bodyWidth, (i%cols+.5)*spacing-world.bodyWidth/2));
    const y = Math.max(0, Math.min(world.height-world.bodyHeight, (Math.floor(i/cols)+.5)*spacing-world.bodyHeight/2));
    if (!world.solids.some(([l,t,r,b]) => x+world.bodyWidth>l && x<r && y+world.bodyHeight>t && y<b))
      cells[i] = {x,y,incoming:[]};
  }
  for(let i=0; i<cells.length; i++) {
    const a=cells[i];
    if(!a)continue;
    for(const delta of [-cols,cols,-1,1]) {
      if(delta===1 && i%cols===cols-1 || delta===-1 && i%cols===0)continue;
      const b=cells[i+delta];
      if(!b)continue;
      const dx=b.x-a.x, dy=b.y-a.y;
      const contact=firstContact(world,a,dx,dy);
      if(!contact || contact.time>=.99999)b.incoming.push([i, Math.abs(dx)+Math.abs(dy)*(dy<0?1.28:.7)]);
    }
  }
  function index(x,y) {
    return Math.max(0,Math.min(rows-1,Math.floor(y/spacing)))*cols+
      Math.max(0,Math.min(cols-1,Math.floor(x/spacing)));
  }
  let lastCoin, lastEstimate;
  return coin => {
    if(lastCoin?.x===coin.x && lastCoin.y===coin.y)return lastEstimate;
    lastCoin=coin;
    const dist=new Float64Array(cells.length).fill(Infinity), queue=new Queue();
    const seed=index(coin.x,coin.y);
    for(let y=-2;y<=2;y++)for(let x=-2;x<=2;x++) {
      const i=seed+y*cols+x,c=cells[i];
      if(!c || !touchesCoin(world,c,coin))continue;
      dist[i]=0;queue.add({i,priority:0});
    }
    while(queue.nodes.length) {
      const {i,priority}=queue.take();
      if(priority!==dist[i])continue;
      for(const [other,cost] of cells[i].incoming) {
        if(priority+cost>=dist[other])continue;
        dist[other]=priority+cost;
        queue.add({i:other,priority:dist[other]});
      }
    }
    lastEstimate=body=>{
      const x=body.x+world.bodyWidth/2,y=body.y+world.bodyHeight/2;
      const direct=Math.hypot(x-coin.x,(y-coin.y)*1.15);
      const d=dist[index(x,y)];
      return Number.isFinite(d) ? d*.84+direct*.16 : direct+spacing*2;
    };
    return lastEstimate;
  };
}

function stateKey(body) {
  return [Math.round(body.x/9),Math.round(body.y/8),Math.round(body.vx/65),
    Math.round(body.vy/115),Number(body.grounded),body.wall,Number(body.lock>0)].join('/');
}

function unpack(world, start, end, coin, expanded) {
  const segments=[];
  for(let node=end;node.parent;node=node.parent)segments.push(node);
  const commands=[],trace=[],body={...start};
  for(const node of segments.reverse())for(let tick=0;tick<node.length;tick++) {
    const input=tick===0?node.first:node.held;
    commands.push(input);step(world,body,input);
    if(commands.length%12===0)trace.push([body.x+world.bodyWidth/2,body.y+world.bodyHeight/2]);
  }
  trace.push([body.x+world.bodyWidth/2,body.y+world.bodyHeight/2]);
  return {commands,trace,destination:coin,expanded,reached:touchesCoin(world,body,coin),
    landing:{x:body.x+world.bodyWidth/2,y:body.y+world.bodyHeight}};
}

export function precisionRoute(world,start,coin,limit,estimate) {
  const queue=new Queue(),seen=new Map();
  const first={body:start,ticks:0,priority:0};
  let best=first,bestGap=estimate(start),expanded=0;
  if(touchesCoin(world,start,coin))return unpack(world,start,first,coin,0);
  queue.add(first);seen.set(stateKey(start),0);
  while(queue.nodes.length && expanded<limit){
    const node=queue.take(),body=node.body;
    if(node.ticks>seen.get(stateKey(body)))continue;
    expanded++;
    const toward=coin.x>=body.x+world.bodyWidth/2?RIGHT:LEFT;
    const away=toward===LEFT?RIGHT:LEFT;
    const length=body.wall?30:body.grounded?32:20;
    let pickup;
    for(const dir of [toward,away,0]){
      const held=dir|(dir?CLIMB:0);
      const pulses=[0];
      if(body.grounded||body.coyote>0||body.wall)pulses.push(JUMP);
      else if(body.vy < -world.jump*.46)pulses.push(CUT_JUMP);
      for(const pulse of pulses){
        const b={...body},first=held|pulse;
        for(let k=1;k<=length;k++){
          step(world,b,k===1?first:held);
          if(touchesCoin(world,b,coin)){
            if(!pickup || k<pickup.length)pickup={parent:node,first,held,length:k};
            break;
          }
          // Wall contact, takeoff opportunities and the apex are input decision points.
          const event=(b.wall && b.wall!==body.wall) || (!body.grounded && b.grounded) ||
            (body.vy<0 && b.vy>=0);
          if(k<length && !event)continue;
          const ticks=node.ticks+k,key=stateKey(b);
          if((seen.get(key)??Infinity)<=ticks)break;
          seen.set(key,ticks);
          const gap=estimate(b),child={body:b,parent:node,first,held,length:k,ticks,
            priority:gap + ticks*DT*world.speed*.39};
          if(gap<bestGap){best=child;bestGap=gap;}
          queue.add(child);
          break;
        }
      }
    }
    if(pickup)return unpack(world,start,pickup,coin,expanded);
  }
  return unpack(world,start,best,coin,expanded);
}
