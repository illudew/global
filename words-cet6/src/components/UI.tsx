import type {ReactNode} from 'react';
export const pct=(n:number)=>`${(n*100).toFixed(1)}%`;
export const fmt=(n:number)=>Math.round(n).toLocaleString('zh-CN');
export function Panel({children,className=''}:{children:ReactNode;className?:string}){return <section className={'panel '+className}>{children}</section>}
export function Stat({label,value,caption}:{label:string;value:ReactNode;caption?:string}){return <div className="stat"><span className="muted">{label}</span><strong>{value}</strong>{caption&&<small>{caption}</small>}</div>}
export function Bar({value}:{value:number}){return <div className="track" role="progressbar" aria-valuenow={Math.round(value*100)} aria-valuemin={0} aria-valuemax={100}><span style={{width:`${Math.max(0,Math.min(1,value))*100}%`}}/></div>}
export function Speak({word}:{word:string}){return <button className="quiet" onClick={()=>{if('speechSynthesis' in window){window.speechSynthesis.cancel();const u=new SpeechSynthesisUtterance(word);u.lang='en-US';u.rate=.85;window.speechSynthesis.speak(u);}else alert('当前浏览器不支持语音合成');}} aria-label={`朗读 ${word}`}>🔊 朗读</button>}
export function Empty({children}:{children:ReactNode}){return <div className="empty">{children}</div>}
