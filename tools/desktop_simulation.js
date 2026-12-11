import {createForagingWeb} from '../dist/silk-web.js';
import { edges } from '../dist/geometry.js';
import {createMicaAnimator} from '../dist/mica-rig.js';
import {micaPose,micaSilk} from '../dist/spider.js';
import {createFlyHabitat,flyRows} from '../dist/fly.js';
import { CoinTrail } from '../dist/coins.js';
import {createSpiderBrain,standardWeights} from '../dist/spider-brain.js';
import { supportRide } from './support_motion.mjs';
import { changedRegion, stableGeometry, sceneActivity } from './stable_geometry.mjs';
import {creatures,characterId,supportingCast} from '../dist/creatures.js';
import {planSender} from '../dist/plan-channel.js';
import { DT, buildWorld, adoptCoinRoute, coinLaunch, landsAtFoothold, pickupTick, place, step, supportPoints, fitBody } from '../dist/runner.js';

export function startDesktop({planner,emit,infer,weights,onProgram,encode,balanced}){
  const sendPlan=planSender(planner);
  let lastGeometry=[], displaySize, profile='desktop', profileRevision=0;
  let activeLayout=null,lastTiles=[];
  let world, body, points, pointer, target, signature, mapVersion=0, latest=0, control='roam';
  let remainingLead=0, requestVersion=0, stagingLanding=null;
  let workerBusy=false;
  let flight=false, commands=[], commandIndex=0, nextGoalAt=0, elapsed=0, last=performance.now(), lastFrame=0;

  const coins=new CoinTrail();
  function publishCoins(){
    emit({type:'coins',items:coins.items.map(({x,y})=>({x,y})),collected:coins.collected});
  }
  const pose=supportingCast?.animator(), cat=supportingCast?.catBehavior();
  let character=characterId(), mapWidth=0, mapHeight=0;
  const sampleMica=createMicaAnimator();
  let sampleArt=null, lastVisual=null;
  const framePeriod = DT * 1000;
  const changedScene=sceneActivity();

  const brain=createSpiderBrain(),flies=createFlyHabitat(),web=createForagingWeb();
  let requestedFly=false,wildFlies=true,roamDrive=true,flyShown=false,nextFlyPaint=0;
  let nextWebPaint=0,lastWeb='',lastWebStatus='';
  function paintWeb(now){
    if(now<nextWebPaint)return;
    nextWebPaint=now+1000/18;
    const lines=[];
    if(character==='spider' && world)for(const {nodes,live,kind} of web.paths()){
      for(let i=1;i<nodes.length;i++){
        const a=nodes[i-1],b=nodes[i],s=world.scale;
        lines.push([Math.round(a.x/s),Math.round(a.y/s),Math.round(b.x/s),Math.round(b.y/s),kind??(live?4:3)]);
      }
    }
    const signature=JSON.stringify(lines);
    const status=[web.hasHome,web.carrying,web.stored,web.homeStrands].join('/');
    if(lastWeb!==signature || status!==lastWebStatus){
      lastWeb=signature;lastWebStatus=status;
      emit({type:'web',lines,home:web.hasHome,carrying:web.carrying,stored:web.stored,strands:web.homeStrands,travelStrands:web.travelStrands});
    }
  }
  function paintFly(now){
    const f=flies.fly;
    if(!f || control==='pause' || character!=='spider'){
      if(flyShown)emit({type:'fly',visible:false,caught:flies.caught});
      flyShown=false;return;
    }
    if(flyShown && now<nextFlyPaint)return;
    flyShown=true;nextFlyPaint=now+1000/30;
    emit({type:'fly',visible:true,x:f.x,y:f.y,unit:world.bodyHeight/13,face:f.vx<0?-1:1,ink:flyRows(f).join(''),caught:flies.caught});
  }
  function readProgram(values){
    try{brain.program(values??standardWeights);}catch{return;}
    if(target?.coinId)invalidate();
    roamDrive=(values?.curiosity??standardWeights.curiosity)>0;
  }
  if(character==='spider')onProgram(readProgram);
  function invalidate(){
    latest++;
    flight=false;commands=[];commandIndex=0;target=null;stagingLanding=null;
  }

  function request(next){
    if(workerBusy||!body||!next||(!next.coinId&&!body.grounded))return;
    target=next;flight=true;workerBusy=true;requestVersion=mapVersion;stagingLanding=null;
    const launch=next.coinId ? coinLaunch(world,body) : {start:body,lead:0};
    remainingLead=launch.lead;
    const query=character==='spider'&&next.coinId?brain.recoveryTarget(next,performance.now()):next;
    sendPlan(world,{id:++latest,start:launch.start,target:query,mapVersion});
  }

  planner.on('message',answer=>{
    workerBusy=false;
    if(answer.id!==latest)return;
    flight=false;
    if(answer.error){if(target?.coinId)coins.defer(target.coinId,performance.now());emit({ type:'error',message:answer.error });return;}
    if(target?.coinId && requestVersion!==mapVersion && !answer.reached && answer.navigation!=='approach')return;
    if(target?.explore && requestVersion!==mapVersion &&
       !landsAtFoothold(world,body,answer.commands,0,answer.landing))return;
    const inputs=target?.coinId ? adoptCoinRoute(world,body,target,answer,remainingLead) : answer.commands;
    if(inputs===null)return;
    if(target?.coinId && !answer.reached)coins.afterMiss(target,answer,performance.now());
    const nextCoin=target?.coinId && !answer.reached && coins.next(performance.now());
    const preferNext=nextCoin && (!nextCoin.misses || !inputs.length);
    commands=preferNext ? [] : inputs;commandIndex=0;
    stagingLanding=commands.length && (answer.navigation==='approach' || target?.explore) ? answer.landing : null;
    nextGoalAt=target?.coinId && !answer.reached ? 0 : performance.now()+(commands.length?650:1100);
    if(commands.length)emit({ type:'route',steps:commands.length,reached:answer.reached,navigation:answer.navigation });
  });

  planner.on('error',error=>emit({type:'error',message:error.message}));

  async function capture(message){
    const {path,damage,frameKey,changedFraction,layout=null,paths}=message;
    let success=false;
    try {
      const revision=profileRevision;
      const accept=balanced[profile];
      const layoutKey=JSON.stringify(layout);
      const moved=layoutKey!==JSON.stringify(activeLayout);
      let result,tiles=[];
      if(layout){
        const changed=!moved && changedRegion(damage,layout.width,layout.height);
        for(const [i,m] of layout.monitors.entries()){
          const region={x1:m.x,y1:m.y,x2:m.x+m.width,y2:m.y+m.height};
          if(changed && lastTiles[i]?.profile===profile && !changed(region)){
            tiles.push({...lastTiles[i],cached:true});continue;
          }
          const r=await infer(paths[i],accept-.07,profile,true,undefined,!damage);
          if(r.width!==m.width || r.height!==m.height)throw Error('Monitor capture dimensions changed');
          const shift=l=>({...l,x1:l.x1+m.x,x2:l.x2+m.x,y1:l.y1+m.y,y2:l.y2+m.y});
          tiles.push({profile,cached:r.cached,ms:r.ms,labels:r.labels.map(l=>({...shift(l),id:i+'/'+l.id,
            ...(l.sourceBounds?{sourceBounds:shift(l.sourceBounds)}:{})}))});
        }
        result={width:layout.width,height:layout.height,labels:tiles.flatMap(t=>t.labels),
          cached:tiles.every(t=>t.cached),ms:tiles.reduce((n,t)=>n+(t.cached?0:t.ms??0),0)};
      }else result=await infer(path,accept-.07,profile,true,frameKey??null,!damage);
      if(revision!==profileRevision)return;
      const size=result.width+'x'+result.height+layoutKey;
      const sceneReset=changedScene(changedFraction??0,performance.now()) || Boolean(displaySize && displaySize!==size);
      if(sceneReset){
        if(target?.home)invalidate();
        web.sceneChanged();
      }
      const previous=displaySize===size ? lastGeometry : [];
      const changed=displaySize===size?changedRegion(damage,result.width,result.height):null;
      const labels=stableGeometry(previous,result.labels,layout?.referenceWidth??result.width,accept,changed);
      const priorSet=new Set(previous);
      const reused=labels.reduce((n,box)=>n+Number(priorSet.has(box)),0);
      const stable=labels.map(label=>[label.id,label.type,label.mode,(label.sides??[]).join('/'),JSON.stringify(label.outline??[]),label.x1,label.y1,label.x2,label.y2].join(',')).sort().join(';');
      const nextSignature=size+':'+stable;
      if(nextSignature!==signature){
        const old=world;
        mapWidth=result.width;mapHeight=result.height;
        world=buildWorld(labels,mapWidth,mapHeight,character,layout);
        if(moved && old && activeLayout && layout){
          const remap=(v,axis)=>(v/old.scale+activeLayout[axis]-layout[axis])*world.scale;
          const inside=(x,y)=>layout.monitors.some(m=>x>=m.x*world.scale && x<(m.x+m.width)*world.scale &&
            y>=m.y*world.scale && y<(m.y+m.height)*world.scale);
          if(body){
            const x=remap(body.x+old.bodyWidth/2,'originX'),y=remap(body.y+old.bodyHeight/2,'originY');
            body=inside(x,y)?place(world,{x,y:y+world.bodyHeight/2}):null;
          }
          for(const c of coins.items){c.x=remap(c.x,'originX');c.y=remap(c.y,'originY');}
          coins.items=coins.items.filter(c=>inside(c.x,c.y));publishCoins();
          flies.clear();web.clear();brain.reset();invalidate();
        }
        activeLayout=layout;
        points=supportPoints(world,77);
        if(body && (moved || old?.height===world.height)){
          const ride=moved?null:supportRide(body,old,previous,labels,layout?.referenceWidth??result.width,weights);
          body=fitBody(world,body,ride);
        }
        else body=place(world,{x:layout?layout.spawnX*world.scale:world.width*.13,y:layout?layout.spawnY*world.scale:world.height-1},true);
        const keep=(target?.coinId || target?.explore) && old?.height===world.height && (flight ||
          commandIndex<commands.length && (stagingLanding
            ? landsAtFoothold(world,body,commands,commandIndex,stagingLanding)
            : pickupTick(world,body,target,commands,commandIndex)>=0));
        if(!keep)invalidate();
        coins.mapChanged();
        nextGoalAt=performance.now()+100;
        signature=nextSignature;
        mapVersion++;
        const lines=[];
        for(const label of labels){
          if(label.mode==='enterable'){
            const {x1,y1,x2,y2}=label;
            lines.push([x1,y1,x2,y1,1],[x2,y1,x2,y2,1],[x1,y2,x2,y2,1],[x1,y1,x1,y2,1]);
          }
        }
        for(const label of labels)for(const {axis,at,min,max} of edges(label))
          lines.push(axis==='x'?[at,min,at,max,0]:[min,at,max,at,0]);
        for(const edge of world.desktopEdges)lines.push([edge.at/world.scale,edge.min/world.scale,edge.at/world.scale,edge.max/world.scale,1]);
        for(const floor of world.supports.filter(e=>!e.owner))lines.push([floor.min/world.scale,floor.at/world.scale-1,floor.max/world.scale,floor.at/world.scale-1,2]);
        emit({type:'geometry',width:result.width,height:result.height,lines});
      }
      const activity=changed ?? changedRegion(message.activityDamage,result.width,result.height);
      if(world && (activity || moved || sceneReset))web.observeChange(world,moved?null:activity);
      lastTiles=tiles;lastGeometry=labels;
      displaySize=size;
      success=true;
      emit({type:'map',profile,sceneReset,quiet:web.quietStats,boxes:labels.length,reused,cached:!!result.cached,ms:result.ms});
    } catch(error) {
      emit({type:'error',message:error.message});
    } finally {
      emit({type:'captureDone',success});
    }
  }

  function receive(message){
    if(message.type==='coin' && Number.isFinite(message.x) && Number.isFinite(message.y) &&
        message.x>=0 && message.y>=0){
      coins.add(message.x,message.y);
      if(!target?.coinId || target.retryAt>0)invalidate();
      nextGoalAt=0;
      publishCoins();
    }
    if(message.type==='pulse'){
      clearTimeout(clock);
      tick(message.index);
      return;
    }
    if(message.type==='clearWeb'){web.removeSilk();nextWebPaint=0;paintWeb(performance.now());}
    if(message.type==='silkDrag' && world && character==='spider'){
      const point=Number.isFinite(message.x) && Number.isFinite(message.y)
        ? {x:message.x*world.scale,y:message.y*world.scale}:null;
      if(web.dragPointer(world,point,!!point)){
        if(target?.home && !web.returning)invalidate();
        nextWebPaint=0;paintWeb(performance.now());
      }
    }
    if(message.type==='spinWeb' && character==='spider')web.request();
    if(message.type==='releaseFly' && character==='spider')requestedFly=true;
    if(message.type==='learnedForaging')web.useLearnedForaging(message.enabled);
    if(message.type==='wildFlies')wildFlies=!!message.enabled;
    if(message.type==='clearCoins'){
      coins.items=[];
      if(target?.coinId)invalidate();
      publishCoins();
    }
    if(message.type==='capture')void capture(message);
    if(message.type==='profile' && message.profile!==profile){
      profile=['web','detail','context','dense'].includes(message.profile)?message.profile:'desktop';
      profileRevision++;lastGeometry=[];displaySize=undefined;
    }
    if(message.type==='cursor')pointer=Number.isFinite(message.x) && Number.isFinite(message.y)?{x:message.x,y:message.y}:null;
    if(message.type==='character' && character!==characterId(message.value)){
      character=characterId(message.value);
      requestedFly=false;flies.clear();web.clear();paintFly(0);
      onProgram(null);
      brain.reset();
      if(character==='spider'){
        onProgram(readProgram);
      }
      const spec=creatures[character];
      sampleArt=spec?.create?supportingCast.creatureAnimation(spec):null;lastVisual=null;
      if(sampleArt)emit({type:'palette',character,colors:spec.palette,baseHeight:spec.bodyHeight});
      invalidate();cat.reset();coins.mapChanged();
      if(world){
        const old=world;
        world=buildWorld(lastGeometry,mapWidth,mapHeight,character,activeLayout);
        body=fitBody(world,{...body,x:body.x+(old.bodyWidth-world.bodyWidth)/2,y:body.y+old.bodyHeight-world.bodyHeight});
        points=supportPoints(world,77);mapVersion++;
      }
      nextGoalAt=0;
    }
    if(message.type==='control'){
      control=message.mode;lastVisual=null;brain.reset();paintFly(performance.now());
      invalidate();
      nextGoalAt=performance.now()+200;
    }
  }

  function roamTarget(){
    if(!points.length)return null;
    const x=body.x+world.bodyWidth/2, y=body.y+world.bodyHeight;
    if(character!=='pip')return {x,y,explore:true,scene:character+'/'+displaySize};
    const available=points.filter(point=>Math.hypot(point.x-x,point.y-y)>145);
    const choices=available.length?available:points;
    const point=choices[Math.floor(Math.random()*choices.length)];
    return {x:point.x+world.bodyWidth/2,y:point.y+world.bodyHeight};
  }

  let clock, lastPulse;
  function tick(pulse){
    const now=performance.now();
    if(pulse!==undefined && lastPulse!==undefined){
      elapsed=Math.min(12,Math.max(0,pulse-lastPulse))*DT+1e-9;
    } else {
      elapsed+=Math.min(.08,(now-last)/1000);
    }
    lastPulse=pulse;last=now;
    if(!world||!body||control==='pause'){
      elapsed=0;lastFrame=now;clock=setTimeout(tick,40);return;
    }
    while(elapsed>=DT){
      elapsed-=DT;
      if(character==='cat'){
        const mouse=pointer?{x:pointer.x*world.scale,y:pointer.y*world.scale}:null;
        cat.update(world,body,now,mouse,flight||commandIndex<commands.length);
      }
      if(character==='spider'){
        const mouse=pointer?{x:pointer.x*world.scale,y:pointer.y*world.scale}:null;
        if(target?.home && (!web.returning || coins.next(now)))invalidate();
        const replay=commandIndex<commands.length;
        const coin=flight || replay?target:brain.nextCoin(world,body,coins,now);
        const explicit=(coin?.home?null:coin) ?? (control==='cursor'?mouse:null);
        const weave=web.goal(world,body,!flight && !replay && !explicit && control==='roam',flies.fly,roamDrive,
          !flight && !replay?explicit:null);
        const goal=explicit ?? weave;
        if(requestedFly){
          requestedFly=false;
          if(!web.carrying && !flies.release(world,body))emit({type:'flyUnavailable'});
        }
        if(!web.carrying)flies.advance(world,body,wildFlies && roamDrive && control==='roam' && !flight && !replay && !explicit,web);
        if(!flight && !replay){
          if(!web.riding && brain.needsRoute(coin,now))request(coin);
          else if(!explicit && weave && web.returning){
            const detour=web.detour();if(detour)request(detour);
          }
        }
        if(flight){step(world,body,0);remainingLead--;}
        else{
          const input=brain.act(world,body,goal,points,control==='roam',mouse,control==='roam'?flies.fly:null);
          if(!web.riding)web.move(world,body,replay?commands[commandIndex++]:input);
        }
        body.spiderTying=web.tying;web.advance(world,body,flies.fly,mouse);
        const caughtFly=flies.fly;
    if(!web.carrying && flies.collect(world,body))web.catchFly(caughtFly);
      } else if(flight){
        if(!target?.coinId)continue;
        step(world,body,0);remainingLead--;
      } else if(commandIndex<commands.length){
        step(world,body,commands[commandIndex++]);
        if(commandIndex===commands.length)nextGoalAt=now+700;
      } else {
        step(world,body,0);
        const coin=coins.next(now);
        if(coin)request(coin);
        else if(body.grounded && now>=nextGoalAt) {
          if(control==='roam'){if(character!=='cat'||cat.ready)request(roamTarget());}
          else if(pointer && !(character==='cat' && ['watch','reach','swat'].includes(cat.state))){
            const goal={x:pointer.x*world.scale,y:pointer.y*world.scale};
            if(!target||Math.hypot(goal.x-target.x,goal.y-target.y)>38)request(goal);
          }
        }
      }
      if(coins.items.length) {
        const picked=coins.collect(world,body);
        if(picked.length){
          if(picked.some(coin=>coin.coinId===target?.coinId)) {invalidate();nextGoalAt=now+150;}
          publishCoins();
        }
      }
    }
    paintWeb(now);paintFly(now);
    if(pulse!==undefined || now-lastFrame>=framePeriod-.5){
      lastFrame+=framePeriod;
      if(now-lastFrame>=framePeriod)lastFrame=now;
      const silk=character==='spider'?micaSilk(world,body):null;
      const poseId=character==='spider'?micaPose(body,now):character==='cat'?supportingCast.catFrame(body,now,cat):sampleArt?0:pose(body,now);
      const rigPoints=character==='spider'?sampleMica(world,body,poseId,now,web.contactNodes):null;
      const rig=rigPoints?encode(rigPoints.buffer):undefined;
      const rigX=rigPoints?.offsetX??0,rigY=rigPoints?.offsetY??0;
      const face=body.wall&&!body.grounded?body.wall:character==='cat'&&cat.state!=='stand'?cat.facing:body.facing;
      const pixels=sampleArt?.(world,body,now,pointer?{x:pointer.x*world.scale,y:pointer.y*world.scale}:null);
      const resting=Boolean(body.grounded || body.spiderFace) && Math.abs(body.vx)<.01 && Math.abs(body.vy)<.01;
      if(pixels || !lastVisual || lastVisual.rig!==rig || lastVisual.rigX!==rigX || lastVisual.rigY!==rigY || body.x!==lastVisual.x || body.y!==lastVisual.y || face!==lastVisual.face ||
          poseId!==lastVisual.pose || resting!==lastVisual.resting || body.grounded!==lastVisual.ground || world!==lastVisual.world){
        lastVisual={rig,rigX,rigY,x:body.x,y:body.y,ground:body.grounded,face,pose:poseId,world,resting};
        let skin;
        if(pixels){
          const runs=[];
          for(let i=0;i<pixels.length;){
            const value=pixels[i];let end=i+1;
            while(end<pixels.length&&end-i<255&&pixels[end]===value)end++;
            runs.push(end-i,value);i=end;
          }
          skin=encode(runs);
        }
        emit({type:'frame',x:body.x/world.scale,y:body.y/world.scale,w:world.bodyWidth/world.scale,
          h:world.bodyHeight/world.scale,character,pose:poseId,face,skin,rig,rigX:rigX||undefined,rigY:rigY||undefined,silk:silk??undefined,ground:body.grounded,resting,vx:body.vx,vy:body.vy});
      }
    }
    clock=setTimeout(tick,pulse===undefined ? Math.max(1,lastFrame+framePeriod-performance.now()) : 100);
  }
  tick();
  return {receive,stop(){clearTimeout(clock);onProgram(null);planner.terminate();}};
}
