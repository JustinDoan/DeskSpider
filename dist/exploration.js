import {exploreLandings,step} from './runner.js';

// Compare reachable landings, including routes that need a few moves along the floor first.
export function createExplorer(){
  let scene,visits=[],trip=0;
  return function explore(world,start,goal){
    if(scene!==goal.scene){scene=goal.scene;visits=[];trip=0;}
    trip++;
    const cx=b=>b.x+world.bodyWidth/2, feet=b=>b.y+world.bodyHeight;
    const x0=cx(start),y0=feet(start),floor=world.height;
    visits.push([x0,y0]);if(visits.length>16)visits.shift();
    const high=world.supports.filter(s=>s.at<y0-14 && s.max-s.min>=world.bodyWidth*.7);
    const seekLower=y0<floor-90 && trip%5===0;
    const preference=(trip%4<2?1:-1);
    const clearance=(x,y)=>visits.reduce((v,[px,py],i)=>
      Math.min(v,Math.hypot(x-px,(y-py)*1.6)+(visits.length-1-i)*7),160);
    function grade(b,ticks){
      const x=cx(b),y=feet(b),rise=y0-y;
      let approach=0;
      if(high.length && rise<12){
        let gap=360;
        for(const s of high){
          const dx=Math.max(0,s.min-x,x-s.max);
          gap=Math.min(gap,dx+Math.max(0,y-s.at-92)*1.4);
        }
        approach=Math.max(0,230-gap)*.35;
      }
      return Math.min(220,Math.abs(x-x0))*.15 + clearance(x,y)*.82 + approach
        + (seekLower ? Math.min(85,-rise)*.75 : Math.max(-120,Math.min(rise,154))*1.3)
        + (y<floor-8?27:0) + preference*(x-x0)*.025 - ticks*.085;
    }
    const root={b:start,ticks:0}, seen=new Map();
    let frontier=[root],best=null,expanded=0;
    for(let depth=0;depth<5 && frontier.length;depth++){
      const cells=new Map();
      for(const parent of frontier){
        expanded++;
        exploreLandings(world,parent.b,({body:b,steps})=>{
          const ticks=parent.ticks+steps.length;
          const key=[Math.round(cx(b)/9),Math.round(feet(b)/4),Math.sign(Math.round(b.vx/60))].join('/');
          if((seen.get(key)??Infinity)<=ticks)return;
          seen.set(key,ticks);
          const score=grade(b,ticks),node={b,parent,steps,ticks,score};
          if(Math.hypot(cx(b)-x0,feet(b)-y0)>19 && (!best || score>best.score))best=node;
          const cell=Math.floor(cx(b)/45)+'/'+Math.round(feet(b)/8);
          if(!cells.has(cell)||cells.get(cell).score<score)cells.set(cell,node);
        });
      }
      frontier=Array.from(cells.values()).sort((a,b)=>b.score-a.score).slice(0,7);
      if(best && depth>=2 && y0-feet(best.b)>100)break;
    }
    const segments=[];
    for(let n=best;n?.parent;n=n.parent)segments.push(n.steps);
    const commands=segments.reverse().flat(),trace=[],b={...start};
    for(let i=0;i<commands.length;i++){
      step(world,b,commands[i]);if(i%8===0)trace.push([cx(b),b.y+world.bodyHeight/2]);
    }
    const landing={x:cx(b),y:feet(b)};
    return {reached:commands.length>0,commands,trace,expanded,destination:landing,landing,navigation:'explore'};
  };
}
