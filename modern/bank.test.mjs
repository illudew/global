import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {buildBank, LEVELS, planLevelRange, wordsInRange} from './bank.js';

test('the live bank keeps the nine ordered levels and their existing words', () => {
  const data = JSON.parse(readFileSync(new URL('../words.json', import.meta.url), 'utf8'));
  const bank = buildBank(data);
  assert.deepEqual(bank.levels.map(level => [level.label, level.words.length]), [
    ['小学', 437], ['中考', 1402], ['高考', 2337], ['四级', 1872], ['六级', 1873],
    ['考研', 391], ['雅思', 576], ['托福', 2598], ['GRE', 2072],
  ]);
  assert.equal(bank.wordById.size, 13558);
  assert.equal(wordsInRange(bank, 'cet4', 'cet6').length, 3745);
  assert.deepEqual(wordsInRange(bank, 'cet4', 'cet6', {skipStart: true}), bank.levels[4].words);
  assert.equal(bank.standalone.label, '专业英语');
  assert.equal(bank.standalone.words.length, 908);
  assert.equal(wordsInRange(bank, 'prof', 'prof').length, 908);
  assert.throws(() => wordsInRange(bank, 'cet4', 'prof'), RangeError);
  assert.throws(() => wordsInRange(bank, 'prof', 'cet6'), RangeError);
  assert.deepEqual(planLevelRange('prof', 'prof'), ['专业英语', '专业英语']);
  assert.equal(planLevelRange('cet4', 'prof'), null);
  assert.equal(planLevelRange('prof', 'prof', true), null);
});

test('range boundaries and overlap handling keep words only in their earliest general level', () => {
  const data = {
    words: [['shared'], ['new'], ['confusable'], ['physics'], ['proper']],
    examLists: [
      ...LEVELS.map(level => ({k: level.id, lists: [{w: ({
        primary: ['shared'],
        cet4: ['shared'],
        cet6: ['shared', 'new', 'new'],
      }[level.id] || [])}]})),
      {k: 'YH', lists: [{w: ['shared', 'confusable']}]},
      {k: 'phy', lists: [{w: ['shared', 'physics']}]},
      {k: 'prop', lists: [{w: ['proper']}]},
    ],
    professional: {
      name: '专业英语',
      words: [['particle', 'particle', '质点', 'Note 1 · 力学', '']],
      lists: [{name: 'Note 1 · 力学', words: ['particle']}],
    },
  };
  const bank = buildBank(data);
  assert.deepEqual([...bank.wordById.keys()], ['shared', 'new']);
  assert.deepEqual(wordsInRange(bank, 'cet4', 'cet6').map(word => word.id), ['new']);
  assert.deepEqual(wordsInRange(bank, 'cet6', 'cet6').map(word => word.id), ['new']);
  assert.deepEqual(wordsInRange(bank, 'cet6', 'cet6', {skipStart: true}), []);
  assert.throws(() => wordsInRange(bank, 'gre', 'primary'), RangeError);
  assert.throws(() => wordsInRange(bank, 'primary', 'phy'), RangeError);
});
