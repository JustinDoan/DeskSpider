import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {desktopCourse,desktopCourses,generator} from './spider_courses.mjs';

const layouts=desktopCourses(JSON.parse(readFileSync('runs/coin-navigation/maps.json','utf8')),'validation');
const directory=process.argv[2]??'dist',count=Number(process.argv[3]??128);
const mod=name=>import(pathToFileURL(resolve(directory,name+'.js')));
const {step,supportPoints}=await mod('runner'),{micaPose}=await mod('spider');
const {createSpiderBrain}=await mod('spider-brain'),{createSilkWeb}=await mod('silk-web');
const report={runs:count,secondsPerRun:33,maxTurns:0,affectedRuns:0,worst:null};
for(let i=0;i<count;i++){
  const random=generator(88271+3919*i),{w,b}=desktopCourse(layouts[i%layouts.length],random);
  const brain=createSpiderBrain(),web=createSilkWeb(random),points=supportPoints(w,77),recent=[];
  let affected=false;
  for(let tick=0;tick<33*144;tick++){
    const goal=web.goal(w,b,true,null,true),cmd=brain.act(w,b,goal,points,true);
    if(!web.riding)step(w,b,cmd);
    web.advance(w,b,null,null);
    recent.push([b.x,b.y,micaPose(b,tick*1000/144)%8,b.spiderFace,cmd]);
    if(recent.length>40)recent.shift();
    if(tick%8 || recent.length<40 || recent.some(s=>Math.hypot(s[0]-b.x,s[1]-b.y)>3))continue;
    let turns=0;
    for(let j=1;j<recent.length;j++)turns+=recent[j][2]!==recent[j-1][2];
    if(turns>=5)affected=true;
    if(turns>report.maxTurns){
      report.maxTurns=turns;
      report.worst={i,tick,goal:brain.focus,trace:recent.slice(-12),nearby:w.solids.filter(
        ([l,t,r,d])=>l<b.x+40 && r>b.x-20 && t<b.y+40 && d>b.y-20)};
    }
  }
  if(affected)report.affectedRuns++;
}
console.log(JSON.stringify(report,null,2));
