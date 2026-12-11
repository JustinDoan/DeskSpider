// Palette-indexed 48px art, shared by the desktop overlay and the canvas.
export function pixelCanvas(){
  const pixels=new Uint8Array(48*48);
  function dot(x,y,color){
    x=Math.round(x);y=Math.round(y);
    if(x>=0 && y>=0 && x<48 && y<48)pixels[y*48+x]=color;
  }
  function rect(x,y,w,h,color){
    const x1=Math.max(0,Math.round(x)),x2=Math.min(48,Math.round(x+w));
    if(x2<=x1)return;
    for(let row=Math.max(0,Math.round(y));row<Math.min(48,Math.round(y+h));row++)
      pixels.fill(color,row*48+x1,row*48+x2);
  }
  function line(x1,y1,x2,y2,color,width=1){
    x1=Math.round(x1);y1=Math.round(y1);x2=Math.round(x2);y2=Math.round(y2);
    const length=Math.max(1,Math.abs(x2-x1),Math.abs(y2-y1)),offset=Math.floor(width/2);
    for(let i=0;i<=length;i++){
      const x=x1+(x2-x1)*i/length,y=y1+(y2-y1)*i/length;
      if(width<=1)dot(x,y,color);else rect(x-offset,y-offset,width,width,color);
    }
  }
  function ellipse(cx,cy,rx,ry,color){
    if(rx<=0||ry<=0){dot(cx,cy,color);return;}
    for(let y=Math.max(0,Math.ceil(cy-ry));y<=Math.min(47,Math.floor(cy+ry));y++){
      const dx=rx*Math.sqrt(Math.max(0,1-((y-cy)/ry)**2)),lo=Math.ceil(cx-dx),hi=Math.floor(cx+dx);
      rect(lo,y,hi-lo+1,1,color);
    }
  }
  function poly(points,color){
    if(points.length<3)return;
    let top=48,bottom=-1;
    for(const [,y] of points){top=Math.min(top,y);bottom=Math.max(bottom,y);}
    for(let y=Math.max(0,Math.ceil(top));y<=Math.min(47,Math.floor(bottom));y++){
      const xs=[];
      for(let i=0,j=points.length-1;i<points.length;j=i++){
        const a=points[i],b=points[j];
        if((a[1]>y)!==(b[1]>y))xs.push(a[0]+(y-a[1])*(b[0]-a[0])/(b[1]-a[1]));
      }
      xs.sort((a,b)=>a-b);
      for(let i=0;i+1<xs.length;i+=2){const x=Math.ceil(xs[i]);rect(x,y,Math.floor(xs[i+1])-x+1,1,color);}
    }
    for(let i=0,j=points.length-1;i<points.length;j=i++)line(...points[j],...points[i],color);
  }
  return {pixels,clear:()=>pixels.fill(0),dot,rect,line,ellipse,poly};
}
