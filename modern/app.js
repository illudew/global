import { PLAN_LEVELS, STANDALONE, loadBank, wordsInRange } from './bank.js';
import {
  emptyData, normalizeData, mergeData, createPlan, deletePlan, getPlans,
  nextCard, recordReview, getCard, stats
} from './study.js';
import { createCloud } from './cloud.js';

const $ = id => document.getElementById(id);
const dateTime = new Intl.DateTimeFormat('zh-CN', {dateStyle:'medium', timeStyle:'short'});
const numbers = new Intl.NumberFormat('zh-CN');
const bankMessage = $('bank-status');
const profiles = new Map();
const study = $('study');
const accountDialog = $('account-dialog');
const planDialog = $('plan-dialog');
const profilePrefix = 'global-study-v1:';
let bank;
let owner = 'guest';
let active;
let listenOnly = false;
let storageError = false;
let studyTimer;
let authMessage = '';
let audio;
let audioToken = 0;
const preferencesKey = 'global-settings-v1';
const themeMedia = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: light)') : null;
let preferences = loadPreferences();

function loadPreferences() {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(preferencesKey)) || {};
  } catch {
    saved = {};
  }
  const rate = Number(saved.rate);
  return {
    accent: saved.accent === 'uk' ? 'uk' : 'us',
    rate: Number.isFinite(rate) ? Math.min(1.15, Math.max(0.65, rate)) : 0.92,
    mute: saved.mute === true,
    theme: ['dark', 'light', 'auto'].includes(saved.theme) ? saved.theme : 'auto',
  };
}

function savePreferences() {
  try {
    localStorage.setItem(preferencesKey, JSON.stringify(preferences));
  } catch {}
}

function applyTheme() {
  const theme = preferences.theme === 'auto' ? (themeMedia?.matches ? 'light' : 'dark') : preferences.theme;
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'light' ? '#f3f5fa' : '#11151d');
}

function renderSettings() {
  const dialog = $('settings-dialog');
  for (const option of dialog.querySelectorAll('[data-theme]')) {
    option.classList.toggle('on', option.dataset.theme === preferences.theme);
  }
  for (const option of dialog.querySelectorAll('[data-accent]')) {
    option.classList.toggle('on', option.dataset.accent === preferences.accent);
  }
  $('speech-rate').value = preferences.rate;
  $('speech-rate-value').textContent = preferences.rate.toFixed(2);
  $('mute-audio').checked = preferences.mute;
}

themeMedia?.addEventListener?.('change', () => { if (preferences.theme === 'auto') applyTheme(); });
applyTheme();

function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function button(text, action, className = 'secondary') {
  const element = node('button', text, className);
  element.type = 'button';
  element.addEventListener('click', action);
  return element;
}

function link(text, href, className) {
  const element = node('a', text, className);
  element.href = href;
  return element;
}

function getData(id = owner) {
  const cached = profiles.get(id);
  try {
    const raw = localStorage.getItem(profilePrefix + id);
    if (cached && raw === cached.raw) return cached.data;
    const stored = raw ? normalizeData(JSON.parse(raw)) : emptyData();
    const data = cached?.unsaved ? mergeData(stored, cached.data) : stored;
    profiles.set(id, {raw, data, unsaved:cached?.unsaved});
    return data;
  } catch {
    storageError = true;
  }
  return cached?.data || emptyData();
}

function saveData(id, next) {
  try {
    const raw = JSON.stringify(next);
    localStorage.setItem(profilePrefix + id, raw);
    profiles.set(id, {raw, data:next});
    storageError = false;
    return true;
  } catch {
    profiles.set(id, {raw:profiles.get(id)?.raw, data:next, unsaved:true});
    storageError = true;
    return false;
  }
}

const cloud = createCloud({
  getData,
  mergeData,
  applyData(id, incoming) {
    saveData(id, mergeData(getData(id), incoming));
    if (id === owner && bank) {
      if (!active || !active.entry) showRoute();
      else if (!resolveScope(location.hash)) showRoute();
      else renderStudy();
    }
  },
  onStatus(status) {
    const profile = status.user?.id || 'guest';
    if (owner !== profile) {
      owner = profile;
      stopAudio();
      active = undefined;
      if (bank) showRoute();
    }
    updateAccount(status);
  },
});

function changeData(transform) {
  const next = transform(getData());
  saveData(owner, next);
  if (owner !== 'guest') cloud.scheduleSync();
  return next;
}

function updateAccount({user, busy, error, lastSync}) {
  $('open-account').textContent = user ? '云存档 · 已登录' : '云存档';
  const status = user
    ? `${user.email || '已登录'} · ${lastSync ? '上次同步 ' + dateTime.format(new Date(lastSync)) : '尚未同步'}`
    : '访客进度保存在当前浏览器。登录后使用账号的计划与进度。';
  $('account-status').textContent = [status, busy ? '正在连接…' : '', error || authMessage].filter(Boolean).join(' ');
  $('account-form').hidden = Boolean(user);
  $('account-controls').hidden = !user;
  for (const control of accountDialog.querySelectorAll('form button, #account-sync, #account-exit')) {
    control.disabled = Boolean(busy);
  }
}

function planWords(plan) {
  return wordsInRange(bank, plan.from, plan.to, {skipStart:plan.skipStart});
}

function levelLabel(id) {
  return PLAN_LEVELS.find(level => level.id === id)?.label || id;
}

function rangeLabel(plan) {
  const from = levelLabel(plan.from), to = levelLabel(plan.to);
  return from === to ? from : `${from} → ${to}${plan.skipStart ? ' · 跳过起点' : ''}`;
}

function renderLibrary() {
  const data = getData();
  const levels = bank.levels.map(level => {
    const card = link('', `#level/${level.id}`, 'level-card');
    const progress = stats(data, `level:${level.id}`, level.words);
    card.append(node('strong', level.label), node('span', `${numbers.format(progress.seen)} / ${numbers.format(progress.total)} 词`));
    return card;
  });
  const standalone = bank.standalone;
  const owned = getPlans(data).find(plan => plan.from === STANDALONE.id && plan.to === STANDALONE.id);
  const progress = owned ? stats(data, owned.id, standalone.words) : {seen:0, total:standalone.words.length};
  const standaloneCard = button('', openStandalonePlan, 'level-card');
  standaloneCard.append(node('strong', standalone.label),
    node('span', `${numbers.format(progress.seen)} / ${numbers.format(progress.total)} 词 · 独立计划`));
  $('levels').replaceChildren(...levels, standaloneCard);
  const plans = getPlans(data).map(plan => {
    const row = node('div', '', 'plan-item');
    const card = link('', `#plan/${encodeURIComponent(plan.id)}`, 'plan-open');
    const {seen, total} = stats(data, plan.id, planWords(plan));
    card.append(node('strong', plan.name), node('span', `${rangeLabel(plan)} · ${numbers.format(seen)} / ${numbers.format(total)} 词`));
    const remove = button('删除', () => {
      if (!confirm(`删除「${plan.name}」和这份计划的进度？`)) return;
      changeData(current => deletePlan(current, plan.id));
      renderLibrary();
    }, 'text-button');
    remove.setAttribute('aria-label', `删除计划 ${plan.name}`);
    row.append(card, remove);
    return row;
  });
  $('plans').replaceChildren(...(plans.length ? plans : [node('p','暂无计划。可选择两个等级构建计划；专业英语需单独成计划。','muted')]));
  bankMessage.hidden = !storageError;
  bankMessage.classList.toggle('error', storageError);
  bankMessage.textContent = storageError ? '本机存档读写失败。本次打开期间可以继续学习。' : '';
}

function resolveScope(hash) {
  let id;
  const [, type, raw] = /^#(level|plan)\/(.+)$/.exec(hash) || [];
  try { id = decodeURIComponent(raw); } catch { return null; }
  if (type === 'level') {
    const level = bank.levels.find(item => item.id === id);
    return level && {id:`level:${level.id}`, name:level.label, words:level.words};
  }
  if (type === 'plan') {
    const plan = getPlans(getData()).find(item => item.id === id);
    return plan && {id:plan.id,name:plan.name,range:rangeLabel(plan),words:planWords(plan)};
  }
  return null;
}

function stopAudio() {
  audioToken++;
  audio?.pause();
  window.speechSynthesis?.cancel();
}

function playWord(word) {
  if (!word || preferences.mute) return;
  stopAudio();
  const token = audioToken;
  audio = new Audio(`https://dict.youdao.com/dictvoice?type=${preferences.accent === 'uk' ? 1 : 2}&audio=${encodeURIComponent(word.word)}`);
  audio.playbackRate = preferences.rate;
  audio.play().catch(() => {
    if (token !== audioToken || !window.speechSynthesis || !window.SpeechSynthesisUtterance) return;
    const utterance = new SpeechSynthesisUtterance(word.word);
    utterance.lang = preferences.accent === 'uk' ? 'en-GB' : 'en-US';
    utterance.rate = preferences.rate;
    window.speechSynthesis.speak(utterance);
  });
}

function showRoute() {
  const scope = resolveScope(location.hash);
  const previous = active;
  $('library').hidden = Boolean(scope);
  study.hidden = !scope;
  if (!scope) {
    if (previous) stopAudio();
    active = undefined;
    clearTimeout(studyTimer);
    renderLibrary();
  } else if (previous?.id !== scope.id) {
    active = {...scope, cursor:0, trail:[], entry:null};
    moveTo(0);
  } else {
    active.name = scope.name;
    renderStudy();
  }
}

function moveTo(cursor) {
  const session = active;
  session.cursor = cursor;
  const existing = session.trail[cursor];
  const next = existing || nextCard(getData(), session.id, session.words);
  if (!next) {
    session.entry = null;
    stopAudio();
    renderStudy();
    return;
  }
  session.entry = existing || {...next, phase:'prompt', start:performance.now()};
  session.trail[cursor] = session.entry;
  renderStudy();
  playWord(session.entry.word);
}

function feedback(action) {
  const session = active, entry = session?.entry;
  if (!entry) return;
  const card = getCard(getData(), session.id, entry.word.id);
  if (action === 'permanent') {
    changeData(data => recordReview(data, session.id, entry.word, card?.status === 'permanent' ? 'restore' : 'permanent'));
    entry.phase = 'checked';
  } else if (action === 'remove') {
    changeData(data => recordReview(data, session.id, entry.word, card?.status === 'removed' ? 'restore' : 'remove'));
    entry.phase = 'checked';
  } else if (action === 'first' && entry.phase === 'checked') {
    moveTo(session.cursor + 1);
    return;
  } else if (action === 'first' && entry.phase === 'prompt') {
    entry.phase = 'revealed';
    entry.recalledIn = performance.now() - entry.start;
  } else if (action === 'first' && entry.phase === 'revealed') {
    changeData(data => recordReview(data, session.id, entry.word, entry.recalledIn > 3000 ? 'slow' : 'known'));
    entry.phase = 'checked';
    moveTo(session.cursor + 1);
    return;
  } else if (action === 'second' && entry.phase === 'prompt') {
    changeData(data => recordReview(data, session.id, entry.word, 'forgotten'));
    entry.phase = 'checked';
  } else if (action === 'second' && entry.phase === 'revealed') {
    changeData(data => recordReview(data, session.id, entry.word, 'forgotten'));
    entry.phase = 'checked';
    moveTo(session.cursor + 1);
    return;
  }
  renderStudy();
}

function renderStudy() {
  clearTimeout(studyTimer);
  const session = active, entry = session.entry, data = getData();
  const progress = stats(data, session.id, session.words);
  const heading = node('div', '', 'study-heading');
  const title = node('h1', session.name);
  title.id = 'study-title';
  heading.append(link('← 词库与计划', '#'), title);

  const status = node('div', '', 'row-between study-toolbar');
  status.append(node('span', [session.range, `已练 ${numbers.format(progress.seen)} / ${numbers.format(progress.total)}`,
    `待复习 ${numbers.format(progress.due)}`].filter(Boolean).join(' · '), 'muted'));
  const bar = node('progress', '', 'progress');
  bar.max = progress.total || 1;
  bar.value = progress.seen;
  bar.setAttribute('aria-label', '学习进度');
  study.replaceChildren(heading,status,bar);

  if (entry) {
    const card = getCard(data, session.id, entry.word.id);
    const shown = entry.phase !== 'prompt';
    const panel = node('div', '', 'flashcard');
    const controls = node('div', '', 'row-between');
    const mode = button(listenOnly ? '取消遮挡' : '遮挡单词', () => {
      listenOnly = !listenOnly;
      renderStudy();
      if (listenOnly) playWord(entry.word);
      $('toggle-listen')?.focus();
    });
    mode.id = 'toggle-listen';
    mode.setAttribute('aria-pressed', String(listenOnly));
    controls.append(node('span', `${levelLabel(entry.word.levelId)} · ${entry.kind === 'due' ? '到期复习' : '新词'}`,'muted'),mode);
    const word = node('div', listenOnly && !shown ? '请听发音' : entry.word.word, listenOnly && !shown ? 'word concealed' : 'word');
    word.id = 'study-word';
    word.setAttribute('aria-live', 'polite');
    panel.append(controls,word,button('播放发音 · 空格', () => playWord(entry.word)));
    if (shown) {
      const answer = node('div', '', 'answer');
      answer.append(node('strong',entry.word.meaning));
      if (entry.word.us) answer.append(node('p',entry.word.us,'muted'));
      if (entry.word.example) answer.append(node('p',entry.word.example));
      panel.append(answer);
    }

    const actions = node('div', '', 'recall-actions');
    actions.append(button(entry.phase === 'checked' ? '1 继续' : shown ? '1 正确' : '1 认识', () => feedback('first'),'primary'));
    if (entry.phase !== 'checked') actions.append(button(shown ? '2 错误' : '2 遗忘', () => feedback('second')));
    const previous = button('3 上一词', () => moveTo(session.cursor - 1));
    previous.disabled = session.cursor <= 0;
    actions.append(previous,button(card?.status === 'permanent' ? '4 取消牢记' : '4 永久记住', () => feedback('permanent')));
    actions.append(button(card?.status === 'removed' ? '5 恢复' : '5 永久删除', () => feedback('remove')));
    panel.append(actions);
    study.append(panel);
  } else {
    const message = progress.nextDue ? `当前没有待练词。下次复习 ${dateTime.format(progress.nextDue)}。` : '当前没有待练词。';
    study.append(node('p',message,'notice'));
    if (session.cursor > 0) study.append(button('3 上一词', () => moveTo(session.cursor - 1)));
    if (progress.nextDue) studyTimer = setTimeout(() => moveTo(session.cursor),
      Math.min(2147483647, Math.max(1000, progress.nextDue - Date.now())));
  }

  if (progress.permanent) {
    const details = node('details');
    details.append(node('summary',`管理永久记住的单词（${numbers.format(progress.permanent)}）`));
    details.addEventListener('toggle', () => {
      if (!details.open || details.children.length > 1) return;
      const remembered = session.words.filter(word => getCard(data,session.id,word.id)?.status === 'permanent');
      remembered.sort((a,b) => a.word.localeCompare(b.word,'en',{sensitivity:'base'}));
      for (const word of remembered) {
        const row = node('div','','remembered-row');
        row.append(node('span',word.word),button('取消牢记', () => {
          changeData(current => recordReview(current,session.id,word,'restore'));
          if (session.entry) renderStudy();
          else moveTo(session.cursor);
          const manager = study.querySelector('details');
          if (manager) manager.open = true;
        },'text-button'));
        details.append(row);
      }
    });
    study.append(details);
  }
  if (progress.removed) {
    const details = node('details');
    details.append(node('summary',`管理永久删除的单词（${numbers.format(progress.removed)}）`));
    details.addEventListener('toggle', () => {
      if (!details.open || details.children.length > 1) return;
      const removed = session.words.filter(word => getCard(data,session.id,word.id)?.status === 'removed');
      removed.sort((a,b) => a.word.localeCompare(b.word,'en',{sensitivity:'base'}));
      for (const word of removed) {
        const row = node('div','','remembered-row');
        row.append(node('span',word.word),button('恢复', () => {
          changeData(current => recordReview(current,session.id,word,'restore'));
          if (session.entry) renderStudy();
          else moveTo(session.cursor);
          const manager = [...study.querySelectorAll('details')].at(-1);
          if (manager) manager.open = true;
        },'text-button'));
        details.append(row);
      }
    });
    study.append(details);
  }
  const feedbackArea = node('p',storageError ? '本机存档写入失败。登录后可尝试同步。' : '');
  feedbackArea.id = 'study-feedback';
  feedbackArea.setAttribute('role','status');
  study.append(feedbackArea);
}

for (const select of [$('plan-from'),$('plan-to')]) {
  for (const level of PLAN_LEVELS) {
    const option = node('option',level.label);
    option.value = level.id;
    select.append(option);
  }
  select.addEventListener('change', () => {
    alignPlanRange(select);
    previewPlan();
  });
}
$('plan-skip').addEventListener('change', previewPlan);

// 专业英语与九个等级互斥：任一端选中它时，另一端自动跟随。
function alignPlanRange(select) {
  const from = $('plan-from'), to = $('plan-to');
  if (select.value !== STANDALONE.id && from.value !== STANDALONE.id && to.value !== STANDALONE.id) return;
  (select === from ? to : from).value = select.value === STANDALONE.id ? STANDALONE.id : select.value;
}

function planDraft() {
  return {name:$('plan-name').value.trim(),from:$('plan-from').value,to:$('plan-to').value,skipStart:$('plan-skip').checked};
}

function previewPlan() {
  const start = PLAN_LEVELS.findIndex(level => level.id === $('plan-from').value);
  const end = PLAN_LEVELS.findIndex(level => level.id === $('plan-to').value);
  $('plan-skip').disabled = start >= end;
  if (start >= end) $('plan-skip').checked = false;
  const plan = planDraft();
  const mixed = (start === PLAN_LEVELS.length - 1) !== (end === PLAN_LEVELS.length - 1);
  const amount = start > end || mixed ? 0 : planWords(plan).length;
  $('plan-preview').textContent = start > end ? '终点需与起点相同或更难。'
    : mixed ? '专业英语只能单独成计划，不能与等级组合。'
    : `${rangeLabel(plan)} · ${numbers.format(amount)} 词`;
  $('save-plan').disabled = !amount;
}

function openPlanDialog(from = 'cet4', to = 'cet6') {
  $('plan-form').reset();
  $('plan-from').value = from;
  $('plan-to').value = to;
  $('plan-name').value = from === STANDALONE.id ? STANDALONE.label : '';
  previewPlan();
  planDialog.showModal();
}

function openStandalonePlan() {
  const existing = getPlans(getData()).find(plan => plan.from === STANDALONE.id && plan.to === STANDALONE.id);
  if (existing) {
    location.hash = `plan/${encodeURIComponent(existing.id)}`;
    return;
  }
  openPlanDialog(STANDALONE.id, STANDALONE.id);
}

$('create-plan').addEventListener('click', () => openPlanDialog());

$('plan-form').addEventListener('submit', event => {
  event.preventDefault();
  if ($('save-plan').disabled) return;
  const draft = planDraft();
  if (!planWords(draft).length) return;
  draft.name ||= rangeLabel(draft);
  let created;
  changeData(data => {
    const result = createPlan(data,draft);
    created = result.plan;
    return result.data;
  });
  planDialog.close();
  location.hash = `plan/${encodeURIComponent(created.id)}`;
});

$('open-account').addEventListener('click', () => {
  authMessage = '';
  accountDialog.showModal();
});
$('account-form').addEventListener('submit', async event => {
  event.preventDefault();
  authMessage = '';
  try {
    const method = event.submitter?.value === 'signup' ? 'signUp' : 'signIn';
    const result = await cloud[method]($('account-email').value.trim(),$('account-password').value);
    $('account-password').value = '';
    if (method === 'signUp' && !result?.session) {
      authMessage = '请查看邮箱中的确认邮件，然后登录。';
      $('account-status').textContent = authMessage;
    }
  } catch (error) {
    $('account-status').textContent = error.message;
  }
});
$('account-sync').addEventListener('click', () => cloud.sync());
$('account-exit').addEventListener('click', async () => {
  try { await cloud.signOut(); }
  catch (error) { $('account-status').textContent = error.message; }
});
$('open-settings').addEventListener('click', () => {
  renderSettings();
  $('settings-status').textContent = '';
  $('settings-dialog').showModal();
});
for (const option of document.querySelectorAll('#settings-dialog [data-theme]')) {
  option.addEventListener('click', () => {
    preferences.theme = option.dataset.theme;
    savePreferences();
    applyTheme();
    renderSettings();
  });
}
for (const option of document.querySelectorAll('#settings-dialog [data-accent]')) {
  option.addEventListener('click', () => {
    preferences.accent = option.dataset.accent;
    savePreferences();
    renderSettings();
  });
}
$('speech-rate').addEventListener('input', event => {
  preferences.rate = Number(event.target.value);
  $('speech-rate-value').textContent = preferences.rate.toFixed(2);
  savePreferences();
});
$('mute-audio').addEventListener('change', event => {
  preferences.mute = event.target.checked;
  savePreferences();
});
$('reset-progress').addEventListener('click', async () => {
  if (!confirm('重置所有学习进度？计划会保留，已练记录和复习安排会清空；登录状态下云存档也会同步清空。')) return;
  const resetButton = $('reset-progress'), status = $('settings-status');
  resetButton.disabled = true;
  status.textContent = '正在重置…';
  try {
    const cleared = {...emptyData(), plans:getData().plans};
    if (owner !== 'guest') await cloud.reset(cleared);
    if (!saveData(owner, cleared)) throw new Error('本机存档写入失败');
    stopAudio();
    active = undefined;
    clearTimeout(studyTimer);
    location.hash = '';
    showRoute();
    status.textContent = '已重置。';
  } catch (error) {
    status.textContent = error.message;
  } finally {
    resetButton.disabled = false;
  }
});
for (const close of document.querySelectorAll('[data-close]')) {
  close.addEventListener('click', () => $(close.dataset.close).close());
}

window.addEventListener('hashchange', () => { if (bank) showRoute(); });
window.addEventListener('storage', event => {
  if (bank && event.key === profilePrefix + owner) showRoute();
});
window.addEventListener('online', () => { if (cloud.owner()) cloud.sync(); });
document.addEventListener('keydown', event => {
  if (!active || event.repeat || event.altKey || event.ctrlKey || event.metaKey ||
      event.target.closest('dialog,input,select,textarea,[contenteditable]') || document.querySelector('dialog[open]')) return;
  if (event.key === '3' && active.cursor > 0) {
    event.preventDefault();
    moveTo(active.cursor - 1);
  } else if (active.entry && event.key === ' ') {
    // 空格始终重新播放发音，即使焦点停在按钮上。
    event.preventDefault();
    playWord(active.entry.word);
  } else if (active.entry) {
    const actions = {'1':'first','2':'second','4':'permanent','5':'remove'};
    if (actions[event.key]) {
      event.preventDefault();
      feedback(actions[event.key]);
    }
  }
});

cloud.restore().catch(() => {});
loadBank().then(result => {
  bank = result;
  $('library-panels').hidden = false;
  $('create-plan').disabled = false;
  showRoute();
}).catch(() => {
  bankMessage.textContent = '词库加载失败，请刷新后重试。';
  bankMessage.classList.add('error');
});

if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
