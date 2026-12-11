import {windowSeat} from './window-seat.js';

const themes = {
  switchyard: {
    name:'Switchyard',tip:'Route across a chain of windows and ledges.',
    start:{x:112,y:493}, goal:{x:823,y:235},
    palette:['#151c32','#263247','#436280','#31415e'],
    windows:[
      [47,493,177,31,'Launch pad'],[179,418,165,73,'Relay'],[324,351,166,79,'Archive'],
      [473,283,158,68,'Build queue'],[623,215,195,86,'Telemetry'],[788,145,132,65,'Observatory'],
      [724,402,157,72,'Diagnostics'],[451,467,152,43,'Audio monitor'],
    ],
    target:{x:850,y:145},
  },
  stack: {
    name:'The Stack',tip:'A wider desktop with a high shelf and a wall-jump shaft.',
    start:{x:117,y:479}, goal:{x:781,y:161},
    palette:['#122b2c','#1d4240','#45695e','#2a534f'],
    windows:[
      [49,479,183,43,'Dock'],[188,405,177,51,'Notes'],[336,343,164,74,'Version history'],
      [524,415,175,70,'Scope'],[543,272,66,143,'Sync column'],[671,215,58,180,'Storage'],
      [688,156,172,54,'Upper archive'],[488,161,150,49,'Sessions'],[293,227,160,67,'Settings'],
    ],
    target:{x:783,y:156},
  },
};

function pill(context,x,y,w,h,r,fill,stroke) {
  context.beginPath();
  context.roundRect(x,y,w,h,r);
  context.fillStyle=fill;
  context.fill();
  if (stroke) { context.strokeStyle=stroke; context.stroke(); }
}

export function playground(id) {
  if(id==='window-seat')return windowSeat();
  const theme=themes[id]??themes.switchyard;
  const canvas=document.createElement('canvas');
  canvas.width=960; canvas.height=540;
  const c=canvas.getContext('2d');
  if(id==='moss-gap'||id==='silk-span'||id==='fly-loft'){
    const wide=id==='silk-span';
    const loft=id==='fly-loft';
    const shelves=loft?[[132,145,544,167],[79,167,132,342],[586,254,837,272],[304,393,532,410]]:wide?[[57,405,397,427],[627,275,805,298],[849,214,936,230]]:[[57,376,442,398],[490,327,704,347],[757,283,909,301]];
    const backdrop=c.createLinearGradient(0,0,0,540);
    backdrop.addColorStop(0,'#162f35');backdrop.addColorStop(1,'#263e39');
    c.fillStyle=backdrop;c.fillRect(0,0,960,540);
    // Fern silhouettes and the fine ruled glass behind the specimen.
    c.strokeStyle='#304b4c';c.lineWidth=1;
    for(let x=24;x<960;x+=48){c.beginPath();c.moveTo(x,0);c.lineTo(x,540);c.stroke();}
    for(let y=12;y<540;y+=48){c.beginPath();c.moveTo(0,y);c.lineTo(960,y);c.stroke();}
    for(let plant=0;plant<17;plant++){
      const x=(plant*131)%970,h=52+(plant*53)%134;
      c.strokeStyle=plant%2?'#34554d':'#395e50';c.lineWidth=2;
      c.beginPath();c.moveTo(x,540);c.quadraticCurveTo(x-6,540-h*.6,x-21,540-h);c.stroke();
      for(let j=1;j<9;j++){
        const t=j/10,stem=x-20*t*t,y=540-h*t,len=25*Math.sin(Math.PI*t);
        for(const side of [-1,1]){
          c.beginPath();c.moveTo(stem,y);c.quadraticCurveTo(stem+side*len*.6,y-4,stem+side*len,y-14);c.stroke();
        }
      }
    }
    for(const [x,y,r,bottom] of shelves){
      c.fillStyle='#17282a';c.fillRect(x,y,r-x,bottom-y);
      c.fillStyle='#548266';c.fillRect(x,y,r-x,4);
      c.fillStyle='#92b28b';
      for(let v=x;v<r;v+=9)c.fillRect(v,y,4,2);
    }
    return {name:loft?'Fly Loft':wide?'Silk Span':'Moss Gap',width:960,height:540,image:canvas,
      underside:loft?{x:375,y:167}:null,
      tip:loft?'Mica starts beneath a ledge. Leave her to explore on silk, or release a fly to hunt.':wide?'Watch Mica sight the far shelf and pounce across the gap. Reset her to replay the crossing.':'Change one weight, then reset Mica to replay the same jump to the coin.',
      start:wide?{x:330,y:405}:{x:375,y:376},challengeCoin:loft?null:wide?{x:661,y:267}:{x:524,y:319},
      labels:shelves.map(([x1,y1,x2,y2],i)=>({id:'moss-'+i,type:'box',mode:'solid',x1,y1,x2,y2}))};
  }
  if(id==='wall-relay'){
    const labels=[
      {type:'floor',x1:196,y1:358,x2:343,y2:358},
      {type:'box',mode:'solid',x1:556,y1:19,x2:581,y2:348},
      {type:'box',mode:'solid',x1:450,y1:18,x2:464,y2:210},
      {type:'floor',x1:381,y1:423,x2:450,y2:423},
      {type:'box',mode:'solid',x1:194,y1:301,x2:204,y2:363},
    ];
    const sky=c.createLinearGradient(0,0,960,540);
    sky.addColorStop(0,'#151a30'); sky.addColorStop(1,'#293749');
    c.fillStyle=sky;c.fillRect(0,0,960,540);
    for(const [i,l] of labels.entries()){
      l.id='relay-'+i;l.sides=[];
      c.fillStyle=l.type==='floor'?'#84e0d2':'#6f849f';
      c.fillRect(l.x1,l.y1,l.x2-l.x1,Math.max(3,l.y2-l.y1));
      if(l.type==='box'){
        c.fillStyle='#d7ad75';c.fillRect(l.x1,l.y1,2,l.y2-l.y1);c.fillRect(l.x2-2,l.y1,2,l.y2-l.y1);
      }
    }
    c.fillStyle='#90bcbd';c.fillRect(0,538,960,2);
    return {image:canvas,width:960,height:540,labels,start:{x:296,y:358},challengeCoin:{x:532,y:81},
      name:'Wall-kick relay',tip:'Sprint off the cyan runway, kick from the far wall, then use the higher wall to reach the coin.'};
  }
  const bg=c.createLinearGradient(0,0,960,540);
  bg.addColorStop(0,theme.palette[0]); bg.addColorStop(1,theme.palette[1]);
  c.fillStyle=bg; c.fillRect(0,0,960,540);
  c.globalAlpha=.47; c.fillStyle=theme.palette[3];
  c.beginPath();c.moveTo(0,500);c.lineTo(375,82);c.lineTo(960,105);c.lineTo(960,540);c.closePath();c.fill();
  c.globalAlpha=1;
  c.fillStyle='#96adc3';
  for (let y=48;y<540;y+=40) for(let x=17;x<960;x+=40) {
    c.globalAlpha=.15;c.fillRect(x,y,2,2);
  }
  c.globalAlpha=1;
  c.fillStyle='#121929';c.fillRect(0,0,960,29);
  c.font='600 12px Segoe UI, sans-serif';c.fillStyle='#dce7f1';c.fillText('Workspace',15,18);
  c.fillStyle='#99acc1';c.fillText('System ready',852,18);
  pill(c,80,58,312,112,10,'#142134bc',theme.palette[2]);
  c.fillStyle='#93d9cb';c.font='600 13px Segoe UI, sans-serif';c.fillText('Desktop sandbox',97,81);
  c.fillStyle='#e5edf4';c.font='700 29px Segoe UI, sans-serif';c.fillText(theme.name,97,117);
  c.fillStyle='#aabdd0';c.font='13px Segoe UI, sans-serif';c.fillText('Click a visible ledge to set a destination.',97,146);
  const labels=[];
  for (const [i,[x,y,w,h,title]] of theme.windows.entries()) {
    pill(c,x+4,y+6,w,h,6,'#0e1723a0');
    pill(c,x,y,w,h,5,theme.palette[1],theme.palette[2]);
    pill(c,x,y,w,23,5,theme.palette[2]);
    c.globalAlpha=.26;c.fillStyle='#c0e3f6';c.fillRect(x+1,y,w-2,1);c.globalAlpha=1;
    c.fillStyle='#f0f4fa';c.font='600 11px Segoe UI, sans-serif';c.fillText(title,x+10,y+15);
    [0,1,2].forEach(j=>{
      c.fillStyle=j===2?'#c3e49f':'#b3bacc';
      c.beginPath();c.arc(x+w-11-j*9,y+11,2,0,Math.PI*2);c.fill();
    });
    for(let j=0;j<Math.floor((h-27)/12);j++){
      pill(c,x+10,y+29+j*12,Math.min(w-21,37+(j*47+i*8)%95),4,2,'#92afc44a');
    }
    labels.push({id:'demo'+i,type:'box',mode:'solid',x1:x,y1:y,x2:x+w,y2:y+h,sides:[]});
  }
  return {image:canvas,labels,width:960,height:540,name:theme.name,tip:theme.tip,start:theme.start,target:theme.target};
}
