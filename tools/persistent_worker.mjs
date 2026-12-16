import {readSync,writeSync} from 'node:fs';
import {createSession} from './persistent_session.mjs';
import {generator} from './spider_courses.mjs';

const [n,seed]=process.argv.slice(2).map(Number),rng=generator(seed);
const siteReward=process.argv.includes('--site-reward');
const reset=()=>createSession(Math.floor(rng()*0x7fffffff),Math.floor(rng()*(siteReward?6:4)),180+Math.floor(rng()*121),true,null,process.argv.includes('--net-reward'),{siteReward});
const games=Array.from({length:n},reset),input=Buffer.alloc(n),out=new Float32Array(16*n);
function emit(start){
  for(let i=0;i<n;i++){
    const result=games[i].run(start?null:input[i]);
    const metrics=result.done?games[i].metrics():null;
    let obs=result.obs;
    if(result.done){games[i]=reset();obs=games[i].run().obs;}
    out.set([...obs,result.reward,+result.done,metrics?.delivered??0,metrics?.assisted??0],16*i);
  }
  const bytes=Buffer.from(out.buffer);
  for(let j=0;j<bytes.length;)j+=writeSync(1,bytes,j);
}
emit(true);
for(;;){
  for(let j=0;j<n;){const k=readSync(0,input,j,n-j);if(!k)process.exit(0);j+=k;}
  emit(false);
}
