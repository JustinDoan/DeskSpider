// One cohort per worker. Float32 rows contain the next observation, reward,
// terminal and cumulative session metrics (reported only at the boundary).
import {readSync,writeSync} from 'node:fs';
import {createSession} from '../persistent_session.mjs';
import {desktopMotor} from './desktop.mjs';

const [n,seed,offset]=process.argv.slice(2).map(Number);
const episodes=new Uint32Array(n);
function start(i){
  const id=offset+i,episode=episodes[i]++;
  return createSession((seed+4099*id+104729*episode)>>>0,(id+episode)%6,
    120,true,null,true,{siteReward:true,animal:desktopMotor({rememberBuild:true})});
}
const sessions=Array.from({length:n},(_,i)=>start(i));
const actions=Buffer.alloc(n),data=new Float32Array(n*38),bytes=Buffer.from(data.buffer);
function emit(initial){
  for(let i=0;i<n;i++){
    const result=sessions[i].run(initial?null:actions[i]);
    let obs=result.obs,metrics=null;
    if(result.done){
      metrics=sessions[i].metrics();
      sessions[i]=start(i);
      obs=sessions[i].run().obs;
    }
    data.set(obs,i*38);
    data.set([result.reward,+result.done,metrics?.sites??0,metrics?.picked??0,
      metrics?.delivered??0,metrics?.assisted??0],i*38+32);
  }
  for(let j=0;j<bytes.length;)j+=writeSync(1,bytes,j,bytes.length-j);
}
emit(true);
for(;;){
  for(let j=0;j<n;){
    const k=readSync(0,actions,j,n-j);
    if(!k)process.exit(0);
    j+=k;
  }
  emit(false);
}
