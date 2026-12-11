import {readFileSync,writeFileSync} from 'node:fs';
import {buildWorld,place,supportPoints} from '../dist/runner.js';
import {createSpiderBrain} from '../dist/spider-brain.js';
import {createSilkWeb} from '../dist/silk-web.js';
import {generator} from './spider_courses.mjs';

const [out,perMap='2',seed='74039']=process.argv.slice(2),runs=[];
const maps=JSON.parse(readFileSync('runs/coin-navigation/maps.json'));
for(const [i,map] of maps.entries()){
  const w=buildWorld(map.labels,map.width,map.height,'spider'),points=supportPoints(w,62);
  if(!points.length)continue;
  for(let j=0;j<+perMap;j++){
    const rng=generator(+seed+19731*i+j*132777),sp=points[Math.floor(rng()*points.length)];
    const b=place(w,{x:sp.x+w.bodyWidth/2,y:sp.y+w.bodyHeight},true),web=createSilkWeb(rng),brain=createSpiderBrain();
    web.request();let tried=false,tick=0;
    for(;tick<60*144 && !web.hasHome;tick++){
      const g=web.goal(w,b,true,null,false);tried ||= web.state==='Weaving between anchors';
      if(!web.riding)web.move(w,b,brain.act(w,b,g,points,true));
      web.advance(w,b);
    }
    runs.push({map:map.name,profile:map.profile,start:[sp.x,sp.y],tried,home:web.hasHome,
      gap:web.paths().some(s=>s.kind===8),seconds:tick/144});
  }
}
const summary={maps:maps.length,starts:runs.length,attempts:runs.filter(r=>r.tried).length,
  spanning:runs.filter(r=>r.home && r.gap).length,corner:runs.filter(r=>r.home && !r.gap).length,
  timedOut:runs.filter(r=>!r.home).length};
console.log(summary);writeFileSync(out,JSON.stringify({summary,runs},null,2));
