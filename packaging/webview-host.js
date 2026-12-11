import {startDesktop} from './tools/desktop_simulation.js';
import {weights,balanced} from './settings.js';

const bridge=window.chrome.webview;
const routes=new Worker('./dist/route-worker.js?desktop',{type:'module'});
const pending=new Map();
let serial=0,program=null,listener=null;
function infer(path,threshold,profile,appearance,key,refresh){
  return new Promise((resolve,reject)=>{
    const id=++serial;
    const timeout=setTimeout(()=>{
      pending.delete(id);
      bridge.postMessage('reset');
      reject(Error('The local screenshot model timed out.'));
    },35000);
    pending.set(id,{resolve,reject,timeout});
    bridge.postMessage('predict '+JSON.stringify({id,path,threshold,profile,appearance,key,refresh}));
  });
}

const simulation=startDesktop({
  weights,balanced,infer,
  planner:{
    postMessage:message=>routes.postMessage(message),
    on(type,callback){routes.addEventListener(type,e=>callback(type==='message'?e.data:e));},
    terminate(){routes.terminate();}
  },
  emit:message=>bridge.postMessage(JSON.stringify(message)),
  encode:bytes=>btoa(String.fromCharCode(...new Uint8Array(bytes))),
  onProgram(callback){listener=callback;listener?.(program);}
});
bridge.addEventListener('message',({data})=>{
  if(data.type==='weights'){
    program=data.values;listener?.(program);
  }else if(data.type==='prediction'){
    const {id,error,result}=data.answer,task=pending.get(id);
    if(!task)return;
    clearTimeout(task.timeout);pending.delete(id);
    if(error)task.reject(Error(error));else task.resolve(result);
  }else simulation.receive(data);
});
bridge.postMessage('ready');
