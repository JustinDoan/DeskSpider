// Runs only with --check. Exercise the same AppKit menu and window scanner as normal use.
window.checkMica=async id=>{
  const send=value=>window.webkit.messageHandlers.mica.postMessage(value);
  const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const test=(condition,name)=>{if(!condition)throw Error(name);send('PASS '+name)};
  const fixture=()=>display?.labels.find(label=>label.id===id);
  const pixels=()=>{
    const data=context.getImageData(0,0,canvas.width,canvas.height).data;
    let count=0;
    for(let i=3;i<data.length;i+=4)if(data[i])count++;
    return count;
  };
  try{
    await wait(1600);
    const n=pixels();
    test(n>20 && n<canvas.width*canvas.height*.05 && micaRigImage.naturalWidth,'sprite and transparent canvas');
    const initial=fixture();
    test(initial && initial.x2-initial.x1===240,'new window');
    send('move');
    await wait(1300);
    test(fixture()?.x1===initial.x1+100,'window moved');
    const moved=fixture();
    send('close');
    send('show-geometry');
    await wait(1200);
    test(!fixture(),'window closed');
    test($('#show-geometry').checked,'edge display');
    send('show-geometry');
    send('pause');
    await wait(250);
    const x=body.x,y=body.y;
    await wait(500);
    test(window.paused && x===body.x && y===body.y,'pause');
    send('cursor');
    send('pause');
    await wait(300);
    test(mode==='cursor' && !window.paused,'follow and resume');
    // Use a predictable target even when the actual mouse is on another display.
    send('isolate');
    await wait(100);
    // Replay the measured motion without unrelated windows blocking the path.
    const replay=({id,x1,y1,x2,y2})=>desktop.map(display.width,display.height,[[id,x1,y1,x2,y2]]);
    replay(initial);
    const top=initial.y1*world.scale;
    body=place(world,{x:(initial.x1+initial.x2)*world.scale/2,y:top-12});
    for(let i=0;i<100 && !body.grounded;i++)step(world,body,0);
    test(body.grounded && Math.abs(body.y+world.bodyHeight-top)<.001,'lands on window');
    const oldX=body.x;
    replay(moved);
    test(body.grounded && Math.abs(body.x-oldX-100*world.scale)<.001,'rides moving ledge');
    replay({...moved,x2:moved.x2+80,y1:moved.y1+15});
    test(body.grounded && Math.abs(body.x-oldX-140*world.scale)<.01,'holds position on resized window');
    desktop.map(960,540,[[8,200,100,500,320]]);
    Object.assign(body,{grounded:false,spiderFace:1,x:200-world.bodyWidth,y:170});
    desktop.map(960,540,[[8,235,120,535,340]]);
    test(Math.abs(body.x+world.bodyWidth-235)<.01 && Math.abs(body.y-190)<.01,'rides vertical frame');
    Object.assign(body,{spiderFace:2,x:305,y:340});
    desktop.map(960,540,[[8,205,110,505,330]]);
    test(Math.abs(body.x-275)<.01 && Math.abs(body.y-330)<.01,'rides underside');
    desktop.map(1728,1117,[[ -2001,220,1050,268,1100,2]], [32,80,0,0]);
    desktop.action('respawn');
    const rim=(1117-80-32)*world.scale;
    const displayScale=Math.min(view.w/1728,view.h/1117);
    const verticalPadding=(view.h-1117*displayScale)/2;
    test(Math.abs(view.y-verticalPadding-32*displayScale)<.01,'menu bar excluded');
    test(Math.abs(body.y+world.bodyHeight-rim)<.01 &&
      world.supports.every(edge=>edge.at<=rim+.01),'spawn and destinations above Dock');
    for(let i=0;i<144;i++)step(world,body,RIGHT);
    test(body.x>world.width*.18 && body.y+world.bodyHeight<=rim+.01,'walks across Dock rim');
    desktop.map(960,540,[]);
    desktop.action('respawn');
    desktop.point(view.x+view.scale*world.width*.8,view.y+view.scale*world.height*.97);
    const start=body.x;
    await wait(1600);
    test(body.x>start+10,'moves toward cursor');
    desktop.point(view.x+100*view.scale,view.y+150*view.scale,0,false,-1,-1,200,150,true);
    desktop.point(view.x+180*view.scale,view.y+150*view.scale,0,false,-1,-1,200,150,false);
    test(macTarget && macLight,'drop and light cues');
    send('roam');
    send('release-fly');
    await wait(130);
    test(mode==='roam' && flies.fly,'roam and release fly');
    const flyX=flies.fly.x;
    await wait(250);
    test(flies.fly?.x!==flyX,'fly moves or is caught');
    desktop.action('pet-moth');desktop.action('pet-gnat');
    test(flies.full && flies.all.length===3 && flies.fly,'three concurrent insects');
    companion.drawTreat();
    send('respawn');
    await wait(150);
    test(!flies.fly && Math.abs(body.x-start)<60,'reset');
    send('spin-web');
    await wait(300);
    for(let i=0;i<144*90 && habitat.status().knots<5;i++){
      const t=performance.now()+i*1000/144;
      if(!macMovement(t))movement(t);
    }
    const saved=habitat.save();
    test(saved.knots>=5,'home built');
    for(const [height,boxes] of [[540,[[123,200,100,450,310]]],[520,[]],[540,[[124,200,100,450,310]]]]){
      desktop.map(960,height,boxes);
      test(habitat.status().knots===saved.knots,'home retained');
    }
    desktop.action('clear-web');
    test(habitat.save().knots===saved.knots,'clear travel only');
    desktop.action('reset-home');
    test(!habitat.status().knots && habitat.load(JSON.parse(JSON.stringify(saved))) &&
      habitat.status().knots===saved.knots,'restore from checkpoint');
    const legacy={...saved,knots:26,food:2};
    delete legacy.mends;
    test(habitat.load(legacy) && habitat.stage().count===26,'legacy home');
    for(const knots of [76,94,169,181]){
      const state={...legacy,knots};
      test(habitat.load(state) && habitat.stage().count===knots,'restore '+knots+' strands');
      habitat.draw(performance.now());
    }
    const mature=habitat.journal();
    test(mature.level===5 && mature.food===2 && mature.trace.length===181,'mature weave');
    // Cover the same corner, maximize, enter a full-screen Space, then restore.
    desktop.map(960,540,[],[24,45,0,0]);
    const screenPosition=()=>{
      const p=habitat.position();
      return {x:view.x+p.x*view.scale,y:view.y+p.y*view.scale};
    };
    const original=screenPosition();
    for(const [boxes,insets] of [
      [[[1,0,24,350,495]],[24,45,0,0]],
      [[[2,0,24,960,495]],[24,45,0,0]],
      [[[3,0,0,960,540]],[0,0,0,0]],
      [[],[24,45,0,0]]
    ]){
      desktop.map(960,540,boxes,insets);
      habitat.draw(performance.now());
      const p=screenPosition();
      test(Math.hypot(original.x-p.x,original.y-p.y)<.01 &&
        habitat.stage().count===181 && [...web.captureStrands()].filter(s=>s.index!=null).every(s=>s.opacity===1),
        'stable visible hammock through window change');
    }
    const [thread]=[...web.captureStrands()].filter(s=>s.index===170);
    const p=thread.nodes[5];
    const cutPoint=(x,y,down)=>desktop.cut(view.x+x*view.scale,view.y+y*view.scale,down);
    cutPoint(p.x-2,p.y-2,true);
    cutPoint(p.x,-1,true);
    cutPoint(p.x+2,p.y+2,true);
    cutPoint(p.x,-1,false);
    test(!habitat.save().damage.includes(170),'leaving the play area ends the cut stroke');
    habitat.cut(p.x-2,p.y-2,true);habitat.cut(p.x+2,p.y+2,true);habitat.cut(p.x,p.y,false);
    test(habitat.save().damage.includes(170),'outer stitch is cuttable');
    desktop.action('repair');
    for(let i=0;i<144*60 && habitat.stage().damage;i++){
      if(!macMovement(i*1000/144))movement(i*1000/144);
    }
    test(habitat.stage().count===181 && habitat.save().mends[170]>0,'reweave outer stitch');
    desktop.action('spin-web');
    const runUntil=(done,seconds)=>{
      for(let i=0;i<144*seconds && !done();i++){
        if(!macMovement(i*1000/144))movement(i*1000/144);
      }
    };
    runUntil(()=>habitat.stage().count>=193,60);
    test(habitat.stage().count===193,'extends existing mature nest');
    const expanded={...habitat.save(),knots:217,corner:'tr',pinned:true};
    desktop.map(960,540,[],[24,45,0,0],'screenA');
    test(habitat.load(expanded) && habitat.journal().trace.length===217,'restore side hammock');
    desktop.map(960,540,[],[24,45,0,0],'screenB');
    habitat.load({...expanded,corner:'bl'});
    desktop.map(960,540,[],[24,45,0,0],'screenA');
    test(habitat.save().corner==='tr' && habitat.stage().count===217,'display corner memory');
    desktop.quiet(true);
    desktop.action('pet-gnat');
    test(companion.journal().pending==='gnat' && personality.quiet,'quiet companion defers treat');
    macIdle=901;
    runUntil(()=>personality.sleeping,35);
    test(personality.sleeping && personality.inside===1,'sleeps inside retreat');
    habitat.draw(1500);habitat.foreground(1500);
    desktop.action('pet-cancel');
    macIdle=0;desktop.quiet(false);
    runUntil(()=>!personality.inside,15);
    test(!personality.sleeping && personality.inside===0,'leaves retreat');
    desktop.quiet(true);
    send('done');
  }catch(error){send('FAIL '+error.message)}
};
