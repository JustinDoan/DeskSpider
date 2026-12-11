import {micaPlacement} from './spider.js';

const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const hipX=[43,52,61,69],toeX=[15,35,64,99];
const offsets=[.04,.55,.13,.66,.54,.05,.63,.16];
const stance=.64,stride=30;
const rounded=v=>clamp(Math.round(v),0,128);

// Zero endpoint velocity as the foot settles. During stance its local x
// changes by exactly the negative of the body's signed travel distance.
export function footStep(distance,leg){
  const phase=((distance/stride+offsets[leg])%1+1)%1;
  if(phase<stance)return {x:(stance/2-phase)*stride,lift:0};
  const f=(phase-stance)/(1-stance);
  const smooth=f*f*(3-2*f);
  return {x:(smooth-.5)*stance*stride,lift:Math.sin(Math.PI*f)**2*(leg<4?6:8)};
}

export function legJoints(hip,foot,pair){
  const dir=pair<2?-1:1;
  const ankle={x:foot.x-dir*3.5,y:foot.y-6.5};
  const dx=ankle.x-hip.x,dy=ankle.y-hip.y,length=Math.hypot(dx,dy);
  const ux=length>0?dx/length:0,uy=length>0?dy/length:1;
  const femur=[22,17,16,23][pair],tibia=[24,20,19,25][pair];
  // A strand can deflect or end between two feet. Retract an unreachable
  // toe to the reach envelope instead of stretching the shin across the gap.
  const d=clamp(length,Math.abs(femur-tibia)+.001,femur+tibia-.001);
  if(d!==length){
    ankle.x=hip.x+ux*d;ankle.y=hip.y+uy*d;
    foot={x:ankle.x+dir*3.5,y:ankle.y+6.5};
  }
  const along=clamp((d*d+femur*femur-tibia*tibia)/(2*d),-femur,femur);
  const bend=Math.sqrt(Math.max(0,femur*femur-along*along))*-dir;
  return [hip,{x:hip.x+along*ux-bend*uy,y:hip.y+along*uy+bend*ux},ankle,foot];
}

function onThread(nodes,p){
  let best=null,gap=Infinity;
  for(let i=1;i<nodes.length;i++){
    const a=nodes[i-1],b=nodes[i],dx=b.x-a.x,dy=b.y-a.y,dd=dx*dx+dy*dy;
    if(dd<.0001)continue;
    const t=clamp(((p.x-a.x)*dx+(p.y-a.y)*dy)/dd,0,1),x=a.x+t*dx,y=a.y+t*dy;
    const d=(x-p.x)**2+(y-p.y)**2;
    if(d<gap){gap=d;best={x,y,dx,dy};}
  }
  return best;
}

// The renderer consumes twenty-five textured parallelograms in painter's order:
// four far legs, the painted body, then the four near legs.
export function createMicaAnimator(){
  let previous=null;
  return function animate(w,b,tile,now,thread=null){
    const orient=tile%8,row=Math.floor(tile/8),wall=orient>=4,ceiling=orient===2 || orient===3;
    const silk=b.spiderOnSilk && thread?.length>1;
    const moving=silk?Math.hypot(b.vx,b.vy)>4:Math.abs(wall?b.vy:b.vx)>4;
    if((!silk && !moving && (!previous || now-previous.lastMoving>110)) ||
       !(b.grounded || b.spiderFace || silk) || b.spiderWrapping || b.spiderTying || b.spiderDragline ||
       b.spiderLand>.10 || (!silk && row>=8 && moving)){
      previous=null;return null;
    }
    const {x:originX,y:originY,unit}=micaPlacement(w,b,tile);
    const cx=b.x+w.bodyWidth/2,cy=b.y+w.bodyHeight/2;
    let tx=wall?0:(orient%2?-1:1),ty=wall?(orient%2?1:-1):0;
    let nx=wall?(orient<6?1:-1):0,ny=wall?0:(ceiling?-1:1);
    let baseX=cx+nx*w.bodyWidth/2,baseY=cy+ny*w.bodyHeight/2;
    const nearby=previous && now>=previous.now && now-previous.now<200 &&
      Math.hypot(cx-previous.x,cy-previous.y)<w.bodyWidth*1.3;
    const riding=nearby && previous.silk && silk;
    let reverseTravel=0,edge;
    if(silk){
      const grip=onThread(thread,{x:cx,y:cy});
      if(!grip){previous=null;return null;}
      const length=Math.hypot(grip.dx,grip.dy);
      let normalX=-grip.dy/length,normalY=grip.dx/length;
      // A rope has no intrinsic upside. Carry the planted side across bead
      // boundaries and junctions, even if the next strand was tied in reverse.
      const referenceX=riding?previous.nx:nx,referenceY=riding?previous.ny:ny;
      if(normalX*referenceX+normalY*referenceY<0){normalX=-normalX;normalY=-normalY;}
      if(riding){
        const turn=Math.atan2(previous.nx*normalY-previous.ny*normalX,previous.nx*normalX+previous.ny*normalY);
        const limit=.016*(now-previous.now),angle=Math.atan2(previous.ny,previous.nx)+clamp(turn,-limit,limit);
        normalX=Math.cos(angle);normalY=Math.sin(angle);
      }
      let heading=riding?Math.sign(previous.tx*previous.ny-previous.ty*previous.nx):
        (normalY*tx-normalX*ty>=0?1:-1);
      if(riding){
        const along=((cx-previous.x)*normalY-(cy-previous.y)*normalX)*heading;
        reverseTravel=Math.max(0,previous.reverseTravel-along);
        if(reverseTravel>w.bodyHeight*.35){heading=-heading;reverseTravel=0;}
      }
      tx=normalY*heading;ty=-normalX*heading;
      nx=normalX;ny=normalY;baseX=grip.x;baseY=grip.y;
    }else{
      const normal=wall?baseX:baseY,along=wall?cy:cx;
      const edges=wall || ceiling?w.clingEdges:w.supports;
      edge=edges.find(e=>e.axis===(wall?'x':'y') && Math.abs(e.at-normal)<unit*2 &&
        e.min<=along+unit && e.max>=along-unit);
    }
    const compatible=riding || (nearby && !silk && !previous.silk && previous.orient===orient);
    const distance=compatible?previous.distance+((cx-previous.x)*tx+(cy-previous.y)*ty)/unit:0;
    const lastMoving=moving?now:previous?.lastMoving??now-110;
    const settle=clamp(1-(now-lastMoving)/110,0,1);
    previous={x:cx,y:cy,distance,orient,silk,tx,ty,nx,ny,reverseTravel,now,lastMoving};
    const world=(x,y)=>({x:baseX+unit*((x-64)*tx+(y-77)*nx),y:baseY+unit*((x-64)*ty+(y-77)*ny)});
    const vertices=new Uint8Array(25*6);
    // Centre the rotating rig in its own paint rectangle. The atlas rectangle
    // shifts between wall and floor tiles and can clip an otherwise steady pose.
    const offsetX=silk?Math.round((baseX-originX)/unit-64-25*nx):0;
    const offsetY=silk?Math.round((baseY-originY)/unit-64-25*ny):0;
    vertices.offsetX=offsetX;vertices.offsetY=offsetY;
    let index=0;
    function point(x,y){
      const p=world(x,y);
      vertices[index++]=rounded((p.x-originX)/unit-offsetX);
      vertices[index++]=rounded((p.y-originY)/unit-offsetY);
    }
    const bob=.9*settle*Math.cos(distance/stride*Math.PI*4);
    for(let leg=0;leg<8;leg++){
      if(leg===4){point(14,24+bob);point(94,24+bob);point(14,64+bob);}
      const pair=leg%4,far=leg<4,step=footStep(distance,leg);
      const hip={x:hipX[pair]+(far?2:0),y:49+bob+(far?-2:1)};
      let x=toeX[pair]+(far?7:0)+step.x*settle,y=77;
      const want=world(x,y);
      if(silk){
        const p=onThread(thread,want);
        x=64+((p.x-baseX)*tx+(p.y-baseY)*ty)/unit;
        y=77+((p.x-baseX)*nx+(p.y-baseY)*ny)/unit;
      }else if(edge){
        const axis=wall?'y':'x';x+=(clamp(want[axis],edge.min,edge.max)-want[axis])*(wall?ty:tx)/unit;
      }
      const joints=legJoints(hip,{x,y:y-step.lift*settle-(far&&!silk?2:0)},pair);
      for(let k=0;k<3;k++){
        const a=joints[k],z=joints[k+1],dx=z.x-a.x,dy=z.y-a.y,len=Math.max(.01,Math.hypot(dx,dy));
        const h=[5.4,3.7,2.1][k]*(far?.83:1);
        const ax=dx/len,ay=dy/len,px=-ay*h,py=ax*h;
        point(a.x-ax-px,a.y-ay-py);point(z.x+ax-px,z.y+ay-py);point(a.x-ax+px,a.y-ay+py);
      }
    }
    return vertices;
  };
}

export function drawMicaRig(ctx,texture,vertices){
  ctx.save();ctx.translate(vertices.offsetX??0,vertices.offsetY??0);
  for(let i=0;i<25;i++){
    const body=i===12,k=i>12?i-1:i;
    const sx=body?0:(k%3)*40,sy=body?0:48+14*Math.floor(k/3),sw=body?80:40,sh=body?40:14;
    const j=i*6,x=vertices[j],y=vertices[j+1];
    ctx.save();
    ctx.transform((vertices[j+2]-x)/sw,(vertices[j+3]-y)/sw,(vertices[j+4]-x)/sh,(vertices[j+5]-y)/sh,x,y);
    ctx.drawImage(texture,sx,sy,sw,sh,0,0,sw,sh);
    ctx.restore();
  }
  ctx.restore();
}
