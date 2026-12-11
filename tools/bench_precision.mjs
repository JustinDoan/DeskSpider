import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {buildWorld,step,DT} from '../dist/runner.js';
import {createCoinPlanner} from '../dist/coin-planner.js';
import {touchesCoin} from '../dist/coins.js';

const root='runs/coin-navigation';
const maps=JSON.parse(readFileSync(root+'/maps.json'));
const before=JSON.parse(readFileSync(root+'/final.json')).results.filter(r=>r.model==='adaptive');
const shipped=process.argv.includes('--shipped');
const plan=createCoinPlanner({usePolicy:shipped}), rows=[];
for(const map of maps.filter(m=>m.split==='test')){
  const world=buildWorld(map.labels,map.width,map.height);
  for(const row of before.filter(r=>r.page===map.name)){
    const begin=performance.now();
    const result=plan(world,row.start,row.coin,row.budget,row.page);
    const ms=performance.now()-begin;
    const body={...row.start};
    for(const command of result.commands)step(world,body,command);
    assert.equal(touchesCoin(world,body,row.coin),result.reached);
    rows.push({page:row.page,task:row.index,hard:row.hard,old:row.hit,hit:result.reached,
      method:result.navigation,oldSeconds:row.ticks/90,seconds:result.commands.length*DT,ms});
  }
}
const shared=rows.filter(r=>r.old&&r.hit);
const sum=(rs,fn)=>rs.reduce((total,r)=>total+fn(r),0);
const median=list=>list.sort((a,b)=>a-b)[Math.floor(list.length/2)];
const summary={tasks:rows.length,pickups:sum(rows,r=>r.hit),hardPickups:sum(rows,r=>r.hit&&r.hard),
  gained:sum(rows,r=>r.hit&&!r.old),lost:sum(rows,r=>!r.hit&&r.old),shared:shared.length,
  sharedOldSeconds:sum(shared,r=>r.oldSeconds)/shared.length,sharedNewSeconds:sum(shared,r=>r.seconds)/shared.length,
  medianPlanningMs:median(rows.map(r=>r.ms))};
const output=process.argv.find(arg=>arg.startsWith('--output='))?.slice(9) ?? (root+(shipped ? '/shipped-144.json' : '/precision.json'));
writeFileSync(output,JSON.stringify({summary,rows},null,2));
console.log(summary);
