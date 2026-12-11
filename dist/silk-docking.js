import {LEFT,RIGHT,CLIMB,SPRINT,JUMP,step} from './runner.js';
import {DESCEND,ROUND_EDGE,encodePounce} from './spider.js';
import {atPin} from './gap-web.js';

// A bounded motor search for an already chosen physical contact. Yield during
// the search so a hard approach does not block rendering or change the design.
export function* dockPlan(w,start,p){
  const u=w.bodyHeight/13,initial={...start};
  const walls=w.clingEdges.filter(e=>e.axis==='x' && e.min<=p.y+20*u && e.max>=p.y+35*u);
  function cost(b){
    const x=b.x+w.bodyWidth/2,y=b.y+w.bodyHeight/2;
    let dx=Math.abs(x-p.x-p.dx),dy=Math.abs(y-p.y-p.dy);
    if(p.ceiling && y-p.y>105*u && !b.spiderFace && walls.length)
      dx=Math.min(...walls.map(e=>Math.abs(x-e.at)+.45*Math.abs(p.x-e.at)));
    return dx+dy*1.2+(p.face===(b.grounded?0:b.spiderFace)?0:13*u);
  }
  let beam=[{b:initial,legs:[],cost:cost(initial)}],best=null,work=0;
  const seen=new Set();
  for(let depth=0;depth<4;depth++){
    const next=[];
    for(const state of beam){
      for(const dir of [LEFT,RIGHT]){
        for(const [first,held] of [[dir|SPRINT,dir|SPRINT],[dir|CLIMB|ROUND_EDGE,dir|CLIMB|ROUND_EDGE],
          [dir|DESCEND|ROUND_EDGE,dir|DESCEND|ROUND_EDGE],[dir|JUMP|encodePounce(.82,.92),dir],
          [JUMP|encodePounce(0,1),dir|CLIMB]]){
          const b={...state.b};
          for(let k=1;k<=150;k++){
            const oldX=b.x,oldY=b.y;
            step(w,b,k===1?first:held);
            if(++work%500===0)yield;
            const hit=atPin(w,b,p);
            if(hit || k===44 || k===100 || k===150){
              const leg={first,held,n:k},v=cost(b);
              const proposal={b:{...b},legs:[...state.legs,leg],cost:v};
              if(hit)return proposal.legs;
              const id=[Math.round(b.x/(8*u)),Math.round(b.y/(8*u)),b.spiderFace||0,+b.grounded,Math.sign(b.vy)].join('/');
              if(!seen.has(id)){seen.add(id);next.push(proposal);if(!best || v<best.cost)best=proposal;}
            }
            if(k>4 && b.x===oldX && b.y===oldY)break;
          }
        }
      }
    }
    next.sort((a,b)=>a.cost-b.cost);
    beam=next.slice(0,5);if(!beam.length)break;
  }
  return best && best.cost+5*u<cost(initial)?best.legs.slice(0,1):[];
}
