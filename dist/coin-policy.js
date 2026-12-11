import {step, firstContact, LEFT, RIGHT, CUT_JUMP, CLIMB, JUMP, SPRINT} from './runner.js';
import {touchesCoin} from './coins.js';

export function policyObservation(world,body,coin) {
  const x=body.x+world.bodyWidth/2,y=body.y+world.bodyHeight/2;
  const sign=coin.x>=x?1:-1, dx=Math.abs(coin.x-x),dy=coin.y-y;
  const f=[Math.min(2,dx/200),Math.max(-2,Math.min(2,dy/150)),Math.min(1,dx/50),
    Math.max(-1,Math.min(1,dy/50)),body.vx*sign/world.speed,body.vy/world.jump,
    +body.grounded,body.wall*sign,body.coyote/.08,body.lock/.14,
    (sign>0?x:world.width-x)/world.width,y/world.height];
  for(const [rx,ry] of [[120,0],[-120,0],[0,-155],[0,155],[90,-90],[-90,-90],[90,90],[-90,90],[210,-45],[-210,-45]]){
    f.push(firstContact(world,body,rx*sign,ry)?.time??1);
  }
  const goalView={x:coin.x-world.bodyWidth/2,y:coin.y-world.bodyHeight/2};
  for(const [rx,ry] of [[90,0],[-90,0],[0,100],[0,-100]])f.push(firstContact(world,goalView,rx*sign,ry)?.time??1);
  return f;
}

// Horizontal runway available at the feet, including the short grace period
// after leaving a ledge. Resolve adjoining edges on the same row as one span.
export function runwayObservation(world,b,coin) {
  const f=policyObservation(world,b,coin),cx=b.x+world.bodyWidth/2,feet=b.y+world.bodyHeight;
  const dir=coin.x>=cx?1:-1;
  let left=Infinity,right=-Infinity;
  for(const s of world.supports){
    if(Math.abs(s.at-feet)>3 || cx<s.min-24 || cx>s.max+24)continue;
    left=Math.min(left,s.min);right=Math.max(right,s.max);
  }
  const cap=v=>Math.max(-1,Math.min(1,v));
  const ahead=dir===1?right-cx:cx-left,behind=dir===1?cx-left:right-cx;
  f.push(cap(ahead/50),cap(behind/50),cap(ahead/190),cap(behind/190),
    Math.abs(b.vx)/world.speed,Math.min(1,Math.abs(coin.x-cx)/550));
  return f;
}

export function wallObservation(world,b,coin) {
  const f=runwayObservation(world,b,coin),cx=b.x+world.bodyWidth/2,feet=b.y+world.bodyHeight;
  const toward=coin.x>=cx?1:-1,clip=x=>Math.max(-1.5,Math.min(1.5,x));
  for(const dir of [toward,-toward]){
    let closest=Infinity, top=0,bottom=0;
    for(const [l,t,r,d] of world.solids){
      const distance=dir*(dir===1?l-cx:r-cx)-world.bodyWidth/2;
      if(distance<-.01 || distance>=closest || t>feet+80 || d<feet-215)continue;
      closest=distance;top=t;bottom=d;
    }
    f.push(clip(closest/210),clip((top-feet)/160),clip((bottom-feet)/160),Number(closest<Infinity));
  }
  return f;
}

export function actionClass(world,body,coin,input) {
  const sign=coin.x>=body.x+world.bodyWidth/2?1:-1;
  const direction=((input&RIGHT?1:0)-(input&LEFT?1:0))*sign;
  return direction+1+3*(input&JUMP?1:input&CUT_JUMP?2:0)+(input&SPRINT?9:0);
}

export function policyInput(world,b,coin,action) {
  const direction=(action%3-1)*(coin.x>=b.x+world.bodyWidth/2?1:-1);
  const sprint=action>=9 ? SPRINT : 0;
  action%=9;
  return sprint | (direction>0?RIGHT|CLIMB:direction<0?LEFT|CLIMB:0) | (action>=6?CUT_JUMP:action>=3?JUMP:0);
}

function logits(net,features) {
  for(const layer of net) {
    const next=new Array(layer.bias.length);
    for(let i=0;i<next.length;i++) {
      const w=layer.weight[i];let total=layer.bias[i];
      for(let j=0;j<w.length;j++)total+=w[j]*features[j];
      next[i]=layer===net.at(-1)?total:Math.max(0,total);
    }
    features=next;
  }
  return features;
}

export function policyRollouts(world,start,coin,net,tries) {
  let seed=(Math.round(start.x)*4099+Math.round(start.y)*3919+Math.round(coin.x)*293+Math.round(coin.y)*7)>>>0;
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)+.5)/4294967296;
  const features=net[0].weight[0].length;
  const runway=features>26;
  const observe=features===40 ? wallObservation : runway ? runwayObservation : policyObservation;
  for(let run=0;run<tries;run++) {
    const body={...start},commands=[],trace=[],visited=new Map();
    for(let k=0;k<(runway?400:130);k++) {
      const key=[Math.round(body.x/16),Math.round(body.y/12),body.wall,body.grounded].join('/');
      const repeats=visited.get(key)||0;
      if(repeats>=(runway?24:9))break;
      visited.set(key,repeats+1);
      const scores=logits(net,observe(world,body,coin));
      let best=-Infinity,action=0;
      for(let a=0;a<scores.length;a++) {
        const pulse=a%9;
        if(a>=9 && a%3===1)continue;
        if(pulse>=3 && pulse<6 && !(body.wall||body.coyote>0||body.grounded))continue;
        if(pulse>=6 && body.vy>=-world.jump*.46)continue;
        const noise=(run || repeats>1) ? -Math.log(-Math.log(random()))*(.5+.12*(run%6)) : 0;
        if(scores[a]+noise>best){best=scores[a]+noise;action=a;}
      }
      const input=policyInput(world,body,coin,action),ground=body.grounded,wall=body.wall;
      for(let t=0;t<(runway?4:12);t++) {
        const cmd=t===0?input:input&~(JUMP|CUT_JUMP);
        commands.push(cmd);step(world,body,cmd);
        if(t===0)trace.push([body.x+world.bodyWidth/2,body.y+world.bodyHeight/2]);
        if(touchesCoin(world,body,coin))return {reached:true,commands,trace,destination:coin,expanded:0,
          landing:{x:body.x+world.bodyWidth/2,y:body.y+world.bodyHeight}};
        if(body.wall && body.wall!==wall || body.grounded && !ground ||
            runway && (ground!==body.grounded || body.coyote>0 && body.coyote<=3/144))break;
      }
    }
  }
  return null;
}
