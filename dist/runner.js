import {desktopTerrain} from './desktop-layout.js';
import { creatures } from './creatures.js';
import { touchesCoin } from './coins.js';
import { clamp, edges, solidRects } from './geometry.js';

export const TICK_RATE = 144;
export const DT = 1 / TICK_RATE;
import { LEFT, RIGHT, JUMP, CLIMB, CUT_JUMP, SPRINT } from './controls.js';
export { LEFT, RIGHT, JUMP, CLIMB, CUT_JUMP, SPRINT };
const WIDTH = 960;
const BIN = 36;
const EPS = 0.00001;

export function buildWorld(labels, width, height, character='pip', layout=null) {
  const scale = WIDTH / (layout?.referenceWidth??width);
  const size = clamp((layout?.referenceHeight??height) * scale / 540, .77, 1.28);
  const spec=creatures[character];
  const world = {
    width: width*scale, height: height * scale, scale,
    character, bodyWidth: (spec?.bodyWidth??(character==='cat'?20:14))*size, bodyHeight: (spec?.bodyHeight??(character==='cat'?16:21))*size,
    speed: (spec?.speed??(character==='cat'?116:178))*size, jump: (spec?.jump??(character==='cat'?410:435))*size, gravity: 1010*size,
    cells: { x: {}, y: {} }, supports: [], solids: [],
  };
  const terrain=layout && desktopTerrain(layout.monitors,scale);
  const boundaries = terrain?.edges ?? [
    { axis: 'x', at: 0, min: 0, max: world.height, direction: -1 },
    { axis: 'x', at: WIDTH, min: 0, max: world.height, direction: 1 },
    { axis: 'y', at: world.height, min: 0, max: WIDTH, direction: 1 },
    { axis: 'y', at: 0, min: 0, max: WIDTH, direction: -1 },
  ];
  world.workAreas=(layout?.monitors??[{x:0,y:0,width,height}]).map(m=>({
    x1:m.x*scale,y1:m.y*scale,x2:(m.x+m.width)*scale,y2:(m.y+m.height)*scale}));
  world.desktopEdges=boundaries.filter(e=>e.axis==='x').concat(terrain?.seams??[]);
  world.gripSeams=terrain?.seams??[];
  const barriers=[];
  world.steppedEdges=[];
  for(const label of labels){
    const perimeter=edges(label).map(edge=>({
      ...edge,oneWayFloor:label.type==='floor',owner:label.id,at:edge.at*scale,min:edge.min*scale,max:edge.max*scale,
    }));
    barriers.push(...perimeter);
    if(label.outline)world.steppedEdges.push(perimeter);
  }
  if(character==='spider')world.clingEdges=[...barriers,...boundaries,...world.gripSeams].filter(e=>e.axis==='x' || e.direction<=0);
  for (const edge of [...barriers, ...boundaries]) {
    const groups = world.cells[edge.axis];
    const key = Math.floor(edge.at / BIN);
    (groups[key] ??= []).push(edge);
    if (edge.axis === 'y' && edge.direction >= 0) world.supports.push(edge);
  }
  world.solids = labels.flatMap(solidRects).map(rect=>rect.map(value=>value*scale));
  if(terrain)world.solids.push(...terrain.voids);
  return world;
}

function blocked(world, x, y) {
  return world.solids.some(([x1,y1,x2,y2]) =>
    x + world.bodyWidth > x1 + EPS && x < x2 - EPS &&
    y + world.bodyHeight > y1 + EPS && y < y2 - EPS);
}

function pose(x, y, grounded) {
  return { x, y, vx: 0, vy: 0, grounded, wall: 0, coyote: grounded ? .08 : 0, lock: 0, jumpBuffer: 0, facing: 1 };
}

// Collision worlds are replaced on map/character changes. Cached points are read-only.
const supportCache=new WeakMap();
export function supportPoints(world, density = 36) {
  let cache=supportCache.get(world);
  if(!cache){cache=new Map();supportCache.set(world,cache);}
  if(cache.has(density))return cache.get(density);
  const available = [];
  for (const support of world.supports) {
    const y = support.at - world.bodyHeight;
    if (y < 0) continue;
    const span = support.max - support.min;
    const count = Math.max(1, Math.ceil(span / density));
    for (let i = 0; i <= count; i++) {
      const fraction = (i + .25) / (count + .5);
      const x = clamp(support.min + span * fraction - world.bodyWidth / 2, 0, world.width - world.bodyWidth);
      if (!blocked(world, x, y)) available.push({ x, y });
    }
  }
  cache.set(density,available);
  return available;
}

export function place(world, point, surface = false) {
  const x = clamp(point.x - world.bodyWidth / 2, 0, world.width - world.bodyWidth);
  const y = clamp(point.y - world.bodyHeight, 0, world.height - world.bodyHeight);
  if (!surface && !blocked(world,x,y)) return pose(x,y,false);
  const points = supportPoints(world,20);
  let best, gap = Infinity;
  for (const candidate of points) {
    const distance = Math.hypot(candidate.x - x, candidate.y - y);
    if (distance < gap) {
      gap = distance;
      best = candidate;
    }
  }
  return best ? pose(best.x,best.y,true) : pose(x,y,false);
}

export function fitBody(world, body, ride=null) {
  if (ride && (body.grounded || ride.cling && body.spiderFace) && (ride.dx || ride.dy)) {
    const nx=body.x+ride.dx, ny=body.y+ride.dy;
    const hit=firstContact(world,body,ride.dx,ride.dy,ride.owner);
    if (nx>=0 && nx+world.bodyWidth<=world.width && ny>=0 && ny+world.bodyHeight<=world.height &&
        (!hit || hit.time>=1-EPS) && !blocked(world,nx,ny)) body={...body,x:nx,y:ny};
  }
  const x = clamp(body.x,0,world.width-world.bodyWidth), y=clamp(body.y,0,world.height-world.bodyHeight);
  if (blocked(world,x,y)) return place(world,{x:x+world.bodyWidth/2,y:y+world.bodyHeight},true);
  const grounded = body.grounded && world.supports.some(edge=>
    Math.abs(edge.at-y-world.bodyHeight)<EPS && x+world.bodyWidth>edge.min+EPS && x<edge.max-EPS);
  return {...body,x,y,grounded};
}

export function firstContact(world, body, dx, dy, ignoreOwner=null, ignoreEdge=null) {
  let moment = 2, earliest;
  function inspect(axis, along, delta, cross, offset, alongSize, crossSize) {
    if (Math.abs(delta)<EPS) return;
    const direction = Math.sign(delta);
    const front = along + (direction > 0 ? alongSize : 0);
    const end = front + delta;
    const lower = Math.floor((Math.min(front,end)-EPS)/BIN);
    const upper = Math.floor((Math.max(front,end)+EPS)/BIN);
    for (let cell=lower;cell<=upper;cell++) {
      const edgesHere = world.cells[axis][cell];
      if (!edgesHere) continue;
      for (const edge of edgesHere) {
        if (edge===ignoreEdge || ignoreOwner!=null && edge.owner===ignoreOwner) continue;
        if (edge.direction && edge.direction !== direction) continue;
        const time = (edge.at-front)/delta;
        if (time < -EPS || time > 1+EPS || time >= moment) continue;
        const perpendicular = cross + time*offset;
        if (perpendicular + crossSize <= edge.min+EPS || perpendicular >= edge.max-EPS) continue;
        moment = Math.max(0,time);
        earliest = { axis, direction, at: edge.at, time: moment };
      }
    }
  }
  inspect('x',body.x,dx,body.y,dy,world.bodyWidth,world.bodyHeight);
  inspect('y',body.y,dy,body.x,dx,world.bodyHeight,world.bodyWidth);
  return earliest;
}

function move(world, body, dx, dy, onContact) {
  body.grounded = false;
  body.wall = 0;
  for (let i=0;i<3 && (Math.abs(dx)>EPS || Math.abs(dy)>EPS);i++) {
    const hit = firstContact(world,body,dx,dy);
    if (!hit) {
      body.x += dx; body.y += dy;
      return;
    }
    onContact?.(body,hit);
    body.x += dx * hit.time;
    body.y += dy * hit.time;
    if (hit.axis==='x') {
      body.x = hit.at - (hit.direction > 0 ? world.bodyWidth : 0);
      body.wall = hit.direction;
      body.vx = 0;
      dx = 0;
      dy *= 1-hit.time;
    } else {
      body.y = hit.at - (hit.direction > 0 ? world.bodyHeight : 0);
      body.grounded = hit.direction > 0;
      body.vy = 0;
      dy = 0;
      dx *= 1-hit.time;
    }
  }
}

// A vertical monitor seam catches a deliberate climb. A normal run or
// flight uses the open world, so the two screens share one continuous floor.
const gripWorlds=new WeakMap();
export function step(world, body, controls) {
  if(world.character==='spider' && world.gripSeams?.length && ((controls&CLIMB) || Math.abs(body.spiderFace)===1)){
    let grip=gripWorlds.get(world);
    if(!grip){
      const x={...world.cells.x};
      for(const seam of world.gripSeams){
        const key=Math.floor(seam.at/BIN);
        x[key]=[...(x[key]??[]),seam];
      }
      grip={...world,cells:{x,y:world.cells.y}};gripWorlds.set(world,grip);
    }
    world=grip;
  }
  const spec=creatures[world.character];
  controls=spec?.beforeStep?.(world,body,controls,DT,firstContact) ?? controls;
  const direction = Number(Boolean(controls & RIGHT)) - Number(Boolean(controls & LEFT));
  if (direction) body.facing = direction;
  if (body.grounded) {
    body.coyote = .075;
    body.lock = 0;
  } else {
    body.coyote = Math.max(0, body.coyote-DT);
  }
  body.jumpBuffer = (controls & JUMP) ? .09 : Math.max(0,(body.jumpBuffer || 0)-DT);
  if (body.jumpBuffer > 0) {
    if (body.coyote>0) {
      body.jumpBuffer = 0;
      body.vy = -world.jump*(spec?.jumpScale?.(world,body)??1);
      body.coyote = 0;
      spec?.onTakeoff?.(world,body,controls);
    } else if (body.wall) {
      body.jumpBuffer = 0;
      body.vy = -world.jump*.94;
      body.vx = -body.wall*world.speed*1.29;
      body.lock = .14;
      body.facing = -body.wall;
    }
  }
  if (body.lock > 0) {
    body.lock -= DT;
  } else {
    const sprint=(controls & SPRINT) && direction*body.vx>=world.speed-.001;
    const cap=sprint ? (body.grounded ? world.speed*1.42 : Math.abs(body.vx)) : world.speed;
    const desired = direction*cap;
    const reversing = direction && direction*body.vx<0;
    const traction = body.grounded ? (reversing ? 19 : 9) : (reversing ? 9 : 6);
    const acceleration = world.speed*(sprint ? 3 : direction ? traction : body.grounded ? 18 : 5);
    body.vx += clamp(desired-body.vx,-acceleration*DT,acceleration*DT);
  }
  if ((controls & CUT_JUMP) && body.vy < -world.jump*.46) body.vy = -world.jump*.46;
  const gravity = body.vy > 0 ? world.gravity*1.16 : world.gravity;
  body.vy = Math.min(body.vy+gravity*DT,world.jump*1.5);
  if (body.wall && direction === body.wall && !body.grounded && !(controls & JUMP) && body.lock<=0) {
    body.vy = Math.min(body.vy,(controls & CLIMB) ? -world.speed*.58 : world.speed*.41);
  }
  spec?.beforeMove?.(world,body,controls,DT);
  const priorSurface=body.grounded?3:body.spiderFace;
  move(world,body,body.vx*DT,body.vy*DT,spec?.onContact);
  spec?.afterMove?.(world,body,controls,priorSurface,firstContact);
}

// Predict a short coast so physics keeps running while the worker plans.
export function coinLaunch(world, body) {
  const start={...body};
  const lead=(!body.grounded || body.vx || body.vy) ? 5 : 0;
  for(let i=0;i<lead;i++)step(world,start,0);
  return {start,lead};
}

export function pickupTick(world, body, target, commands, offset=0) {
  const ghost={...body};
  if(touchesCoin(world,ghost,target))return offset;
  for(let i=offset;i<commands.length;i++) {
    step(world,ghost,commands[i]);
    if(touchesCoin(world,ghost,target))return i+1;
  }
  return -1;
}

export function landsAtFoothold(world,body,commands,offset,landing) {
  const ghost={...body};
  for(let i=offset;i<commands.length;i++)step(world,ghost,commands[i]);
  return ghost.grounded && Math.hypot(ghost.x+world.bodyWidth/2-landing.x,
    ghost.y+world.bodyHeight-landing.y)<5;
}

export function adoptCoinRoute(world, body, target, answer, remainingLead) {
  const prefix=new Array(Math.max(0,remainingLead)).fill(0);
  const complete=prefix.concat(answer.commands);
  if(!answer.reached && answer.navigation!=='approach')return [];
  const elapsed=Math.max(0,-remainingLead);
  for(const offset of new Set([0,Math.min(elapsed,complete.length)])) {
    if(answer.navigation==='approach'){
      if(landsAtFoothold(world,body,complete,offset,answer.landing))return complete.slice(offset);
      continue;
    }
    const end=pickupTick(world,body,target,complete,offset);
    if(end>=0)return complete.slice(offset,end);
  }
  return null;
}

function trajectory(world, start, action, coin, observe) {
  const body = { ...start };
  const steps = [];
  let airborne = !body.grounded, kicked = false;
  const flightTime=world.character==='glider'?3.5:action.climb?1.3:1.7;
  const duration = action.hold + Math.round(flightTime * TICK_RATE);
  for (let frame=0;frame<duration;frame++) {
    let command = frame<action.hold ? action.first : action.after;
    if (frame===0 && action.jump) command |= JUMP;
    if (frame===action.cut) command |= CUT_JUMP;
    if (action.climb && frame<action.hold) command |= CLIMB;
    if (action.kick && frame>Math.round(.12*TICK_RATE) && body.wall && !kicked && !body.grounded) {
      command |= JUMP;
      kicked = true;
    }
    step(world,body,command);
    steps.push(command);
    if(observe)observe(body);
    if (coin && touchesCoin(world,body,coin)) return {body,steps,pickup:true};
    if (!body.grounded) airborne = true;
    if (body.grounded && (airborne || (!action.jump && frame>=action.hold))) {
      if (Math.hypot(body.x-start.x,body.y-start.y)<3) return null;
      return { body, steps };
    }
  }
  return null;
}

const walks = [LEFT,RIGHT].flatMap(direction => [9,20,40].map(hold => ({
  first:direction,after:0,hold,jump:false,kick:false,
})));
const leaps = [LEFT,RIGHT].flatMap(direction => [
  { first:direction,after:0,hold:20,jump:true,cut:5,kick:false },
  { first:direction,after:direction,hold:18,jump:true,kick:false },
  { first:direction,after:0,hold:13,jump:true,kick:false },
  { first:direction,after:0,hold:25,jump:true,kick:false },
  { first:direction,after:0,hold:36,jump:true,kick:false },
  { first:direction,after:direction===LEFT?RIGHT:LEFT,hold:22,jump:true,kick:false },
  { first:direction,after:direction,hold:18,jump:true,kick:true },
  { first:direction,after:direction,hold:90,jump:true,climb:true },
  { first:direction,after:direction===LEFT?RIGHT:LEFT,hold:49,jump:true,kick:true },
]);
// The original move library specifies hold times in 90 Hz ticks.
const actions = [...walks,...leaps].map(action => ({...action,
  hold: Math.round(action.hold * TICK_RATE / 90),
  cut: action.cut === undefined ? undefined : Math.round(action.cut * TICK_RATE / 90),
}));
const coinActions = [{first:0,after:0,hold:0,jump:true}, ...actions];

// A small physical move set for autonomous exploration. Each result ends on a support.
const explorationMoves=actions.filter(a=>a.climb||a.kick&&a.first===a.after||
  !a.jump&&a.hold===Math.round(40*TICK_RATE/90) || a.jump&&!a.kick&&(a.cut!==undefined||a.after===a.first));
export function exploreLandings(world,body,visit){
  for(const action of explorationMoves){
    const landing=trajectory(world,body,action,null);
    if(landing)visit(landing);
  }
}

// Used offline to label local transitions with the same movement primitives as the live planner.
export function sampleCoinMoves(world,body,observe) {
  for(const action of coinActions)trajectory(world,body,action,null,observe);
}

export class Queue {
  constructor() { this.nodes = []; }
  add(node) {
    const nodes = this.nodes;
    nodes.push(node);
    let at = nodes.length-1;
    while (at>0) {
      const parent = Math.floor((at-1)/2);
      if (nodes[parent].priority<=node.priority) break;
      nodes[at]=nodes[parent]; at=parent;
    }
    nodes[at]=node;
  }
  take() {
    const nodes = this.nodes;
    if (!nodes.length) return undefined;
    const top = nodes[0], last = nodes.pop();
    if (!nodes.length) return top;
    let index = 0;
    while (index*2+1<nodes.length) {
      let child = index*2+1;
      if (child+1<nodes.length && nodes[child+1].priority<nodes[child].priority) child++;
      if (nodes[child].priority>=last.priority) break;
      nodes[index]=nodes[child]; index=child;
    }
    nodes[index]=last;
    return top;
  }
}

export function route(world, start, target, budget=220, estimate=null, observe=null) {
  const coin = target.coinId != null ? target : null;
  const points = coin ? [] : supportPoints(world,16);
  let destination = target, bestSurface = Infinity;
  for (const point of points) {
    const gap = Math.hypot(point.x+world.bodyWidth/2-target.x,point.y+world.bodyHeight-target.y);
    if (gap < bestSurface) {
      destination = { x:point.x+world.bodyWidth/2,y:point.y+world.bodyHeight };
      bestSurface = gap;
    }
  }
  const distance = body => Math.hypot(body.x+world.bodyWidth/2-destination.x,
    (body.y+world.bodyHeight*(coin ? .5 : 1)-destination.y)*1.25);
  const hash = body => [Math.round(body.x/12),Math.round(body.y/4),Math.abs(body.vx)>80?Math.sign(body.vx):0].join('/');
  const queue = new Queue(), visits = new Map();
  const first = { body:{...start}, parent:null, cost:0, depth:0, priority:0 };
  queue.add(first);
  visits.set(hash(first.body),0);
  let best = first;
  let expanded=0;
  search: while (expanded<budget) {
    const node = queue.take();
    if (!node) break;
    expanded++;
    const gap = distance(node.body);
    if (gap<distance(best.body)) best=node;
    if (coin ? touchesCoin(world,node.body,coin) : gap<=15 && node.body.grounded) {best=node;break;}
    if (node.depth>=12) continue;
    const landings=observe ? [] : null;
    for (const action of (coin ? coinActions : actions)) {
      const next = trajectory(world,node.body,action,coin);
      if (!next) continue;
      if (next.pickup) { best={...next,parent:node}; break search; }
      if(landings)landings.push(next.body);
      const cost = node.cost+next.steps.length*DT;
      const key = hash(next.body);
      if ((visits.get(key)??Infinity)<=cost) continue;
      visits.set(key,cost);
      const remaining=distance(next.body);
      const priority=cost+(estimate && coin ? estimate(next.body,remaining) : remaining/(world.speed*.68));
      queue.add({ ...next,parent:node,cost,priority,depth:node.depth+1 });
    }
    if(landings)observe(node.body,landings);
  }
  const segments = [];
  for (let node=best;node?.parent;node=node.parent) segments.push(node.steps);
  const commands = segments.reverse().flat();
  const trace = [];
  const ghost = {...start};
  for (let i=0;i<commands.length;i++) {
    step(world,ghost,commands[i]);
    if (i%8===0 || i===commands.length-1) trace.push([ghost.x+world.bodyWidth/2,ghost.y+world.bodyHeight/2]);
  }
  return {
    commands,trace,destination,expanded,reached:coin ? touchesCoin(world,best.body,coin) : distance(best.body)<=15 && best.body.grounded,
    landing:{ x:best.body.x+world.bodyWidth/2, y:best.body.y+world.bodyHeight },
  };
}
