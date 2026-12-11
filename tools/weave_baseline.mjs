// Analytic reconstruction of the previous three-band recipe for paired evaluation.
export function oldPattern(frame){
  const along=(s,t)=>({x:s.a.x+(s.b.x-s.a.x)*t,y:s.a.y+(s.b.y-s.a.y)*t});
  const [top,down,bottom,up]=frame;
  const dx=up.b.x-up.a.x,dy=up.b.y-up.a.y,sx=down.b.x-down.a.x,sy=down.b.y-down.a.y;
  const cross=dx*sy-dy*sx;
  const f=((down.a.x-up.a.x)*sy-(down.a.y-up.a.y)*sx)/cross;
  const hub=along(up,f),spokes=[up.b,along(top,.5),down.a,up.a,along(bottom,.5),down.b];
  const added=[{a:spokes[1],b:hub},{a:hub,b:spokes[4]}];
  for(const radius of [.37,.61,.84]){
    const knots=spokes.map(b=>along({a:hub,b},radius));
    knots.forEach((a,i)=>added.push({a,b:knots[(i+1)%6]}));
  }
  return added;
}
