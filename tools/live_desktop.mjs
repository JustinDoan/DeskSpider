import { createCoinPlanner } from '../dist/coin-planner.js';
import { readFileSync, watchFile, unwatchFile } from 'node:fs';
import {planReceiver} from '../dist/plan-channel.js';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import { createInterface } from 'node:readline';
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { predictor, profileSensitivity } from '../runtime.mjs';
import {startDesktop} from './desktop_simulation.js';

if (!isMainThread) {
  const answer=planReceiver(createCoinPlanner(),180);
  parentPort.on('message',message=>parentPort.postMessage(answer(message)));
} else {
  const infer = predictor(resolve(dirname(fileURLToPath(import.meta.url)), '..'), 8);
  const planner = new Worker(new URL(import.meta.url));
  const input=createInterface({input:process.stdin});
  const weightFile=resolve(process.env.LDG_DATA_DIR || resolve(dirname(fileURLToPath(import.meta.url)),'../dataset'),'spider-weights.json');
  let listener;
  function readProgram(){
    try{listener(JSON.parse(readFileSync(weightFile,'utf8')));}
    catch(error){if(error.code==='ENOENT')listener(null);}
  }
  const {weights}=JSON.parse(readFileSync(new URL('./support_motion_weights.json',import.meta.url),'utf8'));
  const profiles=['desktop','web','detail','context','dense'];
  const simulation=startDesktop({
    planner,weights,
    balanced:Object.fromEntries(profiles.map(p=>[p,profileSensitivity(p).balanced])),
    encode:bytes=>Buffer.from(bytes).toString('base64'),
    emit:value=>process.stdout.write(JSON.stringify(value)+'\n'),
    async infer(path,threshold,profile,appearance,key,refresh){
      if(key===undefined)key=createHash('sha256').update(await readFile(path)).digest('hex');
      return infer(path,threshold,profile,appearance,key,refresh);
    },
    onProgram(callback){
      if(listener)unwatchFile(weightFile,readProgram);
      listener=callback;
      if(listener){readProgram();watchFile(weightFile,{interval:550,persistent:false},readProgram);}
    }
  });
  input.on('line',line=>{
    let message;
    try{message=JSON.parse(line);}catch{return;}
    simulation.receive(message);
  });
  input.on('close',()=>{simulation.stop();process.exit(0);});
}
