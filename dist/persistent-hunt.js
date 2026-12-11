import {seesFly} from './fly.js';
import {threadDistance} from './weave-policy.js';
import {foragingActor} from './persistent-weights.js';

export const decisionTicks=6*144;
export const BALANCED=0, EXPAND=1, HUNT=2, PERCH=3;
const clip=x=>Math.max(0,Math.min(1,x));

export function chooseForaging(obs,weights=foragingActor.layers,random=null,available=false){
  let input=obs;
  for(const [index,{weight,bias}] of weights.entries()){
    input=weight.map((row,i)=>{
      let sum=bias[i];
      for(let j=0;j<row.length;j++)sum+=row[j]*input[j];
      return index===0?Math.tanh(sum):sum;
    });
  }
  if(available){
    if(!obs[4])input[HUNT]=-Infinity;
    if(!obs[1] || !obs[3])input[PERCH]=-Infinity;
  }
  const highest=Math.max(...input);
  if(!random)return input.indexOf(highest);
  const chances=input.map(logit=>Math.exp(logit-highest));
  let draw=random()*chances.reduce((sum,p)=>sum+p,0);
  for(let i=0;i<chances.length-1;i++){draw-=chances[i];if(draw<0)return i;}
  return chances.at(-1)>0?chances.length-1:input.indexOf(highest);
}

export function desktopForaging(obs){
  return chooseForaging(obs,foragingActor.layers,foragingActor.sample?Math.random:null,foragingActor.available);
}

// Sightings are short, independent samples. An insect hovering for a minute
// gets one vote near a proposed strand. Its flight can still visit several cells.
export function persistentHunt(choose){
  let enabled=true,observations=[],next=0,mode=BALANCED,seenAt=-1,recentSnag=-Infinity;
  function clear(){observations=[];next=0;mode=BALANCED;seenAt=-1;recentSnag=-Infinity;}
  function change(w,changed){
    if(!changed){clear();return;}
    const scale=w.scale;
    observations=observations.filter(p=>!changed({x1:p.x/scale-2,y1:p.y/scale-2,x2:p.x/scale+2,y2:p.y/scale+2}));
  }
  function traffic(a,b,u,tick){
    const byFly=new Map();
    for(const p of observations){
      const strength=clip(1-threadDistance(p,{a,b})/(95*u))*clip(1-(tick-p.tick)/(180*144));
      if(strength>0)byFly.set(p.id,Math.max(byFly.get(p.id)??0,strength));
    }
    return Math.min(2,[...byFly.values()].reduce((n,v)=>n+v,0));
  }
  function decide(w,b,f,tick,home,material,ageAt){
    if(!choose || !enabled)return BALANCED;
    const u=w.bodyHeight/13,c={x:b.x+w.bodyWidth/2,y:b.y+w.bodyHeight/2};
    if(tick%144===0 && seenAt!==tick){
      seenAt=tick;
      if(f && !f.trapped && seesFly(w,b,f)){
        const prior=observations.find(p=>p.id===f.id && Math.hypot(p.x-f.x,p.y-f.y)<45*u);
        if(prior)Object.assign(prior,{x:f.x,y:f.y,tick});
        else observations.push({x:f.x,y:f.y,id:f.id,tick});
      }
      observations=observations.filter(p=>tick-p.tick<180*144).slice(-48);
    }
    if(tick<next)return mode;
    const area=w.workAreas.find(r=>c.x>=r.x1 && c.x<=r.x2 && c.y>=r.y1 && c.y<=r.y2)??{x1:0,y1:0,x2:w.width,y2:w.height};
    const cols=8,rows=5,cells=new Set();
    let strands=0;
    for(const s of material()){
      let prev=null,inside=false;
      for(const p of s.nodes){
        const d=prev?Math.hypot(p.x-prev.x,p.y-prev.y):0;
        const n=Math.max(1,Math.ceil(d/Math.max(1,Math.min((area.x2-area.x1)/cols,(area.y2-area.y1)/rows))));
        for(let j=1;j<=n;j++){
          const x=prev?prev.x+(p.x-prev.x)*j/n:p.x,y=prev?prev.y+(p.y-prev.y)*j/n:p.y;
          if(x<area.x1 || y<area.y1 || x>area.x2 || y>area.y2)continue;
          cells.add(Math.min(cols-1,Math.floor(cols*(x-area.x1)/(area.x2-area.x1)))+cols*Math.min(rows-1,Math.floor(rows*(y-area.y1)/(area.y2-area.y1))));inside=true;
        }
        prev=p;
      }
      strands+=Number(inside);
    }
    const visible=!!f && (f.trapped || seesFly(w,b,f));
    if(f?.trapped)recentSnag=tick;
    const obs=[clip(ageAt(w,b)/120),+!!home,cells.size/(cols*rows),clip(strands/24),
      +!!visible,+!!f?.trapped,visible?clip(Math.hypot(c.x-f.x,c.y-f.y)/(420*u)):1,
      clip(observations.length/12),clip(1-(tick-recentSnag)/(90*144)),
      clip(w.solids.length/18),clip((area.x2-area.x1)/(1000*u)),clip((area.y2-area.y1)/(650*u))];
    mode=choose(obs);next=tick+decisionTicks;
    return mode;
  }
  return {decide,change,clear,traffic,setEnabled(value){
    enabled=!!value;next=0;mode=BALANCED;
  }};
}
