import {mkdirSync,writeFileSync} from 'node:fs';
import {readFileSync} from 'node:fs';
import {silkPreference} from '../dist/silk-policy.js';
import {dirname} from 'node:path';
import {generator} from './spider_courses.mjs';
import {travelGraph,designObservation,designPreference} from '../dist/web-design.js';

const [file,count,seed]=process.argv.slice(2),random=generator(Number(seed)),range=(a,b)=>a+random()*(b-a);
const cases=[],summary={};const live=process.argv.includes('--evaluate');
const forage=process.argv.includes('--forage');
const baselineIndex=process.argv.indexOf('--baseline');
const baseline=baselineIndex<0?null:JSON.parse(readFileSync(process.argv[baselineIndex+1],'utf8'));
const candidatePath=process.argv.indexOf('--candidate');
const candidate=candidatePath<0?null:JSON.parse(readFileSync(process.argv[candidatePath+1],'utf8'));
function buildCase(){
  const sites=[],links=[],pick=n=>Math.floor(random()*n);
  const n=5+pick(4),hot=pick(n);
  const width=forage?range(115,740):275,height=forage?range(85,490):170;
  const layout=forage?pick(4):0;
  for(let i=0;i<n;i++){
    let x=range(0,width),y=range(0,height),surface=pick(5);
    if(layout===1){surface=i%2;x=surface*width;}
    if(layout===2){surface=i%3;y=surface*height/2;}
    if(layout===3){surface=i%4;if(surface<2)x=width*surface;else y=height*(surface-2);}
    sites.push({x,y,surface,heat:i===hot?4:pick(3)});
  }
  const span=(a,b,edges)=>{
    const p=sites[a],q=sites[b],cost=Math.hypot(p.x-q.x,p.y-q.y)*1.08,m=sites.length;
    sites.push({x:(p.x+q.x)/2,y:(p.y+q.y)/2,silk:true,aux:true});
    edges.push([a,m,cost/2],[m,b,cost/2]);return m;
  };
  const base=span(0,1,links);
  const other=span(n-2,n-1,links),extra=pick(4);
  for(let i=0;i<extra;i++)span(pick(n),pick(n),links);
  const first=random()<.75?base:pick(n),second=random()<.38?other:2+pick(n-2),third=random()<.32?other:2+pick(n-2);
  const goals=Array.from({length:25},()=>random()<.35?hot:pick(n));
  const baseline=travelGraph(sites,links);
  const tripCost=d=>goals.slice(1).reduce((s,j,k)=>s+d[goals[k]][j],0);
  // Hidden flight corridors: sample local horizontal sweeps, climbs and dips.
  // A flight counts once, regardless of how many pieces of silk it crosses.
  const paths=Array.from({length:forage?32:0},()=>{
    const x=range(0,width),y=range(0,height),dx=range(-78,78),dy=range(-44,44);
    return [x-dx,y-dy,x+dx,y+dy];
  });
  function captures(edges){
    return paths.reduce((total,[x,y,z,h])=>total+Number(edges.some(([i,j])=>{
      const a=sites[i],b=sites[j],dx=b.x-a.x,dy=b.y-a.y,ux=z-x,uy=h-y;
      const det=dx*uy-dy*ux;if(Math.abs(det)<.0001)return false;
      const t=((x-a.x)*uy-(y-a.y)*ux)/det,v=((x-a.x)*dy-(y-a.y)*dx)/det;
      return t>=0 && t<=1 && v>=0 && v<=1;
    })),0);
  }
  const initial=captures(links),intercepts=[];
  const startCost=tripCost(baseline),obs=[],outcomes=[],spend=[],travel=[];
  const lastA=pick(n),lastB=pick(n),end=pick(n);
  function branch(level,id,edges,mid,investment){
    if(level===3){
      const cost=tripCost(travelGraph(sites,edges));
      const caught=captures(edges)-initial;intercepts.push(caught);
      travel.push(cost);spend.push(investment);outcomes.push((startCost-cost-investment+24*caught)/180);return;
    }
    const [a,b]=level===0?[first,second]:level===1?[mid??base,third]:[mid??lastA,mid==null?lastB:end];
    obs[id]=designObservation(sites,edges,a,b).slice(0,forage || live?18:16);
    branch(level+1,id*2+1,edges,null,investment);
    const length=Math.hypot(sites[a].x-sites[b].x,sites[a].y-sites[b].y);
    const next=[...edges],child=span(a,b,next);
    branch(level+1,id*2+2,next,child,investment+18+.30*length);
    sites.pop();
  }
  branch(0,0,links,null,0);
  return {obs,outcomes,spend,travel,intercepts};
}
for(let i=0;i<Number(count);i++){
  const item=buildCase();
  if(!live){cases.push({obs:item.obs,outcomes:item.outcomes});continue;}
  for(const [key,choose] of [['learned',x=>+((baseline?silkPreference(x,baseline):designPreference(x))>0)],...(candidate?[['candidate',x=>+(silkPreference(x,candidate)>0)]]:[]),['always',()=>1],['never',()=>0]]){
    let idx=0,bits=0,built=0;
    for(let level=0;level<3;level++){const action=choose(item.obs[idx]);idx=idx*2+1+action;bits=bits*2+action;built+=action;}
    const stats=summary[key]??={built:0,travel:0,investment:0,total:0,addedInterceptions:0,reward:0};
    stats.addedInterceptions+=item.intercepts[bits];stats.reward+=item.outcomes[bits];stats.built+=built;stats.travel+=item.travel[bits];stats.investment+=item.spend[bits];stats.total+=item.travel[bits]+item.spend[bits];
  }
}
mkdirSync(dirname(file),{recursive:true});
writeFileSync(file,JSON.stringify({seed:Number(seed),layouts:Number(count),tripsPerLayout:24,...(live?{summary}:{cases})}));
console.log(file,live?summary:cases.length+' design episodes');
