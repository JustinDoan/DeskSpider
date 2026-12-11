export function steppedExample(reference){
  const [x1,y1,x2,y2]=reference.panel,[l,t,r,b]=reference.notch;
  const left=l===x1,top=t===y1;
  const u=Math.round(1000*(left?x2-r-1:l-x1)/(x2-x1));
  const v=Math.round(1000*(top?y2-b-1:t-y1)/(y2-y1));
  const outline=[[0,0],[1000,0],[1000,v],[u,v],[u,1000],[0,1000]].map(([x,y])=>[left?1000-x:x,top?1000-y:y]);
  const labels=[{id:'panel',type:'box',mode:'solid',sides:[],x1,y1,x2,y2,outline},
    ...reference.text.map(([x1,y1,x2],i)=>({id:'row-'+i,type:'floor',x1,y1,x2,y2:y1}))];
  return {id:'stepped-workspace',filename:'Wrapped text and stepped panel',width:960,height:540,labels,example:true};
}
