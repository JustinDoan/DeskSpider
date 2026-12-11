// End-to-end acceptance counts at the shipped balanced desktop threshold.
import {readdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const [root,out]=process.argv.slice(2);
const {predictor}=await import(pathToFileURL(resolve(root,'runtime.mjs')));
const infer=predictor(resolve(root),0);
const totals={};
function add(k,n){totals[k]=(totals[k]??0)+n;}
const coords=b=>[b.x1,b.y1,b.x2,b.y2];
const close=(a,b,tol)=>a.every((v,i)=>Math.abs(v-b[i])<=tol);
for(const group of ['text','media','occlusion']){
  const dir=resolve('runs/optimization-data',group,'test');
  for(const name of readdirSync(dir)){
    const path=join(dir,name);
    const ref=JSON.parse(readFileSync(join(path,'labels.json'),'utf8').replace(/^\uFEFF/,''));
    const {labels}=await infer(join(path,'screenshot.png'),.86,'desktop');
    if(group==='text'){
      const rows=ref.labels.filter(b=>b.type==='floor' && ref.text_rows.some(row=>row.id===b.id));
      const floors=labels.filter(b=>b.type==='floor');
      // Match one predicted ledge per labeled line, including both endpoints.
      const used=new Set();
      for(const b of rows){
        const idx=floors.findIndex((p,i)=>!used.has(i) && Math.abs(p.x1-b.x1)<=8 && Math.abs(p.x2-b.x2)<=8 && Math.abs(p.y1-b.y1)<=4);
        if(idx>=0)used.add(idx);
      }
      add('labeledRows',rows.length);add('matchedRows',used.size);add('predictedLedges',floors.length);
    }else if(group==='media'){
      const hits=ref.probes.filter(p=>labels.some(b=>b.type==='floor'
        ? Math.abs(b.y1-p.box[1])<=4 && Math.abs(b.x1-p.box[0])<=5 && Math.abs(b.x2-p.box[2])<=6
        : b.mode==='solid' && close(coords(b),p.box,5))).length;
      add(ref.variant==='ui'?'trueMediaPairHits':'falseMediaPairHits',hits);
    }else if(ref.case.startsWith('overlap')){
      const tol=Math.max(6,Math.round(Math.max(ref.width,ref.height)/960*6));
      for(const truth of ref.labels){
        const hits=labels.filter(b=>b.type==='box' && close(coords(b),coords(truth),tol));
        if(truth.outline)add('matchedRearOutlines',Number(hits.some(b=>b.outline)));
        if(truth.id==='foreground-panel')add('matchedFrontBoxes',Number(hits.length>0));
      }
      add('overlapScenes',1);
    }
  }
}
writeFileSync(out,JSON.stringify(totals,null,2));console.log(totals);process.exit(0);
