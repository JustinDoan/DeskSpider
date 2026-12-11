// Generate paired action outcomes with the shipped pounce, rope solver and walking controller.
import {mkdirSync,writeFileSync} from 'node:fs';
import {dirname} from 'node:path';
import {generator} from './spider_courses.mjs';
import {buildWorld,place,step,JUMP,LEFT,RIGHT} from '../dist/runner.js';
import {encodePounce} from '../dist/spider.js';
import {createDragline} from '../dist/silk-web.js';
import {createSpiderBrain} from '../dist/spider-brain.js';
import {buriedCoin,touchesCoin} from '../dist/coins.js';
import {observeSilk,silkPreference} from '../dist/silk-policy.js';

const [file,count='320',seed='315303']=process.argv.slice(2);
const random=generator(Number(seed)),range=(l,r)=>l+(r-l)*random();
const live=process.argv.includes('--live'),liveStats={};
const horizon=576,rows=[],kinds=['rim','vertical','walls','gap'];
function make(kind){
  const x=range(170,330),floor=range(395,520),height=range(35,125),gap=range(65,135),wall=kind==='walls';
  const flipped=random()<.5,refl=v=>flipped?960-v:v,labels=[];
  function surface(l,t,r,b,type='box'){
    labels.push({id:'geo'+labels.length,type,mode:'solid',x1:Math.min(refl(l),refl(r)),x2:Math.max(refl(l),refl(r)),y1:t,y2:b});
  }
  const feet=wall?floor-range(20,60):floor;
  if(wall){surface(x-50,70,x,530);surface(x+gap,70,x+gap+50,530);}
  else{
    if(kind==='gap')surface(x-105,floor,x+10,floor+25);
    else surface(x-160,floor,x+315,floor,'floor');
    if(kind==='vertical')surface(x-range(40,90),floor-height,x+range(40,100),floor-height,'floor');
    else surface(x+gap,kind==='rim'?floor-height:floor,x+gap+range(100,190),floor+18);
  }
  const w=buildWorld(labels,960,540,'spider'),b=place(w,{x:refl(x+(wall?w.bodyWidth/2:0)),y:feet});
  b.grounded=!wall;b.spiderFace=wall?(flipped?1:-1):0;
  const d=createDragline(undefined,undefined,()=>1),dir=kind==='vertical'?0:flipped?LEFT:RIGHT;
  const cmd=JUMP|dir|encodePounce(range(.58,.96),range(.72,.95));
  d.watchJump(w,b,cmd);
  for(let i=0;i<210 && d.paying;i++){
    step(w,b,i?dir:cmd);d.advance(w,b);
    if(!(i%2))d.settle(w,b);
  }
  const s=d.threads.find(v=>v.end);
  if(!s || kind==='rim'&&!s.rim || kind==='vertical'&&!s.through || wall&&!s.end.wall || kind==='gap'&&s.end.wall)return;
  // Age the strand before approaching it. Reuse, not the launch, is the decision being trained.
  for(let i=0;i<65;i++)d.settle(w,{x:900,y:30});
  return {w,s};
}
function trace(w,s,dir){
  const pin=dir===1?s.anchor:s.end;
  const off=range(-22,22),along=Math.max(pin.edge.min+.1,Math.min(pin.edge.max-.1,(pin.wall?pin.y:pin.x)+off));
  const b=place(w,{x:pin.wall?pin.x+pin.dx:along,y:(pin.wall?along:pin.y)+pin.dy+w.bodyHeight/2});
  b.grounded=!pin.face;b.spiderFace=pin.face;b.wall=pin.wall?pin.face:0;
  const start={...b},d=createDragline(()=>1),strand={...s,nodes:s.nodes.map(p=>({...p}))};
  d.threads.push(strand);d.goal(w,b,false,dir===1?s.end:s.anchor);
  if(!d.climbing)return;
  const route=[];
  while(d.climbing && route.length<horizon){
    d.advance(w,b);if(!(route.length%2))d.settle(w,b);
    route.push({x:b.x,y:b.y});
  }
  return {start,route,landing:{...b}};
}
function direct(w,body,goal,used){
  const brain=createSpiderBrain(),b={...body};
  for(let i=used+1;i<=horizon;i++){
    step(w,b,brain.act(w,b,goal,[],false));
    if(touchesCoin(w,b,goal))return i;
  }
  return horizon+1;
}
// Unlike a cached training episode, the live controller can decline one
// opportunity, move, and reconsider a strand from its new position.
function liveRollout(w,s,start,goal,score){
  const b={...start},brain=createSpiderBrain(),d=createDragline(score);
  d.threads.push({...s,nodes:s.nodes.map(p=>({...p}))});
  let boarded=false;
  for(let tick=1;tick<=horizon;tick++){
    d.goal(w,b,false,goal);boarded ||= d.climbing;
    if(!d.active)step(w,b,brain.act(w,b,goal,[],false));
    d.advance(w,b);
    if(tick%2===1)d.settle(w,b);
    if(touchesCoin(w,b,goal))return {tick,boarded};
  }
  return {tick:horizon+1,boarded};
}
function prior(obs){
  const gain=obs[8]*180,approach=obs[9]*90;
  return gain>=15?gain-approach:0;
}
for(let i=0;i<Number(count);i++){
  const kind=kinds[i%kinds.length];
  let g;for(let tries=0;tries<150 && !g;tries++)g=make(kind);
  if(!g)throw Error('no course '+kind);
  const {w,s}=g;
  for(const dir of [1,-1]){
    const t=trace(w,s,dir);if(!t)continue;
    const a=dir===1?s.anchor:s.end,z=dir===1?s.end:s.anchor;
    for(let j=0;j<10;j++){
      const p=j<4?t.route[Math.floor(range(.15,.92)*t.route.length)]:j<7?z:a;
      const spread=j<4?12:j<7?48:95;
      const goal={x:p.x+(j<4?w.bodyWidth/2:p.dx)+range(-spread,spread),
        y:p.y+(j<4?w.bodyHeight/2:p.dy)+range(-spread,spread),coinId:1};
      if(goal.y<0 || goal.y>w.height || buriedCoin(w,goal) || touchesCoin(w,t.start,goal))continue;
      if(live){
        for(const [name,score] of [['learned',silkPreference],['prior',prior]]){
          const {tick,boarded}=liveRollout(w,s,t.start,goal,score);
          for(const key of ['overall',kind]){
            const group=liveStats[key]??={},stats=group[name]??={attempts:0,hits:0,boarded:0,hitTicks:0};
            stats.attempts++;stats.boarded+=Number(boarded);
            if(tick<=horizon){stats.hits++;stats.hitTicks+=tick;}
          }
        }
        continue;
      }
      const walk=direct(w,t.start,goal,0),hit=t.route.findIndex(b=>touchesCoin(w,b,goal));
      const silk=hit>=0?hit+1:direct(w,t.landing,goal,t.route.length);
      const c={x:t.start.x+w.bodyWidth/2,y:t.start.y+w.bodyHeight/2};
      const gain=Math.hypot(c.x-goal.x,c.y-goal.y)-Math.hypot(z.x+z.dx-goal.x,z.y+z.dy-goal.y);
      const board=Math.hypot(c.x-a.x-a.dx,c.y-a.y-a.dy);
      rows.push({layout:i,kind,obs:observeSilk(w,t.start,s,dir,goal),cost:[walk,silk],prior:+(gain>=15 && gain>board)});
    }
  }
}
mkdirSync(dirname(file),{recursive:true});
writeFileSync(file,JSON.stringify({seed:Number(seed),layouts:Number(count),horizon,...(live?{liveStats}:{rows})}));
console.log(file,live?liveStats.overall:rows.length+' paired decisions');
