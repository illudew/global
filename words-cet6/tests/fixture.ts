import {LEVELS,type Word} from '../src/data/types';
// Synthetic test fixture only; never appears in the actual vocabulary.
export const fixture=(n=20):Word[]=>LEVELS.flatMap((level,i)=>Array.from({length:n},(_,j)=>({id:`${i}-${j}`,word:`fixture-${i}-${j}`,meaning:`测试释义 ${i}-${j}`,level,frequencyRank:i*n+j+1,tags:[],sources:['unit-test']})));
