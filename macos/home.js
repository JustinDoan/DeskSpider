import {crossesStrand} from './silk-web.js';

// This module is bundled in play.js's scope. The corner mesh is independent
// of replaceable WindowServer rectangles. Its topology is the save format:
// link indices never change meaning in v1. Each finished link is a checkpoint.
const habitat=(()=>{
  const corners=['bl','br','tl','tr'];
  let pattern=extendWeave(0),links=pattern.links;
  const n=links.length,mesh=[],dim=Array(4).fill(0),pressure=Array(4).fill(0);
  let patternSeed=null,lastLayout='',mends={},nextAccent=0;
  let mealAge=0,breaks={};
  function stage(){
    const names=['Shelter','Foundation','Expansion','Established home','Mature habitat'];
    const level=knots<5?0:knots<26?1:knots<76?2:knots<169?3:4;
    const name=knots===n?'Corner sanctuary':knots>181?'Side hammock':names[level];
    return {name:enabled||knots?name:'Waiting to build',style:pattern.style,
      count:knots-damage.size,total:n,damage:damage.size,food,level:level+1};
  }
  function journal(){
    const origin=cornerPoint(placeId,size)([0,0]);
    const trace=mesh.map(({nodes})=>nodes.flatMap(node=>[
      Math.round(200*Math.abs(node.x-origin.x)/size),
      Math.round(200*Math.abs(node.y-origin.y)/size)
    ]));
    return {...stage(),trace};
  }
  const xy=()=>({x:body.x+world.bodyWidth/2,y:body.y+world.bodyHeight/2});
  const dist=(a,b)=>Math.hypot(b.x-a.x,b.y-a.y);
  const cornerPoint=(corner,width)=>{
    const inset=typeof macInsets==='undefined'?{}:macInsets;
    const sx=corner[1]==='l'?1:-1,sy=corner[0]==='t'?1:-1;
    const x=sx===1?(inset.left||0)*world.scale:world.width-(inset.right||0)*world.scale;
    const y=sy===1?(inset.top||0)*world.scale:world.height-(inset.bottom||0)*world.scale;
    return ([u,v])=>({x:x+sx*(3+width*u),y:y+sy*(3+width*.78*v)});
  };
  let placeId=null,pinned=false,seed=0,knots=0,food=0,repairs=0;
  let repairing=false;
  let damage=new Set(),job=null,former=null,lastCut=null,points=[],size=0;
  let seconds=0,checkAt=0,moveAfter=0,force=false,readyAt=5,urgentAt=0;
  let tether=null,approach=null,caught=0,foodTrip=false,enabled=true;
  let delivering=false,fitPending=0,compact=false;
  const urgent=()=>[...damage].some(i=>i<5);
  const tube=t=>knots>=5 && points.length?cornerPoint(placeId,size)(pattern.tube(t,0)):null;
  const position=()=>points.length?cornerPoint(placeId,size)(pattern.tube(.5,0)):xy();
  function coverage(c){
    const point=cornerPoint(c,145*world.scale);
    let score=0;
    for(const knot of [[.25,.3],[.65,.35],[.4,.72],[.9,.1],[.1,.9]]){
      const {x,y}=point(knot);
      if(display.labels.some(r=>r.type==='box' && x>=r.x1*world.scale && x<=r.x2*world.scale &&
        y>=r.y1*world.scale && y<=r.y2*world.scale))score+=.2;
    }
    return score;
  }
  const bestCorner=()=>corners.reduce((a,b)=>pressure[corners.indexOf(b)]<pressure[corners.indexOf(a)]?b:a);
  function newStrand(index){
    const rest=pattern.detail[index].path.map(cornerPoint(placeId,size));
    const nodes=rest.map(({x,y},i)=>({x,y,ox:x,oy:y,pinned:i===0||i===10}));
    return {index,nodes,rest,opacity:1,shake:0};
  }
  function resize(){
    // All targets are relative to the same corner and shrink proportionally.
    // No shell/window refresh should erase knots or discard stored bundles.
    const safeWidth=world.width-(macInsets.left+macInsets.right)*world.scale;
    const safeHeight=world.height-(macInsets.top+macInsets.bottom)*world.scale;
    const room=Math.max(1,Math.min(world.width*.42,world.height*.56,safeWidth-8,(safeHeight-8)/.78));
    // Let the display settle before considering a rebuild. A compact hammock
    // can use the same topology, but needs new support anchors.
    if(room<world.bodyWidth*3.7 && !compact && knots>0){
      if(!fitPending)fitPending=seconds+2;
    }else{
      fitPending=0;
      if(room>=world.bodyWidth*3.7)compact=false;
    }
    // The side hammock grows inward and never stretches the original home.
    const growth=64*Math.min(1,knots/26)+24*clamp((knots-26)/(181-26),0,1);
    size=Math.min(room,220*world.scale,Math.max(world.bodyWidth*3.7,world.scale*(132+growth)));
    if(patternSeed!==seed){
      pattern=extendWeave(seed);links=pattern.links;patternSeed=seed;
    }
    const layout=[seed,placeId,size,knots,world.width,world.height,macInsets.top,macInsets.left,macInsets.right,macInsets.bottom,...damage].join('/');
    if(layout===lastLayout)return;
    lastLayout=layout;
    const transform=cornerPoint(placeId,size);
    points=pattern.vertices.map(transform);
    const previous=new Map(mesh.map(s=>[s.index,s]));
    mesh.length=0;
    for(let i=0;i<knots;i++)if(!damage.has(i))mesh.push(newStrand(i));
    // Preserve the strand identity used by a trapped fly and avoid a flash
    // of bright silk on every desktop scan.
    for(let i=0;i<mesh.length;i++){
      const s=previous.get(mesh[i].index);
      if(s){s.nodes=mesh[i].nodes;s.rest=mesh[i].rest;mesh[i]=s;}
    }
    refreshStrain();
    web.useCornerStrands(mesh);
  }
  let occluders=[];
  function map(){
    occluders=display.labels.filter(r=>r.type==='box' && r.id>0);
    corners.forEach((c,i)=>{dim[i]=coverage(c);});
    if(!placeId){
      pressure.splice(0,4,...dim);placeId=bestCorner();seed=Math.random()*500;
      if(macChecking)enabled=false;
    }
    if(!pressure.some(Boolean))pressure.splice(0,4,...dim);
    resize();
  }
  function relocate(c,reset=false,rebuild=false){
    if(c===placeId && !reset && !rebuild)return;
    former=!reset && mesh.length?{strands:mesh.slice(),until:seconds+18}:null;
    if(reset){food=0;delivering=false;mealAge=0;}
    placeId=c;moveAfter=seconds+300;job=approach=null;seed=Math.random()*500;
    knots=0;mends={};breaks={};damage.clear();readyAt=seconds+1;force=!reset;enabled=!reset;foodTrip=food>0;
    tether=null;lastCut=null;resize();
  }
  function watch(){
    const current=corners.indexOf(placeId);
    corners.forEach((c,i)=>{
      const near=cursor && dist(cursor,cornerPoint(c,145*world.scale)([.3,.4]))<120*world.scale;
      pressure[i]=pressure[i]*.985+.015*(dim[i]+(near?3:0));
    });
    const alt=bestCorner();
    if(enabled && !pinned && !job && !personality.sleeping && !personality.quiet &&
      seconds>moveAfter && pressure[current]>1.38 &&
      pressure[corners.indexOf(alt)]+.6<pressure[current])relocate(alt);
  }
  function walkTo(dest,speed=85){
    // Wall pins sit at the toes; keep the body's center inside the screen.
    const p=xy(),dx0=clamp(dest.x,world.bodyWidth/2,world.width-world.bodyWidth/2)-p.x;
    const dy0=clamp(dest.y,world.bodyHeight/2,world.height-world.bodyHeight/2)-p.y;
    const d=Math.hypot(dx0,dy0),stepSize=Math.min(d,speed*DT),t=d?stepSize/d:0;
    const dx=dx0*t,dy=dy0*t;
    body.x=clamp(body.x+dx,0,world.width-world.bodyWidth);
    body.y=clamp(body.y+dy,0,world.height-world.bodyHeight);
    Object.assign(body,{vx:dx/DT,vy:dy/DT,spiderFace:0,wall:0,spiderFlight:0,grounded:false,
      spiderOnSilk:true,spiderTying:false,spiderDragline:false,spiderBridgeSilk:false,
      spiderStride:((body.spiderStride||0)+stepSize/(world.bodyHeight*3.75))%1});
    if(Math.abs(dx)>.01)body.facing=Math.sign(dx);
    tether={from:position(),until:seconds+.05};
    return d<=speed*DT+.02;
  }
  function finish(){
    const {index}=job;
    if(job.renew){
      mends[index]=(mends[index]||0)+1;

    }else if(damage.delete(index)){
      delete breaks[index];
      repairs++;
      if(repairing && !damage.size)force=repairing=false;
      mends[index]=(mends[index]||0)+1;
    }else knots++;
    job=approach=tether=null;body.spiderTying=false;
    if(!damage.size && (knots===n || [5,26,76,94,169,181,193].includes(knots)))force=false;
    if(knots===n)nextAccent=seconds+300;
    const pause=knots<26?14:knots<76?24:knots<169?45:75;
    readyAt=seconds+(force || urgent() || knots<5 ? .3 : knots===181 || knots%5===0 ? pause : .9);
    resize();
    persist();
  }
  function planJob(){
    const busted=[...damage].sort((a,b)=>a-b)[0];
    const index=busted??knots;
    if(index>=n && !foodTrip){
      if(seconds<nextAccent || personality.quiet)return null;
      // Renew one embroidery strand at a time without increasing density.
      const accent=169+(Object.values(mends).reduce((a,b)=>a+b,0)*5+Math.floor(seed))%(n-169);
      return {index:accent,renew:true,stage:0,wait:0,started:seconds};
    }
    return {index,returning:foodTrip,stage:0,wait:0,started:seconds};
  }
  // Feed the existing hunter a corner goal first. A silk traverse after a
  // stalled approach keeps a dense or rearranged desktop from blocking home.
  function tick(now){
    seconds+=DT;
    if(food && !personality.sleeping && !personality.quiet)mealAge=Math.min(180,mealAge+DT);
    if(fitPending && seconds>=fitPending){
      compact=true;fitPending=0;relocate(placeId,false,true);
    }
    if(seconds>=checkAt){checkAt=seconds+1;watch();}
    if(former && seconds>=former.until)former=null;
    if(flies.caught>caught){
      delivering=foodTrip=enabled=true;
    }
    caught=flies.caught;
    if(!enabled || mode!=='roam' || web.carrying || lastCut ||
       (personality.sleeping && !urgent()) || seconds<urgentAt){
      approach=null;
      return false;
    }
    if(!job){
      const snack=food && mealAge>=180 && flies.hunger>=.35 && knots>=5 && !personality.quiet;
      if(!force && !urgent() && !foodTrip){
        if(personality.retreating)return false;
        // Let a hunt finish, but don't starve construction in a busy habitat.
        if(!snack && (seconds<readyAt || flies.fly && !personality.quiet && seconds<readyAt+10))return false;
      }
      job=snack && !force && !urgent() && !foodTrip
        ? {snack:true,stage:0,wait:2.2,started:seconds} : planJob();
      if(!job)return false;
    }
    const hub=position();
    if(job.stage===0 && dist(xy(),hub)>size*.75 && seconds-job.started<4 && !personality.quiet){
      approach=hub;
      return false;
    }
    approach=null;
    if(!job.stage){web.leaveTravel();clearRoute();job.stage=1;}
    if(!personality.quiet)flies.advance(world,body,false,web);
    web.advance(world,body,flies.fly,cursor);
    if(job.snack){
      if(walkTo(bundlePosition(food-1),100)){
        body.spiderWrapping=true;
        if((job.wait-=DT)<=0){
          body.spiderWrapping=false;food--;mealAge=0;flies.eat();job=tether=null;persist();
        }
      }
      return true;
    }
    if(job.returning){
      if(walkTo(hub,145)){
        if(delivering)food=Math.min(3,food+1);
        delivering=foodTrip=false;job=null;readyAt=Math.min(readyAt,seconds+.5);
      }
      return true;
    }
    const from=points[links[job.index][0]];
    if(job.stage===1){
      if(walkTo(from,135)){job.stage=2;job.wait=.16;job.bead=1;}
    }else if(job.stage===2){
      const path=pattern.detail[job.index].path;
      if(walkTo(cornerPoint(placeId,size)(path[job.bead]),68)){
        if(job.bead<10)job.bead++;
        else {
          body.spiderTying=true;job.wait-=DT;
          if(job.wait<=0)finish();
        }
      }
      if(tether)tether.from=from;
    }
    return true;
  }
  function action(id){
    if(id==='clear-web'){web.removeSilk();return;}
    if(id==='reset-home'){relocate(placeId,true);return;}
    if(id.startsWith('corner-')){
      const c=id.slice(7);pinned=corners.includes(c);
      if(pinned)relocate(c);
      return;
    }
    if(id==='repair' && !damage.size)return;
    if(id==='spin-web'||id==='repair'){
      if(mode!=='roam')changeControl('roam');
      repairing=id==='repair';enabled=force=true;readyAt=seconds;
    }
  }
  function cut(x,y,down){
    const p={x,y};
    web.dragPointer(world,p,down);
    const previous=lastCut;lastCut=down?p:null;
    if(!previous||!down)return;
    const dx=p.x-previous.x,dy=p.y-previous.y,length=dx*dx+dy*dy;
    let changed=false;
    for(let i=mesh.length-1;i>=0;i--){
      const s=mesh[i];
      if(!crossesStrand(previous,p,s,2.2*world.scale))continue;
      let nearest=Infinity;
      s.nodes.forEach(({x,y},j)=>{
        const u=length?clamp(((x-previous.x)*dx+(y-previous.y)*dy)/length,0,1):0;
        const d=Math.hypot(x-previous.x-u*dx,y-previous.y-u*dy);
        if(d<nearest){nearest=d;breaks[s.index]=j;}
      });
      damage.add(s.index);mesh.splice(i,1);
      changed=true;
      job=approach=tether=null;force=false;urgentAt=seconds+1;readyAt=seconds+8;
    }
    if(changed){lastLayout='';refreshStrain(true);}
  }

  // A local loss of tension propagates to nearby threads. Recompute the
  // footprint only when a strand breaks, is repaired, or changes layout.
  let holes=[];
  function refreshStrain(plucked=false){
    const at=cornerPoint(placeId,size);
    const lost=[...damage].map(i=>({...at(pattern.detail[i].path[breaks[i]??5]),index:i}));
    holes=lost.filter(p=>p.index<5);
    const r2=(.18*size)**2;
    for(const s of mesh){
      for(const p of s.rest){
        p.slack=0;
        for(const q of lost){
          const d2=(p.x-q.x)**2+(p.y-q.y)**2;
          if(d2<r2)p.slack=Math.max(p.slack,(1-d2/r2)**2);
        }
        if(plucked)s.shake=Math.max(s.shake,p.slack);
      }
    }
  }
  // Keep bead identity for trapped prey. A damped spring under each bead
  // lets the silk rebound once a foot moves on or a cut is mended.
  function shape(strand,t,dt,loads){
    const [a,b]=links[strand.index],p=points[a],q=points[b];
    const dx=q.x-p.x,dy=q.y-p.y,span=Math.hypot(dx,dy);
    const wave=Math.sin(t*29+strand.index)*strand.shake*1.8;
    const info=pattern.detail[strand.index];
    const generation=mends[strand.index]||0;
    const tension=generation ? 1+.35*Math.sin(seed+generation*2.3+strand.index) : 1;
    const sag=.004*span+.065*Math.sin(t*1.25+strand.index);
    const bend=(tension-1)*(info.kind==='cuff'?.22:.06);
    const drag=Math.exp(-13*dt),gravity=world.bodyHeight*.17;
    for(let i=0;i<=10;i++){
      const u=i/10,f=4*u*(1-u),node=strand.nodes[i];
      const p=strand.rest[i];
      let load=p.slack;
      for(const q of loads){
        const d2=(p.x-q.x)**2+(p.y-q.y)**2;
        if(d2<q.radius2)load+=q.mass*(1-d2/q.radius2)**2;
      }
      const target=gravity*Math.min(load,1.65);
      const offset=node.offset||0;
      node.speed=((node.speed||0)+dt*380*(target-offset))*drag;
      node.offset=offset+dt*node.speed;
      node.x=node.ox=p.x+f*(wave+dy*bend);
      node.y=node.oy=p.y+f*(sag+wave*.45-dx*bend+node.offset);
    }
    strand.shake*=Math.exp(-5*dt);
    const mid=strand.nodes[5];
    const covered=macFadeWeb && occluders.some(r=>r.type==='box'&&mid.x>=r.x1*world.scale&&mid.x<=r.x2*world.scale&&
      mid.y>=r.y1*world.scale&&mid.y<=r.y2*world.scale);
    strand.opacity+=((covered ? .62 : 1)-strand.opacity)*.085;
  }
  function stroke(nodes,alpha,weight=1,sag=0,outline=false){
    context.globalAlpha=alpha;
    context.strokeStyle='#c3e3e5';
    context.lineWidth=weight/view.scale;
    context.beginPath();
    nodes.forEach((p,i)=>context.lineTo(p.x,p.y+sag*Math.sin(Math.PI*i/(nodes.length-1))));
    if(outline){
      // Thin dark backing keeps pale silk readable over bright documents.
      context.strokeStyle='#173039';
      context.globalAlpha=alpha*.47;
      context.lineWidth=(weight+1.15)/view.scale;
      context.stroke();
      context.strokeStyle='#d3eef0';
      context.globalAlpha=alpha;
      context.lineWidth=weight/view.scale;
    }
    context.stroke();
  }
  // The lining survives a cut except directly around the torn seam. Keep the
  // same openings in the foreground and background layers of the retreat.
  function lining(alpha,front=false){
    if(knots<5 || holes.length===5)return;
    context.save();
    for(const h of holes){
      context.beginPath();context.rect(0,0,world.width,world.height);
      context.arc(h.x,h.y,size*.052,0,2*Math.PI);
      context.clip('evenodd');
    }
    alpha*=1-.16*holes.length;
    const at=cornerPoint(placeId,size);
    const point=(t,f)=>at(pattern.tube(t,f));
    const outer=point(.5,1),inner=point(.5,-1);
    const g=context.createLinearGradient(inner.x,inner.y,outer.x,outer.y);
    for(const [at,color] of [[0,'#50737c88'],[.18,'#c1d7da66'],[.5,'#e2f1ee33'],[.78,'#ebfbf68c'],[1,'#8cacae55']])g.addColorStop(at,color);
    context.globalAlpha=alpha;
    context.fillStyle=g;context.beginPath();
    for(const sign of [1,-1])for(let i=0;i<=32;i++){
      const p=point(sign>0?i/32:1-i/32,sign);context.lineTo(p.x,p.y);
    }
    context.closePath();context.fill();
    // Overlapping gauze courses keep the two walls visually distinct.
    for(let i=0;i<29;i++){
      const t=(i+.5)/30,drift=Math.sin(i*2.4+seed)*.07;
      const a=point(t,-1),b=point(clamp(t+drift,0,1),1),c=point(clamp(t+.075,0,1),0);
      context.beginPath();context.moveTo(a.x,a.y);context.quadraticCurveTo(c.x,c.y,b.x,b.y);
      context.lineWidth=.45/view.scale;context.strokeStyle='#e0f8fa';context.globalAlpha=alpha*.23;context.stroke();
    }
    if(front){
      for(const s of mesh){
        if(pattern.detail[s.index].kind==='wrap' && s.index%2)
          stroke(s.nodes,alpha*.48,.62);
      }
    }else for(const end of [0,1]){
      if(damage.has(end?3:0))continue;
      const p=point(end,0),r=size*.1;
      const shade=context.createRadialGradient(p.x,p.y,0,p.x,p.y,r);
      shade.addColorStop(0,'#102c36eb');shade.addColorStop(.7,'#355463ad');shade.addColorStop(1,'#e8fbf8aa');
      context.beginPath();
      for(let i=0;i<=32;i++){
        const q=at(pattern.lip(end,i*Math.PI/16));context.lineTo(q.x,q.y);
      }
      context.closePath();context.globalAlpha=alpha*.92;context.fillStyle=shade;context.fill();
      context.lineWidth=.8/view.scale;context.strokeStyle='#eefdfc';context.stroke();
    }
    context.restore();
  }
  function foreground(){
    if(!mesh.length || !view.scale || !personality.inside)return;
    lining(mesh[0].opacity*personality.inside*.73,true);
  }
  function droplet(p,r,alpha){
    const x=p.x,y=p.y+r*.55;
    context.globalAlpha=alpha;
    const g=context.createRadialGradient(x-r*.24,y-r*.42,0,x,y,r);
    g.addColorStop(0,'#eaffff');g.addColorStop(.38,'#96dbe89c');
    g.addColorStop(.72,'#35647ba6');g.addColorStop(1,'#d8faff');
    context.fillStyle=g;context.beginPath();context.arc(x,y,r,0,Math.PI*2);context.fill();
  }
  function bundlePosition(i){
    const pocket=pattern.pockets[i];
    const intact=knots>=pocket.first+6 && Array.from({length:6},(_,j)=>!damage.has(pocket.first+j)).every(Boolean);
    return cornerPoint(placeId,size)(intact?pocket.center:pattern.tube(.24+i*.24,-1));
  }
  let lastDraw=null;
  function draw(now){
    if(!points.length || !view.scale)return;
    context.save();
    context.lineCap='round';context.lineJoin='round';
    const u=1/view.scale,t=now/1000;
    if(former){
      const left=clamp((former.until-seconds)/18,0,1);
      for(const s of former.strands)stroke(s.nodes,left*.5,.75,(1-left)*12);
    }
    const hour=new Date().getHours(),dew=hour>=5&&hour<11;
    const loads=[],dt=lastDraw===null?1/60:clamp(t-lastDraw,0,.04);
    lastDraw=t;
    if(body && (body.spiderOnSilk || body.spiderTying)){
      loads.push({...xy(),radius2:(world.bodyHeight*1.6)**2,mass:1});
    }
    for(const f of flies.all??[]){
      if(f.trapped)loads.push({x:f.x,y:f.y,radius2:world.bodyHeight**2,mass:.5+.15*Math.sin(t*21)});
    }
    for(const s of mesh)shape(s,t,dt,loads);
    if(mesh.length)lining(mesh[0].opacity);
    for(const s of mesh){
      const {kind,gleam}=pattern.detail[s.index];
      const fine=kind==='wrap'||kind==='veil'||kind==='lace';
      const strong=kind==='rim'||kind==='anchor';
      const light=.5+.5*Math.sin(gleam*17+t*.64);
      const alpha=s.opacity*(kind==='wrap'?.13+light*.18:kind==='veil'?.4+light*.28:strong?.9:.66);
      stroke(s.nodes,alpha,strong?1.04:fine?.55:.76,0,kind!=='wrap' && kind!=='lace');
      if(kind!=='wrap' && (dew?gleam>.74:gleam>.96)){
        droplet(s.nodes[3+s.index%5],u*(1+gleam*.85),s.opacity*(.67+.3*light));
      }
    }
    if(tether?.until>=seconds)stroke([tether.from,xy()],.62,.8);
    for(let i=0;i<food;i++){
      const moving=foodTrip && !delivering;
      const p=moving?xy():bundlePosition(i);
      context.save();
      context.translate(p.x+(moving?i*4*u:0),p.y);context.rotate(-.52+.19*i);
      const scale=job?.snack && i===food-1 ? u*Math.sqrt(job.wait/2.2) : u;
      context.scale(scale,scale);
      const g=context.createLinearGradient(-3.2,0,3.2,0);
      g.addColorStop(0,'#526a70');g.addColorStop(.33,'#dfede6');g.addColorStop(.65,'#b2c1b6');g.addColorStop(1,'#42545d');
      context.fillStyle=g;context.globalAlpha=.94;
      context.beginPath();context.ellipse(0,0,3.2,5.6,0,0,Math.PI*2);context.fill();context.clip();
      for(let k=0;k<14;k++){
        const y=k*.83-5.4,f=(k%2?1:-1)*2.3;
        context.globalAlpha=.58;context.lineWidth=.54;context.strokeStyle='#effffc';context.beginPath();
        context.moveTo(-4,y-f);context.quadraticCurveTo(0,y+2,4,y+f);context.stroke();
      }
      context.restore();
    }
    context.restore();
  }
  function save(){
    return {version:1,corner:placeId,pinned,seed,knots,damage:[...damage],breaks:{...breaks},
      food,mealAge:Math.floor(mealAge),repairs,enabled,compact,mends:{...mends}};
  }
  function load(data){
    if(!data || data.version!==1 || !corners.includes(data.corner) ||
       !Number.isInteger(data.knots)||data.knots<0||data.knots>n||!Number.isFinite(data.seed)||
       !Array.isArray(data.damage)||data.damage.some(i=>!Number.isInteger(i)||i<0||i>=data.knots))return false;
    placeId=data.corner;pinned=!!data.pinned;seed=data.seed;knots=data.knots;
    mends={};breaks={};nextAccent=seconds+300;lastLayout='';
    for(const i of data.damage)if(Number.isInteger(data.breaks?.[i]))breaks[i]=clamp(data.breaks[i],0,10);
    for(let i=0;i<knots;i++)if(Number.isSafeInteger(data.mends?.[i])&&data.mends[i]>0)mends[i]=data.mends[i];
    compact=!!data.compact;enabled=data.enabled!==false;damage=new Set(data.damage);
    repairs=Number.isSafeInteger(data.repairs)?Math.max(0,data.repairs):0;
    food=clamp(data.food|0,0,3);
    mealAge=food && Number.isFinite(data.mealAge)?clamp(data.mealAge,0,180):0;
    foodTrip=delivering=force=repairing=false;
    moveAfter=seconds+300;job=approach=tether=former=null;
    if(world && display)map();
    return true;
  }
  return {
    map,tick,draw,foreground,action,cut,save,load,position,tube,walkTo,stage,journal,
    reach:()=>approach,
    status:()=>({...save(),damage:damage.size,busy:!!job}),
    get busy(){return !!job;},get urgent(){return urgent();},
    get food(){return food;},get repairs(){return repairs;}
  };
})();
