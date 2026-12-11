import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {buildWorld,place,step} from '../dist/runner.js';
import {createCoinPlanner} from '../dist/coin-planner.js';
import {animator} from '../dist/pip-pose.js';
import {touchesCoin} from '../dist/coins.js';

const [file,out]=process.argv.slice(2),map=JSON.parse(readFileSync(file));
const world=buildWorld(map.labels,map.width,map.height),rows=[];
for(const x of [1170,1200,1230])for(const y of [788,800,810]){
  const coin={x:x*world.scale,y:y*world.scale,coinId:1};
  const body=place(world,{x:coin.x,y:world.height},false);
  step(world,body,0);
  const result=createCoinPlanner()(world,body,coin,180,1),frames=[];
  const pose=animator();
  for(const [i,cmd] of result.commands.entries()){
    step(world,body,cmd);
    const sprite=pose(body,i*1000/144);
    if(i%5===0||i===result.commands.length-1)frames.push([body.x/world.scale,body.y/world.scale,body.wall&&!body.grounded?body.wall:body.facing,body.grounded,sprite]);
  }
  assert.equal(result.reached,touchesCoin(world,body,coin));
  rows.push({x,y,reached:result.reached,method:result.navigation,ticks:result.commands.length,frames});
}
writeFileSync(out,JSON.stringify(rows));
console.table(rows.map(({frames,...r})=>r));
