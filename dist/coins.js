export const COIN_RADIUS = 6;

export function buriedCoin(world,coin){
  if(world.solids.some(([l,t,r,b])=>coin.x>=l && coin.x<=r && coin.y>=t && coin.y<=b &&
    (l<=0 || coin.x-l>COIN_RADIUS) && (r>=world.width || r-coin.x>COIN_RADIUS) &&
    (t<=0 || coin.y-t>COIN_RADIUS) && (b>=world.height || b-coin.y>COIN_RADIUS)))return true;
  // A disk can straddle an internal slice seam while lying entirely inside
  // the polygon. Only its exterior determines whether the coin is exposed.
  return (world.steppedEdges??[]).some(perimeter=>{
    let inside=false;
    for(const e of perimeter){
      const [cross,along]=e.axis==='x'?[coin.x,coin.y]:[coin.y,coin.x];
      if(e.axis==='x' && e.at>cross && along>=e.min && along<e.max)inside=!inside;
      const over=Math.max(0,e.min-along,along-e.max);
      if((cross-e.at)**2+over**2<=COIN_RADIUS**2)return false;
    }
    return inside;
  });
}

export function touchesCoin(world,body,coin) {
  const dx=Math.max(body.x-coin.x, 0, coin.x-body.x-world.bodyWidth);
  const dy=Math.max(body.y-coin.y, 0, coin.y-body.y-world.bodyHeight);
  return dx*dx+dy*dy <= COIN_RADIUS*COIN_RADIUS;
}

export class CoinTrail {
  items=[];
  collected=0;
  nextId=1;

  add(x,y) {
    if (!Number.isFinite(x)||!Number.isFinite(y)) return;
    const coin={coinId:this.nextId++,x,y,retryAt:0};
    this.items.push(coin);
    return coin;
  }

  next(now) {
    let next;
    for (const coin of this.items) {
      if (coin.retryAt<=now && (!next || coin.retryAt<next.retryAt)) next=coin;
    }
    return next;
  }

  defer(id,now,progress=false) {
    const coin=this.items.find(item=>item.coinId===id);
    if (!coin) return;
    coin.misses=(coin.misses || 0)+1;
    coin.retryAt=now+(progress ? 80 : Math.min(2400,180*2**Math.min(4,coin.misses-1)));
  }

  afterMiss(coin,answer,now) {
    this.defer(coin.coinId,now,answer.navigation==='approach');
    if(answer.blocked)coin.retryAt=Infinity;
    else if(coin.misses%4===0)coin.retryAt=Math.max(coin.retryAt,now+6000);
    if(answer.departure){
      const history=coin.triedFrom??=[];
      history.push(answer.departure);
      if(history.length>16)history.shift();
    }
  }

  mapChanged() {
    for(const coin of this.items){
      coin.retryAt=0;coin.misses=0;delete coin.triedFrom;
    }
  }

  collect(world,body) {
    if (!this.items.length) return [];
    const found=this.items.filter(coin=>touchesCoin(world,body,coin));
    if (found.length) {
      const picked=new Set(found);
      this.items=this.items.filter(coin=>!picked.has(coin));
      this.collected+=found.length;
    }
    return found;
  }
}
