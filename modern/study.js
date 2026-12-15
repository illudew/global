import { LEVELS, planLevelRange } from './bank.js';

const VERSION = 1;
const DAY = 86_400_000;
const LEVEL_IDS = new Set(LEVELS.map(level => level.id));
const CARD_STATES = new Set(['known', 'forgotten', 'permanent', 'removed']);
const ACTIONS = new Set([...CARD_STATES, 'slow', 'restore', 'remove']);

const emptyMap = () => Object.create(null);
const isObject = value => !!value && typeof value === 'object' && !Array.isArray(value);
const own = (object, key) => object && Object.hasOwn(object, key) ? object[key] : undefined;
const timestamp = (value, fallback = 0) => Number.isSafeInteger(value) && value >= 0 ? value : fallback;
const entries = value => isObject(value) ? Object.keys(value).sort().map(key => [key, value[key]]) : [];
const stability = value => Number.isFinite(value) ? Math.min(3650, Math.max(1, value)) : 1;

export function emptyData() {
  return { version: VERSION, plans: emptyMap(), progress: emptyMap() };
}

function planFields(raw) {
  const skipStart = raw.skipStart === true;
  const range = planLevelRange(raw.from, raw.to, skipStart);
  if (!range) return null;
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  return {
    name: name || (range[0] === range[1] ? range[0] : range.join(' – ')),
    from: raw.from,
    to: raw.to,
    skipStart,
  };
}

function activeScope(plans, id) {
  return typeof id === 'string' && (id.startsWith('level:')
    ? LEVEL_IDS.has(id.slice(6))
    : !!own(plans, id) && !plans[id].deleted);
}

export function normalizeData(raw) {
  if (raw != null && raw.version !== VERSION) {
    throw new Error('无法读取此版本的学习存档');
  }
  const data = emptyData();
  for (const [id, record] of entries(raw?.plans)) {
    if (!isObject(record) || !id || id.startsWith('level:')) continue;
    const fields = planFields(record);
    if (!fields) continue;
    const createdAt = timestamp(record.createdAt);
    data.plans[id] = {
      id, ...fields, createdAt,
      updatedAt: timestamp(record.updatedAt, createdAt),
      deleted: record.deleted === true,
    };
  }
  for (const [scopeId, cards] of entries(raw?.progress)) {
    if (!activeScope(data.plans, scopeId)) continue;
    const saved = emptyMap();
    for (const [wordId, card] of entries(cards)) {
      if (!wordId || !isObject(card) || !CARD_STATES.has(card.status)) continue;
      saved[wordId] = {
        status: card.status,
        stability: stability(card.stability),
        dueAt: card.status === 'permanent' || card.status === 'removed' ? null : timestamp(card.dueAt),
        updatedAt: timestamp(card.updatedAt),
      };
    }
    if (Object.keys(saved).length) data.progress[scopeId] = saved;
  }
  return data;
}

function newest(left, right) {
  if (!left || !right) return left || right;
  if (left.updatedAt !== right.updatedAt) return left.updatedAt > right.updatedAt ? left : right;
  if (left.deleted !== right.deleted) return left.deleted ? left : right;
  // Resolve equal clock times identically on both devices.
  return JSON.stringify(left) >= JSON.stringify(right) ? left : right;
}

function sortedKeys(left, right) {
  return [...new Set([...Object.keys(left), ...Object.keys(right)])].sort();
}

function mergeRecords(left, right) {
  const merged = emptyMap();
  for (const id of sortedKeys(left, right)) merged[id] = newest(left[id], right[id]);
  return merged;
}

export function mergeData(local, remote) {
  const left = normalizeData(local);
  const right = normalizeData(remote);
  const plans = mergeRecords(left.plans, right.plans);
  const progress = emptyMap();
  for (const id of sortedKeys(left.progress, right.progress)) {
    if (!activeScope(plans, id)) continue;
    progress[id] = mergeRecords(left.progress[id] ?? emptyMap(), right.progress[id] ?? emptyMap());
  }
  return { version: VERSION, plans, progress };
}

export function createPlan(data, options, now = Date.now()) {
  const fields = planFields(options);
  if (!fields) throw new RangeError('请选择有效的学习范围');
  const id = crypto.randomUUID();
  const plan = { id, ...fields, createdAt: now, updatedAt: now, deleted: false };
  return { data: { ...data, plans: { ...data.plans, [id]: plan } }, plan };
}

export function deletePlan(data, id, now = Date.now()) {
  const existing = own(data.plans, id);
  if (!existing || existing.deleted) return data;
  const remaining = { ...data.progress };
  delete remaining[id];
  const removed = { ...existing, updatedAt: Math.max(now, existing.updatedAt + 1), deleted: true };
  return { ...data, plans: { ...data.plans, [id]: removed }, progress: remaining };
}

export function getPlans(data) {
  return Object.values(data.plans)
    .filter(plan => !plan.deleted)
    .sort((a, b) => b.createdAt - a.createdAt || a.id.localeCompare(b.id));
}

export function getCard(data, scopeId, wordId) {
  return own(own(data.progress, scopeId), wordId);
}

export function nextCard(data, scopeId, words, now = Date.now()) {
  const saved = own(data.progress, scopeId);
  let firstNew = null;
  let firstDue = null;
  let dueAt = Infinity;
  for (const word of words) {
    const card = own(saved, word.id);
    if (!card) firstNew ??= word;
    else if (card.status !== 'permanent' && card.status !== 'removed' && card.dueAt <= now && card.dueAt < dueAt) {
      firstDue = word;
      dueAt = card.dueAt;
    }
  }
  if (firstDue) return { word: firstDue, kind: 'due' };
  return firstNew ? { word: firstNew, kind: 'new' } : null;
}

export function stats(data, scopeId, words, now = Date.now()) {
  const saved = own(data.progress, scopeId);
  const summary = { total: words.length, seen: 0, permanent: 0, removed: 0, due: 0, nextDue: null };
  for (const word of words) {
    const card = own(saved, word.id);
    if (!card) continue;
    if (card.status === 'removed') {
      summary.total--;
      summary.removed++;
      continue;
    }
    summary.seen++;
    if (card.status === 'permanent') summary.permanent++;
    else if (card.dueAt <= now) summary.due++;
    else summary.nextDue = Math.min(summary.nextDue ?? Infinity, card.dueAt);
  }
  return summary;
}

export function recordReview(data, scopeId, word, action, now = Date.now()) {
  if (!ACTIONS.has(action)) throw new RangeError('未知的学习反馈');
  const id = typeof word === 'string' ? word : word?.id;
  if (typeof id !== 'string' || !id || !activeScope(data.plans, scopeId)) return data;
  const cards = own(data.progress, scopeId);
  const previous = own(cards, id);
  const previousStatus = previous?.status;
  if (action === 'restore') {
    if (previousStatus !== 'permanent' && previousStatus !== 'removed') return data;
  } else if (action === 'remove') {
    if (previousStatus === 'removed') return data;
  } else if (previousStatus === 'permanent' || previousStatus === 'removed') {
    // 牢记与删除只能通过 restore 退出。
    return data;
  }
  const previousStability = previous?.stability ?? 1;
  let status = 'known';
  let strength = previousStability;
  let dueAt = now;
  if (action === 'permanent') {
    status = 'permanent';
    dueAt = null;
  } else if (action === 'remove') {
    status = 'removed';
    dueAt = null;
  } else if (action === 'forgotten') {
    status = 'forgotten';
    strength = stability(previousStability * 0.3);
    dueAt += 10 * 60_000;
  } else if (action === 'slow') {
    strength = stability(previousStability * 1.4);
    dueAt += 20 * 60_000;
  } else if (action === 'known') {
    strength = stability(previousStability * 2);
    // V2's exponential retention model with the default 85% review threshold.
    dueAt += Math.round(-strength * Math.log(0.85) * DAY);
  }
  const card = {
    status, stability: strength, dueAt,
    updatedAt: Math.max(now, (previous?.updatedAt ?? -1) + 1),
  };
  return { ...data, progress: { ...data.progress, [scopeId]: { ...cards, [id]: card } } };
}
