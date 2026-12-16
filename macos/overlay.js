// Concatenated with the original playground module, so all features use the same world.
$('#show-route').checked=false;
let macQuiet=false,macIdle=0,macCutting=false,macTarget=null,macLight=null;
// Observe motion only. Never read drag contents or intercept the drop.
let dragOrigin=null,gesturePoint=null,gestureUntil=0;
function pointerMotion(down,scrolling){
  if(!cursor || macCutting || macQuiet || window.paused){
    dragOrigin=gesturePoint=null;
    return;
  }
  if(down && !dragOrigin)dragOrigin=cursor;
  const moved=dragOrigin && Math.hypot(cursor.x-dragOrigin.x,cursor.y-dragOrigin.y)>12*world.scale;
  if(scrolling || moved){
    gesturePoint=cursor;
    gestureUntil=performance.now()+(down?350:1600);
  }
  if(!down)dragOrigin=null;
}
let macInsets={top:0,bottom:0,left:0,right:0};
let macStarted=false,macChecking=false,macFadeWeb=false;
let homeMargins=null;
let macBounds={width:0,height:0,left:0,bottom:0,top:0};
function alignDesktop(){
  // The canvas covers the whole screen. Physics ends at the Dock's inner
  // edge so neither spawn points nor navigation goals can fall behind it.
  if(!world || !macBounds.width)return;
  view.scale=Math.min(view.w/macBounds.width,view.h/macBounds.height)/world.scale;
  view.x=(view.w-macBounds.width*world.scale*view.scale)/2+macBounds.left*world.scale*view.scale;
  view.y=(view.h-macBounds.height*world.scale*view.scale)/2+macBounds.top*world.scale*view.scale;
}
const postMica=value=>window.webkit.messageHandlers.mica.postMessage(value);
const homeActions=new Set(['spin-web','clear-web','repair','reset-home','corner-tl','corner-tr','corner-bl','corner-br','corner-auto']);
function macMovement(now){
  if(!macStarted || !world || !body)return true;
  companion.tick(now);
  const weaving=habitat.tick(now);
  return personality.tick(now,weaving) || weaving;
}
// Share the same fabric and food across displays, but remember where it fits.
let screenKey='',lastState='';
const placements=new Map();
function rememberCorner(){
  if(!screenKey)return;
  const {corner,pinned}=habitat.save();
  placements.set(screenKey,{corner,pinned});
}
function switchScreen(key){
  if(!key || key===screenKey)return;
  rememberCorner();
  screenKey=key;
  homeMargins=null;
  const location=placements.get(key);
  if(location)habitat.load({...habitat.save(),...location});
}
// Return a motion vector for the exact edge under Mica's feet. Preserve
// fractional position along the edge when the owner is resized.
function windowRide(labels){
  if(body.spiderOnSilk || (!body.grounded && !body.spiderFace))return null;
  const face=body.grounded?0:body.spiderFace;
  const vertical=Math.abs(face)===1;
  const w=world.bodyWidth,h=world.bodyHeight,u=world.scale;
  const along=vertical?body.y+h/2:body.x+w/2;
  const across=vertical?body.x+(face>0?w:0):body.y+(face===2?0:h);
  const normal=vertical?(face>0?'x1':'x2'):(face===2?'y2':'y1');
  const a=vertical?'y1':'x1',b=vertical?'y2':'x2';
  const half=(vertical?h:w)/2;
  const old=display.labels.find(r=>r.id>0 && Math.abs(r[normal]*u-across)<.01 &&
    along+half>r[a]*u && along-half<r[b]*u);
  const next=old && labels.find(r=>r.id===old.id);
  if(!next)return null;
  const fraction=(along/u-old[a])/(old[b]-old[a]);
  const tangent=(next[a]+fraction*(next[b]-next[a]))*u-along;
  const delta=(next[normal]-old[normal])*u;
  return {owner:old.id,dx:vertical?delta:tangent,dy:vertical?tangent:delta,cling:!!face};
}
function persist(force=false){
  if(!macStarted || macChecking || !world)return;
  rememberCorner();
  const data=JSON.stringify({version:1,placements:[...placements].slice(-16),home:habitat.save(),personality:personality.save(),companion:companion.save()});
  if(force || data!==lastState){
    postMica((force?'resetSave:':'save:')+data);
    lastState=data;
  }
}
window.desktop = {
  fadeWeb(value){macFadeWeb=value},
  init(state,checking,quiet,fade=false){
    macFadeWeb=fade;
    macChecking=checking;
    macQuiet=quiet;
    if(state?.version===1){
      if(Array.isArray(state.placements))for(const entry of state.placements.slice(-16)){
        if(!Array.isArray(entry))continue;
        const [id,loc]=entry;
        if(typeof id==='string' && ['tl','tr','bl','br'].includes(loc?.corner))
          placements.set(id,{corner:loc.corner,pinned:!!loc.pinned});
      }
      if(state.home)habitat.load(state.home);
      if(state.personality)personality.load(state.personality);
      if(state.companion)companion.load(state.companion);
    }
    macStarted=true;
  },
  map(width,height,boxes,insets=[0,0,0,0],key=""){
    switchScreen(key);
    const [top,bottom,left,right]=insets;
    // A full-screen Space can hide the Dock and menu bar. Let the physics
    // area expand, but leave the home anchored in desktop coordinates.
    const fullscreen=boxes.some(([id,x,y,r,b])=>id>0 && x<=1 && y<=1 && r>=width-1 && b>=height-1);
    if(!homeMargins || width!==macBounds.width || height!==macBounds.height ||
       (!fullscreen && (top>0 || bottom>0 || left>0 || right>0))){
      homeMargins={top,bottom,left,right};
    }
    macBounds={width,height,left,bottom,top};
    const screenWidth=width;
    width-=left+right;
    height-=bottom+top;
    macInsets={top:Math.max(0,homeMargins.top-top),bottom:Math.max(0,homeMargins.bottom-bottom),
      left:Math.max(0,homeMargins.left-left),right:Math.max(0,homeMargins.right-right)};
    const labels=[];
    for(const [id,x1,y1,x2,y2,kind] of boxes){
      const l=clamp(x1-left,0,width),r=clamp(x2-left,0,width);
      const t=clamp(y1-top,0,height),b=clamp(y2-top,0,height);
      // Dock icons can serve as destinations along the rim. Don't create
      // vertical walls or a second floor under the real desktop boundary.
      if(id<=-2000 && id>-1000000 && bottom && y1-top>=height && r>l){
        labels.push({id,type:'floor',x1:l,x2:r,y1:height,y2:height});
        continue;
      }
      if((kind!==3 && r<=l) || (kind!==1 && b<=t) ||
         (kind===3 && (x1<=left || x1>=screenWidth-right)) ||
         (kind===1 && (y1<=top || y1-top>=height)))continue;
      labels.push({id,x1:l,y1:t,x2:r,y2:b,type:kind===1?'floor':kind===3?'wall':'box',
        mode:'enter',sides:['top','right','bottom','left']});
    }
    revision++;
    if(!display){
      web.clear();
      coins.items=[];
      installScene({width,height,labels,name:'Mac',tip:'',badge:''});
    }else{
      clearRoute();
      const resized=display.width!==width || display.height!==height;
      const ride=resized?null:windowRide(labels);
      Object.assign(display,{width,height,labels});
      world=buildWorld(labels,width,height,character);
      body=fitBody(world,body,ride);
      positions=supportPoints(world,62);
      coins.mapChanged();
      if(resized)refreshViewport();
    }
    alignDesktop();
    world.preserveSilk=true;
    habitat.map();
  },
  point(x,y,idle=0,cutting=false,tx=-1,ty=-1,lx=-1,ly=-1,down=false,scrolling=false){
    macIdle=idle;macCutting=cutting;
    cursor=canvasPoint({clientX:x,clientY:y},true);
    pointerMotion(down,scrolling);
    macLight=lx<0?null:canvasPoint({clientX:lx,clientY:ly},true);
    macTarget=gesturePoint && performance.now()<gestureUntil?gesturePoint:
      tx<0?null:canvasPoint({clientX:tx,clientY:ty},true);
  },
  cut(x,y,down){
    if(!world)return;
    const p=canvasPoint({clientX:x,clientY:y});
    if(p && down)habitat.cut(p.x,p.y,true);
    else {
      habitat.cut(0,0,false);
      persist();
    }
  },
  quiet(value){macQuiet=value;if(value && mode!=='roam')changeControl('roam')},
  action(id){
    if(!world)return;
    if(id==='roam'||id==='cursor')changeControl(id);
    else if(id==='pause')window.paused=!window.paused;
    else if(homeActions.has(id))habitat.action(id);
    else if(id==='release-fly')companion.action('pet-fly');
    else if(id.startsWith('pet-'))companion.action(id);
    else if(['respawn','show-geometry'].includes(id))$('#'+id).click();
    persist(id==='reset-home');
  },
  journal(){postMica('journal:'+JSON.stringify(companion.journal()))},
  persist(){persist()}
};
setInterval(()=>persist(),4000);
