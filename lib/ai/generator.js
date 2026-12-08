'use strict';

/**
 * App generator.
 *
 * Two engines:
 *  - "llm":     when an OpenAI-compatible API key is configured (AI_API_KEY or
 *               OPENAI_API_KEY), the prompt is turned into a complete app.
 *  - "offline": a built-in Persian generator that recognises the requested app
 *               type and emits a real, working, offline-first web app.
 *
 * Every generated app is fully self contained (HTML + CSS + JS in one file) so
 * the packaged APK never needs a server or a URL to work.
 */

const crypto = require('crypto');

const MAX_HTML = 400000;
const MAX_PROMPT = 2000;

const ACCENTS = ['#4ade80', '#60a5fa', '#f472b6', '#fbbf24', '#a78bfa', '#22d3ee'];

function pickAccent(seed) {
  const hash = crypto.createHash('sha256').update(String(seed)).digest();
  return ACCENTS[hash[0] % ACCENTS.length];
}

function esc(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Persian-friendly app title out of a free-form prompt. */
function titleFromPrompt(prompt) {
  let text = String(prompt || '').replace(/[\r\n\t]+/g, ' ').trim();
  text = text.replace(/^(لطفا|لطفاً|میخوام|می‌خوام|میخواهم|یک|یه|یک عدد)\s+/i, '');
  text = text.replace(/^(اپ|اپلیکیشن|برنامه|application|app)\s*/i, '');
  text = text.replace(/^(بساز|درست کن|بسازید|بنیان|برای من|برای|that|to)\s*/i, '');
  text = text.replace(/\s+/g, ' ').trim();
  if (!text) return 'برنامه من';
  const words = text.split(' ').slice(0, 5).join(' ');
  return words.length > 34 ? `${words.slice(0, 34)}…` : words;
}

function packageNameFor(prompt, salt) {
  const hash = crypto
    .createHash('sha256')
    .update(`${prompt}|${salt || ''}`)
    .digest('hex')
    .slice(0, 10);
  return `com.appjet.app${hash}`;
}

const KINDS = [
  { kind: 'notes', words: ['یادداشت', 'نوت', 'note', 'memo', 'دفترچه'] },
  { kind: 'todo', words: ['کار', 'تودو', 'todo', 'task', 'چک‌لیست', 'چکلیست', 'برنامه روزانه'] },
  { kind: 'timer', words: ['تایمر', 'کرنومتر', 'timer', 'stopwatch', 'پومودورو', 'pomodoro', 'زمان'] },
  { kind: 'counter', words: ['شمارنده', 'شمارش', 'counter', 'tally', 'تسبیح', 'ذکر'] },
  { kind: 'calculator', words: ['ماشین حساب', 'حسابگر', 'calculator', 'محاسبه'] },
  { kind: 'expense', words: ['هزینه', 'خرج', 'حسابدار', 'expense', 'budget', 'پول', 'دخل'] },
  { kind: 'water', words: ['آب', 'water', 'نوشیدن'] },
];

function detectKind(prompt) {
  const text = String(prompt || '').toLowerCase();
  for (const entry of KINDS) {
    if (entry.words.some((word) => text.includes(word.toLowerCase()))) return entry.kind;
  }
  return 'scratch';
}

const STYLE = `
*{box-sizing:border-box}
html,body{margin:0;padding:0}
body{
  font-family:"Vazirmatn","Segoe UI",Tahoma,system-ui,-apple-system,sans-serif;
  background:radial-gradient(1200px 600px at 85% -10%,#1d2b58 0%,#0b1020 55%);
  color:#eef2ff;min-height:100vh;direction:rtl;
  -webkit-tap-highlight-color:transparent;
}
header{padding:22px 18px 4px;max-width:760px;margin:0 auto}
h1{font-size:21px;margin:0 0 6px;line-height:1.5}
.sub{margin:0;color:#9aa6c7;font-size:13px;line-height:1.7}
main{padding:14px 18px 44px;max-width:760px;margin:0 auto}
.card{background:#141b2f;border:1px solid #243050;border-radius:16px;padding:14px;margin-bottom:12px}
.card h2{font-size:14px;margin:0 0 10px;color:#9aa6c7;font-weight:600}
input[type=text],input[type=number],textarea{
  width:100%;background:#0e1526;border:1px solid #243050;color:#eef2ff;
  border-radius:12px;padding:12px;font-size:15px;font-family:inherit
}
textarea{min-height:96px;resize:vertical;line-height:1.8}
button{
  cursor:pointer;border:0;border-radius:12px;padding:12px 16px;font-size:15px;
  font-weight:700;font-family:inherit;background:var(--accent,#4ade80);color:#06101f
}
button.ghost{background:transparent;border:1px solid #243050;color:#eef2ff;font-weight:600}
button:active{transform:translateY(1px)}
.row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.list{list-style:none;padding:0;margin:0}
.list li{display:flex;gap:10px;align-items:center;padding:11px 0;border-bottom:1px dashed #243050}
.list li:last-child{border-bottom:0}
.list .grow{flex:1;word-break:break-word;line-height:1.8}
.done .grow{opacity:.5;text-decoration:line-through}
.big{font-size:44px;font-weight:800;text-align:center;letter-spacing:2px;margin:6px 0}
.muted{color:#9aa6c7;font-size:12px;line-height:1.8}
.grid{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}
.key{background:#0e1526;border:1px solid #243050;border-radius:12px;padding:16px 0;text-align:center;font-size:17px;color:#eef2ff;font-weight:600}
.key.accent{background:var(--accent,#4ade80);color:#06101f}
.chip{background:#0e1526;border:1px solid #243050;color:#cbd5f5;border-radius:999px;padding:8px 12px;font-size:12px}
.del{background:transparent;color:#f87171;border:0;font-size:18px;padding:4px 8px}
footer{text-align:center;color:#64748b;font-size:11px;padding:0 18px 26px}
`;

function renderPage({ title, tagline, accent, body, script }) {
  return `<!doctype html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#0b1020">
<title>${esc(title)}</title>
<style>:root{--accent:${accent}}${STYLE}</style>
</head>
<body>
<header>
  <h1>${esc(title)}</h1>
  <p class="sub">${esc(tagline)}</p>
</header>
<main>
${body}
</main>
<footer>ساخته شده با AppJet · کاملاً آفلاین روی گوشی</footer>
<script>
(function(){
  var A = window.Android || null;
  function toast(msg){ try { if (A && A.toast) { A.toast(msg); return; } } catch(e){} }
  function buzz(ms){ try { if (A && A.vibrate) A.vibrate(ms||18); } catch(e){} }
  function load(key, fallback){
    try { var raw = localStorage.getItem('appjet:'+key); return raw ? JSON.parse(raw) : fallback; }
    catch(e){ return fallback; }
  }
  function save(key, value){ try { localStorage.setItem('appjet:'+key, JSON.stringify(value)); } catch(e){} }
  window.AJ = { toast: toast, buzz: buzz, load: load, save: save };
})();
${script}
</script>
</body>
</html>`;
}

/* ------------------------------ templates ------------------------------ */

function notesApp(name) {
  const body = `
<section class="card">
  <h2>یادداشت تازه</h2>
  <textarea id="text" placeholder="امروز چه چیزی را باید یادم بماند؟"></textarea>
  <div class="row" style="margin-top:10px">
    <button id="add">ذخیره یادداشت</button>
    <span class="muted" id="count"></span>
  </div>
</section>
<section class="card">
  <h2>یادداشت‌های من</h2>
  <ul class="list" id="list"></ul>
  <p class="muted" id="empty">هنوز یادداشتی ثبت نشده است.</p>
</section>`;
  const script = `
(function(){
  var KEY='notes', items=AJ.load(KEY, []);
  var list=document.getElementById('list'), empty=document.getElementById('empty'),
      count=document.getElementById('count'), box=document.getElementById('text');
  function render(){
    list.innerHTML='';
    items.forEach(function(n, i){
      var li=document.createElement('li');
      var span=document.createElement('span'); span.className='grow'; span.textContent=n.text;
      var del=document.createElement('button'); del.className='del'; del.textContent='×';
      del.onclick=function(){ items.splice(i,1); AJ.save(KEY, items); AJ.buzz(12); render(); };
      li.appendChild(span); li.appendChild(del); list.appendChild(li);
    });
    empty.style.display = items.length ? 'none' : 'block';
    count.textContent = items.length ? items.length + ' یادداشت' : '';
  }
  document.getElementById('add').onclick=function(){
    var text=(box.value||'').trim();
    if(!text){ AJ.toast('متن یادداشت خالی است'); return; }
    items.unshift({text:text, at:Date.now()});
    AJ.save(KEY, items); box.value=''; AJ.buzz(18); AJ.toast('ذخیره شد'); render();
  };
  render();
})();`;
  return { body, script, tagline: `${name} — یادداشت‌هایت را سریع ثبت کن، همه‌جا روی گوشی ذخیره می‌شوند.` };
}

function todoApp(name) {
  const body = `
<section class="card">
  <h2>کار جدید</h2>
  <div class="row">
    <input type="text" id="text" placeholder="مثلاً: خرید نان">
    <button id="add">افزودن</button>
  </div>
</section>
<section class="card">
  <h2>فهرست کارها</h2>
  <ul class="list" id="list"></ul>
  <p class="muted" id="empty">فهرست خالی است. اولین کار را اضافه کن.</p>
  <div class="row" style="margin-top:10px">
    <span class="muted" id="progress"></span>
    <button class="ghost" id="clear">حذف انجام‌شده‌ها</button>
  </div>
</section>`;
  const script = `
(function(){
  var KEY='todo', items=AJ.load(KEY, []);
  var list=document.getElementById('list'), empty=document.getElementById('empty'),
      progress=document.getElementById('progress'), box=document.getElementById('text');
  function render(){
    list.innerHTML='';
    items.forEach(function(t, i){
      var li=document.createElement('li'); if(t.done) li.className='done';
      var box2=document.createElement('input'); box2.type='checkbox'; box2.checked=!!t.done;
      box2.onchange=function(){ t.done=box2.checked; AJ.save(KEY, items); AJ.buzz(12); render(); };
      var span=document.createElement('span'); span.className='grow'; span.textContent=t.text;
      var del=document.createElement('button'); del.className='del'; del.textContent='×';
      del.onclick=function(){ items.splice(i,1); AJ.save(KEY, items); render(); };
      li.appendChild(box2); li.appendChild(span); li.appendChild(del); list.appendChild(li);
    });
    empty.style.display = items.length ? 'none' : 'block';
    var done = items.filter(function(t){ return t.done; }).length;
    progress.textContent = items.length ? done + ' از ' + items.length + ' انجام شد' : '';
  }
  function add(){
    var text=(box.value||'').trim(); if(!text) return;
    items.push({text:text, done:false}); AJ.save(KEY, items); box.value=''; AJ.buzz(18); render();
  }
  document.getElementById('add').onclick=add;
  box.addEventListener('keydown', function(e){ if(e.key==='Enter') add(); });
  document.getElementById('clear').onclick=function(){
    items = items.filter(function(t){ return !t.done; });
    AJ.save(KEY, items); render();
  };
  render();
})();`;
  return { body, script, tagline: `${name} — کارهای روزت را بنویس، تیک بزن و پیشرفتت را ببین.` };
}

function timerApp(name) {
  const body = `
<section class="card">
  <div class="big" id="clock">۲۵:۰۰</div>
  <div class="row" style="justify-content:center">
    <button id="start">شروع</button>
    <button class="ghost" id="reset">بازنشانی</button>
  </div>
  <div class="row" style="justify-content:center;margin-top:12px">
    <button class="chip" data-min="5">۵ دقیقه</button>
    <button class="chip" data-min="15">۱۵ دقیقه</button>
    <button class="chip" data-min="25">۲۵ دقیقه</button>
    <button class="chip" data-min="45">۴۵ دقیقه</button>
  </div>
  <p class="muted" id="hint" style="text-align:center;margin:12px 0 0">یک زمان انتخاب کن و شروع کن.</p>
</section>
<section class="card">
  <h2>جلسه‌های امروز</h2>
  <p class="big" id="sessions" style="font-size:28px">۰</p>
  <p class="muted">هر بار که تایمر کامل شود یک جلسه ثبت می‌شود.</p>
</section>`;
  const script = `
(function(){
  var KEY='timer', total=25*60, left=total, timer=null;
  var clock=document.getElementById('clock'), hint=document.getElementById('hint'),
      sessionsEl=document.getElementById('sessions'), startBtn=document.getElementById('start');
  var state=AJ.load(KEY, {sessions:0, day:new Date().toDateString()});
  if(state.day!==new Date().toDateString()){ state={sessions:0, day:new Date().toDateString()}; }
  function fa(n){ return String(n).replace(/[0-9]/g, function(d){ return '۰۱۲۳۴۵۶۷۸۹'[+d]; }); }
  function paint(){
    var m=Math.floor(left/60), s=left%60;
    clock.textContent = fa(('0'+m).slice(-2)) + ':' + fa(('0'+s).slice(-2));
    sessionsEl.textContent = fa(state.sessions);
  }
  function tick(){
    left--;
    if(left<=0){ stop(); left=total; state.sessions++; AJ.save(KEY, state); AJ.buzz(220); AJ.toast('زمان تمام شد!'); paint(); return; }
    paint();
  }
  function stop(){ if(timer){ clearInterval(timer); timer=null; startBtn.textContent='شروع'; } }
  startBtn.onclick=function(){
    if(timer){ stop(); hint.textContent='متوقف شد.'; return; }
    startBtn.textContent='توقف'; hint.textContent='در حال شمارش…';
    timer=setInterval(tick, 1000);
  };
  document.getElementById('reset').onclick=function(){ stop(); left=total; paint(); hint.textContent='بازنشانی شد.'; };
  Array.prototype.forEach.call(document.querySelectorAll('[data-min]'), function(b){
    b.onclick=function(){ stop(); total=(+b.getAttribute('data-min'))*60; left=total; paint(); hint.textContent='آماده: ' + b.textContent; };
  });
  paint();
})();`;
  return { body, script, tagline: `${name} — تایمر تمرکز با بازه‌های آماده و شمارش جلسه‌های روز.` };
}

function counterApp(name) {
  const body = `
<section class="card">
  <div class="big" id="value">۰</div>
  <div class="row" style="justify-content:center">
    <button class="ghost" id="minus">− یک</button>
    <button id="plus">+ یک</button>
  </div>
  <div class="row" style="justify-content:center;margin-top:12px">
    <button class="ghost" id="reset">صفر کردن</button>
  </div>
</section>
<section class="card">
  <h2>هدف</h2>
  <div class="row">
    <input type="number" id="goal" min="1" value="100" style="max-width:140px">
    <span class="muted" id="status"></span>
  </div>
</section>`;
  const script = `
(function(){
  var KEY='counter', state=AJ.load(KEY, {count:0, goal:100});
  var valueEl=document.getElementById('value'), status=document.getElementById('status'), goalInput=document.getElementById('goal');
  goalInput.value = state.goal;
  function fa(n){ return String(n).replace(/[0-9]/g, function(d){ return '۰۱۲۳۴۵۶۷۸۹'[+d]; }); }
  function paint(){
    valueEl.textContent = fa(state.count);
    var pct = state.goal>0 ? Math.round(state.count/state.goal*100) : 0;
    status.textContent = pct + '٪ از هدف ' + fa(state.goal);
  }
  document.getElementById('plus').onclick=function(){ state.count++; AJ.save(KEY,state); AJ.buzz(14); paint(); };
  document.getElementById('minus').onclick=function(){ if(state.count>0) state.count--; AJ.save(KEY,state); paint(); };
  document.getElementById('reset').onclick=function(){ state.count=0; AJ.save(KEY,state); AJ.toast('صفر شد'); paint(); };
  goalInput.onchange=function(){ var g=parseInt(goalInput.value,10); state.goal=(g>0?g:100); AJ.save(KEY,state); paint(); };
  paint();
})();`;
  return { body, script, tagline: `${name} — شمارندهٔ ساده با هدف روزانه و ذخیرهٔ خودکار.` };
}

function calculatorApp(name) {
  const body = `
<section class="card">
  <div class="big" id="screen" style="font-size:34px;min-height:52px;overflow:hidden">0</div>
  <div class="grid" id="pad" style="margin-top:10px"></div>
</section>
<p class="muted" id="history"></p>`;
  const script = `
(function(){
  var screen=document.getElementById('screen'), pad=document.getElementById('pad'), hist=document.getElementById('history');
  var keys=['C','(',')','÷','7','8','9','×','4','5','6','−','1','2','3','+','0','.','⌫','='];
  var expr='';
  function fa(n){ return String(n).replace(/[0-9]/g, function(d){ return '۰۱۲۳۴۵۶۷۸۹'[+d]; }); }
  function paint(){ screen.textContent = expr ? fa(expr) : '۰'; }
  function evaluate(raw){
    var src = raw.replace(/÷/g,'/').replace(/×/g,'*').replace(/−/g,'-');
    if(!/^[-+*/(). 0-9]+$/.test(src)) throw new Error('bad');
    var result = Function('"use strict";return (' + src + ')')();
    if(typeof result!=='number' || !isFinite(result)) throw new Error('bad');
    return Math.round(result*1e10)/1e10;
  }
  keys.forEach(function(k){
    var b=document.createElement('button');
    b.className='key' + ('=+−×÷'.indexOf(k)>=0 ? ' accent' : '');
    b.textContent = k==='C' ? 'C' : k;
    b.onclick=function(){
      AJ.buzz(10);
      if(k==='C'){ expr=''; paint(); return; }
      if(k==='⌫'){ expr=expr.slice(0,-1); paint(); return; }
      if(k==='='){
        if(!expr) return;
        try { var r=evaluate(expr); hist.textContent = fa(expr) + ' = ' + fa(r); expr=String(r); paint(); }
        catch(e){ AJ.toast('عبارت معتبر نیست'); }
        return;
      }
      expr+=k; paint();
    };
    pad.appendChild(b);
  });
  paint();
})();`;
  return { body, script, tagline: `${name} — ماشین‌حساب سریع و آفلاین با پشتیبانی از پرانتز.` };
}

function expenseApp(name) {
  const body = `
<section class="card">
  <h2>هزینهٔ جدید</h2>
  <div class="row">
    <input type="text" id="title" placeholder="بابت چی؟" style="flex:2;min-width:150px">
    <input type="number" id="amount" placeholder="مبلغ" style="flex:1;min-width:100px">
  </div>
  <div class="row" style="margin-top:10px">
    <button id="add">ثبت هزینه</button>
    <span class="muted" id="total"></span>
  </div>
</section>
<section class="card">
  <h2>امروز</h2>
  <ul class="list" id="list"></ul>
  <p class="muted" id="empty">هنوز هزینه‌ای ثبت نشده است.</p>
</section>`;
  const script = `
(function(){
  var KEY='expense', items=AJ.load(KEY, []);
  var list=document.getElementById('list'), empty=document.getElementById('empty'), total=document.getElementById('total');
  function fa(n){ return String(n).replace(/[0-9]/g, function(d){ return '۰۱۲۳۴۵۶۷۸۹'[+d]; }); }
  function money(n){ return fa(String(n).replace(/\\B(?=(\\d{3})+(?!\\d))/g, ',')); }
  function render(){
    list.innerHTML='';
    items.forEach(function(it, i){
      var li=document.createElement('li');
      var span=document.createElement('span'); span.className='grow';
      span.textContent = it.title + ' — ' + money(it.amount) + ' تومان';
      var del=document.createElement('button'); del.className='del'; del.textContent='×';
      del.onclick=function(){ items.splice(i,1); AJ.save(KEY,items); render(); };
      li.appendChild(span); li.appendChild(del); list.appendChild(li);
    });
    empty.style.display = items.length ? 'none' : 'block';
    var sum = items.reduce(function(a,b){ return a + b.amount; }, 0);
    total.textContent = 'جمع: ' + money(sum) + ' تومان';
  }
  document.getElementById('add').onclick=function(){
    var t=document.getElementById('title'), a=document.getElementById('amount');
    var title=(t.value||'').trim(), amount=parseInt(a.value,10);
    if(!title || !(amount>0)){ AJ.toast('عنوان و مبلغ را کامل کن'); return; }
    items.unshift({title:title, amount:amount, at:Date.now()});
    AJ.save(KEY, items); t.value=''; a.value=''; AJ.buzz(16); render();
  };
  render();
})();`;
  return { body, script, tagline: `${name} — خرج‌های روزانه را ثبت کن و جمع آن‌ها را ببین.` };
}

function waterApp(name) {
  const body = `
<section class="card">
  <div class="big" id="value">۰</div>
  <p class="muted" style="text-align:center" id="status">هدف: ۸ لیوان</p>
  <div class="row" style="justify-content:center">
    <button id="add">یک لیوان نوشیدم</button>
    <button class="ghost" id="reset">بازنشانی</button>
  </div>
</section>`;
  const script = `
(function(){
  var KEY='water', state=AJ.load(KEY, {cups:0, day:new Date().toDateString()});
  if(state.day!==new Date().toDateString()) state={cups:0, day:new Date().toDateString()};
  var valueEl=document.getElementById('value'), status=document.getElementById('status');
  function fa(n){ return String(n).replace(/[0-9]/g, function(d){ return '۰۱۲۳۴۵۶۷۸۹'[+d]; }); }
  function paint(){
    valueEl.textContent = fa(state.cups) + ' / ۸';
    status.textContent = state.cups>=8 ? 'هدف امروز کامل شد 🎉' : 'هدف: ۸ لیوان';
  }
  document.getElementById('add').onclick=function(){
    state.cups++; AJ.save(KEY,state); AJ.buzz(18);
    if(state.cups===8) AJ.toast('آفرین! هدف امروز کامل شد');
    paint();
  };
  document.getElementById('reset').onclick=function(){ state.cups=0; AJ.save(KEY,state); paint(); };
  paint();
})();`;
  return { body, script, tagline: `${name} — مصرف آب روزانه را با یک ضربه ثبت کن.` };
}

function scratchApp(name, prompt) {
  const body = `
<section class="card">
  <h2>دربارهٔ این برنامه</h2>
  <p class="muted" style="line-height:2">${esc(prompt)}</p>
</section>
<section class="card">
  <h2>یادداشت سریع</h2>
  <textarea id="text" placeholder="چیزی بنویس و ذخیره کن…"></textarea>
  <div class="row" style="margin-top:10px">
    <button id="save">ذخیره</button>
    <button class="ghost" id="listBtn">نمایش همه</button>
  </div>
</section>
<section class="card">
  <h2>ذخیره‌شده‌ها</h2>
  <ul class="list" id="list"></ul>
  <p class="muted" id="empty">خالی است.</p>
</section>`;
  const script = `
(function(){
  var KEY='scratch', items=AJ.load(KEY, []);
  var list=document.getElementById('list'), empty=document.getElementById('empty'), box=document.getElementById('text');
  function render(){
    list.innerHTML='';
    items.forEach(function(t, i){
      var li=document.createElement('li');
      var span=document.createElement('span'); span.className='grow'; span.textContent=t;
      var del=document.createElement('button'); del.className='del'; del.textContent='×';
      del.onclick=function(){ items.splice(i,1); AJ.save(KEY,items); render(); };
      li.appendChild(span); li.appendChild(del); list.appendChild(li);
    });
    empty.style.display = items.length ? 'none' : 'block';
  }
  function saveIt(){
    var text=(box.value||'').trim(); if(!text) return;
    items.unshift(text); AJ.save(KEY,items); box.value=''; AJ.buzz(16); AJ.toast('ذخیره شد'); render();
  }
  document.getElementById('save').onclick=saveIt;
  document.getElementById('listBtn').onclick=function(){ list.scrollIntoView({behavior:'smooth'}); };
  render();
})();`;
  return { body, script, tagline: `${name} — برنامهٔ سفارشی که با توضیح خودت ساخته شد.` };
}

const BUILDERS = {
  notes: notesApp,
  todo: todoApp,
  timer: timerApp,
  counter: counterApp,
  calculator: calculatorApp,
  expense: expenseApp,
  water: waterApp,
  scratch: scratchApp,
};

/* ------------------------------ engines ------------------------------ */

function generateOffline(prompt) {
  const kind = detectKind(prompt);
  const name = titleFromPrompt(prompt);
  const template = (BUILDERS[kind] || scratchApp)(name, prompt);
  const accent = pickAccent(prompt);
  const html = renderPage({
    title: name,
    tagline: template.tagline,
    accent,
    body: template.body,
    script: template.script,
  });
  return {
    engine: 'offline',
    kind,
    appName: name,
    tagline: template.tagline,
    summary: template.tagline,
    html,
  };
}

function aiConfig() {
  const key = process.env.AI_API_KEY || process.env.OPENAI_API_KEY || '';
  if (!key) return null;
  return {
    key,
    baseUrl: (process.env.AI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, ''),
    model: process.env.AI_MODEL || 'gpt-4o-mini',
  };
}

const SYSTEM_PROMPT = `تو یک سازندهٔ اپلیکیشن اندروید هستی. برای توضیح کاربر یک برنامهٔ وب کامل، تک‌فایل و آفلاین بساز.
قواعد:
- خروجی فقط JSON معتبر: {"appName":"نام کوتاه فارسی","kind":"notes|todo|timer|counter|calculator|expense|other","summary":"یک جمله فارسی","html":"<!doctype html>..."}
- html باید کامل باشد: <html lang="fa" dir="rtl"> با <style> و <script> داخلی.
- هیچ منبع بیرونی (CDN، فونت آنلاین، API) استفاده نکن؛ برنامه باید بدون اینترنت کار کند.
- داده‌ها را در localStorage ذخیره کن. طراحی مدرن، تیره، راست‌به‌چپ و موبایل‌پسند.
- اگر window.Android موجود بود، برای لرزش از Android.vibrate و برای پیام از Android.toast استفاده کن.
- متن رابط کاربری فارسی باشد. کد باید بدون خطا اجرا شود.`;

function sanitizeHtml(html) {
  let out = String(html || '');
  out = out.replace(/<script[^>]+src=["'][^"']+["'][^>]*>\s*<\/script>/gi, '');
  out = out.replace(/<link[^>]+href=["']https?:[^"']+["'][^>]*>/gi, '');
  if (out.length > MAX_HTML) out = out.slice(0, MAX_HTML);
  return out;
}

async function generateWithLlm(prompt, config) {
  const response = await fetch(`${config.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${config.key}`,
    },
    body: JSON.stringify({
      model: config.model,
      temperature: 0.6,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: prompt },
      ],
    }),
    signal: AbortSignal.timeout(45000),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(`AI provider ${response.status}: ${detail.slice(0, 200)}`);
  }
  const payload = await response.json();
  const raw = payload?.choices?.[0]?.message?.content || '';
  const jsonText = raw.trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  const parsed = JSON.parse(jsonText);
  const html = sanitizeHtml(parsed.html);
  if (!html || html.length < 400 || !/<html/i.test(html)) {
    throw new Error('AI response did not contain a complete HTML app');
  }
  const appName = String(parsed.appName || titleFromPrompt(prompt)).slice(0, 40);
  return {
    engine: 'llm',
    model: config.model,
    kind: String(parsed.kind || 'other').slice(0, 24),
    appName,
    summary: String(parsed.summary || '').slice(0, 200),
    html,
  };
}

/**
 * Turn a natural-language request into a buildable app spec.
 * Falls back to the built-in generator whenever the model is unavailable.
 */
async function generateApp(prompt, options = {}) {
  const clean = String(prompt || '').replace(/\s+/g, ' ').trim();
  if (!clean) throw new Error('prompt is empty');
  if (clean.length > MAX_PROMPT) throw new Error(`prompt is longer than ${MAX_PROMPT} characters`);

  const config = aiConfig();
  let app;
  let warning = '';
  if (config && options.useLlm !== false) {
    try {
      app = await generateWithLlm(clean, config);
    } catch (error) {
      warning = `مدل زبانی پاسخ نداد (${error.message})؛ از مولد داخلی استفاده شد.`;
    }
  }
  if (!app) app = generateOffline(clean);

  return {
    ...app,
    prompt: clean,
    packageName: packageNameFor(clean, app.appName),
    versionCode: 1,
    versionName: '1.0',
    accent: pickAccent(clean),
    warning,
    engineAvailable: Boolean(config),
  };
}

module.exports = {
  generateApp,
  generateOffline,
  detectKind,
  titleFromPrompt,
  packageNameFor,
  MAX_PROMPT,
};
