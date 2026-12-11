import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {policyRollouts} from '../dist/coin-policy.js';
import {buildWorld,step,DT} from '../dist/runner.js';
import {touchesCoin} from '../dist/coins.js';

const read=file=>JSON.parse(readFileSync(file));
const maps=read('runs/coin-navigation/maps.json');
const old=read('runs/coin-navigation/final.json').results.filter(r=>r.model==='adaptive');
const reference=read('runs/coin-navigation/precision.json').rows;
const net=read('runs/coin-policy/weights.json');
const flat=net.map(layer=>({bias:layer.bias.map(()=>0),weight:layer.weight.map(w=>w.map(()=>0))}));
const rows=[];
for(const map of maps.filter(m=>m.split==='test')){
  const world=buildWorld(map.labels,map.width,map.height);
  for(const r of old.filter(r=>r.page===map.name)){
    const prior=reference.find(x=>x.page===r.page&&x.task===r.index);
    const count=prior.hit ? 1 : 12;
    const t=performance.now(), learned=policyRollouts(world,r.start,r.coin,net,count);
    const ms=performance.now()-t;
    if(learned){
      const body={...r.start};
      for(const c of learned.commands)step(world,body,c);
      assert.ok(touchesCoin(world,body,r.coin));
    }
    const neutral=policyRollouts(world,r.start,r.coin,flat,count);
    rows.push({page:r.page,task:r.index,hard:r.hard,prior:prior.hit,policy:!!learned,flat:!!neutral,
      oldSeconds:prior.seconds,policySeconds:learned?learned.commands.length*DT:null,ms});
  }
}
const count=f=>rows.filter(f).length;
const summary={prior:count(r=>r.prior),combined:count(r=>r.prior||r.policy),
  hardCombined:count(r=>r.hard&&(r.prior||r.policy)),untrainedCombined:count(r=>r.prior||r.flat),
  faster:count(r=>r.prior&&r.policy&&r.policySeconds<r.oldSeconds-.001),
  policySuccess:count(r=>r.policy),meanPolicyMs:rows.reduce((s,r)=>s+r.ms,0)/rows.length};
writeFileSync('runs/coin-policy/benchmark.json',JSON.stringify({summary,rows},null,2));
console.log(summary);
