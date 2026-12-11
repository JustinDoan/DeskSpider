// A coarse map of possible landings guides the queue. Only the exact simulator issues commands.
const CELL=8;

export function collisionGrid(world) {
  const cols=Math.ceil(world.width/CELL), rows=Math.ceil(world.height/CELL);
  const grid=new Uint8Array(cols*rows);
  for(const [x1,y1,x2,y2] of world.solids) {
    const start=Math.max(0,Math.floor(x1/CELL)),end=Math.min(cols,Math.ceil(x2/CELL));
    for(let y=Math.max(0,Math.floor(y1/CELL));y<Math.min(rows,Math.ceil(y2/CELL));y++)
      grid.fill(1,y*cols+start,y*cols+end);
  }
  return (x,y)=>x<0||y<0||x>=world.width||y>=world.height?1:grid[Math.floor(y/CELL)*cols+Math.floor(x/CELL)];
}

export function anchors(world,points) {
  const seen=new Set(),result=[];
  for(const point of points) {
    const x=point.x+world.bodyWidth/2,y=point.y+world.bodyHeight;
    const key=Math.round(x/14)+'/'+Math.round(y/3);
    if(!seen.has(key)){seen.add(key);result.push({x,y});}
  }
  return result;
}

export function candidate(world,a,b) {
  const drop=b.y-a.y,s=world.bodyHeight/21;
  return drop >= -175*s && Math.abs(a.x-b.x) <= 195*s+Math.max(0,drop)*.23;
}

export function linkFeatures(world,occupied,a,b,air) {
  const unit=world.bodyHeight/21,dx=b.x-a.x,dy=b.y-a.y;
  const startY=a.y-world.bodyHeight/2,endY=b.y-(air?0:world.bodyHeight/2);
  const direction=Math.sign(dx)||1;
  const features=[Math.abs(dx)/unit,dy/unit,Number(air)];
  for(const lift of [0,32,75]) {
    let count=0;
    for(let i=1;i<=7;i++){
      const t=i/8;
      count+=occupied(a.x+dx*t,startY+(endY-startY)*t-lift*unit*4*t*(1-t));
    }
    features.push(count);
  }
  for(const point of [a,b]){
    const y=point===a?startY:endY;
    for(const h of [20,52,85])features.push(occupied(point.x,y-h*unit));
    for(const w of [-20,20,50])features.push(occupied(point.x+w*unit*direction,y));
    for(const w of [-28,28])features.push(occupied(point.x+w*unit*direction,point.y+5*unit));
  }
  return features;
}

function likelihood(trees,features) {
  let total=0;
  for(const tree of trees) {
    let node=tree[0];
    while(node.length===4)node=tree[features[node[0]]<=node[1]?node[2]:node[3]];
    total+=node[0];
  }
  return total/trees.length;
}

export function buildNavigationMap(world,points,trees,settings) {
  const nodes=anchors(world,points), occupied=collisionGrid(world);
  const n=nodes.length, incoming=nodes.map(()=>[]), outgoing=nodes.map(()=>[]), rows=new Map();
  const speed=world.speed;
  const seen=new Set();
  let evidence=0;
  function probability(a,b,air) {
    return trees ? likelihood(trees,linkFeatures(world,occupied,a,b,air)) : .5;
  }
  const penalty=p=>settings.risk*(-Math.log(Math.max(.012,p)));
  for(let i=0;i<n;i++){
    const key=Math.round(nodes[i].y);
    if(!rows.has(key))rows.set(key,[]);
    rows.get(key).push(i);
    for(let j=0;j<n;j++) {
      const a=nodes[i],b=nodes[j];
      if(i===j||!candidate(world,a,b))continue;
      const prior=probability(a,b,false);
      const time=.17+Math.hypot(b.x-a.x,b.y-a.y)/speed;
      const edge={from:i,to:j,prior,time,cost:time+penalty(prior),wins:0,trials:0};
      incoming[j].push(edge);outgoing[i].push(edge);
    }
  }

  function learn(body,landings) {
    // One observation is a full expansion of every available move. Replaying the
    // same launch state adds no evidence. The per-map history is bounded.
    if(seen.size>=4096)return;
    const x=body.x+world.bodyWidth/2,y=body.y+world.bodyHeight;
    let closest=-1,best=11;
    for(const i of rows.get(Math.round(y))??[]){
      const d=Math.abs(x-nodes[i].x);
      if(d<best){closest=i;best=d;}
    }
    if(closest<0)return;
    const key=[closest,Math.round(x/4),Math.round(body.vx/40)].join('/');
    if(seen.has(key))return;
    seen.add(key);
    for(const edge of outgoing[closest]) {
      const b=nodes[edge.to];
      const reached=landings.some(p=>Math.abs(p.x+world.bodyWidth/2-b.x)<=20 &&
                                    Math.abs(p.y+world.bodyHeight-b.y)<=3);
      edge.trials++;
      if(reached)edge.wins++;
      const prob=(4*edge.prior+edge.wins)/(4+edge.trials);
      edge.cost=edge.time+penalty(prob);
      evidence++;
    }
  }

  function estimate(coin) {
    const costs=new Float64Array(n).fill(Infinity),visited=new Uint8Array(n);
    for(let i=0;i<n;i++) {
      const a=nodes[i];
      if(candidate(world,a,coin))costs[i]=.17+Math.hypot(coin.x-a.x,coin.y-a.y)/speed+
                                          penalty(probability(a,coin,true));
    }
    for(let k=0;k<n;k++) {
      let idx=-1,lowest=Infinity;
      for(let i=0;i<n;i++)if(!visited[i]&&costs[i]<lowest){lowest=costs[i];idx=i;}
      if(idx<0)break;
      visited[idx]=1;
      for(const edge of incoming[idx])costs[edge.from]=Math.min(costs[edge.from],lowest+edge.cost);
    }
    return (body,direct)=>{
      const x=body.x+world.bodyWidth/2,y=body.y+world.bodyHeight;
      let best=Infinity;
      for(const i of rows.get(Math.round(y))??[]) {
        const d=Math.abs(nodes[i].x-x);
        if(d<45)best=Math.min(best,costs[i]+d/speed);
      }
      const baseline=direct/(speed*.68);
      if(!Number.isFinite(best))return baseline*settings.weight+settings.risk*3;
      return best*settings.weight+baseline*.18;
    };
  }
  return {estimate,learn,get observations(){return evidence;}};
}
