import {readFileSync,writeFileSync} from 'node:fs';
import {actionCount,observationSize} from '../dist/spider-recovery.js';

const [source,kind='recovery']=process.argv.slice(2);
if(!['recovery','silk','junction','design','hunt'].includes(kind))throw Error('Unknown actor type '+kind);
if(!source)throw Error('Pass the validated actor.json checkpoint path');
const layers=JSON.parse(readFileSync(source,'utf8'));
const sizes=!['recovery','hunt'].includes(kind)?[kind==='design' && layers[0].weight[0].length===18?18:16,32,2]:[observationSize,48,actionCount];
if(layers.length!==sizes.length-1)throw Error('Unexpected actor architecture');
for(const [i,{weight,bias}] of layers.entries()){
  if(weight.length!==sizes[i+1] || bias.length!==sizes[i+1] ||
     weight.some(row=>row.length!==sizes[i] || !row.every(Number.isFinite)) || !bias.every(Number.isFinite))
    throw Error('Invalid actor layer '+i);
}
const data=JSON.stringify(layers,(_k,v)=>typeof v==='number'?Number(v.toFixed(6)):v);
writeFileSync(kind==='recovery'?'dist/spider-recovery-weights.js':'dist/'+kind+'-weights.js',
  '// Generated from '+source+' by tools/export_spider_actor.mjs\nexport const '+kind+'Weights='+data+';\n');
