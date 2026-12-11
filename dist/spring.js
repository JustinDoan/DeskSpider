import {pixelCanvas} from './pixels.js';

// Each cell is one source pixel. Parts are compiled to horizontal runs once so
// the rabbit can bend its ears, compress its chassis and lift each foot.
const ink=1, iron=2, copper=3, amber=4, brass=5, cream=6, glass=7, light=8, rose=9;
const tones={'#':ink, b:iron, c:copper, a:amber, g:brass, k:cream, t:glass, w:light, p:rose};
function part(rows){
  const runs=[];
  rows.forEach((row,y)=>{
    for(let x=0;x<row.length;){
      const first=x,token=row[x++];
      while(x<row.length && row[x]===token)x++;
      if(token!=='.')runs.push([first,y,x-first,tones[token]]);
    }
  });
  return runs;
}

const hull=part([
  '...#########....',
  '.##aggggggga##..',
  '#cagkkkkkgggaa#.',
  '#agga#####ggaac#',
  '#gcc#btttb#gaac#',
  '#cc#ttwwttb#aac#',
  '#cc#twttttb#aac#',
  '#cc#ttttttb#acc#',
  '.#cc#btttb#acc#.',
  '..#cca###aacc#..',
  '...###ccc####...',
  '......###.......',
]);
const head=part([
  '..######.....',
  '.#aggggg##...',
  '#agkkgggaa#..',
  '#gkkaggggg#..',
  '#ggaagggggg#.',
  '#gaaagggkkgg#',
  '.#caagkkkk#p#',
  '..#ccagkkk##.',
  '...###ccc#...',
]);
const key=part(['.##.##.','#kg#ga#','#a#.#a#','.##g##.','...#...']);
const boot=part(['.###....','#bba###.','#aggkkg#','.######.']);

function create(){
  const c=pixelCanvas();
  let facing=1;
  function xAt(x){return facing===1?x:48-x;}
  function drawPart(p,x,y){
    for(const [dx,dy,width,index] of p){
      const left=x+dx;
      c.rect(facing===1?left:49-left-width,y+dy,width,1,index);
    }
  }
  function line(x,y,ex,ey,col,w=1){c.line(xAt(x),y,xAt(ex),ey,col,w);}
  function dot(x,y,col){c.dot(xAt(x),y,col);}
  function ear(x,y,tipX,tipY,far){
    line(x,y,tipX,tipY,ink,5);
    line(x,y-1,tipX,tipY,far?copper:amber,3);
    line(x,y-3,tipX,tipY+1,far?brass:rose);
    dot(tipX,tipY-1,far?amber:cream);
  }
  function coil(x,y,footY){
    const start=y+1,mid=Math.round((start+footY)/2);
    line(x,start,x+3,mid,iron,3);
    line(x+3,mid,x-2,footY-1,ink,3);
    line(x-2,footY-1,x+1,footY,iron,2);
    line(x,start,x+3,mid,cream);
    line(x+2,mid,x-2,footY-1,brass);
  }
  return {frame(world,b,now,pointer){
    c.clear();
    facing=b.wall && !b.grounded?b.wall:(b.facing<0?-1:1);
    const winding=b.springCharge??0;
    const running=b.grounded && Math.abs(b.vx)>12;
    const stride=running?Math.sin(b.x/(world.bodyWidth*.81)*Math.PI*2):0;
    const soaring=!b.grounded && b.vy<0;
    const compress=b.grounded?Math.round(winding*3):soaring?-2:-1;
    const y=16+compress+(running?Math.round(Math.abs(stride)):0);
    const s=Math.round(stride*2);
    const footY=b.grounded?33:soaring?34:32;
    const earTilt=soaring?-4:running?-2:!b.grounded?2:0;
    const eyelid=now%4280<105;
    // Two feet are staggered. The far foot and copper counterweight sit behind the body.
    drawPart(boot,16-s,footY-(s>0?1:0));
    coil(18,y+8,footY-1-(s>0?1:0));
    if(Math.floor(now/(running?125:520))%2)drawPart(key,9,y+1);
    else {line(12,y+1,12,y+6,copper,3);line(11,y+1,13,y+1,brass);}
    line(13,y+7,17,y+6,ink,3);
    drawPart(hull,14,y);
    const needle=Math.round(winding*3);
    line(21,y+6,20+needle,y+4,cream);
    coil(24,y+8,footY-(s<0?1:0));
    drawPart(boot,23+s,footY-(s<0?1:0));
    const hy=y-5;
    ear(25,hy+1,23+earTilt,hy-5,true);
    ear(28,hy+1,28+earTilt,Math.max(3,hy-8+(eyelid?1:0)),false);
    drawPart(head,23,hy);
    line(30,hy+3,32,hy+3,ink);
    if(!eyelid){
      line(30,hy+4,32,hy+4,ink);
      dot(31,hy+4,glass);
      const watching=pointer && Math.abs(pointer.x-b.x-world.bodyWidth/2)<55 && pointer.y<b.y;
      dot(watching?30:32,hy+3,light);
    }
    return c.pixels;
  }};
}

export const spring={
  id:'spring',name:'Rivet',label:'Rivet the spring hare',
  tip:'Watch the brass dial. Rivet winds up while his feet touch a ledge. A full coil sends him higher on the next jump.',
  speed:160,jump:540,bodyWidth:19,bodyHeight:27,
  palette:[0,0x302d38,0x484453,0x99644d,0xcb8755,0xedb56d,0xffe0a4,0x568c88,0xc5f1d1,0xe49588],
  create,
  beforeStep(world,b,controls,dt){
    if(b.grounded)b.springCharge=Math.min(1,(b.springCharge??0)+dt/.46);
    else if(b.coyote<=dt)b.springCharge=0;
  },
  jumpScale(world,b){
    const scale=.75+.25*(b.springCharge??0);
    b.springCharge=0;
    return scale;
  },
};
