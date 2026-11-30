export const clamp=(x:number,min=0,max=1)=>Math.max(min,Math.min(max,x));
// Wilson approximation with fractional soft successes; not an exact binomial CI.
export function wilson(sum:number,n:number,z=1.96):[number,number]{if(!n)return [0,1];const p=clamp(sum/n),z2=z*z,d=1+z2/n,c=(p+z2/(2*n))/d,h=z*Math.sqrt(p*(1-p)/n+z2/(4*n*n))/d;return [clamp(c-h),clamp(c+h)];}
export function shuffle<T>(items:readonly T[],rng=Math.random):T[]{const a=[...items];for(let i=a.length-1;i>0;i--){const j=Math.floor(rng()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;}
export function signature(words:{id:string;level:string;meaning:string}[]):string{let h=2166136261;for(const w of [...words].sort((a,b)=>a.id.localeCompare(b.id))){for(const c of w.id+'|'+w.level+'|'+w.meaning)h=Math.imul(h^c.charCodeAt(0),16777619);}return `${words.length}-${(h>>>0).toString(16)}`;}
