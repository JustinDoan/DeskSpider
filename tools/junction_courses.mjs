// Same bead solver, boarding policy, walking controller and junction motor as the overlay.
import {writeFileSync,mkdirSync} from 'node:fs';
import {dirname} from 'node:path';
import {generator} from './spider_courses.mjs';
import {buildWorld,place,step,JUMP,LEFT,RIGHT} from '../dist/runner.js';
import {encodePounce} from '../dist/spider.js';
import {createDragline} from '../dist/silk-web.js';
import {createSpiderBrain} from '../dist/spider-brain.js';
import {buriedCoin,touchesCoin} from '../dist/coins.js';
import {junctionPreference,silkPreference} from '../dist/silk-policy.js';

const [file,count,seed]=process.argv.slice(2),random=generator(Number(seed)),live=process.argv.includes('--live');
const range=(l,r)=>l+random()*(r-l),horizon=576,rows=[],metrics={};
function course(family){
  const wall=family==='wall',l=range(160,520),gap=range(118,200),y=range(350,475);
  const surfaces=wall?[[l-30,50,l,535],[l+gap,50,l+gap+30,535]]:
    [[l-150,y,l+gap+150,y],[l-130,y-range(52,105),l+gap+130,0]];
  const w=buildWorld(surfaces.map(([x1,y1,x2,y2],i)=>({id:String(i),type:wall?'box':'floor',mode:'solid',x1,x2,y1,y2:y2||y1})),960,540,'spider');
  const strands=[];
  for(const dir of [1,-1]){
    const x=dir===1?l:l+gap;
    const b=place(w,{x:x+(wall?dir*w.bodyWidth/2:0),y:y+(wall?range(-30,30):0)});
    b.grounded=!wall;b.spiderFace=wall?-dir:0;
    const d=createDragline(undefined,undefined,()=>1),move=dir===1?RIGHT:LEFT,cmd=move|JUMP|encodePounce(range(.68,.97),range(.61,.85));
    d.watchJump(w,b,cmd);
    for(let tick=0;tick<210 && d.paying;tick++){step(w,b,tick?move:cmd);d.advance(w,b);}
    if(!d.threads[0]?.end)return;
    strands.push(d.threads[0]);
  }
  const d=createDragline();for(const s of strands)d.addBridge(w,s);
  if(d.junctions)return {w,strands};
}
function simulate(w,strands,start,target,policy){
  let obs=null,first=true;
  const d=createDragline(silkPreference,input=>{
    if(first)obs=input;
    return first || live?policy(input):0;
  });
  for(const s of strands)d.addBridge(w,{...s,nodes:s.nodes.map(p=>({...p}))});
  const b={...start},brain=createSpiderBrain();
  for(let tick=1;tick<=horizon;tick++){
    d.goal(w,b,false,target);
    if(first && !obs)return;
    first=false;
    if(!d.active)step(w,b,brain.act(w,b,target,[],false));
    d.advance(w,b);if(tick%2)d.settle(w,b);
    if(touchesCoin(w,b,target))return {ticks:tick,transfer:+!!d.transfers,obs};
  }
  return {ticks:horizon+1,transfer:+!!d.transfers,obs};
}
for(let layout=0;layout<Number(count);layout++){
  const family=layout%2?'wall':'shelf';
  let g;for(let k=0;k<60 && !g;k++)g=course(family);
  if(!g)throw Error('missing crossing '+family);
  const {w,strands}=g;
  for(let j=0;j<22;j++){
    const source=strands[j%2],branch=strands[1-j%2];
    const a=j%4<2?source.anchor:source.end;
    const offset=range(-14,14);
    const start=place(w,{x:a.x+a.dx+(a.wall?0:offset),y:a.y+a.dy+w.bodyHeight/2+(a.wall?offset:0)});
    start.grounded=!a.face;start.spiderFace=a.face;start.wall=a.wall?a.face:0;
    const t=random(),node=branch.nodes[Math.floor(t*branch.nodes.length)];
    const target={x:node.x+branch.anchor.dx*(1-t)+branch.end.dx*t+range(-18,18),
      y:node.y+branch.anchor.dy*(1-t)+branch.end.dy*t+range(-18,18),coinId:1};
    if(buriedCoin(w,target) || touchesCoin(w,start,target))continue;
    const base=simulate(w,strands,start,target,()=>-1);
    if(!base)continue;
    const other=simulate(w,strands,start,target,live?junctionPreference:()=>1);
    if(live){
      const eager=simulate(w,strands,start,target,()=>1);
      for(const key of ['overall',family]){
        const group=metrics[key]??={};
        for(const [name,r] of [['previous',base],['network',other],['alwaysTransfer',eager]]){
          const s=group[name]??={trials:0,hits:0,transferred:0,transferHits:0};
          s.trials++;s.hits+=+(r.ticks<=horizon);s.transferred+=r.transfer;s.transferHits+=r.transfer*+(r.ticks<=horizon);
        }
      }
    }else rows.push({layout,family,obs:base.obs,cost:[base.ticks,other.ticks],transfer:other.transfer});
  }
}
mkdirSync(dirname(file),{recursive:true});
writeFileSync(file,JSON.stringify({seed:Number(seed),layouts:Number(count),horizon,junction_bonus:.18,...(live?{metrics}:{rows})}));
console.log(file,live?metrics.overall:rows.length+' junction decisions');
