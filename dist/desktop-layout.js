// Work areas use pixels relative to the top-left of the virtual desktop.
export function desktopTerrain(monitors,scale){
  const xs=[...new Set(monitors.flatMap(m=>[m.x,m.x+m.width]))].sort((a,b)=>a-b);
  const ys=[...new Set(monitors.flatMap(m=>[m.y,m.y+m.height]))].sort((a,b)=>a-b);
  const cells=ys.slice(1).map((_,j)=>xs.slice(1).map((_,i)=>monitors.find(m=>
    m.x<=xs[i] && m.x+m.width>=xs[i+1] && m.y<=ys[j] && m.y+m.height>=ys[j+1])));
  const edges=[],seams=[],voids=[];
  function add(list,axis,at,min,max,direction){
    const prior=list.find(e=>e.axis===axis && e.at===at*scale && e.max===min*scale && e.direction===direction);
    if(prior)prior.max=max*scale;
    else list.push({axis,at:at*scale,min:min*scale,max:max*scale,direction});
  }
  for(let j=0;j<ys.length-1;j++)for(let i=0;i<xs.length-1;i++){
    const m=cells[j][i],l=xs[i],r=xs[i+1],t=ys[j],d=ys[j+1];
    if(!m){voids.push([l*scale,t*scale,r*scale,d*scale]);continue;}
    if(!cells[j][i-1])add(edges,'x',l,t,d,-1);
    if(!cells[j][i+1])add(edges,'x',r,t,d,1);
    else if(cells[j][i+1]!==m)add(seams,'x',r,t,d,0);
    if(!cells[j-1]?.[i])add(edges,'y',t,l,r,-1);
    if(!cells[j+1]?.[i])add(edges,'y',d,l,r,1);
  }
  return {edges,seams,voids};
}
