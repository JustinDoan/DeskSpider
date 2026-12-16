// Adapter for the actual 144 Hz desktop simulator. A null command yields to
// the existing web choreography while a strand or bundle is being attached.
import {observeRecovery,stride} from '../../dist/spider-recovery.js';
import {huntMotor} from '../../dist/hunt-motor.js';
import {seesFly} from '../../dist/fly.js';
import {BALANCED,EXPAND,HUNT,PERCH} from '../../dist/persistent-hunt.js';

const clip=x=>Math.min(1,Math.max(-1,x));
export function desktopMotor({rememberBuild=false}={}){
  let action=12,target,hold=0,requested=false;
  const counts=Array(16).fill(0);
  return {
    counts,stride,
    observe(w,b,web,f,goal,tick){
      const u=w.bodyHeight/13,x=b.x+w.bodyWidth/2,y=b.y+w.bodyHeight/2;
      const visible=!!(!web.carrying && f && (f.trapped || seesFly(w,b,f)));
      const middle={x:w.width/2,y:w.height/2};
      target=visible?{x:f.x,y:f.y,vx:f.vx||0,vy:f.vy||0}:
        web.returning && Number.isFinite(goal?.x) && Number.isFinite(goal?.y)?goal:middle;
      const aim={x:target.x+.16*(target.vx||0),y:target.y+.16*(target.vy||0)};
      const cell=(x,y)=>Math.floor(x*8/w.width)+8*Math.floor(y*4/w.height);
      const silk=new Set();
      for(const strand of web.captureStrands())for(const p of strand.nodes)silk.add(cell(p.x,p.y));
      return [...observeRecovery(w,b,aim),+visible,clip((target.vx||0)/(180*u)),
        clip((target.vy||0)/(180*u)),+(visible && !!f.trapped),+web.carrying,
        +web.returning,+web.hasHome,clip(silk.size/24),clip(x/w.width),clip(y/w.height),
        clip(w.width/(1200*u)),clip(w.height/(800*u)),+silk.has(cell(x,y)),
        +(w.solids.length>0),+(!visible&&!web.carrying),clip(tick/(120*144))];
    },
    select(a){
      if(!Number.isInteger(a)||a<0||a>=16)throw Error('Invalid Mica action');
      action=a;counts[a]++;hold=0;
      if(rememberBuild && a===13)requested=true;
    },
    mode(){
      // Web strategy samples once every 48 motor decisions.
      const expand=requested || action===13;
      requested=false;
      return expand?EXPAND:action===12?PERCH:action>=14?BALANCED:HUNT;
    },
    command(w,b,web,goal,tick){
      if(web.tying || web.building || (web.carrying&&!web.returning) ||
         goal?.fasten || goal?.weaveMotor!=null || action===13)return null;
      if(action===12)return 0;
      if(tick%stride)return hold;
      const aim=action===15?{x:w.width/2,y:w.height/2}:target;
      const [first,next]=huntMotor(w,b,aim,action>=14?0:action);
      hold=next;
      return first;
    }
  };
}

export function actor({species,version,layers},random){
  if(species!=='mica'||version!==1||layers.length!==2||
     layers[0].weight[0].length!==32||layers[1].bias.length!==16)throw Error('Expected Mica v1 actor');
  return obs=>{
    for(const [i,{weight,bias}] of layers.entries()){
      obs=bias.map((b,k)=>{
        const row=weight[k];
        for(let j=0;j<row.length;j++)b+=row[j]*obs[j];
        return i?b:Math.tanh(b);
      });
    }
    const best=Math.max(...obs);
    if(!Number.isFinite(best))throw Error('Invalid logits');
    if(!random)return obs.indexOf(best);
    const p=obs.map(x=>Math.exp(x-best));
    let r=random()*p.reduce((a,b)=>a+b);
    for(let i=0;i<p.length;i++)if((r-=p[i])<=0)return i;
    return p.length-1;
  };
}
