import type {Level,Word} from '../data/types';
export const LEVEL_NAMES:Record<Level,string>={L1:'真题高频',L2:'核心优先',L3:'进阶与写译',L4:'低频与专项',L5:'补充待核实'};
export const LEVEL_RULES:Record<Level,string>={L1:'可读原题覆盖至少6套',L2:'覆盖2–5套或清单标记高频',L3:'覆盖1套、解析≥2次、写译搭配或新东方非低频词',L4:'其余低频词、形近词、翻译文化术语或少量解析证据',L5:'缺乏足够六级优先级证据的补充词'};
export function rankLevel(rank:number):Level{return rank<=500?'L1':rank<=1500?'L2':rank<=3000?'L3':rank<=5000?'L4':'L5';}
export function evidenceLevel(w:Pick<Word,'tags'|'examDocs'|'answerCount'>):{level:Level;levelBasis:string}{
 const tags=new Set(w.tags),d=w.examDocs??0,a=w.answerCount??0;
 if(d>=6)return {level:'L1',levelBasis:`原题覆盖 ${d} 套（至少6套）`};
 if(d>=2)return {level:'L2',levelBasis:`原题覆盖 ${d} 套（2–5套）`};
 if(tags.has('资料高频'))return {level:'L2',levelBasis:'背诵清单标记高频'};
 if(d===1)return {level:'L3',levelBasis:'可读原题覆盖1套'};
 if(a>=2)return {level:'L3',levelBasis:`可读解析出现 ${a} 次（非原题频次）`};
 if(tags.has('写译搭配'))return {level:'L3',levelBasis:'写译教材专项搭配'};
 if(tags.has('新东方')&&!tags.has('资料低频'))return {level:'L3',levelBasis:'新东方六级词条，未标低频'};
 if(['新东方','形近词册','资料低频','翻译术语','中国文化'].some(t=>tags.has(t))||a>0)return {level:'L4',levelBasis:'低频、专项资料或少量解析证据'};
 return {level:'L5',levelBasis:'缺乏六级优先级证据，待核实（不代表难词）'};
}
