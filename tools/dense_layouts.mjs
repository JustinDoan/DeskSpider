import {generator} from './spider_courses.mjs';

export const families=['editor','inbox','cards','terminal','table','timeline','article','sparse','split','panels'];
export function synthetic(seed,family){
  const random=generator(seed),int=(a,b)=>a+Math.floor(random()*(b-a+1));
  const width=960,height=[420,480,540,600,720][int(0,4)],labels=[];
  const rect=(x,y,r,b)=>labels.push({id:String(labels.length),type:'box',mode:'solid',x1:x,y1:y,x2:r,y2:b});
  const row=(x,y,r)=>labels.push({id:String(labels.length),type:'floor',x1:x,y1:y,x2:r,y2:y});
  const text=(x,y,r,b,spacing)=>{
    for(;y<b;y+=spacing)if(random()>.1)row(x,y,Math.round(x+(r-x)*(.24+.76*random())));
  };
  const header=int(21,55),side=int(75,200),gap=int(39,145);
  if(family!=='sparse')rect(0,0,width,header);
  switch(family){
    case 'editor': case 'terminal': case 'split': {
      if(family!=='terminal')rect(0,header,side,height);
      const n=family==='split'?3:2;
      const x=family==='terminal'?9:side+12;
      for(let i=0;i<n;i++){
        const l=Math.round(x+(width-x)*i/n),r=Math.round(x+(width-x)*(i+1)/n);
        text(l,header+int(15,50),r-int(11,60),height-int(18,92),int(9,19));
        if(i)rect(l-8,header,l-5,height);
      }
      break;
    }
    case 'inbox': case 'article':
      rect(0,header,side,height);
      if(family==='inbox')rect(width-172,header,width,height);
      text(side+gap,header+20,family==='article'?890:750,height-65,int(11,24));
      rect(side+9,height-45,750,height-10);break;
    case 'cards': case 'panels':{
      const n=int(3,6),m=int(2,5),w=Math.floor(950/n),h=Math.floor((height-header)/m);
      for(let i=0;i<n;i++)for(let j=0;j<m;j++){
        const x=i*w+10,y=j*h+header+9;
        if(random()<.12)continue;
        rect(x,y,x+w-int(17,Math.min(w-20,gap)),y+h-int(17,Math.min(h-12,80)));
      }
      break;
    }
    case 'table':{
      const n=int(4,8),w=Math.floor(940/n);
      for(let i=0;i<n;i++)text(8+i*w,header+16,(i+1)*w-8,height-20,18);
      break;
    }
    case 'timeline':
      rect(0,header,side,height);
      for(let y=header+gap;y<height-36;y+=int(28,55)){
        for(let x=side+16;x<860;){
          const r=Math.min(950,x+int(44,205));
          rect(x,y,r,y+int(10,22));x=r+int(10,57);
        }
      }
      break;
    default:
      if(seed%2)rect(240,74,480,180);
  }
  return {name:family+'-'+seed,source:'generated',width,height,labels};
}
