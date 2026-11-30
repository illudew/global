import {describe,it,expect} from 'vitest';
import {rankLevel,evidenceLevel} from '../src/algorithms/classification';
import {parseImport,mergeBank} from '../src/data/importer';
describe('non-quota evidence classification',()=>{
 it('uses absolute thresholds and highest evidence first',()=>{
  expect(evidenceLevel({tags:[],examDocs:6}).level).toBe('L1');
  expect(evidenceLevel({tags:['资料低频'],examDocs:3}).level).toBe('L2');
  expect(evidenceLevel({tags:['资料高频']}).level).toBe('L2');
  expect(evidenceLevel({tags:['写译搭配']}).level).toBe('L3');
  expect(evidenceLevel({tags:['新东方','资料低频']}).level).toBe('L4');
  expect(evidenceLevel({tags:[]}).level).toBe('L5');
 });
 it('does not change levels when new batches arrive',()=>{
  const a=parseImport('[{"word":"alpha","meaning":"甲","frequencyRank":500}]').words;
  const b=parseImport('[{"word":"beta","meaning":"乙","frequencyRank":501},{"word":"gamma","meaning":"丙","frequencyRank":10000}]').words;
  expect(mergeBank(a,b).map(w=>w.level)).toEqual(['L1','L2','L5']);
  expect(rankLevel(5000)).toBe('L4');expect(rankLevel(5001)).toBe('L5');
 });
});
