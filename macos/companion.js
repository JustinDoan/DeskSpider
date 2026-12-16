// Mac-only extension of the playground. Never serialize the world, coordinates,
// visual observations, or text from the desktop into the journal.
import {encodePounce as visitorPounce} from './spider.js';

const companion=(()=>{
  const treats=['fly','gnat','moth','cricket'];
  const coats={
    mica:['Original','#a66f44'],
    frost:['Frost','#7c989d'],
    ginger:['Ginger','#da7645'],
    peacock:['Peacock','#127f83'],
    pollen:['Pollen','#d99916']
  };
  const trimmings={bare:'None',bow:'Rose bow',flower:'Daisy'};
  const milestones=[
    ['bow','A first catch','Look for a little pair of wings.',()=>stats.catches>=1],
    ['pollen','A hundred springs','Watch her push off from a ledge.',()=>stats.jumps>=100],
    ['flower','A familiar hand','Gentle strokes make a difference.',()=>personality.trust>=.65],
    ['peacock','A seasoned hunter','The pantry has seen many visitors.',()=>stats.catches>=25]
  ];
  const stats={catches:0,jumps:0,distance:0,visits:0,treats:0};
  const discoveries={};
  let coat='mica',trim='bare',pending='',guest=null;
  let lastX,lastY,lastFlight=0,lastCount=0,lastRepair=0;
  let nextGuest=240+Math.random()*240,scan=0,notes=[];
  const noteTypes=['catch','visit','pet','repair','gift','meet','reward'];
  const natural=n=>Number.isFinite(n)?Math.max(0,Math.min(n,Number.MAX_SAFE_INTEGER)):0;
  function note(type,item=''){
    const at=Date.now();
    if(notes.some(entry=>entry.type===type && type!=='reward' && at-entry.at<90000))return;
    notes.unshift({type,item,at});
    notes.length=Math.min(notes.length,24);
  }
  const unlocked=id=>!milestones.some(m=>m[0]===id)||!!discoveries[id];
  function save(){
    return {stats:{...stats},discoveries:{...discoveries},notes:notes.slice(),coat,trim,nextGuest,hunger:Math.round(flies.hunger*100)/100};
  }
  function load(data){
    if(!data)return;
    flies.restore(data.hunger);
    for(const k in stats)stats[k]=natural(data.stats?.[k]);
    for(const [id] of milestones)discoveries[id]=natural(data.discoveries?.[id]);
    if(Object.hasOwn(coats,data.coat)&&unlocked(data.coat))coat=data.coat;
    if(Object.hasOwn(trimmings,data.trim)&&unlocked(data.trim))trim=data.trim;
    nextGuest=clamp(natural(data.nextGuest)||nextGuest,10,2400);
    if(Array.isArray(data.notes)){
      notes=data.notes.filter(n=>n&&noteTypes.includes(n.type)&&natural(n.at)>0&&
        typeof n.item==='string'&&n.item.length<30).slice(0,24);
    }
    lastCount=flies.caught;
    lastRepair=habitat.repairs||0;
  }

  function action(id){
    if(!id.startsWith('pet-'))return false;
    const name=id.slice(4);
    if(treats.includes(name)){
      pending=name;
      offer();
    }else if(name==='cancel')pending='';
    else if(unlocked(name)){
      if(Object.hasOwn(coats,name))coat=name;
      if(Object.hasOwn(trimmings,name))trim=name;
    }
    return true;
  }

  // Queue one treat if all three insect slots are occupied. Keep the simulation's own
  // spawn, collision, web capture, and catch machinery for every insect.
  function offer(){
    if(!pending||!world||!body||flies.full||web.carrying||macQuiet||
       personality.sleeping||mode!=='roam'||window.paused)return;
    if(!flies.release(world,body,pending==='fly'?'':pending))return;
    stats.treats++;
    note('gift',pending);
    pending='';
  }
  function steer(f){
    if(f.trapped||!f.kind)return;
    const t=f.age,p=f.phase,u=world.bodyHeight/13;
    // Gently relocate the centre of flight. The physics engine still owns
    // contact with obstacles and the moving silk under each insect.
    const lure=f.kind==='gnat'?cursor:f.kind==='moth'?macLight:null;
    if(lure){
      const dx=lure.x-f.homeX,dy=lure.y-f.homeY;
      const reach=(f.kind==='gnat'?54:34)*u*DT;
      const rate=Math.min(DT*1.6,reach/Math.max(1,Math.hypot(dx,dy)));
      f.homeX=clamp(f.homeX+dx*rate,8*u,world.width-8*u);
      f.homeY=clamp(f.homeY+dy*rate,8*u,world.height-8*u);
    }
    if(f.kind==='cricket'){
      const floor=world.supports.find(e=>e.min<=f.x&&f.x<=e.max&&
        e.at-f.y>=2.45*u&&e.at-f.y<3.6*u);
      if(floor&&f.vy>=0){
        f.vx*=.75; f.vy=0;
        if(t>=f.hop){
          f.vy=-u*(170+Math.random()*90);
          f.vx=(f.x<60?1:f.x>world.width-60?-1:Math.sign(Math.cos(t+p)))*u*110;
          f.hop=t+1+Math.random();
        }
      }else f.vy=Math.min(f.vy+DT*world.gravity,280*u);
      // Cancel the shared flight controller's spring for a ballistic jump.
      f.homeX=f.x-u*(43*Math.sin(1.37*(t+DT)+p)+12*Math.sin(3.8*(t+DT)+p))+f.vx*5/16;
      f.homeY=f.y-u*(18*Math.sin(1.92*(t+DT)+p)+5*Math.cos(4.2*(t+DT)))+f.vy*5/16;
    }else if(f.kind==='gnat'){
      const drag=Math.exp(-12*DT);
      f.vx*=drag;f.vy=f.vy*drag+DT*u*145*Math.sin(t*17);
    }else{
      f.vy+=DT*u*360*Math.sin(t*6+p);
      f.vx+=DT*u*110*Math.cos(t*3);
    }
  }
  const insects={
    gnat:['#eefefe','#658da5','#202437','#efb650'],
    cricket:['#ddf1ab','#7fa442','#263826','#ffc968'],
    moth:['#fff1d6','#d99a68','#633858','#f6c963']
  };
  function pixels(c,rows,colors){
    rows.forEach((row,y)=>{
      for(let x=0;x<row.length;x++)if(row[x]!=='.'){
        c.fillStyle=colors[Number(row[x])-1];c.fillRect(x,y,1,1);
      }
    });
  }
  function drawTreat(){
    for(const f of flies.all){
      if(f.kind)drawInsect(f);
      else if(f!==flies.fly){
        const u=world.bodyHeight/13;
        context.save();
        context.translate(f.x,f.y);context.scale(f.vx<0?-u:u,u);
        context.translate(-5,-3);
        pixels(context,flyRows(f).map(row=>row.replaceAll('0','.')),flyColors.slice(1));
        context.restore();
      }
    }
    // Let the built-in fly renderer handle its original sprite.
    return !!flies.fly?.kind;
  }
  function drawInsect(f){
    const flap=Math.sin(f.age*(f.kind==='gnat'?52:34))>0;
    const rows=f.kind==='gnat'?[flap?'11..11':'..11..','..22..','.3334.','..3.3.']:
      f.kind==='moth'? [flap?'111......111':'............','1221.33.1221',
        '.2421331242.','.1224334221.','..11333311..','...2.33.2...']:
      ['.........2.2','...33....32.','..212222234.','.3222112233.','3...32233...',
        f.vy<0?'..3...3..3..':'.3...3...3..'];
    const u=world.bodyHeight/13;
    context.save();
    context.translate(f.x,f.y);context.scale(f.vx<0?-u:u,u);
    context.translate(-rows[0].length/2,-rows.length/2);
    pixels(context,rows,insects[f.kind]);
    context.restore();
  }

  // Recolor only opaque paint. The same mapping is used on the walking rig
  // and on static poses, with a single cached variant per source texture.
  const tinted=new WeakMap();
  function art(source,variant=coat){
    if(variant==='mica'||!source.naturalWidth)return source;
    const cached=tinted.get(source);
    if(cached?.variant===variant)return cached.canvas;
    const surface=document.createElement('canvas');
    surface.width=source.naturalWidth;surface.height=source.naturalHeight;
    const c=surface.getContext('2d');
    c.drawImage(source,0,0);
    const image=c.getImageData(0,0,surface.width,surface.height),d=image.data;
    const rgb=parseInt(coats[variant][1].slice(1),16);
    const base=[rgb>>16,(rgb>>8)&255,rgb&255];
    for(let i=0;i<d.length;i+=4){
      if(!d[i+3])continue;
      const brightness=(.3*d[i]+.59*d[i+1]+.11*d[i+2])/255;
      if(brightness<.085)continue;
      const hue=variant==='peacock'&&brightness>.58?[252,116,60]:base;
      const shade=Math.min(1,brightness*1.85),light=Math.max(0,(brightness-.54)/.46);
      for(let j=0;j<3;j++)d[i+j]=hue[j]*shade*(1-light)+255*light;
    }
    c.putImageData(image,0,0);
    tinted.set(source,{variant,canvas:surface});
    return surface;
  }

  function accessory(b,now){
    if(trim==='bare')return;
    const tile=micaPose(b,now),{x,y,unit}=micaPlacement(world,b,tile);
    const orient=tile%8, wall=orient>=4;
    const theta=wall?(orient>=6?-Math.PI/2:Math.PI/2):orient>=2?Math.PI:0;
    const front=(orient%2?-1:1)*(wall?orient>=6?1:-1:orient>=2?-1:1);
    context.save();
    context.translate(x+64*unit,y+64*unit);
    context.rotate(theta);
    context.scale(unit*front*3,unit*3);
    context.translate(-.6,-16);
    if(trim==='flower')pixels(context,['..111..','1.111.1','1114411','1144411','1114411','1.111.1','..111..'],['#fff1d5','','','#f1aa32']);
    else pixels(context,['33.....33','3223.3223','321232123','322212223','333232333','..23.32..'],['#ffdfca','#e37179','#902f4b']);
    context.restore();
  }

  // The returning visitor uses the same collision map as Mica. She enters
  // and exits on a silk line, and turns to greet Mica if their paths cross.
  function advanceGuest(){
    if(macQuiet||personality.sleeping){
      if(guest){guest=null;nextGuest=120;}
      return;
    }
    if(!guest){
      nextGuest-=DT;
      if(nextGuest>0)return;
      const x=clamp(body.x+world.bodyWidth/2+(body.x>world.width/2?-1:1)*120,20,world.width-20);
      guest={b:place(world,{x,y:world.bodyHeight}),age:0,met:false,
        anchor:x,wait:1.5,dir:1};
      stats.visits++;note('visit');
      nextGuest=900+Math.random()*900;
    }
    const g=guest,b=g.b;
    g.age+=DT;
    if(g.age<2){
      b.y=Math.min(world.height*.28,g.age*65);
      b.spiderDragline=true;
      return;
    }
    if(g.age>25){
      if(!g.exiting){g.exiting=true;g.anchor=b.x+world.bodyWidth/2;}
      b.spiderDragline=true;b.y-=DT*125;
      if(b.y< -world.bodyHeight)guest=null;
      return;
    }
    b.spiderDragline=false;
    const dx=body.x-b.x,dy=body.y-b.y;
    const near=Math.hypot(dx,dy)<world.bodyWidth*2.6;
    if(near&&!g.met){
      g.met=true;note('meet');g.wait=2;
    }
    if(near&&g.age<18){
      b.spiderWatching=true;b.spiderLook=Math.sign(dx);
      if(body.grounded&&!flies.fly&&!body.spiderTying&&Math.abs(body.vx)<2){
        body.spiderLook=-Math.sign(dx);body.spiderWatching=true;
      }
    }else{b.spiderWatching=false;b.spiderLook=0;}
    const seek=g.age<18&&!near;
    g.wait-=DT;
    let command=0;
    if(g.wait<=0){
      g.dir=seek?Math.sign(dx):Math.random()<.5?-1:1;
      g.wait=.9+Math.random()*1.6;
      if((b.grounded||b.spiderFace)&&!near&&Math.random()<.55)command|=JUMP|visitorPounce(.26,.38);
    }
    if(!near||g.age>=18)command|=g.dir>0?RIGHT:LEFT;
    if(b.spiderFace&&dy<0)command|=CLIMB;
    step(world,b,command);
    b.x=clamp(b.x,0,world.width-world.bodyWidth);
    b.y=clamp(b.y,0,world.height-world.bodyHeight);
  }
  function draw(now){
    if(!world||!body)return;
    accessory(body,now);
    if(!guest||macQuiet||personality.sleeping)return;
    const sheet=micaSheets.find(s=>s.size===64);
    if(!sheet?.image.naturalWidth)return;
    const g=guest,b=g.b,tile=micaPose(b,now),{x,y,unit}=micaPlacement(world,b,tile);
    context.save();
    if(b.spiderDragline){
      context.strokeStyle='#c2ded6';context.lineWidth=.55;
      context.beginPath();context.moveTo(g.anchor,0);context.lineTo(g.anchor,b.y+world.bodyHeight*.55);context.stroke();
    }
    context.imageSmoothingEnabled=false;
    context.translate(x+64*unit,y+78*unit);context.scale(unit*.82,unit*.82);
    context.drawImage(art(sheet.image,'frost'),(tile%8)*64,Math.floor(tile/8)*64,64,64,-64,-78,128,128);
    context.restore();
  }

  let previousPets=null;
  function tick(){
    if(!world||!body)return;
    const flight=body.spiderFlight||0;
    if(flight>lastFlight+.5)stats.jumps++;
    lastFlight=flight;
    if(lastX!=null){
      const distance=Math.hypot(lastX-body.x,lastY-body.y);
      if(distance<world.bodyWidth)stats.distance+=distance/world.bodyWidth;
    }
    lastX=body.x;lastY=body.y;
    if(flies.caught>lastCount){
      stats.catches+=flies.caught-lastCount;
      note('catch',flies.lastCatch);
    }
    lastCount=flies.caught;
    if(!macQuiet&&!personality.sleeping)flies.digest();
    advanceGuest();
    scan-=DT;
    if(scan>0)return;
    scan=.4;
    offer();
    if(previousPets!==null&&personality.pets>previousPets)note('pet');
    previousPets=personality.pets;
    if(habitat.repairs>lastRepair)note('repair');
    lastRepair=habitat.repairs||0;
    for(const [key,, ,met] of milestones){
      if(!discoveries[key]&&met()){
        discoveries[key]=Date.now();
        note('reward',key);
      }
    }
  }

  function journal(){
    const available=Object.entries(coats).filter(([k])=>unlocked(k));
    const options=Object.entries(trimmings).filter(([k])=>unlocked(k));
    return {
      home:habitat.journal(),coat,trim,coats:available,trimmings:options,notes:notes.slice(0,12),
      milestones:milestones.map(([id,label,hint])=>discoveries[id]?
        {label,reward:coats[id]?.[0]||trimmings[id],at:discoveries[id]}:{hint}),
      stats:{...stats,distance:Math.floor(stats.distance),repairs:habitat.repairs||0},
      mood:window.paused?'Paused':macQuiet?'Quiet companion':personality.sleeping?'Asleep':personality.mood||'Exploring',
      trust:personality.trust<.2?'Cautious':personality.trust<.5?'Curious':personality.trust<.8?'Familiar':'Trusting',
      insects:flies.all.map(f=>f.kind||'fly'),hunger:flies.hunger,
      pending,prey:flies.fly?.kind||(flies.fly?'fly':''),busy:web.carrying,
      resting:window.paused||macQuiet||personality.sleeping||mode!=='roam'
    };
  }
  return {tick,draw,art,drawTreat,steer,save,load,action,journal};
})();
