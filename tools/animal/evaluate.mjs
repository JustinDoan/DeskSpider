// Run paired suites in independent processes, six families per shard.
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {readFile,writeFile,mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';

const [folder,seed='870091',shards='4']=process.argv.slice(2);
if(!folder || !Number.isSafeInteger(+seed) || !Number.isSafeInteger(+shards) || +shards<1)
  throw Error('Usage: node tools/animal/evaluate.mjs RUN_FOLDER [seed] [shards]');
const temp=await mkdtemp(join(tmpdir(),'mica-eval-'));
const script=fileURLToPath(new URL('./compare.mjs',import.meta.url));
try{
  const rows=(await Promise.all(Array.from({length:+shards},async(_,i)=>{
    const path=join(temp,i+'.json');
    await promisify(execFile)(process.execPath,[script,join(folder,'actor.json'),path,
      '6','120',String(+seed+4099*i*6)]);
    return JSON.parse(await readFile(path,'utf8'));
  }))).flat();
  const summary={};
  for(const row of rows){
    const totals=summary[row.name]??={sessions:0,issued:0,picked:0,delivered:0,assisted:0,sites:0};
    totals.sessions++;
    for(const k of ['issued','picked','delivered','assisted','sites'])totals[k]+=row[k];
  }
  console.table(summary);
  await writeFile(join(folder,'desktop-'+seed+'.json'),JSON.stringify({summary,rows},null,2));
}finally{
  await rm(temp,{recursive:true,force:true});
}
