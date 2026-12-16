// Standalone local replay. Record only changed polylines by index at 8 Hz.
import {readFileSync,writeFileSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import {pages,measure} from './eval_sites.mjs';
import {synthetic} from './dense_layouts.mjs';
import {solidRects,edges} from '../dist/geometry.js';
import {micaPose,micaPlacement} from '../dist/spider.js';

const atlas=readFileSync(new URL('../dist/mica.png',import.meta.url)).toString('base64');
const data=[];
const dense=process.argv[3]==='--dense';
const screens=dense?JSON.parse(readFileSync('runs/dense-web/challenge.json')):[];
const runs=dense?[['Inventory',668543,225,0],['Compatibility table',676741,135,2],
  ['Sequencer',693137,135,6]]:process.argv[3]?JSON.parse(readFileSync(process.argv[3])):[['blank',18,390],['article',17,230]];
for(const [name,seed,seconds,layoutSeed] of runs){
  const scene=dense?screens[layoutSeed]:layoutSeed==null?{labels:pages[name],height:540}:synthetic(layoutSeed,name);
  const frames=[],{labels,height,width=960}=scene,chapters=[];
  let prior=[],count=0;
  measure(labels,seed,seconds,(w,b,web,t)=>{
    const tile=micaPose({...b,spiderTying:web.tying},t*1000);
    const {x,y,unit}=micaPlacement(w,b,tile);
    const lines=web.paths(),next=[],diff=[];
    for(const s of lines){
      const pts=[s.live?4:s.orb?s.kind:s.brace?8:s.district?3:1];
      for(const p of s.nodes)pts.push(Math.round(4*p.x),Math.round(4*p.y));
      const i=next.length,key=pts.join(',');
      if(prior[i]!==key)diff.push([i,pts]);
      next.push(key);
    }
    prior=next;
    const stats=web.quietStats;
    if(stats.stitches>count){
      count=stats.stitches;
      const o=lines.filter(s=>s.orb).at(-1);
      if(o?.kind===8 && (!chapters.length || chapters.at(-1).done)){
        chapters.push({at:frames.length,box:[b.x,b.y,b.x,b.y]});
      }
      const chapter=chapters.at(-1);
      if(chapter && !chapter.done){
        for(const p of o.nodes){
          const a=chapter.box;
          a[0]=Math.min(a[0],p.x);a[1]=Math.min(a[1],p.y);
          a[2]=Math.max(a[2],p.x);a[3]=Math.max(a[3],p.y);
        }
        if(stats.completedOrbs===chapters.length)chapter.done=frames.length;
      }
    }
    frames.push([tile,x,y,unit*128,web.state??'Exploring',stats.stitches,lines.length,diff]);
  },width,height,18);
  console.log(name,chapters);
  const title=({blank:'Open desktop',article:'Reading column',split:'Split editor',cards:'Card grid'})[name]??
    name[0].toUpperCase()+name.slice(1);
  const scale=960/width;
  const map=labels.flatMap(label=>{
    const rects=solidRects(label);
    if(rects.length)return rects.map(box=>[0,...box.map(v=>v*scale)]);
    return edges(label).map(e=>[1,...(e.axis==='x'?[e.at,e.min,e.at,e.max]:[e.min,e.at,e.max,e.at]).map(v=>v*scale)]);
  });
  data.push({name:title,height:height*scale,map,elements:labels.length,seed,chapters,frames});
}
const compressed=gzipSync(JSON.stringify(data),{level:6}).toString('base64');
const html=readFileSync(new URL('./orb-viewer.html',import.meta.url),'utf8');
writeFileSync(process.argv[2],html.replace('ATLAS_DATA',atlas).replace('REPLAY_DATA',compressed));
