import {createForagingWeb} from './silk-web.js';
import {connections,createSpiderBrain,standardWeights,readWeights} from './spider-brain.js';
import {createFlyHabitat,flyRows,flyColors} from './fly.js';
import {createMicaAnimator,drawMicaRig} from './mica-rig.js';
import {DESCEND,micaPlacement,micaPose,micaSilk} from './spider.js';
import { CoinTrail, COIN_RADIUS } from './coins.js';
import {creatures,characterId,creatureAnimation} from './creatures.js';
import {planSender} from './plan-channel.js';
import { catBehavior, catFrame } from './cat.js';
import { animator } from './pip-pose.js';
import { DT, LEFT, RIGHT, JUMP, CLIMB, CUT_JUMP, SPRINT, adoptCoinRoute, coinLaunch, buildWorld, fitBody, place, step, supportPoints } from './runner.js';
import { clamp, edges, outlinePoints } from './geometry.js';
import { playground } from './playground.js';

const $ = selector => document.querySelector(selector);
const canvas = $('#game');
const context = canvas.getContext('2d');
const viewport = $('#viewport');
const sceneMenu = $('#scene');
const sourceMenu = $('#geometry');
const catalog = new Map();
const keys = new Set();
const view = { x:0,y:0,w:0,h:0,scale:1 };
const routeWorker = new Worker('/route-worker.js',{type:'module'});
const sendPlan=planSender(routeWorker);
const params=new URLSearchParams(location.search);
const selfRunning=params.get('desktop')!=='0';
if(params.get('colliders')==='1')$('#show-geometry').checked=true;
let plannerRevision=0;
let revision = 0, planToken = 0, ordering = 0;
let display, world, body, positions, mode='roam', planned, target, aim, cursor, pending=false;
let remainingLead=0;
let commands=[], stepIndex=0, nextRoam=0, jump=false, frameTime=performance.now(), accumulated=0;
let sparks=[], messageTimer, previousGround=false, busy=false, loadingScene=false, hasScreenshot=false;

const characterMenu=$('#character');
for(const spec of Object.values(creatures))characterMenu.add(new Option(spec.label,spec.id));
let character=characterId(params.get('character')??localStorage.getItem('desk-hopper-character')??'spider');
characterMenu.value=character;
const cat=catBehavior();
const spiderBrain=createSpiderBrain(),flies=createFlyHabitat(),web=createForagingWeb();
const learnedForaging=$('#learned-foraging');
learnedForaging.checked=localStorage.getItem('desk-hopper-learned-foraging')==='1';
web.useLearnedForaging(learnedForaging.checked);
learnedForaging.onchange=()=>{
  web.useLearnedForaging(learnedForaging.checked);
  localStorage.setItem('desk-hopper-learned-foraging',learnedForaging.checked?'1':'0');
};
$('#clear-web').onclick=()=>web.removeSilk();
$('#spin-web').onclick=()=>{
  if(!world || loadingScene)return;
  if(mode!=='roam')changeControl('roam');
  clearRoute();web.request();
};
$('#release-fly').onclick=()=>{
  if(!world || loadingScene)return;
  if(mode!=='roam')changeControl('roam');
  if(aim)clearRoute();
  if(!flies.release(world,body))notice('No open space for a fly on this map.','info');
};
let spiderWeights={...standardWeights},editVersion=0,nextReadout=0;
const sliders=new Map();
function showWeights(values){
  spiderBrain.program(values);spiderWeights={...values};
  if(character==='spider' && target?.coinId)clearRoute();
  for(const [id,{input,value}] of sliders){
    input.value=values[id];value.textContent=Number(values[id].toFixed(5)).toString();
  }
}
for(const w of connections){
  const label=document.createElement('label'),input=document.createElement('input'),value=document.createElement('output');
  input.type='range';input.min=w.min;input.max=w.max;input.step=w.step;
  input.setAttribute('aria-label',w.label);input.title=w.col+' → '+w.row;
  label.append(w.label,value,input);$('#spider-sliders').append(label);
  sliders.set(w.id,{input,value});
  input.oninput=()=>{editVersion++;showWeights({...spiderWeights,[w.id]:Number(input.value)});};
}
showWeights(standardWeights);
$('#spider-reset').onclick=()=>{editVersion++;showWeights(standardWeights);};
$('#spider-save').onclick=async event=>{
  const button=event.currentTarget;button.disabled=true;
  try{
    await api('/api/spider-weights',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(spiderWeights)});
    notice('Desktop weights saved.','info');
  } catch(error){notice(error.message);} finally{button.disabled=false;}
};
api('/api/spider-weights').then(saved=>{const weights=readWeights(saved);if(!editVersion&&weights)showWeights(weights);}).catch(error=>notice(error.message));
const name=()=>creatures[character]?.name??(character==='cat'?'Clover':'Pip');
const coins=new CoinTrail();
let placingCoins=params.has('coins');
let coinScene;

function coinUI() {
  $('#coin-tool').setAttribute('aria-pressed',String(placingCoins));
  $('#coin-tray').hidden=!(placingCoins||coins.items.length||coins.collected);
  $('#coin-count').textContent=coins.collected+' collected · '+coins.items.length+' placed';
  $('#clear-coins').disabled=!coins.items.length;
  if(placingCoins) $('#help').textContent='Click anywhere in the scene to place coins.';
}

function pickupCoins(now) {
  const picked=coins.collect(world,body);
  if(!picked.length)return;
  for(const coin of picked) {
    for(let i=0;i<8;i++){
      const angle=i*Math.PI/4;
      sparks.push({x:coin.x,y:coin.y,vx:Math.cos(angle)*54,vy:Math.sin(angle)*54-18,life:.34,color:'#ffd66d'});
    }
  }
  if(picked.some(coin=>coin.coinId===target?.coinId)) {clearRoute();nextRoam=now+160;}
  status('Coin collected');
  coinUI();
}

function drawCoins(now) {
  for(const coin of coins.items) {
    const rx=COIN_RADIUS*(.66+.34*Math.cos(now*.005+coin.coinId)**2);
    context.save();
    context.translate(coin.x,coin.y);
    context.beginPath();context.ellipse(0,0,rx,COIN_RADIUS,0,0,Math.PI*2);
    context.fillStyle='#ffc650';context.fill();
    context.strokeStyle='#653c17';context.lineWidth=1.5;context.stroke();
    context.fillStyle='#fff3ad';context.fillRect(-rx*.53,-3,Math.max(1,rx*.28),4);
    context.fillStyle='#b87320';context.fillRect(rx*.12,-2,1.4,5);
    context.restore();
  }
}

function status(text,kind='ready') {
  const badge=$('#run-status');
  badge.textContent=text;
  badge.dataset.kind=kind;
}

function notice(text,tone='error') {
  const message=$('#message');
  message.textContent=text;
  message.dataset.tone=tone;
  message.hidden=false;
  clearTimeout(messageTimer);
  messageTimer=setTimeout(()=>{message.hidden=true;},6500);
}

async function api(path,options) {
  const response=await fetch(path,options);
  const result=await response.json();
  if (!response.ok) throw new Error(result.error ?? 'The local request failed.');
  return result;
}

function addSample(item) {
  catalog.set(item.id,item);
  const option=document.createElement('option');
  option.value=item.id;
  option.textContent=item.filename;
  $(item.example?'#examples':'#screenshots').append(option);
}

function clearRoute() {
  planToken++;
  pending=false;
  commands=[];
  stepIndex=0;
  target=null;
  aim=null;
  planned=null;
}

function reset() {
  if (!world) return;
  clearRoute();
  cat.reset();spiderBrain.reset();flies.clear();web.dragPointer(world,null,false);
  body=place(world,display.start??{x:world.width*.13,y:world.height-1},true);
  if(character==='spider' && display.underside){
    body=place(world,{x:display.underside.x,y:display.underside.y+world.bodyHeight});
    body.spiderFace=2;
  }
  if(display.challengeCoin){
    const {x,y}=display.challengeCoin;
    if(!coins.items.some(c=>c.x===x && c.y===y))coins.add(x,y);
    coinUI();
  }
  ordering=0;
  nextRoam=performance.now()+300;
  if(mode==='manual')status('Manual control');
}

function installScene(scene) {
  loadingScene=false;
  display=scene;
  world=buildWorld(scene.labels,scene.width,scene.height,character);
  positions=supportPoints(world,62);
  $('#scene-name').textContent=scene.name;
  $('#scene-info').textContent=scene.tip;
  $('#scene-source').textContent=scene.badge;
  const counts=new Map();
  for(const label of scene.labels){
    const kind=label.type==='floor'?'ledge':label.type==='wall'?'wall':
      label.outline?'stepped panel':label.mode==='solid'?'solid box':'enterable box';
    counts.set(kind,(counts.get(kind)??0)+1);
  }
  const details=Array.from(counts,([kind,n])=>n+' '+kind+(n===1?'':kind.endsWith('box')?'es':'s'));
  if(!details.length)details.push('No surfaces');
  if(scene.ms)details.push(Math.round(scene.ms)+' ms detection');
  $('#geometry-info').textContent=details.join(' · ');
  status('Scene ready');
  refreshViewport();
  reset();
}

async function selectScene(id,source='model') {
  const request=++revision;
  if(coinScene!==id) {
    coins.items=[];coins.collected=0;coinScene=id;coinUI();
  }
  coins.mapChanged();
  const profile=$('#model-profile');
  if (profile.dataset.scene !== id) {
    const selected=params.get('scene')===id?params.get('profile'):null;
    profile.value=Array.from(profile.options).some(o=>o.value===selected)?selected:catalog.get(id)?.example?'context':'desktop';
    profile.dataset.scene=id;
  }
  hasScreenshot=catalog.has(id);
  sourceMenu.disabled=!hasScreenshot;
  sourceMenu.querySelector('[value="scene"]').hidden=hasScreenshot;
  sourceMenu.querySelector('[value="labels"]').disabled=!catalog.get(id)?.labels.length;
  sourceMenu.value=hasScreenshot?source:'scene';
  $('#model-row').hidden=$('#sensitivity-row').hidden=!hasScreenshot||source!=='model';
  clearRoute();
  if(!hasScreenshot) {
    installScene({...playground(id),badge:'Designed playground'});
    return;
  }

  const item=catalog.get(id);
  loadingScene=true;
  status(source==='model'?'Reading the screenshot':'Opening your screenshot','busy');
  $('#geometry-info').textContent='';
  try {
    const picture=new Image();
    const endpoint='/api/'+(item.example?'examples':'screenshots')+'/'+id;
    picture.src=endpoint+'/image';
    const geometry=source==='labels'
      ? Promise.resolve({labels:item.labels})
      : api(endpoint+'/predict?sensitivity='+$('#sensitivity').value+'&profile='+profile.value,{method:'POST'});
    const [,result]=await Promise.all([picture.decode(),geometry]);
    if(request!==revision)return;
    installScene({
      image:picture,width:item.width,height:item.height,name:item.filename,labels:result.labels,ms:result.ms,
      badge:source==='labels'?'Saved annotations':'Model-generated level',
      tip:source==='labels'?(item.example?'The level uses the saved visual annotations.':'The character uses your saved collision boxes.'):'The local model interprets this image as collision geometry.',
    });
  } catch(error) {
    if(request!==revision)return;
    notice(error.message);
    if(source==='model' && item.labels.length){
      await selectScene(id,'labels');
    } else {
      loadingScene=false;
      status('Could not open scene','error');
    }
  }
}

function changeControl(value) {
  mode=value;spiderBrain.reset();
  clearRoute();
  cursor=null;
  keys.clear();
  document.querySelectorAll('[data-control]').forEach(button=>{
    button.setAttribute('aria-pressed',String(button.dataset.control===value));
  });
  const copy={
    roam:[character==='cat'?'Clover pounces between perches and naps on broad ledges. Move the pointer near her paws for a swat.':(creatures[character]?.tip??'Pip chooses reachable stops. Click to set a goal.'),`Click a ledge to send ${name()} there.`],
    cursor:[`Move the pointer over the scene. ${name()} heads for nearby reachable ledges.`,'Move the pointer to choose a direction.'],
    manual:['A / D moves. Hold Shift for a running start. Tap Space for a short hop or hold it for a high jump. Press Space at a wall to kick away. Hold W while pressing toward a wall to climb.','A / D move · Shift sprints · Space jumps · W climbs'],
  };
  $('#control-info').textContent=character==='spider' && value==='manual'?'A / D crawl along a ledge. W / S crawl up or down a wall. Space springs away from the surface.':copy[value][0];
  $('#help').textContent=copy[value][1];
  coinUI();
  status(value==='manual'?'Manual control':value==='cursor'?'Waiting for the pointer':'Ready to roam');
  nextRoam=performance.now()+220;
}

function requestRoute(point){
  if(!world||!body||loadingScene)return;
  if(pending)return;
  target=point;
  aim=null;
  planned=null;
  commands=[];
  stepIndex=0;
  pending=true;
  status('Planning a route','busy');
  const launch=point.coinId ? coinLaunch(world,body) : {start:body,lead:0};
  remainingLead=launch.lead;
  const query=character==='spider'&&point.coinId?spiderBrain.recoveryTarget(point,performance.now()):point;
  sendPlan(world,{id:++planToken,start:launch.start,target:query,mapVersion:revision+'/'+plannerRevision});
}

routeWorker.onmessage=event=>{
  const answer=event.data;
  if(answer.id!==planToken)return;
  pending=false;
  if(answer.error){
    if(target?.coinId)coins.defer(target.coinId,performance.now());
    status('Route planning failed','error');
    notice(answer.error);
    nextRoam=performance.now()+1600;
    return;
  }
  const inputs=target?.coinId ? adoptCoinRoute(world,body,target,answer,remainingLead) : answer.commands;
  if(inputs===null)return;
  if(target?.coinId && !answer.reached)coins.afterMiss(target,answer,performance.now());
  if(target?.explore)target=answer.destination;
  planned=answer;
  const nextCoin=target?.coinId && !answer.reached && coins.next(performance.now());
  const preferNext=nextCoin && (!nextCoin.misses || !inputs.length);
  commands=preferNext ? [] : inputs;
  stepIndex=0;
  if(!commands.length){
    status(answer.reached?'Already at destination':'No route from here');
    nextRoam=target?.coinId && !answer.reached ? 0 : performance.now()+700;
  } else {
    status(target?.coinId ? (answer.reached?'Chasing coin':'Trying another takeoff point') : answer.reached?'Following route':'Heading to the closest reachable ledge');
  }
};

function refreshViewport() {
  const rect=viewport.getBoundingClientRect(),ratio=window.devicePixelRatio||1;
  view.w=rect.width;view.h=rect.height;
  canvas.width=Math.round(view.w*ratio);
  canvas.height=Math.round(view.h*ratio);
  if(!world)return;
  view.scale=Math.max(.01,Math.min((view.w-20)/world.width,(view.h-20)/world.height));
  view.x=(view.w-world.width*view.scale)/2;
  view.y=(view.h-world.height*view.scale)/2;
}

function canvasPoint(event,clip=true) {
  if(!world)return null;
  const rect=canvas.getBoundingClientRect();
  const x=((event.clientX-rect.left)*view.w/rect.width-view.x)/view.scale;
  const y=((event.clientY-rect.top)*view.h/rect.height-view.y)/view.scale;
  return clip && (x<0||x>world.width||y<0||y>world.height)?null:{x,y};
}

function queuePoint(point) {
  if(!point||!world)return;
  clearRoute();
  aim=point;
  target=point;
  status('Setting destination');
}

function chooseRoam() {
  if(character!=='pip')return {x:body.x,y:body.y,explore:true,scene:character+'/'+sceneMenu.value};
  if(display.target&&ordering++===0)return display.target;
  if(!positions.length)return {x:world.width*.8,y:world.height};
  const from={x:body.x+world.bodyWidth/2,y:body.y+world.bodyHeight};
  const candidates=positions.filter(point=>Math.hypot(point.x-from.x,point.y-from.y)>127);
  const choices=candidates.length?candidates:positions;
  const location=choices[Math.floor(Math.random()*choices.length)];
  return {x:location.x+world.bodyWidth/2,y:location.y+world.bodyHeight};
}

function movement(now) {
  if(!world||!body||loadingScene)return;
  if(character==='cat')cat.update(world,body,now,cursor,pending||stepIndex<commands.length||Boolean(aim)||mode==='manual'&&keys.size>0);
  if(pending && character!=='spider'){if(target?.coinId){step(world,body,0);remainingLead--;}return;}
  const wasGrounded=body.grounded;
  if(character==='spider' && !web.carrying)flies.advance(world,body,mode==='roam' && selfRunning && $('#wild-flies').checked && spiderWeights.curiosity>0 && !coins.items.length,web);
  if(mode==='manual'){
    if(character==='spider'){web.goal(world,body,false);body.spiderLook=0;body.spiderSight=0;body.spiderWatching=false;}
    const left=keys.has('KeyA')||keys.has('ArrowLeft');
    const right=keys.has('KeyD')||keys.has('ArrowRight');
    const manualStep=character==='spider'?web.move:step;
    manualStep(world,body,(left?LEFT:0)|(right?RIGHT:0)|((keys.has('ShiftLeft')||keys.has('ShiftRight'))?SPRINT:0)|(jump?JUMP:0)|(!keys.has('Space')?CUT_JUMP:0)|((keys.has('KeyW')||keys.has('ArrowUp'))?CLIMB:0)|(character==='spider'&&(keys.has('KeyS')||keys.has('ArrowDown'))?DESCEND:0));
    jump=false;
  } else if(character==='spider'){
    if(target?.home && (!web.returning || coins.next(now)))clearRoute();
    const replay=stepIndex<commands.length;
    const coin=pending || replay?target:spiderBrain.nextCoin(world,body,coins,now);
    const explicit=(coin?.home?null:coin) ?? aim ?? (mode==='cursor'?cursor:null);
    const weave=web.goal(world,body,!pending && !replay && !explicit && mode==='roam',flies.fly,selfRunning && spiderWeights.curiosity>0,
      !pending && !replay?explicit:null);
    const goal=explicit ?? weave;
    if(!pending && !replay){
      if(!web.riding && spiderBrain.needsRoute(coin,now))requestRoute(coin);
      else if(!explicit && weave && web.returning){
        const detour=web.detour();if(detour)requestRoute(detour);
      }
    }
    if(pending){step(world,body,0);remainingLead--;}
    else{
      const input=spiderBrain.act(world,body,goal,positions,mode==='roam' && selfRunning,cursor,mode==='roam'?flies.fly:null);
      if(!web.riding)web.move(world,body,replay?commands[stepIndex++]:input);
      if(!replay && !pending)target=spiderBrain.focus;
    }
    if(aim && (body.grounded || body.spiderFace) && Math.hypot(aim.x-body.x-world.bodyWidth/2,aim.y-body.y-world.bodyHeight)<12)aim=null;
    if(now>=nextReadout){
      nextReadout=now+100;
      $('#spider-sight').value=body.spiderSight||0;
      status(pending?'Checking a detour':replay?'Taking a detour':web.state ?? (web.tying?'Fastening silk':web.building?'Spinning a web':spiderBrain.hunt || (body.spiderFace===2?'Under the ledge':Math.abs(body.spiderFace)===1?'On the wall':!body.grounded?'Airborne':spiderBrain.sight>.05?'Sighting':Math.abs(body.vx)>6?'Stalking':body.spiderWatching?'Watching the pointer':'Perched')));
    }
  } else if(stepIndex<commands.length) {
    step(world,body,commands[stepIndex++]);
    if(stepIndex===commands.length){
      status(planned.navigation==='approach'?'Checking the coin from here':planned.reached?'Arrived':'Closest reachable ledge');
      nextRoam=now+850;
    }
  } else {
    step(world,body,0);
    const coin=coins.next(now);
    if(coin)requestRoute(coin);
    else if(!body.grounded)return;
    else if(aim) requestRoute(aim);
    else if(mode==='cursor'&&cursor&&!(character==='cat'&&['watch','reach','swat'].includes(cat.state))&&(!target||Math.hypot(cursor.x-target.x,cursor.y-target.y)>23)){
      requestRoute(cursor);
    } else if(mode==='roam'&&selfRunning&&now>=nextRoam&&(character!=='cat'||cat.ready)) {
      requestRoute(chooseRoam());
    }
  }
  if(character==='spider'){
    body.spiderTying=web.tying;web.advance(world,body,flies.fly,cursor);
    const caughtFly=flies.fly;
    if(!web.carrying && flies.collect(world,body))web.catchFly(caughtFly);
    const release=$('#release-fly'),count=$('#hunt-count'),label=flies.caught+' caught'+(web.stored?' · '+web.stored+' in web':'');
    release.disabled=!!flies.fly || web.carrying;
    const spin=$('#spin-web');
    const webName=web.hasHome?(web.growth?'Home web ('+web.homeStrands+' strands)':'Starter web'):'Build a prey-storage home';
    if(spin.textContent!==webName)spin.textContent=webName;
    spin.disabled=web.hasHome;
    if(count.textContent!==label)count.textContent=label;
  }
  if(body.grounded && !wasGrounded && !previousGround) {
    for(let i=0;i<6;i++) sparks.push({
      x:body.x+world.bodyWidth*.5+Math.random()*6-3,y:body.y+world.bodyHeight-1,
      vx:(i-2.5)*28,vy:-30-Math.random()*55,life:.23+Math.random()*.13,
    });
  }
  previousGround=wasGrounded;
}

function drawGeometry() {
  context.lineWidth=1.4/view.scale;
  for(const label of display.labels){
    const left=label.x1*world.scale,top=label.y1*world.scale;
    const w=(label.x2-label.x1)*world.scale,h=(label.y2-label.y1)*world.scale;
    if(label.outline){
      context.strokeStyle='#ffbe82';context.beginPath();
      outlinePoints(label).forEach(([x,y],i)=>i?context.lineTo(x*world.scale,y*world.scale):context.moveTo(x*world.scale,y*world.scale));
      context.closePath();context.stroke();
    }else if(label.type==='box'){
      context.strokeStyle=label.mode==='solid'?'#ffbe82':'#6addda';
      context.setLineDash(label.mode==='solid'?[]:[4/view.scale,4/view.scale]);
      context.strokeRect(left,top,w,h);
      context.setLineDash([]);
    } else {
      context.strokeStyle=label.type==='floor'?'#c3fa91':'#ffab99';
      context.beginPath();
      context.moveTo(left,top);context.lineTo(left+w,top+h);context.stroke();
    }
    if(label.type==='box'&&label.mode==='enterable'&&label.sides.length){
      context.strokeStyle='#ffbe82';
      for(const edge of edges(label)){
        const a=edge.at*world.scale,l=edge.min*world.scale,r=edge.max*world.scale;
        context.beginPath();
        if(edge.axis==='y'){context.moveTo(l,a);context.lineTo(r,a);}
        else{context.moveTo(a,l);context.lineTo(a,r);}
        context.stroke();
      }
    }
  }
}

function drawRoute(now) {
  if(!$('#show-route').checked||!target)return;
  if(planned?.trace.length){
    context.strokeStyle=planned.reached?'#a2fbd1bc':'#f8c589c4';
    context.lineWidth=1.5/view.scale;
    context.setLineDash([3/view.scale,4/view.scale]);
    context.beginPath();
    for(const [i,[x,y]] of planned.trace.entries()){
      if(i===0)context.moveTo(x,y);else context.lineTo(x,y);
    }
    context.stroke();
    context.setLineDash([]);
  }
  const point=planned?.landing??target;
  const pulse=(Math.sin(now*.007)+1)*1.6;
  context.strokeStyle=planned?.reached===false?'#ffd38e':'#baff9b';
  context.lineWidth=1.5/view.scale;
  context.beginPath();
  context.arc(point.x,point.y-4,7+pulse,0,Math.PI*2);context.stroke();
  context.fillStyle=context.strokeStyle;
  context.fillRect(point.x-1,point.y-5,2,2);
}

const pipArt = new Image();
pipArt.src = '/pip.png';
const pipPose = animator();
const catArt=new Image();catArt.src='/cat.png';

// Rasterize new procedural poses at 30 Hz while translating the sprite at display rate.
let artistId, sampleArt, swatch, imageData, packedImage;
const artCanvas=document.createElement('canvas');
artCanvas.width=artCanvas.height=48;
const artContext=artCanvas.getContext('2d');
function drawCreature(spec,now){
  if(artistId!==character){
    artistId=character;sampleArt=creatureAnimation(spec);
    imageData=artContext.createImageData(48,48);
    packedImage=new Uint32Array(imageData.data.buffer);
    const rgba=new Uint8Array(spec.palette.length*4);
    spec.palette.forEach((rgb,i)=>{if(i)rgba.set([rgb>>16,(rgb>>8)&255,rgb&255,255],4*i);});
    swatch=new Uint32Array(rgba.buffer);
  }
  const pixels=sampleArt(world,body,now,cursor);
  if(pixels){
    for(let i=0;i<pixels.length;i++)packedImage[i]=swatch[pixels[i]];
    artContext.putImageData(imageData,0,0);
  }
  const unit=world.bodyHeight/spec.bodyHeight;
  context.imageSmoothingEnabled=false;
  context.drawImage(artCanvas,body.x+world.bodyWidth/2-24*unit,body.y+world.bodyHeight-36*unit,48*unit,48*unit);
}
const sampleMica=createMicaAnimator(),micaRigImage=new Image();
micaRigImage.src='/mica-rig.png';
const micaSheets=[32,64,128].map(size=>{
  const image=new Image();image.src=size===128?'/mica.png':'/mica-'+size+'.png';
  return {size,image};
});
function drawMica(now){

  const tile=micaPose(body,now),{x,y,unit}=micaPlacement(world,body,tile);
  context.save();
  context.translate(x,y);
  context.scale(unit,unit);
  const silk=micaSilk(world,body);
  if(silk){
    context.strokeStyle='#97b9b0';context.lineWidth=1.5;context.beginPath();
    context.moveTo(silk[0],silk[1]);context.lineTo(silk[2],silk[3]);context.stroke();
  }
  context.imageSmoothingEnabled=false;
  const pixels=128*Math.abs(context.getTransform().a);
  const sheet=micaSheets.find(s=>s.size>=pixels*.78 && s.image.naturalWidth) ??
    micaSheets.findLast(s=>s.image.naturalWidth);
  const rig=micaRigImage.naturalWidth && sampleMica(world,body,tile,now,web.contactNodes);
  if(rig)drawMicaRig(context,micaRigImage,rig);
  else if(sheet){
    const {image,size}=sheet;
    context.drawImage(image,(tile%8)*size,Math.floor(tile/8)*size,size,size,0,0,128,128);
  }
  context.restore();
}
function drawPip(now) {
  if(character==='spider'){drawMica(now);return;}
  if(creatures[character]){drawCreature(creatures[character],now);return;}
  const feline=character==='cat', art=feline?catArt:pipArt;
  if (!art.naturalWidth) return;
  const size=world.bodyHeight/(feline?16:22);
  context.save();
  context.translate(body.x + world.bodyWidth / 2, body.y + world.bodyHeight);
  context.scale(body.wall && !body.grounded ? body.wall : feline&&cat.state!=='stand'?cat.facing:body.facing, 1);
  context.imageSmoothingEnabled = false;
  context.drawImage(art, (feline?catFrame(body,now,cat):pipPose(body,now))*36, 0, 36, 36, -18 * size, -30 * size, 36 * size, 36 * size);
  context.restore();
}

function render(now) {
  const delta=clamp((now-frameTime)/1000,0,.066);
  frameTime=now;
  accumulated+=delta;
  while(accumulated>=DT){
    movement(now);
    if(world&&body&&!loadingScene)pickupCoins(now);
    accumulated-=DT;
  }
  const ratio=window.devicePixelRatio||1;
  context.setTransform(ratio,0,0,ratio,0,0);
  context.clearRect(0,0,view.w,view.h);
  if(world&&display&&body){
    context.translate(view.x,view.y);
    context.scale(view.scale,view.scale);
    context.save();context.beginPath();context.rect(0,0,world.width,world.height);context.clip();
    context.drawImage(display.image,0,0,world.width,world.height);
    if($('#show-geometry').checked)drawGeometry();
    if(character==='spider'){
      context.lineWidth=Math.max(.65,1/view.scale);context.lineJoin='round';
      for(const {live,nodes,kind,opacity=1} of web.paths()){
        context.globalAlpha=opacity;
        context.strokeStyle=kind===9?'#819699':kind===8?'#c1cfd0':kind===7?'#cfede7':kind===6?'#e38563':kind===5?'#33383a':kind===4||live?'#e1d9bf':'#94a8ac';context.beginPath();
        context.moveTo(nodes[0].x,nodes[0].y);
        for(let i=1;i<nodes.length;i++)context.lineTo(nodes[i].x,nodes[i].y);
        context.stroke();
      }
    }
    context.globalAlpha=1;
    drawRoute(now);
    drawCoins(now);
    if(character==='spider' && flies.fly){
      const f=flies.fly,unit=world.bodyHeight/13;
      context.save();context.translate(f.x,f.y);context.scale((f.vx<0?-1:1)*unit,unit);
      flyRows(f).forEach((row,y)=>{for(let x=0;x<row.length;x++)if(row[x]!=='0'){
        context.fillStyle=flyColors[Number(row[x])];context.fillRect(x-5,y-3,1,1);
      }});
      context.restore();
    }
    sparks=sparks.filter(spark=>spark.life>0);
    for(const spark of sparks){
      spark.life-=delta;spark.x+=spark.vx*delta;spark.y+=spark.vy*delta;spark.vy+=240*delta;
      context.globalAlpha=clamp(spark.life*3,0,.85);context.fillStyle=spark.color??'#e0f7b2';
      context.fillRect(spark.x,spark.y,2,2);
    }
    context.globalAlpha=1;
    drawPip(now);
    context.restore();
  }
  requestAnimationFrame(render);
}

async function importPhoto(photo) {
  const bitmap=await createImageBitmap(photo);
  try {
    const buffer=document.createElement('canvas');
    buffer.width=bitmap.width;buffer.height=bitmap.height;
    buffer.getContext('2d').drawImage(bitmap,0,0);
    const png=await new Promise(resolve=>buffer.toBlob(resolve,'image/png'));
    if(!png)throw new Error('This image could not be read.');
    const name=photo.name==='image.png'?'Clipboard screenshot '+new Date().toLocaleTimeString()+'.png':photo.name;
    return await api('/api/screenshots?name='+encodeURIComponent(name),{
      method:'POST',headers:{'Content-Type':'image/png'},body:png,
    });
  } finally {bitmap.close();}
}

async function addAndOpen(operation) {
  if(busy)return;
  busy=true;
  $('#import').disabled=true;$('#capture').disabled=true;
  try {
    const item=await operation();
    addSample(item);
    sceneMenu.value=item.id;
    await selectScene(item.id);
  } catch(error) {
    notice(error.message);
    status('Image could not be opened','error');
  } finally {
    busy=false;
    $('#import').disabled=false;$('#capture').disabled=false;
    $('#capture').textContent='Capture screen';
  }
}

new ResizeObserver(refreshViewport).observe(viewport);
requestAnimationFrame(render);
function characterUI(){
  $('#spider-panel').hidden=character!=='spider';
  $('#respawn').textContent='Reset '+name();
  canvas.setAttribute('aria-label',name()+' navigating the desktop. Click to set a destination.');
  changeControl(mode);
}
characterMenu.onchange=()=>{
  character=characterMenu.value;
  localStorage.setItem('desk-hopper-character',character);
  const url=new URL(location.href);url.searchParams.set('character',character);history.replaceState(null,'',url);
  cat.reset();flies.clear();web.clear();artistId=null;coins.mapChanged();
  if(world&&display){
    const old=world;
    world=buildWorld(display.labels,display.width,display.height,character);
    body=fitBody(world,{...body,x:body.x+(old.bodyWidth-world.bodyWidth)/2,y:body.y+old.bodyHeight-world.bodyHeight});
    positions=supportPoints(world,62);
  }
  plannerRevision++;
  characterUI();
};
characterUI();
sceneMenu.onchange=()=>selectScene(sceneMenu.value);
sourceMenu.onchange=()=>selectScene(sceneMenu.value,sourceMenu.value);
$('#sensitivity').onchange=$('#model-profile').onchange=()=>selectScene(sceneMenu.value);
$('#coin-tool').onclick=()=>{
  placingCoins=!placingCoins;
  $('#help').textContent=mode==='manual'?'A / D move · Shift sprints · Space jumps · W climbs':mode==='cursor'?'Move the pointer to choose a direction.':`Click a ledge to send ${name()} there.`;
  coinUI();
};
$('#clear-coins').onclick=()=>{
  coins.items=[];
  if(target?.coinId)clearRoute();
  coinUI();
};
$('#respawn').onclick=reset;
$('#expand').onclick=()=>{
  if(document.fullscreenElement)void document.exitFullscreen();
  else void $('.stage').requestFullscreen().catch(()=>notice('Fullscreen is unavailable in this browser.'));
};
document.addEventListener('fullscreenchange',()=>{
  $('#expand').textContent=document.fullscreenElement?'Exit fullscreen':'Expand';
});
for(const button of document.querySelectorAll('[data-control]'))button.onclick=()=>changeControl(button.dataset.control);
let silkPress=null;
function endStroke(){
  silkPress=null;web.dragPointer(world,null,false);
}
canvas.onpointermove=event=>{
  if(!event.isPrimary || !world)return;
  cursor=canvasPoint(event);
  if(character!=='spider')return;
  const samples=event.getCoalescedEvents?.() ?? [];
  for(const sample of [...samples,event]){
    const point=canvasPoint(sample,false);
    const cut=web.dragPointer(world,point,!!(event.buttons&1));
    if(silkPress && (cut || Math.hypot(sample.clientX-silkPress.x,sample.clientY-silkPress.y)>4))silkPress.dragged=true;
    if(cut && target?.home && !web.returning)clearRoute();
  }
};
canvas.onpointerleave=()=>{cursor=null;endStroke();};
canvas.onpointercancel=canvas.onlostpointercapture=endStroke;
canvas.onpointerdown=event=>{
  const point=world && canvasPoint(event);
  if(!point || !event.isPrimary || event.button!==0)return;
  canvas.focus({preventScroll:true});
  if(character==='spider'){
    web.dragPointer(world,null,false);
    web.dragPointer(world,point,true);
    silkPress={point,x:event.clientX,y:event.clientY,dragged:false};
    canvas.setPointerCapture(event.pointerId);
  }else actAt(point);
};
canvas.onpointerup=event=>{
  if(!event.isPrimary || event.button!==0)return;
  const press=silkPress;
  const hit=press && web.dragPointer(world,canvasPoint(event,false),true);
  endStroke();
  if(hit && target?.home && !web.returning)clearRoute();
  if(press && !press.dragged && !hit && Math.hypot(event.clientX-press.x,event.clientY-press.y)<=4)actAt(press.point);
};
function actAt(point){
  if(placingCoins && !loadingScene) {
    if(mode==='manual')changeControl('roam');
    if(!target?.coinId || target.retryAt>0)clearRoute();
    coins.add(point.x,point.y);
    coinUI();
  } else if(mode==='manual')body=place(world,point);
  else queuePoint(point);
};
document.addEventListener('keydown',event=>{
  if(event.target.matches('input, select, textarea'))return;
  const c=event.code;
  if(['ArrowLeft','ArrowRight','KeyA','KeyD','Space','KeyW','ArrowUp',...(character==='spider'?['KeyS','ArrowDown']:[]),'ShiftLeft','ShiftRight'].includes(c) && (mode==='manual'||event.target===canvas)){
    if(c==='Space'&&event.target.closest('button'))return;
    if(mode!=='manual')changeControl('manual');
    event.preventDefault();keys.add(c);
    if(c==='Space'&&!event.repeat)jump=true;
  }
});
document.addEventListener('keyup',event=>keys.delete(event.code));
window.addEventListener('blur',()=>{keys.clear();jump=false;endStroke();});
$('#import').onclick=()=>$('#file').click();
$('#file').onchange=event=>{
  const file=event.target.files[0];
  event.target.value='';
  if(file) void addAndOpen(()=>importPhoto(file));
};
document.addEventListener('paste',event=>{
  const file=[...event.clipboardData.files].find(item=>item.type.startsWith('image/'));
  if(file){event.preventDefault();void addAndOpen(()=>importPhoto(file));}
});
viewport.addEventListener('dragover',event=>{
  if(event.dataTransfer.types.includes('Files'))event.preventDefault();
});
viewport.addEventListener('drop',event=>{
  const file=[...event.dataTransfer.files].find(item=>item.type.startsWith('image/'));
  if(file){event.preventDefault();void addAndOpen(()=>importPhoto(file));}
});
$('#capture').onclick=()=>{
  notice('Switch to the desktop you want to capture. Capture starts in three seconds.','info');
  void addAndOpen(async()=>{
    for(let count=3;count>0;count--){
      $('#capture').textContent='Capturing in '+count;
      await new Promise(resolve=>setTimeout(resolve,1000));
    }
    $('#capture').textContent='Capturing…';
    return api('/api/capture',{method:'POST'});
  });
};

$('#overlay').onclick=async()=>{
  const control=$('#overlay');
  control.disabled=true;
  try {
    await api('/api/overlay?character='+character,{method:'POST'});
    notice(name()+' is on the primary display. Use the tray icon to change characters or controls.','info');
  } catch(error) {
    notice(error.message);
  } finally {
    control.disabled=false;
  }
};

sceneMenu.value=character==='cat'||character==='spider'?'window-seat':'switchyard';
await selectScene(sceneMenu.value);
try {
  const [entries,examples]=await Promise.all([api('/api/screenshots'),api('/api/examples')]);
  for(const item of examples.sort((a,b)=>a.filename.localeCompare(b.filename)))addSample(item);
  for(const item of entries.reverse())addSample(item);
  const chosen=params.get('scene');
  if(chosen && Array.from(sceneMenu.options).some(option=>option.value===chosen)){
    sceneMenu.value=chosen;
    await selectScene(chosen);
  }
} catch(error){ notice(error.message); }
