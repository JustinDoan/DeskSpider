// Run the desktop's actual roaming brain, pounces, strand solver and capture checks.
import {writeFileSync} from 'node:fs';
import {touchesCoin,buriedCoin} from '../dist/coins.js';
import {buildWorld,place,step,supportPoints} from '../dist/runner.js';
import {createDragline,createSilkWeb} from '../dist/silk-web.js';
import {createSpiderBrain} from '../dist/spider-brain.js';
import {generator} from './spider_courses.mjs';

const [file,count='24',seed='671443']=process.argv.slice(2),random=generator(+seed);
const trips={withBranches:{hits:0,chargedTicks:0},originalSpans:{hits:0,chargedTicks:0}},runs=[],range=(l,r)=>l+random()*(r-l);
// Freeze construction so each later trip sees the same design. Remap material
// pins to the copied strands, preserving which supporting bead they follow.
function takeTrip(w,spans,start,goal){
  const d=createDragline(undefined,undefined,()=>-1),copies=new Map();
  const pin=p=>({...p,host:copies.get(p.host)});
  for(const s of spans){
    const copy={...s,anchor:pin(s.anchor),end:pin(s.end),nodes:s.nodes.map(p=>({...p}))};
    copies.set(s,copy);d.addBridge(w,copy);
  }
  const b={...start},brain=createSpiderBrain();
  for(let i=1;i<=720;i++){
    d.goal(w,b,false,goal);
    if(!d.active)step(w,b,brain.act(w,b,goal,[],false));d.advance(w,b);
    if(i%2)d.settle(w,b);
    if(touchesCoin(w,b,goal))return i;
  }
  return 721;
}
const trialRandom=generator(+seed+14791);
for(let layout=0;layout<+count;layout++){
  const left=range(170,410),right=left+range(139,192),top=range(30,95),shelf=range(360,440);
  const labels=[{id:'left',type:'box',mode:'solid',x1:left-30,x2:left,y1:top,y2:508},
    {id:'right',type:'box',mode:'solid',x1:right,x2:right+30,y1:top,y2:508},
    {id:'shelf',type:'floor',x1:left+3,x2:right-4,y1:shelf,y2:shelf}];
  if(layout%2)labels.push({id:'upper',type:'floor',x1:left+24,x2:right-26,y1:shelf-118,y2:shelf-118});
  const w=buildWorld(labels,960,540,'spider'),b=place(w,{x:left+w.bodyWidth/2,y:shelf-48}),web=createSilkWeb();
  const brain=createSpiderBrain(),points=supportPoints(w,62);
  b.spiderFace=-1;
  for(let i=0;i<144*150;i++){
    const goal=web.goal(w,b,true);
    if(!web.riding)web.move(w,b,brain.act(w,b,goal,points,true));
    web.advance(w,b);
    if(!Number.isFinite(b.x+b.y))throw Error('nonfinite spider');
  }
  const spans=web.paths().filter(s=>s.end),depth=s=>s?1+Math.max(depth(s.anchor.host),depth(s.end.host)):0;
  const pins=spans.flatMap(s=>[s.anchor,s.end]).filter(p=>!p.host);
  for(let j=0;j<18 && pins.length;j++){
    const p=pins[Math.floor(trialRandom()*pins.length)],start=place(w,{x:p.x+p.dx,y:p.y+p.dy+w.bodyHeight/2});
    start.grounded=p.face===0;start.spiderFace=p.face;start.wall=p.wall?p.face:0;
    const goalSpan=spans[Math.floor(trialRandom()*spans.length)],node=goalSpan.nodes[Math.floor(trialRandom()*goalSpan.nodes.length)];
    const goal={x:node.x+trialRandom()*22-11,y:node.y+trialRandom()*22-11,coinId:1};
    if(buriedCoin(w,goal) || touchesCoin(w,start,goal))continue;
    for(const [name,allowed] of [['originalSpans',spans.filter(s=>!s.anchor.host && !s.end.host)],['withBranches',spans]]){
      const ticks=takeTrip(w,allowed,start,goal);
      trips[name].hits+=+(ticks<=720);trips[name].chargedTicks+=Math.min(ticks,720);
      trips[name].trials=(trips[name].trials??0)+1;
    }
  }
  runs.push({layout,spans:spans.length,branches:spans.filter(s=>s.anchor.host).length,
    between:spans.filter(s=>s.anchor.host && s.end.host).length,depth:Math.max(0,...spans.map(depth)),
    leaps:web.leaps,catches:web.catches,transfers:web.transfers});
}
const total=k=>runs.reduce((v,r)=>v+r[k],0);
const report={seed:+seed,secondsPerLayout:150,layouts:runs.length,branchLayouts:runs.filter(r=>r.branches).length,
  branchFromBranchLayouts:runs.filter(r=>r.depth>=3).length,leaps:total('leaps'),lineCatches:total('catches'),
  permanentBranches:total('branches'),lineToLineBranches:total('between'),trips,runs};
writeFileSync(file,JSON.stringify(report,null,2));console.log(JSON.stringify({...report,runs:undefined}));
