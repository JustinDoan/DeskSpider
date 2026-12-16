import {writeFileSync} from 'node:fs';
import {pages,measure} from './eval_sites.mjs';

const [name='blank',start='17',count='1',seconds='360',out]=process.argv.slice(2);
const results=[];
for(let seed=+start;seed<+start+ +count;seed++){
  let first=null,stats,orbs=[],peak=0;
  const summary=measure(pages[name],seed,+seconds,(w,b,m,t)=>{
    if(t%1)return;
    stats=m.quietStats;
    if(!first && stats.stitches)first=t;
    peak=Math.max(peak,stats.stitches);
    if(t!==+seconds)return;
    const all=m.paths(),web=all.filter(s=>s.orb);
    const points=web.flatMap(s=>s.nodes);
    const invalid=points.filter(p=>!Number.isFinite(p.x+p.y) ||
        w.solids.some(([l,y,r,z])=>p.x>l&&p.x<r&&p.y>y&&p.y<z));
    if(invalid.length)throw Error('invalid orb beads '+invalid.length);
    for(const line of web.filter(s=>s.kind===8 && s.nodes.length>2)){
      const hub=line.nodes.find(p=>web.filter(s=>s.kind===8 && s.nodes.includes(p)).length>=3);
      if(hub && !orbs.some(o=>o.hub===hub)){
        const tips=web.filter(s=>s.nodes.includes(hub)).flatMap(s=>[s.nodes[0],s.nodes.at(-1)]);
        orbs.push({hub,span:Math.round(Math.max(...tips.flatMap(p=>tips.map(q=>Math.hypot(p.x-q.x,p.y-q.y)))))});
      }
    }
    if(out)writeFileSync(out+'-'+seed+'.json',JSON.stringify({labels:pages[name],lines:all.map(s=>
      [s.orb?s.kind:s.brace?8:s.district?3:1,...s.nodes.flatMap(p=>[+p.x.toFixed(2),+p.y.toFixed(2)])])}));
  });
  const row={name,seed,first,peak,stitches:stats.stitches,orbs:stats.orbs,completed:stats.completedOrbs,spans:orbs.map(o=>o.span),
    strands:summary.strands,blocked:summary.blocked,crossings:summary.crossings};
  results.push(row);console.log(JSON.stringify(row));
}
if(out)writeFileSync(out+'.json',JSON.stringify(results,null,2));
