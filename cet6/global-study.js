function createCet6Study(deps) {
'use strict';
var {$, tryGet, trySet, toast, showView, escapeHtml, shuffle, speak, scheduleSync, accountId} = deps;
/* Global presentation; the queue and feedback use the original V2 scheduler. */
var cetBank, cetQuestion, cetDirection = 'en', cetFilter = 'all';
var cetLabels = {due:'到期复习', consolidate:'重点巩固', new:'新词'};

function cetOwner() { return accountId() || 'guest'; }
function cetRead(owner) {
  try {
    var data = JSON.parse(tryGet('global-cet6-v2:' + owner) || 'null');
    if (data && data.version === 1 && data.memory && data.daily && data.settings && Array.isArray(data.history) && Array.isArray(data.additions)) return data;
  } catch (_) {}
  return CET6V2.initialState();
}
function cetMerge(a, b) {
  if (!b || b.version !== 1 || !b.memory || !b.daily || !b.settings || !Array.isArray(b.history) || !Array.isArray(b.additions)) return a;
  var recent = (b.settingsAt || 0) > (a.settingsAt || 0) ? b : a;
  var memory = Object.assign(Object.create(null), a.memory);
  Object.keys(b.memory).forEach(function(id) {
    var record = b.memory[id];
    if (record && (!memory[id] || record.last > memory[id].last)) memory[id] = record;
  });
  var daily = a.daily.date > b.daily.date ? a.daily : b.daily;
  if (a.daily.date === b.daily.date) {
    var done = Array.from(new Set(a.daily.done.concat(b.daily.done)));
    var newIds = Array.from(new Set((a.daily.newIds || []).concat(b.daily.newIds || [])));
    daily = Object.assign({}, daily, {done:done, newIds:newIds, newDone:Math.max(a.daily.newDone,b.daily.newDone,newIds.length), items:[]});
  }
  var history = Array.from(new Map(a.history.concat(b.history).map(function(r){return [r.id,r]})).values());
  history.sort(function(x,y){return y.date-x.date});
  return Object.assign({}, recent, {
    memory:memory, daily:daily, history:history.slice(0,100),
    additions:CET6V2.mergeBank(a.additions,b.additions)
  });
}
function cetSave(owner, progress) {
  if (trySet('global-cet6-v2:' + owner, JSON.stringify(progress))) return true;
  toast('六级进度保存失败，请检查浏览器存储空间');
  return false;
}
function cetAcceptRemote(owner, data) {
  if (data && typeof CET6V2 !== 'undefined' && !cetSave(owner, cetMerge(cetRead(owner), data))) {
    throw Error('无法保存合并后的六级进度');
  }
}
function cetEntry() {
  cetQuestion = null;
  showView('cet6');
  renderCet6();
}
function renderCet6() {
  var el = $('view-cet6'), owner = cetOwner();
  el.innerHTML = '<div class="crumb"><button class="back" id="cetBack" type="button">返回</button><span class="crumb-t">六级专项 V2</span></div>'+
    '<p class="tiny">V2 到期复习与记忆排程 · 不计入 Potential · '+(accountId()?'账号进度':'访客进度')+'</p>'+
    '<div class="actions"><select id="cetDirection" aria-label="答题方向"><option value="en">英译汉</option><option value="zh">中译英</option></select> '+
    '<select id="cetFilter" aria-label="学习队列"><option value="all">全部</option><option value="due">到期复习</option><option value="consolidate">重点巩固</option><option value="new">新词</option></select></div>'+
    '<p class="tiny"><button class="btn flat" id="cetAccount" type="button">账号与同步</button> <button class="btn flat" id="cetImport" type="button">导入本机 V2／访客进度</button> <a href="cet6/index.html">V2 诊断与原版工具</a></p>'+
    '<div id="cetCard" aria-live="polite">正在加载六级专项…</div>';
  $('cetBack').onclick = function(){cetQuestion=null;showView('cats')};
  $('cetAccount').onclick = function(){cetQuestion=null;showView('settings')};
  $('cetDirection').value=cetDirection;
  $('cetFilter').value=cetFilter;
  $('cetDirection').onchange=function(){cetDirection=this.value;renderCet6()};
  $('cetFilter').onchange=function(){cetFilter=this.value;renderCet6()};
  $('cetImport').onclick=function(){
    if (owner !== cetOwner()) return cetEntry();
    if (!confirm('将本浏览器的原版 V2 和访客记录合并到当前'+(accountId()?'账号':'访客档案')+'？')) return;
    var local;
    try {local=JSON.parse(tryGet('words-cet6.v1') || 'null')} catch (_) {}
    var progress = cetMerge(cetRead(owner), local);
    if(owner !== 'guest') progress=cetMerge(progress,cetRead('guest'));
    if(local && local.version === 1 && local.settings && !progress.settingsAt){
      progress.settings=CET6V2.sanitizeSettings(local.settings);
      progress.settingsAt=Date.now();
    }
    if (cetSave(owner,progress)){scheduleSync();renderCet6();}
  };
  if (typeof CET6V2 === 'undefined') { $('cetCard').textContent='V2 调度器尚未加载，请刷新后重试。'; return; }
  if (!cetBank) cetBank=fetch('cet6/words.json').then(function(r){
    if(!r.ok)throw Error('词库暂不可用');
    return r.json();
  }).catch(function(e){cetBank=null;throw e});
  var card=$('cetCard');
  cetBank.then(function(base){
    if (!card.isConnected || $('view-cet6').classList.contains('hidden')) return;
    if (owner !== cetOwner()) return renderCet6();
    cetRenderQuestion(card, base, owner);
  }).catch(function(){card.textContent='六级词库加载失败，请返回后重试。'});
}
function cetRenderQuestion(card, base, owner) {
  var progress=cetRead(owner), now=Date.now();
  var daily=progress.daily.date===CET6V2.localDate(now)?progress.daily:CET6V2.newDaily(now);
  var bank=CET6V2.mergeBank(progress.builtin===false?[]:base,progress.additions);
  var signature=CET6V2.signature(bank);
  var diagnostic=progress.history.find(function(r){return r.bankSignature===signature});
  var plan=CET6V2.buildPlan(bank,progress.memory,CET6V2.sanitizeSettings(progress.settings),
    diagnostic?diagnostic.stage:'薄弱',diagnostic?diagnostic.weak:['L1','L2'],daily,now);
  var item=plan.find(function(p){return cetFilter==='all'||p.kind===cetFilter});
  if(!item){cetQuestion=null;card.textContent='此队列暂无待学词。可切换队列，或在下次到期后继续。';return;}
  var word=bank.find(function(w){return w.id===item.id}), english=cetDirection==='en';
  var meaning=word.meaning.replace(new RegExp(word.word.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'gi'),'［…］');
  var options=[];
  if (english) {
    var alternatives=bank.filter(function(w){return w.level===word.level}).map(function(w){return w.meaning});
    var distinct=Array.from(new Set((word.distractors||[]).concat(alternatives)));
    var distractors=shuffle(distinct.filter(function(m){return m && m!==word.meaning})).slice(0,3);
    options=shuffle([word.meaning].concat(distractors));
  }
  card.innerHTML='<div class="card"><div class="card-top"><div class="pills"><span class="pill">'+cetLabels[item.kind]+' · '+word.level+'</span><span class="pill dim">预测保留率 '+Math.round(CET6V2.retention(progress.memory[word.id])*100)+'%</span></div><span class="phonetic">今日 '+daily.done.length+' / '+progress.settings.dailyLimit+'</span></div>'+
    (english?'<div class="word">'+escapeHtml(word.word)+'</div><div class="opt-zone"><div class="options">'+options.map(function(m,i){
      return '<button type="button" class="opt" data-cet-option="'+i+'"><span class="idx">'+(i+1)+'</span><span class="txt">'+escapeHtml(m)+'</span></button>';
    }).join('')+'</div></div>':'<div class="meaning">'+escapeHtml(meaning)+'</div><form id="cetAnswer" class="answer-row"><input class="answer-input" aria-label="英文拼写" placeholder="输入英文…" autocomplete="off" required><button class="btn primary">提交</button></form>')+
    '<div class="answer-tools"><button type="button" class="btn flat" id="cetListen">听发音</button> <button type="button" class="btn flat" id="cetSkip">不认识</button></div><div id="cetResult" class="feedback"></div><div id="cetDetails" class="detail hidden"></div><div class="actions"><button type="button" class="btn primary hidden" id="cetNext">继续</button></div></div>';
  var start=performance.now(), answered=false;
  function answer(correct, clicked) {
    if(answered||owner!==cetOwner()||!card.isConnected||$('view-cet6').classList.contains('hidden'))return;
    var at=Date.now(), elapsed=performance.now()-start, latest=cetRead(owner);
    var day=latest.daily.date===CET6V2.localDate(at)?latest.daily:CET6V2.newDaily(at);
    if(day.done.includes(word.id)){renderCet6();return;}
    var grade=correct?(elapsed<=3000?'fast':'slow'):'wrong';
    var memory=CET6V2.updateMemory(word,latest.memory[word.id],grade,elapsed,latest.settings.retention,at,english?'词义遗忘':'产出错误');
    latest.memory[word.id]=memory;
    day.done.push(word.id);
    if(item.kind==='new'){day.newDone++; day.newIds=(day.newIds||[]).concat(word.id);}
    day.items=day.items.filter(function(x){return x.id!==word.id});
    latest.daily=day;
    if(!cetSave(owner,latest))return;
    answered=true;scheduleSync();
    card.querySelectorAll('[data-cet-option]').forEach(function(button){
      button.disabled=true;
      if(options[+button.dataset.cetOption]===word.meaning)button.classList.add('is-correct');
      else if(button===clicked)button.classList.add('sel-wrong');
    });
    if ($('cetAnswer')) $('cetAnswer').querySelectorAll('input,button').forEach(function(x){x.disabled=true});
    $('cetSkip').disabled=true;
    $('cetResult').textContent=(correct?(grade==='fast'?'答对 · 快速回忆':'答对 · 慢速回忆'):'答错／未回忆出')+' · 下次到期 '+new Date(memory.due).toLocaleString();
    $('cetDetails').classList.remove('hidden');
    $('cetDetails').textContent=[word.word,word.meaning,word.note,(word.confusables||[]).join('、')].filter(Boolean).join(' · ');
    $('cetNext').classList.remove('hidden');$('cetNext').focus();
  }
  card.querySelectorAll('[data-cet-option]').forEach(function(button){button.onclick=function(){answer(options[+button.dataset.cetOption]===word.meaning,button)}});
  if($('cetAnswer'))$('cetAnswer').onsubmit=function(e){
    e.preventDefault();
    answer(CET6V2.normalizeAnswer(this.querySelector('input').value)===CET6V2.normalizeAnswer(word.word));
  };
  $('cetListen').onclick=function(){speak(word.word)};
  $('cetSkip').onclick=function(){answer(false)};
  $('cetNext').onclick=renderCet6;
  cetQuestion=function(e){
    if(!answered&&english&&/^[1-4]$/.test(e.key)&&!e.target.matches('input,select,textarea')){
      var option=card.querySelector('[data-cet-option="'+(Number(e.key)-1)+'"]');
      if(option){e.preventDefault();option.click();}
    }
  };
}

return {entry:cetEntry, read:cetRead, acceptRemote:cetAcceptRemote, keydown:function(e){if(cetQuestion)cetQuestion(e)}};
}
