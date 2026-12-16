// In the playground's scope. Use its native locomotion and original pose atlas.
import {encodePounce} from './spider.js';
import {legJoints} from './mica-rig.js';

const personality=(()=>{
  let trust=0,energy=1,pets=0;
  let lastSample=null,stroke=null,petAt=-Infinity,frightAt=-Infinity;
  let clock=0,napEnd=0,wakeEnd=0,returnAt=null,docked=false,sleeping=false;
  let visitAfter=35,visit=null,curiousAfter=0,watch=null,ownAim=null;
  let holdUntil=0,mood='Roaming',peekUntil=0,nextPeek=0;
  let excursion=null,exploreAfter=15;

  let entrance=null,depth=0,exiting=false,atMouth=false;
  let groomAt=18,groomStart=null,seenCatch=0,observeAfter=9,observing=null;
  // Nine coarse areas remember successful hunts and interesting motion.
  // No window names, images or exact cursor locations are persisted.
  const haunts=Array(9).fill(0);
  const zone=(x,y)=>clamp(Math.floor(x*3/world.width),0,2)+3*clamp(Math.floor(y*3/world.height),0,2);
  function remember(x,y,weight){
    for(let i=0;i<9;i++)haunts[i]*=.94;
    const i=zone(x,y);
    haunts[i]=Math.min(1,haunts[i]+weight);
  }
  function save(){return {trust,energy,pets,haunts:haunts.slice()};}
  function load(data){
    if(!data)return;
    if(Array.isArray(data.haunts))for(let i=0;i<9;i++){
      haunts[i]=Number.isFinite(data.haunts[i])?clamp(data.haunts[i],0,1):0;
    }
    if(Number.isFinite(data.trust))trust=clamp(data.trust,0,1);
    if(Number.isFinite(data.energy))energy=clamp(data.energy,0,1);
    if(Number.isSafeInteger(data.pets))pets=Math.max(0,data.pets);
  }
  function steer(point){
    // Don't overwrite a home-building or user destination.
    if(aim && aim!==ownAim){ownAim=null;return;}
    aim=ownAim=point;
  }
  function cancelInterest(){
    visit=watch=excursion=observing=null;
    groomStart=null;
    steer(null);
  }
  function pointer(cx,cy,u,free){
    if(!cursor || macCutting){
      lastSample=stroke=null;
      return;
    }
    // Pointer samples arrive independently of the 144 Hz physics clock.
    if(cursor===lastSample?.point)return;
    const prev=lastSample;
    lastSample={point:cursor,time:clock};
    if(!prev || !free || clock-prev.time>.25){stroke=null;return;}
    const dt=Math.max(.016,clock-prev.time);
    const dx=cursor.x-prev.point.x,dy=cursor.y-prev.point.y;
    const speed=Math.hypot(dx,dy)/dt/u;
    const nearby=Math.hypot(cursor.x-cx,cursor.y-cy)/u;
    if(nearby<38 && speed>510+trust*220 && clock-frightAt>6 &&
       !macQuiet && mode==='roam' && !web.riding && body.grounded){
      // Briefly recoil. Never deduct trust for a fast pass.
      cancelInterest();
      frightAt=clock;
      stroke=null;
      step(world,body,JUMP | (cursor.x>cx?LEFT:RIGHT) | encodePounce(.31,.27));
      return true;
    }
    if(nearby>19 || speed>135){stroke=null;return;}
    if(!stroke || clock-stroke.time>.8)stroke={x:cursor.x,y:cursor.y,time:clock};
    const x=cursor.x-stroke.x,y=cursor.y-stroke.y;
    if(Math.hypot(x,y)<5*u)return;
    // Count two purposeful passes in opposite directions. Small jitters, a
    // straight crossing or moving the spider under a still cursor don't count.
    if(stroke.axis && x*stroke.axis.x+y*stroke.axis.y < -.65*Math.hypot(x,y)
        && clock-stroke.begin>.22 && clock-petAt>2.5){
      petAt=clock;
      pets++;
      trust=Math.min(1,trust+.035);
      stroke=null;
      cancelInterest();
      return;
    }
    const span=Math.hypot(x,y);
    stroke={x:cursor.x,y:cursor.y,axis:{x:x/span,y:y/span},
      time:clock,begin:stroke.begin??stroke.time};
    if(clock-frightAt>2)holdUntil=clock+.55;
  }

  function releaseNest(){
    entrance=returnAt=null;
    depth=0;
    atMouth=exiting=docked=sleeping=false;
    body.spiderOnSilk=false;
    spiderBrain.reset();
  }

  // Follow the curved tube in short segments. Reverse partway entries when
  // interrupted, or leave via the far opening after a complete rest.
  function crawl(out){
    const next=clamp(depth+(out?-1:1),0,12);
    const target=habitat.tube(entrance+(.5-entrance)*next/12);
    mood=out?'Emerging':'Tucking in';
    if(habitat.walkTo(target,world.bodyHeight*(out?2.8:2.1)))depth=next;
    return depth===(out?0:12);
  }

  function returnHome(cx,cy,nap,away){
    const nest=habitat.position();
    if(!nest)return false;
    if(returnAt===null){
      clearRoute();
      cancelInterest();
      returnAt=clock;
      web.leaveTravel();
    }
    exiting=false;
    const a=habitat.tube(0),b=habitat.tube(1);
    const gap=p=>Math.hypot(cx-p.x,cy-p.y);
    if(a && entrance===null)entrance=gap(a)<gap(b)?0:1;
    if(!a){entrance=null;depth=0;atMouth=false;}
    const destination=a?(entrance===0?a:b):nest;
    if(!atMouth){
      mood='Heading home';
      if(gap(destination)>105 && clock-returnAt<6){
        const goal={x:destination.x,y:destination.y+world.bodyHeight/2,coinWaypoint:true};
        step(world,body,spiderBrain.act(world,body,goal,positions,false));
        return true;
      }
      if(!habitat.walkTo(destination,96))return true;
      atMouth=!!a;
    }
    if(a && depth<12 && !crawl(false))return true;
    if(a && !habitat.walkTo(nest,44))return true;
    docked=true;
    if(!sleeping && nap && !away && napEnd<=clock)napEnd=clock+22;
    sleeping=away || clock<napEnd;
    mood=sleeping?'Sleeping':clock<wakeEnd?'Waking':macQuiet?'Quiet companion':'Resting';
    return true;
  }

  // Prefer a nearby special surface that also leaves a clear landing spot.
  // Re-evaluate ownership on each map so a hidden Dock never leaves a goal.
  function explore(cx,cy,u,perched){
    if(!excursion && perched && clock>=exploreAfter){
      exploreAfter=clock+18+Math.random()*28;
      let high=-Infinity;
      for(const edge of world.supports){
        if(!(edge.owner<0) || edge.at<world.bodyHeight || edge.max-edge.min<9*u)continue;
        const half=world.bodyWidth/2;
        const x=clamp((edge.min+edge.max)/2,half,world.width-half);
        const y=edge.at;
        const gap=Math.hypot(cx-x,cy-y)/u;
        if(gap<30 || gap>375 || y<cy-260*u)continue;
        const score=Math.random()-gap/540+haunts[zone(x,y)]*.8;
        if(score<=high)continue;
        high=score;
        excursion={x,y,id:edge.owner,until:clock+4,coinWaypoint:true};
      }
    }
    if(!excursion)return;
    const {x,y,id,until}=excursion;
    if(clock>until || !world.supports.some(e=>e.owner===id &&
      Math.abs(e.at-y)<u && x>=e.min-u && x<=e.max+u)){
      cancelInterest();
    }else if(perched && Math.hypot(cx-x,cy+world.bodyHeight/2-y)<18*u){
      peekUntil=clock+1.4;cancelInterest();
    }else{
      mood='Exploring';steer(excursion);
    }
  }

  function tick(now,weaving=false){
    clock+=DT;
    const u=world.bodyHeight/13,cx=body.x+world.bodyWidth/2,cy=body.y+world.bodyHeight/2;
    const idle=Math.max(0,macIdle||0),away=idle>=900;
    if(flies.caught>seenCatch){
      remember(cx,cy,.4);
      groomAt=clock+3;
    }
    seenCatch=flies.caught;
    const effort=weaving || habitat.busy || web.tying ? 1.6 :
      spiderBrain.hunt || !body.grounded && !body.spiderFace ? 2 :
      Math.hypot(body.vx,body.vy)>10*u ? 1.2 : .35;
    // Rest is simulated time. Closing the app never penalizes the spider.
    energy=clamp(energy+DT*(sleeping ? .036 : docked ? .005 : -effort/780),0,1);
    if(sleeping && (!away && clock>=napEnd || habitat.urgent)){
      sleeping=false;
      wakeEnd=clock+1.8;
    }
    const working=weaving || habitat.busy && (!sleeping || habitat.urgent);
    if(pointer(cx,cy,u,!sleeping && !working && !web.carrying && !web.riding)){
      mood='Startled';return true;
    }
    if(working){
      cancelInterest();
      if(returnAt!==null){
        entrance=returnAt=null;
        depth=0;
        atMouth=exiting=docked=sleeping=false;
      }
      mood='Tending silk';
      return weaving;
    }
    const nap=energy<.12 || clock<napEnd;
    const settle=macQuiet || idle>=300 || nap || clock<wakeEnd;
    if(settle && mode==='roam' && !web.carrying)return returnHome(cx,cy,nap,away);
    if(returnAt!==null){
      if(depth && habitat.tube(.5) && !web.carrying){
        if(!exiting && docked)entrance=1-entrance;
        exiting=true;docked=false;
        if(!crawl(true))return true;
      }
      releaseNest();
    }
    mood='Roaming';
    if(mode!=='roam' || pending || stepIndex<commands.length ||
       web.carrying || web.riding || web.building || flies.fly || macCutting){
      cancelInterest();
      mood=web.carrying?'Feeding':flies.fly?'Hunting':mode==='cursor'?'Following':'Exploring';
      return false;
    }
    const perched=body.grounded || body.spiderFace;
    if(perched && (clock-frightAt<1.1 || clock-petAt<1.55 || clock<holdUntil || clock<peekUntil)){
      mood=clock-frightAt<1.1?'Startled':clock-petAt<1.55?'Being petted':clock<peekUntil?'Peeking':'Curious';
      step(world,body,0);
      if(cursor)body.spiderLook=Math.sign(cursor.x-cx);
      return true;
    }
    // Pause at the top of an actual window corner to peek over the edge.
    if(clock>nextPeek && Math.abs(body.spiderFace)===1 && !visit && !watch){
      const edgeX=body.spiderFace===1?body.x+world.bodyWidth:body.x;
      if(world.clingEdges.some(e=>e.owner!=null && e.axis==='x' &&
         Math.abs(e.at-edgeX)<u && cy>e.min && cy<e.min+12*u)){
        peekUntil=clock+1.25;nextPeek=clock+35;
      }
    }
    if(!visit && cursor && clock>visitAfter && idle<90){
      const pause=idle>3;
      visitAfter=clock+(pause?24:65)+Math.random()*35;
      if(Math.random()<(pause?.35:.08)+trust*.48){
        const side=cx<cursor.x?-1:1;
        visit={x:clamp(cursor.x+side*(54-trust*32)*u,12,world.width-12),
          y:cursor.y,until:clock+3.6,start:cursor};
      }
    }
    if(visit){
      if(!cursor || clock>visit.until || Math.hypot(cursor.x-visit.start.x,cursor.y-visit.start.y)>42*u){
        cancelInterest();
      }else if(perched && Math.hypot(cx-visit.x,cy-visit.y)<24*u){
        holdUntil=clock+2;cancelInterest();
      }else{mood='Visiting';steer(visit);return false;}
    }
    // Sparse motion targets only. A short observation precedes a possible
    // chase, followed by a refractory period even if motion persists.
    if(macTarget && clock>curiousAfter && !watch &&
       Math.hypot(macTarget.x-cx,macTarget.y-cy)<200*u){
      watch={since:clock,pounce:Math.random()<.34};
      remember(macTarget.x,macTarget.y,.14);
      observing=groomStart=null;
      curiousAfter=clock+9+Math.random()*17;
    }
    if(watch){
      if(!macTarget || clock-watch.since>1.65){cancelInterest();return false;}
      if(clock-watch.since<.45 || !watch.pounce){
        mood='Watching';
        if(perched){
          step(world,body,0);
          body.spiderLook=Math.sign(macTarget.x-cx);
          return true;
        }
      }else{
        mood='Stalking';
        steer({x:macTarget.x,y:macTarget.y});
      }
    }else if(body.grounded && !excursion && !aim && !web.tying){
      // One front leg at a time. A passing insect or a pet interrupts the wash.
      if(clock>=groomAt){
        groomStart=clock;observing=null;
        groomAt=clock+36+Math.random()*34;
      }
      if(groomStart!==null){
        if(clock-groomStart<2.8){
          mood='Grooming';step(world,body,0);return true;
        }
        groomStart=null;
      }
      if(clock>=observeAfter && idle<90 && cursor){
        const interest=haunts[zone(cx,cy)];
        observeAfter=clock+16+Math.random()*24-interest*7;
        observing={until:clock+1.4+interest*1.2+trust*.7};
      }
      if(observing && cursor && clock<observing.until){
        mood='Watching';
        step(world,body,0);
        body.spiderLook=Math.sign(cursor.x-cx);
        return true;
      }
      observing=null;
      explore(cx,cy,u,perched);
    }else explore(cx,cy,u,perched);
    return false;
  }

  function pose(b,now){
    const tile=micaPose(b,now),orient=tile%8;
    if(b!==body)return tile;
    // The sprite sheet has eight contact orientations for each posture.
    // At home she is supported by silk and can rest clear of a hard floor.
    if(sleeping)return 16*8+Number(b.facing<0);
    if(docked){
      const waking=clock<wakeEnd;
      const row=waking?(wakeEnd-clock>1?20:11):[9,10,9,10,8,21,8,16][Math.floor(clock*4)%8];
      return (waking || clock%12<2?row:16)*8+Number(b.facing<0);
    }
    if(depth)return (Math.floor((b.spiderStride||0)*8)%8)*8+Number(b.facing<0);
    if(!b.grounded && !b.spiderFace)return tile;
    if(mood==='Grooming')return (Math.floor((clock-groomStart)*5)%2?10:9)*8+orient;
    if(mood==='Startled')return 12*8+orient;
    if(mood==='Peeking')return (peekUntil-clock>.7?12:21)*8+orient;
    if(mood==='Watching' || mood==='Curious')return 21*8+orient;
    if(mood==='Being petted')return (trust<.15?21:clock-petAt<.45?9:16)*8+orient;
    return tile;
  }

  // Keep the shared rig for travel. For a still, grounded spider, use the
  // same painter order, joint solver and texture with independently planted
  // feet. Tilt around the thorax instead of rotating the entire sprite.
  function rig(tile,now){
    if(depth || docked)return null;
    const normal=sampleMica(world,body,tile,now,web.contactNodes);
    const washing=mood==='Grooming' && groomStart!==null;
    if(!body.grounded || tile%8>1 || Math.abs(body.vx)>4 ||
       (!washing && mood!=='Watching' && mood!=='Curious'))return normal;
    const target=(watch && macTarget) || cursor;
    const age=washing?clock-groomStart:0;
    const phase=clamp(age/1.4%1,0,1);
    const lift=washing?Math.sin(Math.PI*phase)**2:0;
    const scrub=lift*Math.sin(phase*Math.PI*8);
    const direction=target?Math.atan2(target.y-body.y,Math.abs(target.x-body.x)+1):0;
    const pitch=washing?.07*lift+.025*scrub:direction*.15+.055*Math.sin(clock*4);
    const c=Math.cos(pitch),s=Math.sin(pitch);
    const torso=(x,y)=>({x:55+c*(x-55)-s*(y-49),y:49+s*(x-55)+c*(y-49)});
    const result=new Float32Array(150);
    let index=0;
    const point=({x,y})=>{result[index++]=tile%2?128-x:x;result[index++]=y;};
    for(let leg=0;leg<8;leg++){
      if(leg===4){point(torso(14,24));point(torso(94,24));point(torso(14,64));}
      const far=leg<4,pair=leg%4;
      const hip=torso([43,52,61,69][pair]+(far?2:0),far?47:50);
      const toe={x:[15,35,64,99][pair]+(far?7:0),y:far?75:77};
      if(washing && leg===(age<1.4?3:7)){
        toe.x+=(85-toe.x)*lift+3*scrub;
        toe.y+=(45-toe.y)*lift+6*scrub;
      }
      const joints=legJoints(hip,toe,pair);
      for(let k=0;k<3;k++){
        const a=joints[k],b=joints[k+1],dx=b.x-a.x,dy=b.y-a.y;
        const w=[5.4,3.7,2.1][k]*(far?.83:1)/Math.max(.01,Math.hypot(dx,dy));
        point({x:a.x+dy*w,y:a.y-dx*w});
        point({x:b.x+dy*w,y:b.y-dx*w});
        point({x:a.x-dy*w,y:a.y+dx*w});
      }
    }
    return result;
  }

  function draw(now){
    if(!sleeping && clock-petAt>.95)return;
    const h=world.bodyHeight,age=sleeping?(clock%4)/4:(clock-petAt)/.95;
    const pixels=sleeping?['1111','0010','0100','1111']:['01010','11111','11111','01110','00100'];
    const d=h/8,x=clamp(body.x+world.bodyWidth*.7,0,world.width-5*d);
    const y=body.y>h*1.6?body.y-h*(.55+age):body.y+h*(1.25+.75*age);
    context.save();
    context.globalAlpha=Math.sin(Math.PI*age)*.9;
    context.fillStyle=sleeping?'#c9e8ec':'#f19587';
    context.shadowColor='#32272888';context.shadowBlur=1;
    for(let j=0;j<pixels.length;j++)for(let i=0;i<pixels[j].length;i++)
      if(pixels[j][i]==='1')context.fillRect(x+i*d,y+j*d,d+.05,d+.05);
    context.restore();
  }
  return {tick,draw,pose,rig,save,load,
    get inside(){return depth/12;},
    get retreating(){return returnAt!==null && !!habitat.tube(.5);},
    get trust(){return trust;},get energy(){return energy;},get pets(){return pets;},
    get sleeping(){return sleeping;},get quiet(){return macQuiet;},get mood(){return mood;}};
})();
