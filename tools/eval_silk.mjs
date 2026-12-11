import {readFileSync,writeFileSync} from 'node:fs';
import {silkPreference} from '../dist/silk-policy.js';

const [dataset,actor,output]=process.argv.slice(2);
const {horizon,layouts,seed,rows}=JSON.parse(readFileSync(dataset,'utf8'));
const weights=JSON.parse(readFileSync(actor,'utf8'));
const groups={};
for(const row of rows){
  const learned=Number(silkPreference(row.obs,weights)>0);
  const choices={learned,prior:row.prior,direct:0,alwaysSilk:1};
  for(const key of ['overall',row.kind]){
    const group=groups[key]??={};
    for(const [name,action] of Object.entries(choices)){
      const stats=group[name]??={total:0,boarded:0,hits:0,hitTicks:0};
      stats.total++;stats.boarded+=action;
      const cost=row.cost[action];
      if(cost<=horizon){stats.hits++;stats.hitTicks+=cost;}
    }
  }
}
const report={layouts,seed,horizon,groups};
writeFileSync(output,JSON.stringify(report,null,2));
console.log(JSON.stringify(groups.overall));
