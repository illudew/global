"use strict";
var CET6V2 = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // words-cet6/src/global-bridge.ts
  var global_bridge_exports = {};
  __export(global_bridge_exports, {
    buildPlan: () => buildPlan,
    initialState: () => initialState,
    interval: () => interval,
    localDate: () => localDate,
    mergeBank: () => mergeBank,
    newDaily: () => newDaily,
    normalizeAnswer: () => normalizeAnswer,
    retention: () => retention,
    sanitizeSettings: () => sanitizeSettings,
    signature: () => signature,
    updateMemory: () => updateMemory
  });

  // words-cet6/src/data/types.ts
  var LEVELS = ["L1", "L2", "L3", "L4", "L5"];

  // words-cet6/src/algorithms/statistics.ts
  var clamp = (x, min = 0, max = 1) => Math.max(min, Math.min(max, x));
  function signature(words) {
    let h = 2166136261;
    for (const w of [...words].sort((a, b) => a.id.localeCompare(b.id))) {
      for (const c of w.id + "|" + w.level + "|" + w.meaning) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
    }
    return `${words.length}-${(h >>> 0).toString(16)}`;
  }

  // words-cet6/src/algorithms/scheduler.ts
  var DAY = 864e5;
  function localDate(now = Date.now()) {
    const d = new Date(now);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }
  function emptyMemory(w) {
    return { id: w.id, learned: false, last: 0, due: 0, S: 1, D: 5, reviews: 0, correct: 0, streak: 0, avgMs: 0, errors: {}, sources: w.sources, consolidate: false };
  }
  function retention(m, now = Date.now()) {
    return !m?.learned ? 0 : Math.exp(-Math.max(0, now - m.last) / DAY / Math.max(1, m.S));
  }
  function interval(S, target) {
    return -Math.max(1, S) * Math.log(clamp(target, 0.5, 0.99)) * DAY;
  }
  function updateMemory(w, prev, f, ms, target = 0.85, now = Date.now(), errorType = "\u8BCD\u4E49\u9057\u5FD8") {
    const m = prev ?? emptyMemory(w), ok = f !== "wrong";
    const S = Math.max(1, Math.min(3650, m.S * (f === "fast" ? 2 : f === "slow" ? 1.4 : 0.3)));
    const errors = { ...m.errors };
    if (!ok) errors[errorType] = (errors[errorType] ?? 0) + 1;
    return { ...m, learned: true, last: now, due: now + interval(S, target), S, D: clamp(m.D + (f === "wrong" ? 1 : f === "slow" ? 0.2 : -0.35), 1, 10), reviews: m.reviews + 1, correct: m.correct + Number(ok), streak: ok ? m.streak + 1 : 0, avgMs: (m.avgMs * m.reviews + Math.max(0, ms)) / (m.reviews + 1), errors, sources: [.../* @__PURE__ */ new Set([...m.sources, ...w.sources])], consolidate: f === "wrong" || m.consolidate && f !== "fast" };
  }
  function isDue(m, target, now = Date.now()) {
    return !!m?.learned && retention(m, now) <= target;
  }
  function coreWeight(w, stage, weak = []) {
    const i = LEVELS.indexOf(w.level), preferred = stage === "\u8584\u5F31" ? 0 : stage === "\u57FA\u7840" ? 1 : stage === "\u8F83\u719F" ? 2 : stage === "\u638C\u63E1\u8F83\u597D" ? 3 : 4;
    return clamp(1 - 0.2 * Math.abs(i - preferred) + (weak.includes(w.level) ? 0.15 : 0));
  }
  function priority(w, m, settings, stage, weak, N, now = Date.now()) {
    const R = retention(m, now), error = m?.reviews ? 1 - m.correct / m.reviews : 0, freq = w.frequencyRank ? clamp(1 - (w.frequencyRank - 1) / Math.max(1, N)) : 1 - LEVELS.indexOf(w.level) / 4, over = m?.learned ? clamp((now - (m.last + interval(m.S, settings.retention))) / DAY / 7) : 0;
    return 0.45 * (1 - R) + 0.2 * coreWeight(w, stage, weak) + 0.15 * error + 0.1 * freq + 0.1 * over;
  }
  function newDaily(now = Date.now()) {
    return { date: localDate(now), done: [], newDone: 0, items: [] };
  }
  function buildPlan(words, memory, settings, stage, weak, daily, now = Date.now()) {
    const done = new Set(daily.date === localDate(now) ? daily.done : []), newDone = daily.date === localDate(now) ? daily.newDone : 0;
    const max = Math.max(0, settings.dailyLimit - done.size);
    const sort = (a, b) => priority(b, memory[b.id], settings, stage, weak, words.length, now) - priority(a, memory[a.id], settings, stage, weak, words.length, now) || a.id.localeCompare(b.id);
    const rest = words.filter((w) => !done.has(w.id));
    const due = rest.filter((w) => isDue(memory[w.id], settings.retention, now)).sort(sort);
    const dueIds = new Set(due.map((w) => w.id));
    const consolidate = rest.filter((w) => !dueIds.has(w.id) && (memory[w.id]?.consolidate || memory[w.id]?.learned && (weak.includes(w.level) || Object.keys(memory[w.id].errors).length > 0))).sort(sort);
    const fresh = rest.filter((w) => !memory[w.id]?.learned && !memory[w.id]?.consolidate).sort(sort);
    const p = due.slice(0, max).map((w) => ({ id: w.id, kind: "due" }));
    if (p.length >= max) return p;
    const desiredReviews = Math.ceil(settings.dailyLimit * 0.7);
    const reviewsDone = done.size - newDone;
    const reviewBudget = Math.max(0, desiredReviews - reviewsDone - p.length);
    p.push(...consolidate.slice(0, Math.min(max - p.length, reviewBudget)).map((w) => ({ id: w.id, kind: "consolidate" })));
    const newBudget = Math.max(0, Math.min(settings.newLimit - newDone, max - p.length));
    p.push(...fresh.slice(0, newBudget).map((w) => ({ id: w.id, kind: "new" })));
    if (p.length < max) {
      const used = new Set(p.map((x) => x.id));
      p.push(...consolidate.filter((w) => !used.has(w.id)).slice(0, max - p.length).map((w) => ({ id: w.id, kind: "consolidate" })));
    }
    return p;
  }

  // words-cet6/src/algorithms/classification.ts
  function rankLevel(rank) {
    return rank <= 500 ? "L1" : rank <= 1500 ? "L2" : rank <= 3e3 ? "L3" : rank <= 5e3 ? "L4" : "L5";
  }
  function evidenceLevel(w) {
    const tags = new Set(w.tags), d = w.examDocs ?? 0, a = w.answerCount ?? 0;
    if (d >= 6) return { level: "L1", levelBasis: `\u539F\u9898\u8986\u76D6 ${d} \u5957\uFF08\u81F3\u5C116\u5957\uFF09` };
    if (d >= 2) return { level: "L2", levelBasis: `\u539F\u9898\u8986\u76D6 ${d} \u5957\uFF082\u20135\u5957\uFF09` };
    if (tags.has("\u8D44\u6599\u9AD8\u9891")) return { level: "L2", levelBasis: "\u80CC\u8BF5\u6E05\u5355\u6807\u8BB0\u9AD8\u9891" };
    if (d === 1) return { level: "L3", levelBasis: "\u53EF\u8BFB\u539F\u9898\u8986\u76D61\u5957" };
    if (a >= 2) return { level: "L3", levelBasis: `\u53EF\u8BFB\u89E3\u6790\u51FA\u73B0 ${a} \u6B21\uFF08\u975E\u539F\u9898\u9891\u6B21\uFF09` };
    if (tags.has("\u5199\u8BD1\u642D\u914D")) return { level: "L3", levelBasis: "\u5199\u8BD1\u6559\u6750\u4E13\u9879\u642D\u914D" };
    if (tags.has("\u65B0\u4E1C\u65B9") && !tags.has("\u8D44\u6599\u4F4E\u9891")) return { level: "L3", levelBasis: "\u65B0\u4E1C\u65B9\u516D\u7EA7\u8BCD\u6761\uFF0C\u672A\u6807\u4F4E\u9891" };
    if (["\u65B0\u4E1C\u65B9", "\u5F62\u8FD1\u8BCD\u518C", "\u8D44\u6599\u4F4E\u9891", "\u7FFB\u8BD1\u672F\u8BED", "\u4E2D\u56FD\u6587\u5316"].some((t) => tags.has(t)) || a > 0) return { level: "L4", levelBasis: "\u4F4E\u9891\u3001\u4E13\u9879\u8D44\u6599\u6216\u5C11\u91CF\u89E3\u6790\u8BC1\u636E" };
    return { level: "L5", levelBasis: "\u7F3A\u4E4F\u516D\u7EA7\u4F18\u5148\u7EA7\u8BC1\u636E\uFF0C\u5F85\u6838\u5B9E\uFF08\u4E0D\u4EE3\u8868\u96BE\u8BCD\uFF09" };
  }

  // words-cet6/src/algorithms/scoring.ts
  function normalizeAnswer(s) {
    return s.normalize("NFKC").toLowerCase().replace(/[’‘]/g, "'").replace(/[–—]/g, "-").replace(/\s+/g, " ").trim();
  }

  // words-cet6/src/data/importer.ts
  var wordKey = normalizeAnswer;
  function mergeWord(old, w) {
    const union = (a = [], b = []) => [.../* @__PURE__ */ new Set([...a, ...b])];
    return { ...old, meaning: old.meaning === w.meaning || old.meaning.includes(w.meaning) ? old.meaning : `${old.meaning}\uFF1B${w.meaning}`.slice(0, 3e3), tags: union(old.tags, w.tags), sources: union(old.sources, w.sources), distractors: union(old.distractors, w.distractors), confusables: union(old.confusables, w.confusables), note: old.note || w.note };
  }
  function assignLevels(words) {
    return words.map((w) => {
      if ((w.levelBasis === "\u5BFC\u5165\u8BCD\u9891\u5206\u4F4D" || w.levelBasis === "\u5BFC\u5165\u7EDD\u5BF9\u6392\u540D\u9608\u503C") && w.frequencyRank) return { ...w, level: rankLevel(w.frequencyRank), levelBasis: "\u5BFC\u5165\u7EDD\u5BF9\u6392\u540D\u9608\u503C" };
      if (w.levelBasis === "\u957F\u5EA6\u4EE3\u7406\uFF08\u65E0\u771F\u5B9E\u8BCD\u9891\uFF09" || w.levelBasis === "\u5F85\u6309\u6765\u6E90\u8BC1\u636E\u5206\u5C42") return { ...w, ...evidenceLevel(w) };
      return w;
    });
  }
  function mergeBank(base, added) {
    const m = new Map(base.map((w) => [wordKey(w.word), w]));
    for (const w of added) {
      const old = m.get(wordKey(w.word));
      m.set(wordKey(w.word), old ? mergeWord(old, w) : w);
    }
    return assignLevels([...m.values()]);
  }

  // words-cet6/src/data/storage.ts
  var DEFAULT_SETTINGS = { retention: 0.85, newLimit: 30, dailyLimit: 100 };
  var initialState = () => ({ version: 1, additions: [], builtin: true, memory: {}, history: [], settings: { ...DEFAULT_SETTINGS }, daily: newDaily() });
  function sanitizeSettings(s) {
    const n = (x, d, min, max) => typeof x === "number" && Number.isFinite(x) ? Math.min(max, Math.max(min, x)) : d;
    const dailyLimit = Math.round(n(s.dailyLimit, 100, 1, 2e3));
    return { retention: n(s.retention, 0.85, 0.5, 0.99), dailyLimit, newLimit: Math.min(dailyLimit, Math.round(n(s.newLimit, 30, 0, 1e3))) };
  }
  return __toCommonJS(global_bridge_exports);
})();
