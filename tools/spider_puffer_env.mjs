import {readSync,writeSync,readFileSync} from 'node:fs';
import {families, generator, course, desktopCourses, desktopCourse} from './spider_courses.mjs';
import {huntCourse} from './procedural_hunt.mjs';
import {observeHunt,huntStep} from '../dist/hunt-motor.js';
import {observeRecovery, recoveryMove, observationSize} from '../dist/spider-recovery.js';
const n=Number(process.argv[2]), random=generator(Number(process.argv[3]));
const hunting=process.argv.includes('--procedural-hunts');
const observe=hunting?observeHunt:observeRecovery, advance=hunting?huntStep:recoveryMove;
const desktops=process.argv.includes('--mix-desktops')?
  desktopCourses(JSON.parse(readFileSync('runs/coin-navigation/maps.json','utf8')),'train'):[];
function reset() {
  if(hunting)return huntCourse(Math.floor(random()*0x80000000));
  if(desktops.length && random()<.35)
    return {...desktopCourse(desktops[Math.floor(random()*desktops.length)],random),age:0};
  return {...course(random,families[Math.floor(random()*families.length)]),age:0};
}
const games=Array.from({length:n},reset), input=Buffer.alloc(n);
const width=observationSize+3, result=new Float32Array(n*width), out=Buffer.from(result.buffer);
const distance=({w,b,goal})=>Math.hypot(b.x+w.bodyWidth/2-goal.x,b.y+w.bodyHeight/2-goal.y);
function send() {
  for(let i=0;i<n;i++){const {w,b,goal}=games[i];result.set(observe(w,b,goal),i*width);}
  for(let j=0;j<out.length;)j+=writeSync(1,out,j,out.length-j);
}
send();
for(;;){
  for(let j=0;j<n;){const k=readSync(0,input,j,n-j);if(!k)process.exit(0);j+=k;}
  for(let i=0;i<n;i++){
    const g=games[i],old=distance(g),x=g.b.x,y=g.b.y;
    const hit=advance(g.w,g.b,g.goal,input[i]);
    const done=hit || ++g.age>=65, stuck=Math.hypot(g.b.x-x,g.b.y-y)<.1;
    result.set([(old-distance(g))*.009+(hit?5:0)-.035-(stuck?.05:0),+done,+hit],i*width+observationSize);
    if(done)games[i]=reset();
  }
  send();
}
