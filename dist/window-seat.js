// Draw the room at half resolution. The foreground props supply their own collision bounds.
export function windowSeat(){
  const art=document.createElement('canvas');art.width=480;art.height=270;
  const c=art.getContext('2d'),labels=[];
  const rect=(x,y,w,h,color)=>{c.fillStyle=color;c.fillRect(x,y,w,h);};
  function poly(points,color){
    c.fillStyle=color;c.beginPath();c.moveTo(...points[0]);
    for(const p of points.slice(1))c.lineTo(...p);
    c.fill();
  }
  function solid(x,y,w,h){
    labels.push({id:'seat-'+labels.length,type:'box',mode:'solid',sides:[],x1:2*x,y1:2*y,x2:2*(x+w),y2:2*(y+h)});
  }
  rect(0,0,480,270,'#53516a');
  for(let x=0;x<480;x+=22){rect(x,0,2,252,'#59546c');rect(x+4,0,1,252,'#55536a');}
  rect(0,245,480,4,'#37394d');rect(0,249,480,21,'#544552');
  for(let x=-30;x<480;x+=80)rect(x,260,78,1,'#6a535c');
  // Recessed dusk window. The sill, seat and steps are in the foreground.
  const wx=147,wy=18,ww=273,wh=142;
  rect(wx-7,wy-6,ww+14,wh+15,'#383a50');rect(wx-4,wy-3,ww+8,wh+9,'#a58b85');
  const sky=c.createLinearGradient(0,wy,0,wy+wh);
  sky.addColorStop(0,'#726e9c');sky.addColorStop(.56,'#c5919e');sky.addColorStop(1,'#eeb495');
  c.fillStyle=sky;c.fillRect(wx,wy,ww,wh);
  c.save();c.beginPath();c.rect(wx,wy,ww,wh);c.clip();
  for(const [x,y] of [[166,39],[197,51],[251,31],[313,44],[382,57],[334,30],[222,68]]){
    rect(x,y,1,3,'#e7cdd0');rect(x-1,y+1,3,1,'#e7cdd0');
  }
  c.fillStyle='#ffe2af';c.beginPath();c.arc(351,60,14,0,7);c.fill();
  for(const [x,y,l] of [[155,80,49],[198,65,26],[286,88,32],[379,92,29],[223,101,35]]){
    rect(x,y,l,2,'#dca2a6');rect(x+7,y-2,l*.55,2,'#e4aeb0');
  }
  for(let x=wx-4,i=0;x<wx+ww;x+=15,i++){
    const y=118+(i*17)%24;
    rect(x,y,13,wy+wh-y,'#8a7d91');rect(x+2,y-3,7,3,'#8a7d91');
  }
  for(let x=wx-2,i=0;x<wx+ww;x+=24,i++){
    const y=132+(i*11)%19;
    rect(x,y,23,wy+wh-y,'#665f78');
    for(let j=0;j<4;j++)if((i+j)%3)rect(x+3+j*5,y+6,2,3,'#e0ad8e');
  }
  c.restore();
  for(const x of [232,327]){rect(x,wy,4,wh,'#7d6c79');rect(x+4,wy,1,wh,'#c4a69d');}
  // Curtain folds stop behind the sill.
  poly([[137,9],[178,9],[174,51],[160,95],[152,118],[157,160],[136,160]],'#887588');
  poly([[139,12],[148,12],[147,95],[144,157],[139,157]],'#a18693');
  poly([[413,9],[431,9],[431,161],[416,161],[420,100],[408,62],[400,10]],'#837285');
  rect(131,9,305,4,'#453f51');
  function timber(x,y,w,h){
    rect(x,y,w,h,'#644f54');rect(x,y,w,2,'#e7b995');rect(x,y+2,w,3,'#c9977e');
    rect(x+2,y+h-2,w-4,2,'#463e4c');solid(x,y,w,h);
  }
  timber(132,161,302,10);
  // A padded bench with a patchwork cushion, two book steps, and a footstool.
  rect(86,208,5,41,'#745b59');rect(188,208,5,41,'#745b59');
  timber(82,203,115,6);
  rect(83,197,113,6,'#906c74');rect(86,194,107,3,'#c48d88');
  rect(88,194,104,1,'#deaaa0');rect(86,201,108,1,'#d29b8e');solid(83,194,113,9);
  for(let x=90;x<191;x+=12)rect(x,198,3,1,'#d9a89a');
  rect(38,230,5,20,'#80605a');rect(69,230,5,20,'#80605a');timber(34,224,44,7);
  function book(x,y,w,h,spine){
    rect(x,y,w,h,spine);rect(x+4,y+2,w-5,h-4,'#e1caae');rect(x+6,y+4,w-10,1,'#b69b8c');solid(x,y,w,h);
  }
  book(200,240,44,9,'#788f88');book(204,232,39,8,'#b78070');
  book(380,153,37,8,'#94778b');book(384,147,33,6,'#819b8b');
  labels.push({id:'floor',type:'floor',x1:0,y1:498,x2:960,y2:498});
  const canvas=document.createElement('canvas');canvas.width=960;canvas.height=540;
  const out=canvas.getContext('2d');out.imageSmoothingEnabled=false;out.drawImage(art,0,0,960,540);
  return {image:canvas,labels,width:960,height:540,start:{x:216,y:388},name:'Window Seat',
    tip:'The cushion, books and windowsill are perches. Click one to call your companion over.'};
}
