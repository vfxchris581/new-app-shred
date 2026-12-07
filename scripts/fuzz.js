import { generateLick } from '../src/core/generator.js';
import { STYLES, TECHNIQUES } from '../src/core/styles.js';
const stringSets = [[1,2,3,4,5,6],[1,2,4],[1],[2,3],[1,3,5],[4,5,6],[1,2,3],[6]];
const scaleSets = [[{scale:'harmonic-minor'}],[{scale:'minor-pentatonic'},{scale:'major'},{scale:'harmonic-minor'}],[{scale:'whole-tone'}],[{scale:'diminished-hw'}],[{scale:'chromatic'}],[{scale:'blues'}],[{scale:'phrygian-dominant'},{scale:'minor-pentatonic'}]];
let total=0, bad=0; const errs={}; let crash=0;
for (const style of Object.keys(STYLES)) for (const tech of Object.keys(TECHNIQUES)) for (const strings of stringSets) for (let d=1; d<=5; d++) for (const [si,scales] of scaleSets.entries()) {
  const seed = total*7919+13; total++; if (process.env.TRACE) process.stderr.write(`${total} ${style} ${tech} ${strings} ${d} ${si}\n`);
  try {
    const l = generateLick({ key: ['E','A','F#','Bb'][total%4], scales, style, techniques:[tech], strings, difficulty:d, bars: 1+(total%4), tempo: 80+(total%120), seed, position:(total*3)%15, tuning: ['standard','drop-c','d-standard','seven-standard'][total%4]==='seven-standard'&&Math.max(...strings)>6?'standard':['standard','drop-c','d-standard','drop-d'][total%4], switchMode:['beat','2beats','bar','phrase','random','ai'][total%6] });
    if (!l.validation.ok) { bad++; for (const e of l.validation.errors) { const k = tech+': '+e.replace(/\d+/g,'#'); errs[k]=(errs[k]||0)+1; } }
  } catch (e) { crash++; const k='CRASH '+tech+' '+e.message; errs[k]=(errs[k]||0)+1; }
}
console.log({total,bad,crash});
console.log(Object.entries(errs).sort((a,b)=>b[1]-a[1]).slice(0,25));
