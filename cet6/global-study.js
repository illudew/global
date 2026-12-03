function createCet6Study(deps) {
'use strict';
var {$, tryGet, trySet, toast, showView, escapeHtml, speak, scheduleSync, accountId} = deps;
/* Global presentation; the queue and feedback use the original V2 scheduler. */
var cetBank, cetQuestion, trail = [], cursor = 0, mode = 'auto';
var earlySeen = new Set();
var lastSpokenEntry = null;
var alphabetic = new Intl.Collator('en', {sensitivity:'base'});
function compareWords(a,b){return alphabetic.compare(a.word,b.word);}
function compareStudyOrder(a,b){
  return a.level.localeCompare(b.level) ||
    (a.frequencyRank || Infinity)-(b.frequencyRank || Infinity) ||
    a.id.localeCompare(b.id);
}
var cetLabels = {due:'到期复习', consolidate:'重点巩固', new:'新词', early:'提前复习', sprint:'全库快刷', focus:'重点复盘'};
var MISS_DELAY = 10 * 60000, SLOW_DELAY = 20 * 60000, SPRINT_GROUP = 100;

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
    var record = b.memory[id], previous = memory[id];
    if (!record) return;
    if (!previous) {memory[id] = record; return;}
    var newest = record.last > previous.last ? record : previous;
    var mark = markTime(record) > markTime(previous) ? record : previous;
    memory[id] = markTime(mark)
      ? Object.assign({}, newest, {permanent:!!mark.permanent, permanentAt:markTime(mark)})
      : newest;
  });
  var daily = a.daily.date > b.daily.date ? a.daily : b.daily;
  if (a.daily.date === b.daily.date) {
    var done = Array.from(new Set(a.daily.done.concat(b.daily.done)));
    var newIds = Array.from(new Set((a.daily.newIds || []).concat(b.daily.newIds || [])));
    daily = Object.assign({}, daily, {done:done, newIds:newIds, newDone:Math.max(a.daily.newDone,b.daily.newDone,newIds.length), items:[]});
  }
  var history = Array.from(new Map(a.history.concat(b.history).map(function(r){return [r.id,r]})).values());
  history.sort(function(x,y){return y.date-x.date});
  var deleted = Object.assign(Object.create(null), a.deleted);
  Object.keys(b.deleted || {}).forEach(function(id){
    var mark=b.deleted[id];
    if(mark && (!deleted[id] || mark.at>deleted[id].at))deleted[id]=mark;
  });
  return Object.assign({}, recent, {
    memory:memory, daily:daily, history:history.slice(0,100), deleted:deleted,
    additions:CET6V2.mergeBank(a.additions,b.additions)
  });
}
function isDeleted(state,id){return state.deleted?.[id]?.removed===true;}
function setDeleted(word,owner,removed){
  if(owner!==cetOwner()){cetEntry();return false;}
  var progress=cetRead(owner);
  if(isDeleted(progress,word.id)===removed)return false;
  var marks=Object.assign(Object.create(null),progress.deleted);
  marks[word.id]={removed:removed,at:Math.max(Date.now(),(marks[word.id]?.at||0)+1)};
  progress.deleted=marks;
  if(!cetSave(owner,progress))return false;
  scheduleSync();
  toast((removed?'已从学习队列删除：':'已撤销删除：')+word.word);
  return true;
}
function markTime(record) {return record.permanentAt || (record.permanent ? record.last : 0);}
function restored(record) {return !!(record && record.permanent===false && record.permanentAt>=record.last);}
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
  lastSpokenEntry = null;
  trail = [];
  cursor = 0;
  mode = 'auto';
  earlySeen.clear();
  showView('cet6');
  renderCet6();
}
function changeMode(next) {
  mode = next;
  trail = [];
  cursor = 0;
  renderCet6();
}
function renderCet6() {
  cetQuestion = null;
  var el = $('view-cet6'), owner = cetOwner();
  el.innerHTML = '<div class="crumb"><button class="back" id="cetBack" type="button">返回</button><span class="crumb-t">六级专项 V2</span></div>'+
    '<p class="tiny">V2 到期复习与记忆排程 · 不计入 Potential · '+(accountId()?'账号进度':'访客进度')+'</p>'+
    '<p class="tiny">快捷键：1 认识／正确 · 2 遗忘／错误 · 3 上一词 · 4 牢记／取消 · 5 删除／撤销 · 空格 听发音</p>'+
    '<p class="tiny"><button class="btn flat" id="cetAccount" type="button">账号与同步</button> <button class="btn flat" id="cetImport" type="button">导入本机 V2／访客进度</button> <a href="cet6/index.html">V2 诊断与原版工具</a></p>'+
    '<details id="cetPermanentList"><summary>管理牢记的单词</summary><div id="cetPermanentItems">正在读取记录…</div></details>'+
    '<details id="cetDeletedList" hidden><summary>管理已删除的单词</summary><div></div></details>'+
    '<div id="cetProgress"></div><div id="cetReviewStatus"></div><div id="cetSprint"></div><div id="cetCard" aria-live="polite">正在加载六级专项…</div>';
  $('cetBack').onclick = function(){cetQuestion=null;showView('cats')};
  $('cetAccount').onclick = function(){cetQuestion=null;showView('settings')};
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
  var card=$('cetCard');
  loadBank().then(function(base){
    if (!card.isConnected || $('view-cet6').classList.contains('hidden')) return;
    if (owner !== cetOwner()) return renderCet6();
    renderPermanentList(base, owner);
    renderDeletedList(base, owner);
    cetRenderQuestion(card, base, owner);
  }).catch(function(){card.textContent='六级词库加载失败，请返回后重试。'});
}
function loadBank() {
  if (!cetBank) cetBank=fetch('cet6/words.json').then(function(r){
    if(!r.ok)throw Error('词库暂不可用');
    return r.json();
  }).catch(function(e){cetBank=null;throw e});
  return cetBank;
}
function coverage(bank, progress) {
  return bank.reduce(function(count, word){
    var record=progress.memory[word.id];
    return count + Number(!!(record && (record.learned || record.permanent)));
  },0);
}
function renderSprint(bank, progress, daily, now) {
  var memory=progress.memory;
  var done = new Set(daily.done);
  var answered = 0, skipped = 0, removed = 0, next = null, focus = [], waitingUntil = Infinity;
  bank.forEach(function(word){
    if(isDeleted(progress,word.id)){removed++;return;}
    var record = memory[word.id];
    if (done.has(word.id)) answered++;
    else if (record?.permanent) skipped++;
    else if (mode === 'sprint' && (!next || compareStudyOrder(word,next)<0)) next=word;
    if (!record?.focusDue || record.permanent) return;
    if (record.focusDue <= now) focus.push({id:word.id,kind:'focus'});
    else waitingUntil = Math.min(waitingUntil, record.focusDue);
  });
  var left = bank.length - answered - skipped - removed;
  var groupLeft = left ? Math.min(left, SPRINT_GROUP - answered % SPRINT_GROUP) : 0;
  var detail = '今日已过 '+answered.toLocaleString()+' / '+bank.length.toLocaleString()+' · 待过 '+left.toLocaleString()+
    ' · 永久免复习跳过 '+skipped.toLocaleString()+(removed?' · 已删除 '+removed.toLocaleString():'');
  var focusText = '可复盘 '+focus.length.toLocaleString()+' 词'+(Number.isFinite(waitingUntil)
    ? ' · 下一批 '+new Date(waitingUntil).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'}) : '');
  var box = $('cetSprint');
  box.innerHTML = '<div class="answer-tools">'+
    '<button class="btn '+(mode==='sprint'?'primary':'flat')+'" type="button" id="cetSprintStart">今日全库快刷</button>'+
    '<button class="btn '+(mode==='focus'?'primary':'flat')+'" type="button" id="cetFocusStart">重点复盘（'+focus.length.toLocaleString()+'）</button></div>'+
    '<p class="tiny">'+escapeHtml(detail+' · '+focusText)+'</p>'+
    (mode==='sprint'?'<p class="tiny">每 100 词一组。本组还剩 '+groupLeft+' 词。今日快刷自动保存。遗忘和慢答分别在 10、20 分钟后可复盘。</p>':'');
  $('cetSprintStart').setAttribute('aria-pressed',String(mode==='sprint'));
  $('cetFocusStart').setAttribute('aria-pressed',String(mode==='focus'));
  $('cetSprintStart').onclick=function(){changeMode('sprint');};
  $('cetFocusStart').onclick=function(){changeMode('focus');};
  return {next:next && {id:next.id,kind:'sprint'},focus:focus,waitingUntil:waitingUntil};
}
function populateCard(button) {
  if(typeof CET6V2==='undefined')return;
  loadBank().then(function(bank){
    var done=coverage(bank,cetRead(cetOwner()));
    button.querySelector('.cc-s').textContent=bank.length.toLocaleString()+' 词 · 已练 '+done.toLocaleString()+' / '+bank.length.toLocaleString()+' · 不计入 Potential';
    button.querySelector('.cc-bar i').style.width=(bank.length?100*done/bank.length:0)+'%';
  }).catch(function(){button.querySelector('.cc-s').textContent='词库加载失败 · 点击重试';});
}
function cancelPermanent(word,owner){
  if(owner!==cetOwner()){cetEntry();return false;}
  var progress=cetRead(owner),record=progress.memory[word.id];
  if(!record?.permanent)return false;
  progress.memory[word.id]=Object.assign({},record,{permanent:false,
    permanentAt:Math.max(Date.now(),markTime(record)+1,record.last+1),due:Date.now()});
  if(!cetSave(owner,progress))return false;
  scheduleSync();
  toast('已恢复复习：'+word.word);
  return true;
}
function renderPermanentList(bank, owner) {
  var progress=cetRead(owner);
  var words=bank.filter(function(word){return progress.memory[word.id]?.permanent && !isDeleted(progress,word.id);}).sort(compareWords);
  var list=$('cetPermanentList');
  list.querySelector('summary').textContent='管理牢记的单词（'+words.length.toLocaleString()+'）';
  function populate(){
    if(!list.open)return;
    var items=$('cetPermanentItems');
    items.replaceChildren();
    if(!words.length){items.textContent='暂无牢记的单词。';return;}
    words.forEach(function(word){
      var row=document.createElement('p');
      row.append(document.createTextNode(word.word+' · '+word.meaning+' '));
      var button=document.createElement('button');
      button.type='button';
      button.className='btn flat';
      button.textContent='取消牢记';
      button.setAttribute('aria-label','取消牢记：'+word.word);
      button.onclick=function(){if(cancelPermanent(word,owner))cetEntry();};
      row.append(button);
      items.append(row);
    });
  }
  list.ontoggle=populate;
  populate();
}
function renderDeletedList(bank,owner){
  var progress=cetRead(owner);
  var words=bank.filter(function(word){return isDeleted(progress,word.id);}).sort(compareWords);
  var list=$('cetDeletedList');
  list.hidden=!words.length;
  list.querySelector('summary').textContent='管理已删除的单词（'+words.length.toLocaleString()+'）';
  list.ontoggle=function(){
    if(!list.open)return;
    var items=list.querySelector('div');
    items.replaceChildren();
    words.forEach(function(word){
      var row=document.createElement('p'), button=document.createElement('button');
      button.type='button';button.className='btn flat';button.textContent='撤销删除';
      button.setAttribute('aria-label','撤销删除：'+word.word);
      button.onclick=function(){if(setDeleted(word,owner,false))cetEntry();};
      row.append(document.createTextNode(word.word+' · '+word.meaning+' '),button);items.append(row);
    });
  };
}
function cetRenderQuestion(card, bank, owner) {
  var progress=cetRead(owner), now=Date.now();
  var daily=progress.daily.date===CET6V2.localDate(now)?progress.daily:CET6V2.newDaily(now);
  var signature=progress.history.length?CET6V2.signature(bank):null;
  var diagnostic=progress.history.find(function(r){return r.bankSignature===signature});
  var available=bank.filter(function(w){return !progress.memory[w.id]?.permanent&&!isDeleted(progress,w.id);});
  var settings=CET6V2.sanitizeSettings(progress.settings);
  var due=[], upcoming=[];
  available.forEach(function(word){
    var record=progress.memory[word.id];
    if(!record?.learned)return;
    var nextDue=record.last+CET6V2.interval(record.S,settings.retention);
    var item={id:word.id, kind:'due', due:nextDue, restored:restored(record)};
    if(item.restored || nextDue<=now)due.push(item);
    else upcoming.push(item);
  });
  var nextDue=upcoming.reduce(function(next,item){return Math.min(next,item.due);},Infinity);
  var info=due.length?'到期复习 '+due.length+' 词。':
    upcoming.length?'暂无到期词。下一批到期：'+new Date(nextDue).toLocaleString()+'。':'暂无已学词可复习。';
  $('cetReviewStatus').innerHTML='<p class="tiny">'+escapeHtml(info)+' <button class="btn flat" type="button" id="cetReviewToggle">'+
    (mode==='auto'?'只复习已学词':'返回自动学习')+'</button></p>';
  $('cetReviewToggle').onclick=function(){
    changeMode(mode==='auto'?'review':'auto');
  };
  var sprint=renderSprint(bank,progress,daily,now);
  var entry=trail[cursor];
  if (!entry) {
    var candidates=due.slice();
    var nextNew=null;
    if(mode==='sprint')candidates=[];
    else if(mode==='focus')candidates=sprint.focus;
    else if(mode==='review'){
      upcoming.forEach(function(item){
        if(!earlySeen.has(item.id))candidates.push({id:item.id,kind:'early'});
      });
    }else{
      var answeredToday=new Set(daily.done);
      var weak=new Set(diagnostic?diagnostic.weak:['L1','L2']);
      available.forEach(function(word){
        if(answeredToday.has(word.id))return;
        var record=progress.memory[word.id];
        if(!record?.learned){
          candidates.push({id:word.id,kind:'new'});
          if(!nextNew || compareStudyOrder(word,nextNew)<0)nextNew=word;
        }
        else if(record.consolidate||weak.has(word.level)||Object.keys(record.errors||{}).length){
          if(record.last+CET6V2.interval(record.S,settings.retention)>now && !restored(record))
            candidates.push({id:word.id,kind:'consolidate'});
        }
      });
    }
    if(mode==='auto'||mode==='review'){
      var restoredNow=due.filter(function(item){return item.restored;});
      if(restoredNow.length)candidates=restoredNow;
    }
    // Keep the review mix. Each new-word slot uses the first eligible word in study order.
    var item=mode==='sprint'?sprint.next:candidates[Math.floor(Math.random()*candidates.length)];
    if(item?.kind==='new')item={id:nextNew.id,kind:'new'};
    if(item){
      entry={item:item, word:bank.find(function(w){return w.id===item.id}), owner:owner};
      trail[cursor]=entry;
    }
  }
  var covered=coverage(bank,progress);
  var total=bank.length.toLocaleString(), done=covered.toLocaleString();
  var pct=bank.length?covered/bank.length*100:0;
  var percent=(Math.floor(pct*100)/100).toFixed(2);
  $('cetProgress').innerHTML='<div class="tiny">全库已练 '+done+' / '+total+' · '+percent+'%</div>'+
    '<div class="cc-bar" role="progressbar" aria-label="全库已练进度" aria-valuemin="0" aria-valuemax="'+bank.length+'" aria-valuenow="'+covered+'" aria-valuetext="'+percent+'%"><i style="width:'+pct+'%"></i></div>';
  function back(){if(cursor>0){cursor--;renderCet6();}}
  if(!entry){
    lastSpokenEntry=null;
    var empty=mode==='sprint'?'今日全库快刷已完成。可以复盘遗忘和慢答词。':
      mode==='focus'?(Number.isFinite(sprint.waitingUntil)?'本批已完成。等下一批到期后，点击「重点复盘」继续。':'暂无待复盘的遗忘或慢答词。'):
      '全库已练 '+done+' / '+total+'。当前没有待学词，可在下次到期后继续。';
    card.innerHTML='<p>'+escapeHtml(empty)+'</p>'+
      (cursor>0?'<button class="btn flat" id="cetPrev" type="button">3 上一词</button>':'');
    if($('cetPrev'))$('cetPrev').onclick=back;
    cetQuestion=function(e){if(e.key==='3'&&!e.repeat){e.preventDefault();back();}};
    return;
  }
  if(entry.owner!==owner)return cetEntry();
  var word=entry.word, current=progress.memory[word.id];
  var removed=isDeleted(progress,word.id);
  var reviewed=!!entry.savedAt || !!current?.permanent || removed;
  var revealed=reviewed, start=performance.now(), elapsed=0;
  card.innerHTML='<div class="card"><div class="card-top"><div class="pills"><span class="pill">'+cetLabels[entry.item.kind]+' · '+escapeHtml(word.level)+'</span></div></div>'+
    '<div class="word">'+escapeHtml(word.word)+'</div>'+
    '<div class="detail hidden" id="cetDetails"></div><div class="actions cet-card-actions">'+
    '<button class="btn primary" id="cetOne" type="button"></button>'+
    '<button class="btn ghost" id="cetTwo" type="button"></button>'+
    '<button class="btn ghost" id="cetForever" type="button">4 牢记</button>'+
    '<button class="btn ghost" id="cetDelete" type="button">5 删除</button></div>'+
    '<div class="answer-tools"><button class="btn flat" id="cetPrev" type="button">3 上一词</button>'+
    '<button class="btn flat" id="cetListen" type="button" aria-keyshortcuts="Space">听发音（空格）</button></div></div>';
  function next(){cursor++;renderCet6();}
  function paint(){
    $('cetDetails').classList.toggle('hidden',!revealed);
    if(revealed)$('cetDetails').textContent=[word.meaning,word.note,(word.confusables||[]).join('、'),
      removed?'已从学习队列删除':current?.permanent?'已牢记':null].filter(Boolean).join(' · ');
    $('cetOne').textContent=reviewed?'1 继续':revealed?'1 正确':'1 认识';
    $('cetTwo').textContent=reviewed?'':revealed?'2 错误':'2 遗忘';
    $('cetTwo').hidden=reviewed;
    $('cetOne').classList.toggle('cet-continue',reviewed);
    $('cetForever').textContent=current?.permanent?'4 取消牢记':'4 牢记';
    $('cetForever').disabled=removed;
    $('cetDelete').textContent=removed?'5 撤销删除':'5 删除';
    $('cetPrev').disabled=cursor===0;
  }
  function grade(correct, permanent) {
    if(!card.isConnected || owner!==cetOwner() || $('view-cet6').classList.contains('hidden'))return;
    var at=Date.now(), latest=cetRead(owner), existing=latest.memory[word.id];
    if(existing?.permanent||isDeleted(latest,word.id))return next();
    var day=latest.daily.date===CET6V2.localDate(at)?latest.daily:CET6V2.newDaily(at);
    var dueNow=existing?.learned && existing.last+CET6V2.interval(existing.S,CET6V2.sanitizeSettings(latest.settings).retention)<=at;
    var early=entry.item.kind==='early' && existing?.learned && !earlySeen.has(word.id);
    var focusReady=!!(existing?.focusDue && existing.focusDue<=at);
    var focused=entry.item.kind==='focus' && focusReady;
    var alreadyDone=day.done.includes(word.id);
    if(!permanent && entry.item.kind==='sprint' && alreadyDone)return next();
    if(!permanent && entry.item.kind==='focus' && !focused)return next();
    if(!permanent && alreadyDone && !restored(existing) && !dueNow && !early && !focused)return next();
    at=Math.max(at,existing?markTime(existing)+1:0);
    var ms=revealed?elapsed:performance.now()-start;
    // A permanent mark on a previously graded card must not add another review.
    var feedback=correct?(ms<=3000?'fast':'slow'):'wrong';
    var record=permanent&&existing?.learned?existing:CET6V2.updateMemory(word,existing,
      feedback,ms,latest.settings.retention,at,'词义遗忘');
    if(permanent || (feedback==='fast' && focusReady))delete record.focusDue;
    else if(feedback==='wrong')record.focusDue=at+MISS_DELAY;
    else if(feedback==='slow')record.focusDue=at+SLOW_DELAY;
    latest.memory[word.id]=permanent?Object.assign({},record,{permanent:true,permanentAt:at,last:at,due:null}):record;
    if(!alreadyDone){
      day.done.push(word.id);
      if(!existing?.learned){
        day.newDone++;day.newIds=(day.newIds||[]).concat(word.id);
      }
    }
    day.items=day.items.filter(function(x){return x.id!==word.id;});
    latest.daily=day;
    if(!cetSave(owner,latest))return;
    entry.savedAt=at;
    if(mode==='review')earlySeen.add(word.id);
    scheduleSync();
    if(!correct && !revealed){renderCet6();return;}
    next();
  }
  $('cetOne').onclick=function(){
    if(reviewed)return next();
    if(revealed)return grade(true,false);
    elapsed=performance.now()-start;revealed=true;paint();
  };
  $('cetTwo').onclick=function(){if(!reviewed)grade(false,false);};
  $('cetPrev').onclick=back;
  $('cetForever').onclick=function(){
    if(cetRead(owner).memory[word.id]?.permanent){
      if(cancelPermanent(word,owner)){
        trail[cursor]={item:{id:word.id,kind:'due'},word:word,owner:owner};
        renderCet6();
      }
      return;
    }
    grade(true,true);
  };
  $('cetListen').onclick=function(){speak(word.word);};
  $('cetDelete').onclick=function(){
    var deleted=isDeleted(cetRead(owner),word.id);
    if(setDeleted(word,owner,!deleted))renderCet6();
  };
  cetQuestion=function(e){
    if(e.repeat||e.altKey||e.ctrlKey||e.metaKey||e.target.closest('input,select,textarea,[contenteditable]'))return;
    if(e.key===' ' && !e.target.closest('summary')){e.preventDefault();$('cetListen').click();return;}
    var button=$(({1:'cetOne',2:'cetTwo',3:'cetPrev',4:'cetForever',5:'cetDelete'})[e.key]);
    if(button&&!button.hidden&&!button.disabled){e.preventDefault();button.click();}
  };
  paint();
  if(lastSpokenEntry!==entry){
    lastSpokenEntry=entry;
    speak(word.word);
  }
}
return {entry:cetEntry, read:cetRead, acceptRemote:cetAcceptRemote, populateCard:populateCard,
  keydown:function(e){if(cetQuestion)cetQuestion(e);}};
}
