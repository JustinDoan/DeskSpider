// Summarize matched scenes. A run succeeds only with a completed orb.
import {readFileSync} from 'node:fs';
const [left,right]=process.argv.slice(2).map(path=>JSON.parse(readFileSync(path)));
if(!right || !left.length || left.length!==right.length || left.some((a,i)=>
  ['name','labels','seed','source'].some(k=>a[k]!==right[i][k])))throw Error('Unmatched scenes');
const results=[];
for(const [subset,match] of Object.entries({
  all:()=>true,
  dense:r=>r.labels>=40,
  lighter:r=>r.labels<40,
  screenshot:r=>r.source.includes('/'),
  generated:r=>r.source==='generated',
  reference:r=>r.source==='reference'
})){
  const a=left.filter(match),b=right.filter(match);
  if(!a.length)continue;
  const wins=rows=>rows.filter(r=>r.completed>0).length;
  const sum=(rows,key)=>rows.reduce((s,r)=>s+r[key],0);
  const gained=b.filter((r,i)=>r.completed && !a[i].completed).length;
  results.push({subset,n:a.length,before:wins(a),after:wins(b),gained,lost:gained+wins(a)-wins(b),
    orbsBefore:sum(a,'completed'),orbsAfter:sum(b,'completed'),retryBefore:sum(a,'expired'),retryAfter:sum(b,'expired'),
    orbContacts:sum(b,'invalid'),blocked:sum(b,'blocked'),crossings:sum(b,'crossings'),loose:sum(b,'loose')});
}
console.table(results);
