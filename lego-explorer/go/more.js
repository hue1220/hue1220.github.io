'use strict';
/* 두기가 들은 말, 알아들은 지시, 지도, 자세한 상태, 기록 (12/25 사용자: 탐사차가 들은 말을 조정 장치에서도 보게).
   가장 최근에 들은 말은 늘 보이고, 나머지는 "더 보기"로 편다. 펴도 장면과 바퀴·고개·멈춰 단추는 남는다.
   모두 두기 폰에서 이 아이폰으로만 바로 온다. 저장하지도 다른 곳에 보내지도 않는다. 보이는 내용은 PC 관제 화면(../watch/watch.js)과 같게 한다 */
const el = (tag, text = '', cls = '') => Object.assign(document.createElement(tag), {textContent:text, className:cls});
let told = [], plan = null, cells = null, tab = 'heard', path = [], olds = [], kept = [], coming = []; const carLog = [], faceLog = [];
function got(o) {
  if (o.t === 's') { walk(o.pos); if (tab === 'state') state(); if (tab === 'map') draw(); }
  else if (o.t === 'told') { told = o.list || []; heard(); }
  else if (o.t === 'map') { plan = o.none ? null : o; cells = plan && unpack(plan); if (tab === 'map') draw(); }
  else if (o.t === 'log') { join(carLog, o.car); join(faceLog, o.face); if (tab === 'log') logs(); }
  else if (o.t === 'old') olds = o.list || [];
  else if (o.t === 'all') { if (!o.i) coming = []; coming[o.i] = o; if (coming.filter(Boolean).length === o.no) { kept = coming; if (tab === 'log') logs(); } }
}

/* ── 펴고 접기 ── */
const opened = () => document.body.classList.contains('more');
function open1(which) {
  document.body.classList.toggle('more', !!which); $('morebtn').textContent = which ? '접기' : '더 보기'; $('morebtn').setAttribute('aria-expanded', !!which); if (which) tab = which;
  for (const b of $('tabs').children) { const on = b.dataset.tab === tab; b.setAttribute('aria-pressed', on); $('p-' + b.dataset.tab).hidden = !on; }
  if (which) ({heard, map:draw, state, log:logs})[tab]();
}
$('morebtn').onclick = () => open1(opened() ? '' : tab); $('lately').onclick = () => open1('heard');
for (const b of $('tabs').children) b.onclick = () => open1(b.dataset.tab);

/* ── 들은 말과 지시. 두기 폰의 목록을 그대로 보인다 ── */
const BY = {type:'글로 씀', button:'단추', voice:'말로'}, howOf = r => [r.how, r.end].filter(Boolean).join(' → '), bad1 = r => r.state === 'cannot' || r.bad;
const isHeard = r => r.by === 'voice' || r.state === 'skip', words = r => r.state === 'noise' ? '글자로 못 받아쓴 소리' : `“${r.text}”`;
function item(r) {
  const li = el('li', '', bad1(r) ? 'cannot' : ['skip', 'noise', 'talk'].includes(r.state) ? 'no' : ''), s = el('span');
  s.append(el('b', words(r) + (r.n > 1 ? ` ${r.n}번` : '')), r.act ? ` (“${r.act}”로 알아들음)` : '', el('small', `${isHeard(r) ? '' : BY[r.by] + '. '}${r.state === 'noise' ? '넘겼어요.' : howOf(r)}${r.score ? ` ${r.score}점.` : ''}`)); li.append(el('time', r.at), s); return li;
}
function heard() {
  const said = told.filter(isHeard).reverse(), r = said.find(x => x.state !== 'noise') || said[0];
  put($('lately1'), r ? '들은 말 ' + words(r) : '들은 말이 아직 없어요'); put($('lately2'), r ? `${r.at.slice(0, 5)} ${r.state === 'noise' ? '넘겼어요.' : (r.act ? `“${r.act}”로 알아들음. ` : '') + howOf(r)}` : ''); $('lately').className = r ? bad1(r) ? 'cannot' : ['skip', 'noise', 'talk'].includes(r.state) ? 'no' : '' : 'no';
  if (!opened() || tab !== 'heard') return;
  const mine = told.filter(x => ['did', 'cannot'].includes(x.state)).reverse();
  $('said').replaceChildren(...(said.length ? said.slice(0, 30).map(item) : [el('li', '아직 없어요.')])); $('obeyed').replaceChildren(...(mine.length ? mine.slice(0, 20).map(item) : [el('li', '아직 없어요.')]));
}
$('deaf').onclick = () => post({t:'deaf', on:!fresh?.deaf});  // 이 아이폰과 끊기면 두기 폰이 1분 뒤 스스로 푼다

/* ── 자세한 상태 ── */
const side = (v, a, b) => Math.abs(v) < 3 ? '' : `${v > 0 ? a : b} ${Math.abs(Math.round(v))}°`;
function rows(s) {
  const f = s.face || {}, b = s.on && dugiBattery(s.power), out = [['지금', doing(s)], ['두기 화면', [f.doing, f.words, f.card && '띄운 그림: ' + f.card, f.wait].filter(Boolean).join('\n') || '얼굴만 보여요']];
  if (s.on) {
    out.push(['앞까지', s.front === undefined ? '모름' : s.front >= 2000 ? '2m 넘게 트임' : Math.round(s.front / 10) + 'cm'], ['고개', [side(s.pan, '왼쪽', '오른쪽'), side(s.nod, '위', '아래')].filter(Boolean).join(', ') || '정면']);
    out.push(['배터리', b ? `약 ${b.percent}% (${(s.power.mv / 1000).toFixed(1)}V)${b.level === 'charging' ? ', 충전 중' : ''}\n${b.rest}% 아래면 탐사를, 0%면 바퀴도 쉬어요.` : '재는 중']); if (!s.wheels) out.push(['바퀴', '지금은 쓸 수 없음']);
  }
  out.push(['보이는 얼굴', s.here ? `${s.who || '누구인지 모름'}, ${(s.dist / 1000).toFixed(1)}m쯤` : '없음'], ['귀', s.deaf ? '말소리 무시 중. 단추와 글만 들어요' : (s.mum ? '조용히 하는 중. ' : '') + (s.ear || '').replace(/^[\s·]+/, '')], [s.talking ? '하는 말' : '마지막 한 말', s.said || '아직 없음']);
  out.push(['두기 폰', s.late < 40 ? '여유 있음' : s.late < 150 ? '조금 바쁨' : '많이 바쁨']); return out;
}
let stateWas = '';
function state() { const r = fresh ? rows(fresh) : [['지금', '두기와 이어지면 보여요']], key = JSON.stringify(r); if (key === stateWas) return; stateWas = key; $('facts').replaceChildren(...r.flatMap(([a, b]) => [el('dt', a), el('dd', b)])); }

/* ── 지도 ── */
function unpack(o) { const a = new Uint8Array(o.w * o.h); let i = 0; for (const q of o.cells.split(',')) if (q) { const n = q.length > 1 ? parseInt(q.slice(1), 36) : 1; a.fill(+q[0], i, i += n); } return a; }
function walk(p) {                                           // 간 길. 자리를 새로 맞추어 훌쩍 뛴 곳은 끊는다
  const last = path.at(-1); if (!p) { if (last) path.push(null); return; }
  const far = last ? Math.hypot(p.x - last.x, p.y - last.y) : 1e9; if (far < 30) return; if (last && far > 600) path.push(null);
  path.push({x:p.x, y:p.y}); if (path.length > 3000) path.splice(0, 500);
}
const FILL = ['', '#37321f', '#6b5f33', '#ffd21f', '#ff9d3b', '#ff5a4f'];
function draw() {
  put($('nomap'), !plan ? '아직 받은 지도가 없어요.' : fresh?.pos ? '' : fresh?.on ? '두기가 지금 자리를 몰라요' : '허브가 이어지면 두기 자리가 보여요');
  const cv = $('map'), w = cv.clientWidth, h = cv.clientHeight, dpr = devicePixelRatio || 1; if (!w || !h) return;
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h); if (!plan) return;
  const pad = 14, s = Math.min((w - pad * 2) / plan.w, (h - pad * 2) / plan.h, 16), ox = (w - plan.w * s) / 2, oy = (h - plan.h * s) / 2;
  const X = x => ox + ((x - plan.x) / plan.cell + .5) * s, Y = y => h - oy - ((y - plan.y) / plan.cell + .5) * s;
  for (let j = 0; j < plan.h; j++) for (let i = 0; i < plan.w; i++) { const k = cells[j * plan.w + i]; if (k) { g.fillStyle = FILL[k]; g.fillRect(ox + i * s, h - oy - (j + 1) * s, s + .6, s + .6); } }
  g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 2; g.lineJoin = 'round'; g.beginPath(); let up = true; for (const q of path) { if (!q) up = true; else { g[up ? 'moveTo' : 'lineTo'](X(q.x), Y(q.y)); up = false; } } g.stroke();
  g.textAlign = 'center'; g.textBaseline = 'middle'; for (const r of plan.rooms) { g.font = '700 16px system-ui,sans-serif'; const half = g.measureText(r.name).width / 2, x = Math.max(half + 6, Math.min(w - half - 6, X(r.x))); g.lineWidth = 4; g.strokeStyle = '#000'; g.strokeText(r.name, x, Y(r.y)); g.fillStyle = '#fff'; g.fillText(r.name, x, Y(r.y)); }
  const p = fresh?.pos; if (!p) return;                      // 두기: 두 눈이 몸 앞쪽, 부채꼴이 고개가 보는 쪽
  const r = Math.max(9, 160 / plan.cell * s), a = -(p.th + (fresh.pan || 0)) * Math.PI / 180; g.translate(X(p.x), Y(p.y));
  g.fillStyle = 'rgba(255,255,255,.2)'; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, r * 3.4, a - .5, a + .5); g.fill();
  g.rotate(-p.th * Math.PI / 180); g.fillStyle = '#fff'; g.beginPath(); g.arc(0, 0, r, 0, 7); g.fill(); g.fillStyle = '#000'; for (const e of [-1, 1]) { g.beginPath(); g.arc(r * .45, e * r * .38, r * .2, 0, 7); g.fill(); }
}
new ResizeObserver(() => { if (opened() && tab === 'map') draw(); }).observe($('map'));

/* ── 기록. 폰은 최근 것만 보내서, 겹치는 곳을 찾아 이어 붙인다 ── */
function join(all, add) {
  if (!add?.length) return; let k = Math.min(all.length, add.length); while (k && !add.slice(0, k).every((t, i) => t === all[all.length - k + i])) k--;
  all.push(...add.slice(k)); if (all.length > 2000) all.splice(0, all.length - 2000);
}
const whole = o => ['■ ' + o.when, ...o.car.slice().reverse(), ...(o.face.length ? ['□ 듣기 기록'] : []), ...o.face.slice().reverse()];
function lines() {
  const v = $('which').value; if (v === 'car' || v === 'face') return (v === 'face' ? faceLog : carLog).slice(-300).reverse();
  const a = kept.filter(o => o.kind === (v === 'trip' ? 'trip' : 'run')), b = a.length || v === 'trip' ? a : olds; return b.length ? b.slice().reverse().flatMap(whole).slice(0, 1500) : ['두기 폰에 남은 기록이 없어요.'];
}
function logs() { if (!opened()) return; const box = $('p-log'), keep = box.scrollTop > 60 ? box.scrollHeight - box.scrollTop : 0; $('log').replaceChildren(...lines().map(t => el('li', t))); if (keep) box.scrollTop = box.scrollHeight - keep; }
$('which').onchange = () => { if (!['car', 'face'].includes($('which').value)) post({t:'logs'}); $('p-log').scrollTop = 0; logs(); };
$('copy').onclick = async () => { const ok = await navigator.clipboard.writeText([...(fresh ? rows(fresh).map(r => r.join(': ')) : []), '', ...lines().slice(0, 300)].join('\n')).then(() => true, () => false); $('copy').textContent = ok ? '복사했어요' : '복사 안 됨'; setTimeout(() => { $('copy').textContent = '복사'; }, 2000); };
heard();
