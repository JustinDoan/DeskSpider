// Run from the project directory after extracting the per-frame predictions.
import { readFileSync,writeFileSync } from 'node:fs';
import { stableGeometry } from './stable_geometry.mjs';
import { matchSupport,pairFeatures,supportRide } from './support_motion.mjs';
import { buildWorld,fitBody,step,supportPoints } from '../dist/runner.js';

const root=process.argv[2]??'runs/motion-v1';
const clips=JSON.parse(readFileSync(root+'/predictions.json','utf8'));
for(const clip of clips) {
  let prior=[];
  for(const frame of clip.frames) {
    frame.boxes=stableGeometry(prior,frame.proposals,clip.width,clip.threshold??.65);
    prior=frame.boxes;
  }
}

function train() {
  const pos=[],neg=[];
  for(const clip of clips.filter(c=>c.split==='train')) {
    for(let i=1;i<clip.frames.length;i++) {
      for(const a of clip.frames[i-1].boxes.filter(box=>box.truth)) {
        for(const b of clip.frames[i].boxes) {
          const f=pairFeatures(a,b,clip.width);
          if(f) (a.truth===b.truth?pos:neg).push(f);
        }
      }
    }
  }
  if(!pos.length||!neg.length)throw Error('Need both identity matches and distractors');
  const weights=[0,0,0,0,0,0];
  for(let epoch=0;epoch<550;epoch++){
    const gradient=weights.map((w,i)=>i?w*.0006:0);
    for(const [rows,label] of [[pos,1],[neg,0]]) {
      for(const f of rows){
        const logit=weights.reduce((a,w,j)=>a+w*f[j],0);
        const residual=(1/(1+Math.exp(-logit))-label)/(2*rows.length);
        for(let k=0;k<f.length;k++)gradient[k]+=residual*f[k];
      }
    }
    for(let k=0;k<weights.length;k++) weights[k]-=.34*gradient[k];
  }
  return {weights,positivePairs:pos.length,negativePairs:neg.length};
}

function evaluate(weights) {
  const result={};
  for(const clip of clips.filter(c=>c.split!=='train')) {
    const kind=clip.name.split('-')[0];
    const group=(clip.name.includes('-site-')?'publicComposite/':'browserFixture/')+kind;
    const m=result[group]??={transitions:0,movingSupports:0,carried:0,baselineCarried:0,
      closedMenuSupports:0,released:0,repositionedAfterClose:0,otherSurfaceAfterClose:0,linkedAfterClose:0,wrongMovingLinks:0,initiallyMissing:0,withoutHeadroom:0};
    for(let i=1;i<clip.frames.length;i++){
      const prev=clip.frames[i-1],curr=clip.frames[i];
      const old=buildWorld(prev.boxes,clip.width,540),world=buildWorld(curr.boxes,clip.width,540);
      const usable=supportPoints(old,10);
      m.transitions++;
      for(const initial of prev.objects.filter(object=>object.mode==="solid")) {
        const target=curr.objects.find(v=>v.key===initial.key);
        const closing=kind==='menu' && !target && initial.key.startsWith('m');
        if(!closing && (!target || (target.x1===initial.x1 && target.y1===initial.y1)))continue;
        const source=prev.boxes.find(b=>b.truth===initial.key);
        if(!source){m.initiallyMissing++;continue;}
        const center=(source.x1+source.x2)/2;
        const top=usable.filter(p=>Math.abs(p.y+old.bodyHeight-source.y1)<.01 &&
          p.x>=source.x1 && p.x+old.bodyWidth<=source.x2).sort((a,b)=>
            Math.abs(a.x+old.bodyWidth/2-center)-Math.abs(b.x+old.bodyWidth/2-center))[0];
        if(!top){m.withoutHeadroom++;continue;}
        const body={...top,
          vx:0,vy:0,grounded:true,coyote:.075,lock:0,facing:1};
        const ride=supportRide(body,old,prev.boxes,curr.boxes,clip.width,weights);
        const next=fitBody(world,body,ride);
        if(closing){
          m.closedMenuSupports++;
          step(world,next,0);
          if(ride) m.linkedAfterClose++;
          else if(!next.grounded && next.vy>0) m.released++;
          else if(Math.hypot(next.x-body.x,next.y-body.y)>1) m.repositionedAfterClose++;
          else m.otherSurfaceAfterClose++;
        } else {
          const accurate=p=>p.grounded && Math.hypot(p.x-body.x-target.x1+initial.x1,p.y-body.y-target.y1+initial.y1)<=4;
          m.movingSupports++;
          if(accurate(next))m.carried++;
          if(accurate(fitBody(world,body)))m.baselineCarried++;
          const match=matchSupport(source,prev.boxes,curr.boxes,clip.width,weights);
          if(match && match.truth!==initial.key)m.wrongMovingLinks++;
        }
      }
    }
  }
  return result;
}

const evalOnly=process.argv.includes('--evaluate-only');
const model=evalOnly ? JSON.parse(readFileSync('tools/support_motion_weights.json','utf8')) : train();
if(!evalOnly) writeFileSync('tools/support_motion_weights.json',JSON.stringify({weights:model.weights},null,2)+'\n');
const report={...model,clips:clips.length,frames:clips.reduce((s,c)=>s+c.frames.length,0),
  training:clips.filter(c=>c.split==='train').map(c=>c.name),validation:evaluate(model.weights)};
writeFileSync(root+'/metrics.json',JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify(report,null,2));
