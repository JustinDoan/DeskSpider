// A seed fixes the retreat's shape. Strand IDs are checkpoints, never vertex
// IDs, so both old and new homes can resume with the same construction count.
function extendWeave(seed){
  let state=(Math.floor(seed*1e7)^0x372ab813)>>>0;
  const random=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296);
  const style=Math.floor(random()*3),vertices=[],links=[],detail=[],pockets=[];
  const mix=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t);
  const vertex=p=>vertices.push(p)-1;
  const sample=(fn,n=10)=>Array.from({length:n+1},(_,i)=>fn(i/n));
  const bow=(a,b,h)=>t=>{
    const [x,y]=mix(a,b,t),s=4*t*(1-t)*h;
    return [x+s*(a[1]-b[1]),y+s*(b[0]-a[0])];
  };
  function tie(curve,kind){
    const path=sample(curve);
    links.push([vertex(path[0]),vertex(path[10])]);
    detail.push({kind,path,gleam:random()});
  }
  // The long axis follows the corner. Each entrance is an oval in perspective.
  const A=[.116,.536+random()*.055], B=[.555+random()*.05,.118];
  const swell=.039+random()*.022;
  function tube(t,f){
    const [x,y]=mix(A,B,t),bulge=Math.sin(t*Math.PI);
    const d=bulge*swell+f*(.061+bulge*.043+.008*t);
    return [x+d,y+d*1.12];
  }
  function lip(end,a){
    const [x,y]=tube(end,Math.cos(a)),d=Math.sin(a)*.026*(end?1:-1);
    return [x+d,y-d*1.25];
  }
  const outer=t=>tube(t,1),inner=t=>tube(t,-1);
  tie(t=>lip(0,Math.PI*t),'rim');
  tie(t=>inner(t*.5),'rim');
  tie(t=>inner(.5+t*.5),'rim');
  tie(t=>lip(1,Math.PI*(1-t)),'rim');
  tie(t=>outer(1-t),'rim');
  // Paired attachment discs on the two faces of the corner. Forks converge
  // on shared pins instead of ending in the middle of an open space.
  const anchors=[[0,.86],[0,.52],[0,.26],[.13,0],[.32,0],[.56,0],[.89,0]];
  for(let i=0;i<7;i++){
    const pin=anchors[i],t=[.035,.09,.31,.44,.62,.86,.98][i];
    const a=tube(t,i===0||i===6?1:-1),b=tube(clamp(t+(i<3?.095:-.08),0,1),-1);
    const joint=mix(a,pin,.48+random()*.28);
    tie(bow(a,joint,.018),'anchor');
    tie(bow(joint,pin,-.022),'anchor');
    tie(bow(b,joint,.055),'guy');
  }
  // Lengthwise silk wraps follow the curved roof. Crossings tighten towards
  // each lip. The offset varies between layers to avoid a regular grid.
  for(let i=0;i<50;i++){
    const f=Math.cos((i*2.399963+seed)),g=clamp(f*.59+(random()-.5)*.92,-1,1);
    const twist=(random()-.5)*.54;
    tie(t=>{
      const depth=clamp(f+(g-f)*t+twist*Math.sin(t*Math.PI*2),-1,1);
      const end=t<.5?0:1;
      return mix(tube(t,depth),lip(end,Math.acos(depth)),Math.pow(Math.abs(2*t-1),6));
    },'wrap');
  }
  // Small storage slings sit on the shaded side of the retreat.
  for(let i=0;i<3;i++){
    const t=[.24,.48,.73][i],a=inner(t),b=inner(t+.065);
    const center=mix(a,b,.5).map((v,k)=>v-(k?.066:.05));
    const loop=[a,[center[0]-.026,center[1]+.028],[center[0]-.035,center[1]-.009],
      [center[0]-.009,center[1]-.044],[center[0]+.024,center[1]-.026],b];
    pockets.push({first:links.length,center});
    for(let j=0;j<6;j++)tie(bow(loop[j],loop[(j+1)%6],.1),'pocket');
  }
  // An open skirt of guy lines spans the space beyond the dense shelter.
  // Every crossing terminates on a real parent line, even for a new seed.
  // Attach to the sampled polyline actually drawn on screen.
  function along(path,t){
    const i=Math.min(9,Math.floor(t*10));
    return mix(path[i],path[i+1],t*10-i);
  }
  const rails=[t=>along(detail[4].path,1-t)];
  for(let k=1;k<=5;k++){
    const w=k/5,arch=(.04+style*.012)*Math.sin(w*Math.PI);
    const rail=t=>{
      const edge=bow([0,.85+w*.14],[.88+w*.11,0],.105+arch)(t);
      const p=mix(outer(t),edge,w);
      const tension=Math.pow(Math.abs(2*t-1),5);
      return mix(p,t<.5?[0,.86+.13*w]:[.89+.1*w,0],tension);
    };
    const samples=sample(rail);
    rails.push(t=>along(samples,t));
    tie(rail,k===5?'anchor':'veil');
  }
  const lanes=Array.from({length:14},(_,i)=>(i+.18+random()*.64)/14);
  for(let k=0;k<5;k++){
    const next=lanes.map((t,i)=>clamp(t+(random()-.5)*.058+.014*Math.sin(i+style),.01,.99));
    for(let i=0;i<14;i++){
      const fork=(i+k*3)%4===1 && i<13;
      const a=rails[k](lanes[i]),b=rails[k+1](next[fork?i+1:i]);
      tie(bow(a,b,(random()-.5)*.23),i%3===0?'guy':'veil');
      lanes[i]=next[i];
    }
  }
  // Soften both openings with a scalloped silk cuff.
  for(const end of [0,1])for(let i=0;i<6;i++){
    tie(t=>lip(end,Math.PI*(1+(i+t)/6)),'cuff');
  }
  // Grow a small, sheltered side hammock inside the unused corner. Append
  // these courses so an existing 181-knot home keeps all its attachment IDs.
  const alcove=links.length;
  const left=[0,.245+random()*.045],right=[.242+random()*.035,0];
  tie(bow(left,right,.065),'anchor');
  tie(bow(left,right,.315),'guy');
  const edge=(side,t)=>along(detail[alcove+side].path,t);
  for(let i=0;i<5;i++){
    const t=(i+.4+random()*.2)/5;
    tie(bow(edge(0,t),i<2?[0,.03+.12*random()]:[.02+.1*random(),0],(random()-.5)*.17),'veil');
    tie(bow(edge(1,t),inner(.16+.65*t),.03+.06*random()),'guy');
  }
  for(let i=0;i<24;i++){
    const t=(i+.14+random()*.72)/24;
    tie(bow(edge(0,t),edge(1,clamp(t+(random()-.5)*.31,.01,.99)),.11*random()),'lace');
  }
  return {vertices,links,detail,pockets,tube,lip,style:['Gossamer','Scallop','Fern'][style]};
}
