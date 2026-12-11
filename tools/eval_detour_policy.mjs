import {readFileSync,writeFileSync} from 'node:fs';
import {challenge,families,seeded} from './detour_challenges.mjs';
import {policyRollouts} from '../dist/coin-policy.js';
import {ppo} from '../dist/coin-ppo-weights.js';
import {step} from '../dist/runner.js';
import {touchesCoin} from '../dist/coins.js';
import assert from 'node:assert/strict';
const candidate=JSON.parse(readFileSync('runs/detours/ppo.json')),random=seeded(916034);
const sprint=JSON.parse(readFileSync('runs/sprint/ppo.json'));
const expert=JSON.parse(readFileSync('runs/runway/weights.json'));
const result={};
for(const family of families){
  const totals={total:40,previous:0,trained:0,sprint:0,expert:0};
  for(let i=0;i<totals.total;i++){
    const {world,body,coin}=challenge(family,random);
    for(const [name,net] of [['previous',ppo],['trained',candidate],['sprint',sprint],['expert',expert]]){
      const r=policyRollouts(world,body,coin,net,12);
      if(!r)continue;
      const ghost={...body};for(const input of r.commands)step(world,ghost,input);
      assert.ok(touchesCoin(world,ghost,coin));totals[name]++;
    }
  }
  result[family]=totals;
}
writeFileSync('runs/detours/policy-eval.json',JSON.stringify(result,null,2));console.table(result);
