// Replay actual detector output through the quiet builder at its original aspect ratio.
import {readFileSync,writeFileSync} from 'node:fs';
import {measure} from './eval_sites.mjs';
import {stableGeometry} from './stable_geometry.mjs';

const [input,output,seed='2711',seconds='120']=process.argv.slice(2);
const frames=JSON.parse(readFileSync(input,'utf8'));
const rows=frames.map(({name,width,height,labels},index)=>{
  const accepted=stableGeometry([],labels,width,.86);
  return {name,...measure(accepted,+seed+index*4099,+seconds,null,width,height)};
});
writeFileSync(output,JSON.stringify(rows,null,2));
