import {readFileSync,writeFileSync} from 'node:fs';
import {micaPose,micaPlacement} from '../dist/spider.js';
import {pages,measure} from './eval_sites.mjs';

const data={};
for(const [name,labels] of Object.entries(pages)){
  const frames=[];
  const metrics=measure(labels,17,160,(w,b,web,t)=>{
    const tile=micaPose({...b,spiderTying:web.tying},t*1000),{x,y,unit}=micaPlacement(w,b,tile);
    const paths=web.paths().filter(s=>s.district || s.live || !s.anchor && !s.kind || [8,9].includes(s.kind));
    const lines=paths.map(s=>[s.live?2:s.district?(s.anchor.host && s.end.host?3:0):1,...s.nodes.flatMap(p=>[Math.round(p.x),Math.round(p.y)])]);
    frames.push([tile,Math.round(x),Math.round(y),unit*128,web.state,lines]);
  });
  data[name]={labels,frames,metrics};
}
const atlas=readFileSync(new URL('../dist/mica.png',import.meta.url)).toString('base64');
writeFileSync(process.argv[2]??'runs/sites/replay.html',`<!doctype html>
<meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Mica · Open spaces</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#0f1319;color:#e0e8ee;font:15px system-ui}
main{max-width:1100px;margin:4vh auto;padding:0 24px}
header,footer,nav{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
header{justify-content:space-between}h1{font-size:24px;font-weight:550;letter-spacing:-1px}
small,output{color:#adbecb;font:13px monospace}
button,select{font:inherit;border:1px solid #354350;background:#19212a;color:inherit;border-radius:8px;padding:7px 14px;cursor:pointer;text-transform:capitalize}
button.active,#play{background:#9fe2d3;color:#102121;border-color:transparent}
canvas{display:block;width:100%;background:#151f2a;border:1px solid #506172;border-radius:10px;margin:16px 0}
input{flex:1;accent-color:#9fe2d3;min-width:100px}
p{color:#acbbc8}b{color:#9fe2d3}em{color:#ffce84;font-style:normal}strong{color:#bea4ff}
</style>
<main><header><h1>Mica / Open spaces</h1><small>SIMULATION &nbsp; · &nbsp; SEED 17</small></header>
<nav></nav><canvas width="1920" height="1080"></canvas>
<footer><button id="play">Play</button><output></output><input type="range" min="0" max="479" value="479" aria-label="Simulation time">
<select aria-label="Speed"><option>1×</option><option>4×</option><option selected>8×</option><option>16×</option></select></footer>
<p><b>Travel silk</b> &nbsp; <span style="color:#ff94bb">Silk-to-silk</span> &nbsp; <strong>Home</strong> &nbsp; <em>Live strand</em> &nbsp; · &nbsp; <span></span></p>
<small>Five synthetic layouts · 160 seconds each · 3 samples per second · automatic roaming without flies</small></main>
<script>
const data=${JSON.stringify(data)},atlas=new Image(),q=s=>document.querySelector(s),ctx=q('canvas').getContext('2d');
const bar=q('input'),play=q('#play');let at=479,page,playing=false,last=0;
ctx.scale(2,2);
function draw(){
 const [tile,x,y,size,state,lines]=page.frames[Math.floor(at)];
 ctx.clearRect(0,0,960,540);
 for(const l of page.labels){
   ctx.fillStyle=l.type==='floor'?'#506172':'#293848';
   ctx.fillRect(l.x1,l.y1,l.x2-l.x1,l.y2-l.y1||2);
 }
 let n=0;
 for(const [kind,...pts] of lines){
   if(!kind || kind===3)n++;
   ctx.strokeStyle=['#9fe2d3','#bea4ff','#ffce84','#ff94bb'][kind];ctx.lineWidth=kind>=2?1.7:1;
   ctx.beginPath();ctx.moveTo(pts[0],pts[1]);for(let i=2;i<pts.length;i+=2)ctx.lineTo(pts[i],pts[i+1]);ctx.stroke();
 }
 if(atlas.naturalWidth)ctx.drawImage(atlas,tile%8*128,Math.floor(tile/8)*128,128,128,x,y,size,size);
 q('p span:last-child').textContent=n+' travel strands · '+(state||'Roaming');
 bar.value=Math.floor(at);q('output').textContent=Math.round((at+1)/3)+' / 160 s';
}
function select(name){
 page=data[name];for(const btn of q('nav').children)btn.classList.toggle('active',btn.textContent===name);draw();
}
for(const name of ['article','chat','dashboard','columns','blank']){
 const btn=document.createElement('button');btn.textContent=name;btn.onclick=()=>select(name);q('nav').append(btn);
}
function frame(now){
 if(!playing)return;
 at=Math.min(479,at+(now-last)*.003*parseInt(q('select').value));last=now;draw();
 if(at>=479){playing=false;play.textContent='Play';}else requestAnimationFrame(frame);
}
play.onclick=()=>{playing=!playing;play.textContent=playing?'Pause':'Play';if(playing){if(at>=479)at=0;last=performance.now();requestAnimationFrame(frame);}};
bar.oninput=()=>{at=+bar.value;draw();};select('chat');atlas.onload=draw;atlas.src='data:image/png;base64,${atlas}';
</script>`);
