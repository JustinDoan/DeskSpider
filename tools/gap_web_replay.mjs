import {buildWorld,place,supportPoints} from '../dist/runner.js';
import {createSilkWeb} from '../dist/silk-web.js';
import {createSpiderBrain} from '../dist/spider-brain.js';
import {micaPose,micaPlacement} from '../dist/spider.js';
import {generator} from './spider_courses.mjs';
import {writeFileSync} from 'node:fs';

export function replay({gap=122,shift=0,hanging=false,rightStart=false,seed=313,collect=false,roam=false,interruptAt=0,startX,blocked=false,shelves=false}={}){
  const labels=[
    {id:'left',type:'box',mode:'solid',x1:120,x2:240,y1:180,y2:hanging?360:515},
    {id:'right',type:'box',mode:'solid',x1:240+gap,x2:495+gap,y1:215+shift,y2:hanging?430:515}];
  if(shelves)labels.splice(0,labels.length,
    {id:'roof',type:'box',mode:'solid',x1:180,x2:392,y1:340,y2:405},
    {id:'shelf',type:'floor',x1:150,x2:560,y1:405+gap,y2:405+gap});
  if(blocked)labels.push({id:'middle',type:'box',mode:'solid',x1:240,x2:240+gap,y1:90,y2:529});
  const w=buildWorld(labels,960,540,'spider'),b=place(w,{x:startX??(rightStart?240+gap-15:245),y:shelves?405+gap:hanging?340:540});
  const web=createSilkWeb(generator(seed)),brain=createSpiderBrain(),points=supportPoints(w,62);
  if(hanging && !startX && !blocked){b.x=rightStart?240+gap-w.bodyWidth:240;b.spiderFace=rightStart?1:-1;}
  web.request();
  const frames=[],at=[],counts=[],states={};let meals=0,settled=0;
  for(let i=0;i<144*155;i++){
    const interrupted=interruptAt>0 && counts.at(-1)===interruptAt;
    if(interrupted)interruptAt=0;
    const g=web.goal(w,b,!interrupted,null,roam);
    const cmd=brain.act(w,b,g,points,true);
    if(!web.riding)web.move(w,b,cmd);
    web.advance(w,b);
    if(i%18===0){
      const paths=web.paths().filter(s=>(s.kind==null || [3,8,9].includes(s.kind)) && !s.anchor && s.nodes.length===11);
      b.spiderTying=web.tying;
      const tile=micaPose(b,i*1000/144);
      if(collect)frames.push({t:i/144,sprite:{tile,...micaPlacement(w,b,tile)},b:[b.x+w.bodyWidth/2,b.y+w.bodyHeight/2],paths:paths.map(s=>({live:s.live,kind:s.kind,pts:s.nodes.map(p=>[p.x,p.y])}))});
      const n=paths.filter(s=>!s.live).length;
      if(n!==counts.at(-1)){counts.push(n);at.push(+(i/144).toFixed(2));}
      states[web.state??'idle']=(states[web.state??'idle']??0)+1;
    }
    if(web.growth===3){if(++settled>144*2)break;continue;}
    if(web.hasHome && !web.building && !web.carrying){
      if(!roam && meals===web.growth){web.catchFly();meals++;}
    }
  }
  return {width:w.width,height:w.height,solids:w.solids,home:web.hasHome,growth:web.growth,delivered:web.delivered,counts,at,
    strands:web.homeStrands,states,frames,end:[b.x,b.y,b.spiderFace]};
}
if(process.argv[1]?.endsWith('gap_web_replay.mjs')){
  for(const [i,c] of [{},{rightStart:true,shift:-23},{hanging:true,shift:25},{gap:158,hanging:true,rightStart:true},{shelves:true,gap:82}].entries()){
    const {frames,...s}=replay({...c,collect:!!process.argv[2] && i===0});
    console.log(JSON.stringify(s));
    if(frames.length)writeFileSync(process.argv[2],JSON.stringify({...s,frames}));
  }
}
