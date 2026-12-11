import {cornerWeights} from './corner-weights.js';
import {frameWeights} from './frame-weights.js';
import {weaveScore} from './weave-policy.js';

// Coordinates run along and across the two available attachment surfaces.
// Keeping the first attachment on the approach side also gives Mica a return entrance.
export function sampleFrame(random,aspect){
  const lo=()=>random()*.26,hi=()=>1-random()*.26;
  const pins=[{s:0,t:lo()},{s:1,t:lo()},{s:0,t:hi()},{s:1,t:hi()}];
  const order=[[0,1,2,3],[0,1,3,2],[0,2,1,3]][Math.floor(random()*3)];
  const points=order.map(i=>pins[i]);
  const dist=(a,b)=>Math.hypot((a.s-b.s)*aspect,a.t-b.t)/Math.max(1,aspect);
  const lengths=points.map((a,i)=>dist(a,points[(i+1)%4]));
  const spread0=pins[2].t-pins[0].t,spread1=pins[3].t-pins[1].t;
  const features=[aspect/(aspect+1),spread0,spread1,Math.abs(spread0-spread1),
    (pins[0].t+pins[1].t)/2,1-(pins[2].t+pins[3].t)/2,...lengths,
    ...[1,2,3].map(i=>Number(order[1]===i)),Number(order[2]===2)];
  return {points,features};
}
export function chooseFrame(random,aspect){
  let best,score=-Infinity;
  for(let i=0;i<24;i++){
    const proposal=sampleFrame(random,aspect);
    const value=weaveScore(proposal.features,frameWeights);
    if(value>score){score=value;best=proposal.points;}
  }
  return best;
}

// A corner has perpendicular supports and an open third side. The outer wall
// knot is the attachment used when a later delivery extends the home.
export function sampleCorner(random,aspect){
  const farFloor=.82+.18*random(),farWall=.82+.18*random();
  // Leave a full material bead on either side of the crossing so the
  // discrete rope solver can form a real load-bearing junction.
  const nearWall=farWall*(.34+.34*random()),nearFloor=farFloor*(.34+.34*random());
  const points=[[farFloor,0],[0,nearWall],[nearFloor,0],[0,farWall]];
  const lengths=points.slice(1).map(([x,y],i)=>Math.hypot((x-points[i][0])*aspect,y-points[i][1])/Math.max(aspect,1));
  return {points,features:[aspect/(1+aspect),farFloor,nearWall,nearFloor,farWall,...lengths,
    farFloor-nearFloor,farWall-nearWall]};
}
export function chooseCorner(random,aspect){
  let best,score=-Infinity;
  for(let i=0;i<20;i++){
    const proposal=sampleCorner(random,aspect),value=weaveScore(proposal.features,cornerWeights);
    if(value>score){best=proposal.points;score=value;}
  }
  return best;
}
