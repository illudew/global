import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createPlan, deletePlan, emptyData, getCard, getPlans, mergeData,
  nextCard, normalizeData, recordReview, stats,
} from './study.js';

const words = [{id: 'sample'}, {id: 'constructor'}, {id: '__proto__'}];
const level = 'level:cet4';
const start = 1_000_000;

test('prioritizes scheduled reviews and lets permanent words rejoin them', () => {
  const initial = emptyData();
  const forgotten = recordReview(initial, level, words[0], 'forgotten', start);
  const dueAt = getCard(forgotten, level, words[0].id).dueAt;
  assert.equal(dueAt, start + 600_000);
  assert.equal(getCard(initial, level, words[0].id), undefined);
  assert.deepEqual(nextCard(forgotten, level, words, start), {word: words[1], kind: 'new'});
  assert.deepEqual(nextCard(forgotten, level, words, dueAt), {word: words[0], kind: 'due'});
  const permanent = recordReview(forgotten, level, words[0], 'permanent', dueAt);
  assert.equal(getCard(permanent, level, words[0].id).dueAt, null);
  assert.equal(stats(permanent, level, words, dueAt).permanent, 1);
  assert.equal(recordReview(permanent, level, words[0], 'known', dueAt), permanent);
  const restored = recordReview(permanent, level, words[0], 'restore', dueAt);
  assert.equal(stats(restored, level, words, dueAt).permanent, 0);
  assert.deepEqual(nextCard(restored, level, words, dueAt), {word: words[0], kind: 'due'});
  const removed = recordReview(permanent, level, words[0], 'remove', dueAt);
  assert.equal(getCard(removed, level, words[0].id).status, 'removed');
  assert.equal(stats(removed, level, words, dueAt).total, 2);
  assert.equal(stats(removed, level, words, dueAt).seen, 0);
  assert.equal(stats(removed, level, words, dueAt).removed, 1);
  assert.deepEqual(nextCard(removed, level, words, dueAt), {word: words[1], kind: 'new'});
  assert.equal(recordReview(removed, level, words[0], 'known', dueAt), removed);
  const revived = recordReview(removed, level, words[0], 'restore', dueAt);
  assert.equal(getCard(revived, level, words[0].id).status, 'known');
  assert.equal(stats(revived, level, words, dueAt).removed, 0);
});

test('preserves exact word IDs when storing and merging JSON progress', () => {
  let data = emptyData();
  for (const word of words) data = recordReview(data, level, word, 'known', start);
  const merged = mergeData(null, JSON.parse(JSON.stringify(data)));
  assert.deepEqual(stats(merged, level, words, start), {
    total: 3, seen: 3, permanent: 0, removed: 0, due: 0,
    nextDue: getCard(merged, level, words[0].id).dueAt,
  });
  assert.equal(getCard(merged, level, 'constructor').status, 'known');
  assert.equal(getCard(merged, level, '__proto__').status, 'known');
  assert.equal(getCard(merged, level, 'toString'), undefined);
  assert.throws(() => normalizeData({version: 2}), /无法读取/);
});

test('scopes overlapping plans independently and merges changes from two devices', () => {
  const first = createPlan(emptyData(), {name: '四级之后', from: 'cet4', to: 'cet6', skipStart: true}, start);
  const second = createPlan(first.data, {from: 'cet4', to: 'gre'}, start + 1);
  assert.throws(() => createPlan(first.data, {from: 'cet6', to: 'cet4'}), RangeError);
  const a = recordReview(second.data, first.plan.id, words[0], 'known', start + 2);
  const b = recordReview(second.data, second.plan.id, words[0], 'permanent', start + 3);
  assert.equal(stats(a, second.plan.id, words, start).seen, 0);
  const merged = mergeData(a, b);
  assert.equal(getCard(merged, first.plan.id, words[0].id).status, 'known');
  assert.equal(getCard(merged, second.plan.id, words[0].id).status, 'permanent');
  assert.equal(getPlans(merged).find(plan => plan.id === first.plan.id).skipStart, true);
  assert.equal(JSON.stringify(merged), JSON.stringify(mergeData(b, a)));
});

test('keeps plan deletions and later card restores after merging a stale copy', () => {
  const {data, plan} = createPlan(emptyData(), {from: 'cet4', to: 'cet6'}, start);
  const saved = recordReview(data, plan.id, words[0], 'known', start + 1);
  const stale = recordReview(saved, level, words[0], 'permanent', start + 2);
  let live = recordReview(stale, level, words[0], 'restore', start + 2);
  live = deletePlan(live, plan.id, start + 3);
  const merged = mergeData(live, stale);
  assert.equal(getPlans(merged).length, 0);
  assert.equal(getCard(merged, plan.id, words[0].id), undefined);
  assert.equal(getCard(merged, level, words[0].id).status, 'known');
  assert.equal(recordReview(merged, plan.id, words[0], 'known', start + 4), merged);
});
