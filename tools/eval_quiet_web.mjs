import {buildWorld,place,step,supportPoints} from '../dist/runner.js';
import {createSilkWeb,createDragline} from '../dist/silk-web.js';
import {createSpiderBrain} from '../dist/spider-brain.js';
import {micaPose,micaPlacement} from '../dist/spider.js';
import {generator} from './spider_courses.mjs';
import {mkdirSync,writeFileSync} from 'node:fs';
const box=(id,x1,y1,x2,y2)=>({id,type:'box',mode:'solid',x1,y1,x2,y2});
const scenes=[[],[box('l',185,100,235,500),box('r',405,140,445,530)],
  [box('roof',180,240,460,295),{id:'shelf',type:'floor',x1:140,x2:560,y1:390,y2:390}]];
const results=[];
for(let index=0;index<scenes.length;index++)for(let seed=17;seed<20;seed++){
  const w=buildWorld(scenes[index],960,540,'spider'),b=place(w,{x:350,y:540},true);
  const web=createSilkWeb(generator(seed)),brain=createSpiderBrain(),pts=supportPoints(w,62);
  let first=null,work=0;const frames=[];
  for(let t=0;t<144*160;t++){
    const g=web.goal(w,b,true);
    if(!web.riding)web.move(w,b,brain.act(w,b,g,pts,true));
    web.advance(w,b);
    if(t%12===0 && web.paths().some(s=>s.district))first??=t/144;
    if(web.state==='Building a travel web')work++;
    if(index===0 && seed===17 && process.argv[2] && t%144===0){const tile=micaPose(b,t/144*1000);frames.push({seconds:t/144,tile,...micaPlacement(w,b,tile),
      paths:web.paths().filter(s=>s.district).map(s=>s.nodes.map(p=>[p.x,p.y]))});}
  }
  const strands=web.paths().filter(s=>s.district),usable=strands.filter(s=>!s.anchor.host && !s.end.host);
  if(frames.length)writeFileSync(process.argv[2],JSON.stringify(frames));
  const central=strands.filter(s=>s.nodes.some(p=>p.x>w.width*.3 && p.x<w.width*.7 && p.y>w.height*.3 && p.y<w.height*.7)).length;
  let rode=0,arrived=0,without=0;
  // Reuse trips start on the actual dock. Compare the same destination and
  // initial body with the travel network removed, with construction disabled.
  for(const s of usable.slice(0,3)){
    const {anchor:a,end:z}=s;
    const start={...place(w,{x:a.x+a.dx,y:a.y+a.dy+w.bodyHeight/2}),
      spiderFace:a.face,grounded:!a.face,wall:a.wall?a.face:0};
    const goal={x:z.x+z.dx,y:z.y+z.dy};
    for(const network of [false,true]){
      const body={...start},controller=createSpiderBrain();let onSilk=false;
      const travel=createDragline();travel.reconcile(w);
      if(network)for(const strand of structuredClone(strands))travel.addBridge(w,strand);
      for(let t=0;t<144*16;t++){
        travel.goal(w,body,false,goal);
        const cmd=controller.act(w,body,goal,pts,false);
        if(!travel.active)step(w,body,cmd);
        travel.advance(w,body);travel.settle(w,body);
        onSilk ||=travel.climbing;
        if(Math.hypot(body.x+w.bodyWidth/2-goal.x,body.y+w.bodyHeight/2-goal.y)<8){
          if(network)arrived++;else without++;break;
        }
      }
      if(network && onSilk)rode++;

    }
  }
  const r={index,seed,first,central,strands:strands.length,branches:strands.filter(s=>s.anchor.host||s.end.host).length,
    buildSeconds:Math.round(work/144),trips:Math.min(3,usable.length),rode,arrived,without};
  results.push(r);console.log(JSON.stringify(r));
}
mkdirSync('runs/quiet-web',{recursive:true});
writeFileSync('runs/quiet-web/physics.json',JSON.stringify(results,null,2));
