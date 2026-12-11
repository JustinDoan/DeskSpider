import {spiderCoinRoute} from './spider-coin-route.js';
import {creatures,supportingCast} from './creatures.js';
import {createExplorer} from './exploration.js';
import { buriedCoin } from './coins.js';
import { approachRoute, detourRoute, shelfRoute, runningLeap } from './detours.js';
import { policyRollouts } from './coin-policy.js';
import { policy as wallPolicy } from './coin-wall-weights.js';
import { policy as runwayPolicy } from './coin-runway-weights.js';
import { ppo as detourPolicy } from './coin-detour-weights.js';
import { ppo } from './coin-ppo-weights.js';
import { policy } from './coin-policy-weights.js';
import { route, supportPoints, step } from './runner.js';
import { buildFlightGuide, precisionRoute } from './precision.js';
import { buildNavigationMap } from './navigation.js';
import { forest } from './coin-navigation-weights.js';

export function createCoinPlanner({usePolicy=true,useWall=true}={}) {
  const exhausted=new Map(), explore=createExplorer();
  let lastVersion, guide, flightGuide, initialized = false;
  return function plan(world, body, target, budget, mapVersion) {
    if (mapVersion === undefined || mapVersion !== lastVersion) {
      exhausted.clear();
      guide = null;
      flightGuide = null;
      initialized = false;
      lastVersion = mapVersion;
    }
    if(target.explore && target.coinId==null)return explore(world,body,target);
    if (target.coinId == null) {
      const hop=world.character==='cat' && supportingCast.catPounce(world,body,target);
      return hop || creatures[world.character]?.directRoute?.(world,body,target,step) || route(world,body,target,budget);
    }
    // A pickup circle fully inside solid terrain cannot touch the character.
    if(buriedCoin(world,target)){
      return {reached:false,blocked:true,navigation:'blocked',commands:[],trace:[],destination:target,
        expanded:0,landing:{x:body.x+world.bodyWidth/2,y:body.y+world.bodyHeight},observations:guide?.observations??0};
    }
    if(world.character==='spider' && target.spiderWeights){
      if(target.misses && !flightGuide && world.supports.length<=350 && world.solids.length<=350)
        flightGuide=buildFlightGuide(world);
      return spiderCoinRoute(world,body,target,target.spiderWeights,budget,flightGuide?.(target));
    }
    const direct=creatures[world.character]?.directRoute?.(world,body,target,step);
    if(direct)return direct;
    if (!initialized) {
      // Bound the quadratic graph build on unusually dense pages.
      const points = world.supports.length <= 350 ? supportPoints(world, 36) : [];
      if (points.length && points.length <= 400) {
        guide = buildNavigationMap(world, points, forest, {risk: .85, weight: 2});
      }
      if (world.supports.length <= 350 && world.solids.length <= 350) flightGuide = buildFlightGuide(world);
      initialized = true;
    }
    const retryKey=[target.coinId,target.x,target.y,body.x,body.y,body.grounded,body.vx,body.vy,
      body.wall,body.lock,body.coyote,body.jumpBuffer,body.springCharge,budget,JSON.stringify(target.triedFrom??[])].join('/');
    if(exhausted.has(retryKey))return exhausted.get(retryKey);
    const sign=target.x>=body.x+world.bodyWidth/2?1:-1;
    const feet=body.y+world.bodyHeight,center=body.x+world.bodyWidth/2;
    // Look for a tall face across a gap or within reach of an airborne runner.
    // Only play the controller's proposal after it touches the coin in simulation.
    if(usePolicy && useWall && target.y<feet-65 && (body.wall || body.grounded && feet<world.height-3) &&
        world.solids.some(([l,t,r,b]) => b-t>75 && t<feet-45 && b>feet-210 &&
          Math.max(0,l-center,center-r)<360 && Math.max(0,l-target.x,target.x-r)<155)){
      const kick=policyRollouts(world,body,target,wallPolicy,6);
      if(kick)return {...kick,navigation:'wall-kick-policy',observations:guide?.observations ?? 0};
    }
    if(body.grounded && feet<world.height-3 && world.supports.some(edge=>
        Math.abs(edge.at-feet)<.01 && center+world.bodyWidth/2>edge.min && center-world.bodyWidth/2<edge.max &&
        Math.abs((sign===1?edge.max:edge.min)-center)<70 && Math.abs(target.x-center)>95)){
      const learned=usePolicy ? policyRollouts(world,body,target,runwayPolicy,3) : null;
      const leap=runningLeap(world,body,target);
      if(learned && (!leap || learned.commands.length<=leap.commands.length))
        return {...learned,navigation:'runway-policy',observations:guide?.observations ?? 0};
      if(leap)return {...leap,observations:guide?.observations ?? 0};
    }
    const shelf=shelfRoute(world,body,target);
    if(shelf)return {...shelf,observations:guide?.observations ?? 0};
    const estimate = flightGuide?.(target) ?? (b => Math.hypot(
      b.x + world.bodyWidth/2 - target.x, b.y + world.bodyHeight/2 - target.y));
    const attempts = Math.min(3, target.misses || 0);
    const precision = precisionRoute(world, body, target, budget * (3 + attempts * 3), estimate);
    function refine(answer) {
      if (!usePolicy || answer.reached && !answer.commands.length) return answer;
      const tries=answer.reached ? 1 : 12;
      let best=answer;
      for(const [name,weights] of [['ppo',ppo],['imitation',policy]]) {
        const proposal=policyRollouts(world,body,target,weights,tries);
        if(proposal && (!best.reached || proposal.commands.length<best.commands.length)) {
          best={...proposal,navigation:name,observations:guide?.observations ?? 0};
          if(!answer.reached)break;
        }
      }
      return best;
    }
    if (precision.reached) return refine({...precision, navigation: 'precision', observations: guide?.observations ?? 0});
    const result = route(world, body, target, budget, guide?.estimate(target), guide?.learn);
    let fallback=result;
    if (!result.reached && precision.commands.length &&
        estimate({x:precision.landing.x-world.bodyWidth/2,y:precision.landing.y-world.bodyHeight}) + 3 <
        estimate({x:result.landing.x-world.bodyWidth/2,y:result.landing.y-world.bodyHeight})) {
      fallback=precision;
    }
    const previous=refine({...fallback, navigation: guide ? 'learned' : 'baseline', observations: guide?.observations ?? 0});
    if(previous.reached)return previous;
    if(usePolicy){
      const proposal=policyRollouts(world,body,target,detourPolicy,12);
      if(proposal)return {...proposal,navigation:'detour-policy',observations:guide?.observations ?? 0};
    }
    const detour=detourRoute(world,body,target,estimate,Math.min(440,Math.ceil(budget*(.65+attempts*.55))));
    if(detour)return {...detour,observations:guide?.observations ?? 0};
    const approach=approachRoute(world,body,target,estimate);
    if(approach)return {...approach,observations:guide?.observations ?? 0};
    // A closest approach can be an airborne apex directly below an impossible
    // coin. Leave the coin queued and retry without playing a known miss.
    const miss={...previous,commands:[],trace:[],landing:{x:body.x+world.bodyWidth/2,y:body.y+world.bodyHeight}};
    if(attempts===3 && body.grounded){
      if(exhausted.size>=64)exhausted.delete(exhausted.keys().next().value);
      exhausted.set(retryKey,miss);
    }
    return miss;
  };
}
