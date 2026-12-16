import {LEFT, RIGHT, JUMP, CLIMB} from './controls.js';

// Pack the two analog motor outputs onto the jump pulse. Normal directional
// jumps from a keyboard use the full extension of the legs.
const aimed=1<<6;
export const ROUND_EDGE=1<<22;
export const DESCEND=1<<19, DOWN_STRIKE=1<<20, STRIKE=1<<21;
export const strikeTime=.40;
function onContact(b,hit){
  if(hit.axis==='y' && hit.direction>0){b.spiderFace=0;return;}
  b.spiderFace=hit.axis==='y'?2:hit.direction;
}
export function encodePounce(reach,lift){
  return aimed | (Math.round(reach*63)<<7) | (Math.round(lift*63)<<13);
}
function onTakeoff(world,b,controls){
  const neural=Boolean(controls&aimed);
  const reach=neural?((controls>>7)&63)/63:1;
  const lift=neural?((controls>>13)&63)/63:1;
  const direction=Number(Boolean(controls&RIGHT))-Number(Boolean(controls&LEFT));
  b.spiderAnchorX=b.x+world.bodyWidth/2;
  b.spiderAnchorY=b.y+world.bodyHeight;
  b.spiderLand=0;
  b.vy=(controls&DOWN_STRIKE?1:-1)*world.jump*lift;
  b.vx=(b.spiderLaunchSide || direction)*reach*world.speed*2.20;
  b.spiderLaunchSide=0;
  // Commit to the launch vector through the ascent, then allow a landing correction.
  if(b.spiderDepart===2)b.vy=Math.max(world.speed*.12,controls&STRIKE?b.vy:Math.abs(b.vy)*.55);
  else if(b.spiderDepart)b.vx=-b.spiderDepart*Math.max(world.speed*.25,Math.abs(b.vx));
  if(b.spiderLowExit)b.vy=Math.max(world.speed*.12,Math.abs(b.vy)*.55);
  b.spiderLowExit=false;b.spiderDepart=0;b.spiderFlight=1.25;
  b.lock=controls&STRIKE?strikeTime+.03:Math.abs(b.vy)/world.gravity*.99;
}

function beforeStep(world,b,controls,dt,probe){
  b.spiderFlight=Math.max(0,(b.spiderFlight||0)-dt);
  if(b.grounded)b.spiderFlight=0;
  b.spiderTurnHold=Math.max(0,(b.spiderTurnHold||0)-dt);
  // In a body-height slot a vertical launch hits the roof before the legs
  // clear the floor. Crawl toward a clear side until there is headroom.
  if((controls&JUMP || b.spiderSlotTime>0) && b.grounded &&
      probe(world,b,0,-world.bodyHeight*.25)){
    if(!(b.spiderSlotTime>0)){
      const left=probe(world,b,-world.bodyWidth,0)?.time??1;
      const right=probe(world,b,world.bodyWidth,0)?.time??1;
      const aim=Number(!!(controls&RIGHT))-Number(!!(controls&LEFT));
      const side=right===left?(aim || b.facing || 1):right>left?1:-1;
      b.spiderSlotDir=Math.max(left,right)>.01?side:0;
      b.spiderSlotTime=.22;
    }
    b.spiderSlotTime-=dt;
    controls=b.spiderSlotDir>0?RIGHT:b.spiderSlotDir<0?LEFT:0;
    b.jumpBuffer=0;b.spiderFace=0;b.lock=0;
  }else b.spiderSlotTime=0;
  // At a floor/wall corner both faces can be hit in the same physics step.
  // Reacquire the real vertical face when the climbing motor presses into it.
  if(b.grounded && (controls&CLIMB)){
    const dir=Number(!!(controls&RIGHT))-Number(!!(controls&LEFT));
    const contact=dir && probe(world,b,dir,0);
    if(contact && contact.time<.05)b.spiderFace=dir;
  }
  const n=b.spiderFace;
  if(n){
    const dir=n===2?0:n;
    const contact=probe(world,b,dir,n===2?-1:0);
    if(!contact || contact.time>.05)b.spiderFace=0;
    else if(controls&JUMP){
      // A ceiling launch aimed into a touching wall regrips immediately.
      // Push out of the corner so the committed flight can clear both faces.
      const aim=Number(!!(controls&RIGHT))-Number(!!(controls&LEFT));
      const obstruction=n===2 && aim && probe(world,b,aim,0);
      b.spiderLaunchSide=obstruction && obstruction.time<.05?-aim:0;
      const overhead=n!==2 && !(controls&DOWN_STRIKE) && probe(world,b,0,-1);
      b.spiderLowExit=overhead && overhead.time<.05;
      b.spiderDepart=n;b.spiderFace=0;b.wall=0;b.coyote=.08;
    } else if(!(b.spiderTurnHold && controls&ROUND_EDGE) && (n===2 ? controls&DESCEND : controls&(dir>0?LEFT:RIGHT))){
      b.spiderFace=0;b.wall=0;
    }
  }
  if(b.grounded && b.spiderAir){
    b.spiderLand=1;
    b.spiderAnchorX=undefined;
  } else b.spiderLand=Math.max(0,(b.spiderLand||0)-dt*5.5);
  b.spiderAir=!b.grounded;
  if(b.grounded || b.spiderFace){
    const speed=b.grounded || b.spiderFace===2?b.vx:b.vy;
    b.spiderStride=((b.spiderStride||0)+Math.abs(speed)*dt/(world.bodyHeight*3.75))%1;
  }
  return controls;
}

function beforeMove(world,b,controls){
  const face=b.spiderFace;
  if(!face || controls&JUMP)return;
  if(b.grounded && face!==2 && !(controls&CLIMB)){b.spiderFace=0;return;}
  b.lock=0;b.spiderFlight=0;
  if(face===2){
    b.vy=-world.speed*.12;
    b.vx=(Number(Boolean(controls&RIGHT))-Number(Boolean(controls&LEFT)))*world.speed*.67;
  } else {
    b.vx=face*world.speed*.12;
    b.vy=(Number(Boolean(controls&DESCEND))-Number(Boolean(controls&CLIMB)))*world.speed*.80;
    if(b.vy)b.spiderAlong=Math.sign(b.vy);
  }
}

// At a convex corner the swept body briefly shares only a point with the
// solid. Complete that last fraction of a step outside the box, then regrip.
function afterMove(w,b,controls,prior,probe){
  if(!(controls&ROUND_EDGE) || !prior || controls&JUMP)return;
  const width=w.bodyWidth,height=w.bodyHeight,eps=height*.005,limit=w.speed/144+eps;
  const horizontal=prior===3 || prior===2;
  for(const [l,t,r,d] of w.solids){
    let x,y,face;
    if(horizontal){
      const dir=Number(!!(controls&RIGHT))-Number(!!(controls&LEFT));
      if(!dir)continue;
      const leavingLeft=dir<0,edge=leavingLeft?l:r;
      const past=leavingLeft?edge-b.x-width:b.x-edge;
      const gap=prior===3?b.y+height-t:b.y-d;
      if(past<0 || past>limit || Math.abs(gap)>limit)continue;
      x=leavingLeft?l-width:r; y=prior===3?t-height+eps:d-eps;
      face=leavingLeft?1:-1;
    } else {
      const up=!!(controls&CLIMB),down=!!(controls&DESCEND);
      if(up===down)continue;
      const gap=prior===1?b.x+width-l:b.x-r;
      const past=up?t-b.y-height:b.y-d;
      if(past<0 || past>limit || Math.abs(gap)>limit)continue;
      x=prior===1?l-width+eps:r-eps; y=up?t-height:d; face=up?0:2;
    }
    // A second shelf can still support the feet beyond the first shelf's
    // lip. Rounding that hidden lip would snap back onto its wall every tick.
    const support=probe(w,b,horizontal?0:prior,prior===3?1:prior===2?-1:0);
    if(support && support.time<.05)return;
    // Align with the new plane before crossing its lip. Other colliders
    // (including the screen bounds) can obstruct either small translation.
    const mid=horizontal?{x,y:b.y}:{x:b.x,y};
    const obstructs=(start,dx,dy)=>{const hit=probe(w,start,dx,dy);return hit && hit.time<.99999;};
    if(obstructs(b,mid.x-b.x,mid.y-b.y)||obstructs(mid,x-mid.x,y-mid.y))continue;
    if(w.steppedEdges?.length){
      // Slices used for solid occupancy can share an internal seam. A foot
      // rounding a corner must actually find its new contact surface.
      const grip=probe(w,{x,y},face===2?0:face,face===2?-1:face===0?1:0);
      if(!grip || grip.time>.05)continue;
    }
    Object.assign(b,{x,y,vx:0,vy:0,spiderTurnHold:4/144,grounded:face===0,wall:Math.abs(face)===1?face:0,spiderFace:face});
    return;
  }
}

// mica.png has eight contact orientations per row. The planted toe line is
// y=78 on the floor, y=52 on a ceiling, and x=64±23 on a wall.
const pose={
  resting:16, neutral:8, palp:9, groom:10, tall:11, coil:12, push:13,
  apex:14, brace:15, reach:17, extend:18, settle:19, stretch:20, look:21
};
export function micaPose(b,now){
  const ceiling=b.spiderFace===2;
  const wall=!b.grounded && !ceiling && (b.spiderFace || b.wall || b.spiderOnSilk && b.spiderSilkSide);
  const facing=(b.grounded||ceiling?b.spiderLook:0)||b.facing||1;
  const orientation=b.spiderWeavePose??(wall?(wall>0?4:6)+Number(b.spiderAlong>0):
    (ceiling?2:0)+Number(facing<0));
  const moving=Math.abs(orientation>=4?b.vy:b.vx)>5;
  const land=b.spiderLand||0, sight=b.spiderSight||0;
  let row;
  if(b.spiderWrapping && (b.grounded || b.spiderFace || b.spiderOnSilk)){
    const p=b.spiderHandling??.98;
    const strokes=[pose.reach,pose.palp,pose.groom,pose.settle];
    row=p<.12?pose.reach:p>.9?pose.palp:strokes[Math.floor(p*16)%4];
  }else if(b.spiderDragline){
    row=b.vy>70?pose.brace:Math.abs(b.vx)>90?pose.stretch:pose.reach;
  }else if(!b.grounded && !b.spiderOnSilk && !wall && !ceiling){
    const elapsed=1.25-(b.spiderFlight||0);
    row=elapsed<.07?pose.push:b.vy < -75?pose.stretch:b.vy<75?pose.apex:pose.brace;
  }else if(land>.10){
    row=land>.78?pose.brace:land>.46?pose.coil:pose.settle;
  }else if(moving){
    row=Math.floor((b.spiderStride||0)*8)%8;
  }else if(b.spiderTying){
    row=now%220<100?pose.palp:pose.groom;
  }else if(sight>.13){
    row=sight>.52?pose.coil:sight>.32?pose.settle:pose.reach;
  }else if(b.spiderWatching){
    const beat=now%1500;
    row=beat<350?pose.look:beat<650?pose.tall:beat<940?pose.palp:pose.look;
  }else{
    // Long still holds separate short palp washes and occasional head turns.
    const beat=now%8300;
    row=beat<3000?pose.resting:beat<3250?pose.neutral:beat<3460?pose.palp:
      beat<3720?pose.groom:beat<3890?pose.palp:beat<4130?pose.groom:
      beat<4310?pose.palp:beat<6100?pose.neutral:beat<6320?pose.extend:
      beat<7050?pose.look:beat<7300?pose.tall:pose.resting;
  }
  return row*8+orientation;
}

export function micaPlacement(w,b,tile){
  const unit=w.bodyHeight/52,orientation=tile%8;
  const side=orientation>=6?-1:orientation>=4?1:0;
  let x=b.x+w.bodyWidth/2-64*unit,y=b.y+w.bodyHeight-78*unit;
  if(side){
    x+=side*(w.bodyWidth/2-23*unit);
    y+=13*unit-w.bodyHeight/2;
  }else if(orientation>=2)y+=26*unit-w.bodyHeight;
  return {x,y,unit};
}

export function micaSilk(w,b){
  if(b.spiderBridgeSilk || b.spiderOnSilk || b.grounded || b.spiderFace || b.wall || !Number.isFinite(b.spiderAnchorX))return null;
  const unit=w.bodyHeight/52;
  const x=b.facing<0?96:32,y=49;
  const dx=64+(b.spiderAnchorX-b.x-w.bodyWidth/2)/unit-x;
  const dy=78+(b.spiderAnchorY-b.y-w.bodyHeight)/unit-y;
  const length=Math.hypot(dx,dy);
  if(length<3)return null;
  const fraction=Math.min(1,29/length);
  return [x,y,Math.round(x+dx*fraction),Math.round(y+dy*fraction)];
}

export const spider={
  id:'spider',name:'Mica',label:'Mica the jumping spider',bodyWidth:23,bodyHeight:13,speed:177,jump:680,onTakeoff,beforeStep,beforeMove,afterMove,onContact,
  tip:'Mica usually waits on her perch. Move the pointer nearby to catch her eye, or place a coin to draw her out.'
};
