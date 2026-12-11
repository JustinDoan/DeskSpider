// The geometry is immutable for a map revision. Send it once to this worker.
export function planSender(worker){
  let previous,version;
  return (world,message)=>{
    const changed=previous!==world || version!==message.mapVersion;
    worker.postMessage(changed?{...message,world}:message);
    previous=world;version=message.mapVersion;
  };
}
export function planReceiver(plan,budget){
  let world,version;
  return message=>{
    const {id,start,target,mapVersion}=message;
    try{
      if(message.world){world=message.world;version=mapVersion;}
      if(!world || version!==mapVersion)throw Error('Planner geometry is out of date');
      return {id,...plan(world,start,target,budget,mapVersion)};
    }catch(error){return {id,error:error.message};}
  };
}
