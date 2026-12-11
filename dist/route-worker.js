import {createCoinPlanner} from './coin-planner.js';
import {planReceiver} from './plan-channel.js';

const answer=planReceiver(createCoinPlanner(),self.location.search==='?desktop'?180:220);
self.onmessage=event=>self.postMessage(answer(event.data));
