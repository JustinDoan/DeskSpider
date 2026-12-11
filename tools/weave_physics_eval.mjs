import {replay} from './gap_web_replay.mjs';
import {generator} from './spider_courses.mjs';
import {writeFileSync} from 'node:fs';

const seed=Number(process.argv[2]??841923),rng=generator(seed),results=[];
for(let i=0;i<32;i++){
  const shelves=i%4===0,hanging=!shelves && i%2===1;
  const opts={shelves,hanging,gap:(shelves?60:79)+Math.round(rng()*(shelves?42:88)),
    seed:Math.floor(rng()*1e8),rightStart:rng()<.5,shift:Math.round((rng()-.5)*42)};
  const r=replay(opts);
  results.push({opts,home:r.home,growth:r.growth,strands:r.strands,finishedAt:r.at.at(-1)});
}
writeFileSync('runs/mica-weave/physics.json',JSON.stringify({seed,results},null,2));
console.log('Completed gap webs',results.filter(r=>r.strands===24).length,'/',results.length);
console.log('Completed homes',results.filter(r=>r.home).length,'/',results.length);
