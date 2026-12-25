'use strict';
/* 두기 관제 화면의 PC 쪽. 폰 쪽은 ../face/watch.js.
   서버(yuna)로는 암호와 잇는 데 필요한 주소 정보만 가고, 상태·지도·기록·사진은 폰에서 바로 온다. 받은 것은 저장하지 않는다 */
const $ = id => document.getElementById(id), API = 'https://yuna.hue1220.workers.dev/', KEY = 'yunaPassword';
const sleep = ms => new Promise(ok => setTimeout(ok, ms));
let password = ''; try { password = localStorage.getItem(KEY) || ''; } catch (e) {}
const say = (text, up) => { linkText = [text, !!up]; toTabs({k:'say', text, up:!!up}); waiting(); $('link').textContent = text; $('link').classList.toggle('up', !!up); };
async function ask(body) {
  try { return await (await fetch(API, {method:'POST', headers:{'Content-Type':'text/plain;charset=utf-8'}, body:JSON.stringify({action:'watch', side:'pc', ...body, password}), signal:AbortSignal.timeout(15000)})).json(); }
  catch (e) { return {ok:false, error:'net'}; }
}

/* ── 여러 창. 폰은 한 창하고만 이어지므로, 같은 크롬에서는 창 하나(lead)만 폰과 잇고 나머지는 그 창을 거쳐 똑같이 보고 시킨다.
   이은 창을 닫으면 자물쇠(navigator.locks)가 다음 창으로 넘어가 그 창이 스스로 잇는다 ── */
const tabs = new BroadcastChannel('dugiWatch2'), ME = Math.random().toString(36).slice(2), eyes = new Map(); let lead = false, started = false, linkText = ['', false];
const toTabs = o => { if (lead) tabs.postMessage(o); };
const viaLead = {send:s => tabs.postMessage({k:'up', s})};
function start() {
  if (started) return lead ? link() : tabs.postMessage({k:'hi'}); started = true; say('두기를 부르고 있어요. 20초쯤 걸려요.');
  if (!navigator.locks) { lead = true; return void link(); }
  navigator.locks.request('dugiWatch2', () => { lead = true; link(); return new Promise(() => {}); }); tabs.postMessage({k:'hi'});
}
tabs.onmessage = e => {
  const m = e.data;
  if (lead) {
    if (m.k === 'hi') { tabs.postMessage({k:'say', text:linkText[0], up:linkText[1]}); if (ch && fresh) for (const o of [fresh, plan, {t:'log', car:carLog, face:faceLog}, {t:'old', list:olds}, ...kept, {t:'told', list:told1}]) if (o) tabs.postMessage({k:'got', o}); }
    else if (m.k === 'up') { try { ch?.send(m.s); } catch (x) {} }
    else if (m.k === 'eye') { m.on ? eyes.set(m.id, Date.now()) : eyes.delete(m.id); eyeSync(); }
    else if (m.k === 'again' && !ch) { tries = 0; link(); }
  } else if (started) {
    if (m.k === 'got') { lastAt = Date.now(); if (!ch) { ch = viaLead; say('두기와 이어졌어요.', true); tellEye(); } got(m.o); }
    else if (m.k === 'pic') showEye(m.blob);
    else if (m.k === 'say') { if (!m.up && ch) drop(); say(m.text, m.up); }
  }
};

/* ── 잇기. 못 이으면 점점 뜸하게, 그다음은 10분마다 다시 해 본다(서버의 하루 쓰기 횟수를 아끼려고). 창을 다시 보면 바로 해 본다 ── */
const GAPS = [2e3, 10e3, 30e3, 60e3, 120e3, 300e3, 1200e3], LOOK = [12, 18, 24, 32, 44];
let pc = null, ch = null, turn = 0, tries = 0, retry = 0, retryAt = 0, lastAt = 0, linkAt = 0, stopped = false;
function drop() { clearTimeout(retry); retry = retryAt = 0; const p = pc; pc = ch = null; if (p) { p.onconnectionstatechange = null; p.close(); } fresh = null; parts = []; draw(); facts(); eyeOff(); buttons(); }
function fail(text, again = true) {
  turn++; drop(); stopped = !again; say(text); if (!again) return;
  // 서버의 적기는 하루 1,000번뿐이고 한 번 부를 때마다 셋씩 쓴다. 창이 가려져 있으면 30분에 한 번만(창을 보면 hurry가 바로 다시 잇는다)
  const ms = document.hidden && tries > 1 ? (tries++, 1800e3) : GAPS[Math.min(tries++, GAPS.length - 1)]; retryAt = Date.now() + ms; retry = setTimeout(link, ms); waiting();
}
const hurry = () => { if (lead && !document.hidden && !ch && !stopped && retryAt && Date.now() - linkAt > 20e3) { tries = Math.min(tries, 2); link(); } };
document.addEventListener('visibilitychange', hurry); addEventListener('focus', hurry); addEventListener('online', hurry);
/* 안 이어졌을 때 가운데에 크게 까닭과 할 일을 보여 준다 */
function waiting() {
  const wait = started && !ch; $('wait').hidden = !wait; $('main').hidden = $('band').hidden = $('below').hidden = !started || wait && !carLog.length; if (!wait) return;
  $('waitsay').textContent = linkText[0]; const left = Math.ceil((retryAt - Date.now()) / 1000);
  $('waitnext').textContent = retryAt && left > 0 ? `${left > 90 ? Math.round(left / 60) + '분' : left + '초'} 뒤에 스스로 다시 이어 볼게요.` : '';
  $('again').hidden = lead && !retryAt && !stopped;
}
setInterval(waiting, 1000);
async function link() {
  const me = ++turn, mine = () => me === turn; drop(); linkAt = Date.now(); stopped = false; say('두기를 부르고 있어요. 20초쯤 걸려요.');
  const p = pc = new RTCPeerConnection({iceServers:[{urls:'stun:stun.cloudflare.com:3478'}]}), c = p.createDataChannel('dugi');
  c.binaryType = 'arraybuffer';
  c.onopen = () => { if (!mine()) return; ch = c; tries = 0; lastAt = Date.now(); say('두기와 이어졌어요.', true); eyeSync(); if (wantDeaf) tellDeaf(); setTimeout(() => { if (mine()) askLogs(); }, 6000); };
  c.onmessage = e => { if (mine()) take(new Uint8Array(e.data)); };
  c.onclose = () => { if (mine() && ch) fail('두기와 끊겼어요.'); };
  p.onconnectionstatechange = () => { if (mine() && p.connectionState === 'failed') fail(ch ? '두기와 끊겼어요.' : '두기를 찾았지만 바로 이을 수 없었어요. PC와 폰이 같은 와이파이인지 봐 주세요.'); };
  try {
    await p.setLocalDescription(await p.createOffer());
    await new Promise(ok => { if (p.iceGatheringState === 'complete') return ok(); p.onicegatheringstatechange = () => p.iceGatheringState === 'complete' && ok(); setTimeout(ok, 2500); });
    if (!mine()) return;
    const id = [...crypto.getRandomValues(new Uint8Array(12))].map(x => x.toString(16).padStart(2, '0')).join(''), r = await ask({id, sdp:p.localDescription.sdp});
    if (!mine()) return;
    if (!r.ok) return refused(r.error);
    const from = Date.now(), left = [...LOOK]; let n = 0;
    while (Date.now() - from < 50e3) {
      await sleep(1500); if (!mine()) return;
      const look = left.length && Date.now() - from >= left[0] * 1000 ? (left.shift(), ++n) : 0, a = await ask({id, ...(look ? {look} : {})});
      if (!mine()) return;
      if (a.ok && a.sdp) { say('두기가 대답했어요. 잇는 중이에요.'); await p.setRemoteDescription({type:'answer', sdp:a.sdp}); setTimeout(() => { if (mine() && !ch) fail('두기를 찾았지만 바로 이을 수 없었어요. PC와 폰이 같은 와이파이인지 봐 주세요.'); }, 25e3); return; }
      if (!a.ok && a.error !== 'net') return refused(a.error);
    }
    fail('두기가 대답이 없어요. 폰에서 두기 앱이 닫혔거나 화면이 꺼진 것 같아요.');
  } catch (e) { if (mine()) fail('잇지 못했어요(' + e.name + ').'); }
}
function refused(e) {
  if (e === 'password') { turn++; drop(); forget(); $('pwsay').textContent = '가족 암호가 맞지 않아요.'; return; }
  fail(e === 'locked' ? '암호를 여러 번 틀려서 잠겼어요. 10분 뒤에 다시 해 주세요.' : e === 'bad' ? '서버에 관제 기능이 아직 올라가지 않았어요.' : e === 'net' ? '인터넷이나 서버에 닿지 않아요.' : e === 'limit' ? '서버를 오늘 쓸 수 있는 횟수만큼 다 썼어요. 아침 9시에 다시 풀려요. 이미 이어진 화면은 그대로 쓸 수 있어요.' : '서버가 대답하지 못했어요. 자꾸 이러면 오늘 쓸 수 있는 횟수를 다 쓴 것일 수 있어요(아침 9시에 풀려요).', !['locked', 'bad', 'limit'].includes(e));
}
setInterval(() => { if (!ch || Date.now() - lastAt < 15000) return; if (lead) fail('두기 소식이 끊겼어요.'); else { drop(); say('두기 소식이 끊겼어요.'); tabs.postMessage({k:'hi'}); } }, 2000);
addEventListener('pagehide', () => { try { if (lead) ch?.send('{"t":"bye"}'); else tabs.postMessage({k:'eye', id:ME, on:false}); } catch (e) {} });

/* ── 받기 ── */
let parts = [], fresh = null, plan = null, cells = null, told = '';
function take(b) {
  lastAt = Date.now(); parts.push(b.subarray(2)); if (!b[1]) return;
  const all = parts; parts = [];
  if (b[0] === 2) { const blob = new Blob(all, {type:'image/jpeg'}); if (eyes.size) toTabs({k:'pic', blob}); return void showEye(blob); }
  try {
    const whole = new Uint8Array(all.reduce((n, x) => n + x.length, 0)); let n = 0; for (const x of all) { whole.set(x, n); n += x.length; }
    const o = JSON.parse(new TextDecoder().decode(whole));
    if (o.t !== 'bye') toTabs({k:'got', o}); got(o);
  } catch (e) { console.warn(e); }
}
function got(o) {
  if (o.t === 's') { fresh = o; walk(o.pos); facts(); draw(); buttons(); }
  else if (o.t === 'did') did(o);
  else if (o.t === 'told') { told1 = o.list || []; showTold(); }
  else if (o.t === 'rc') rcSay(o.say, o.bad);
  else if (o.t === 'old') { olds = o.list || []; showLog(); }
  else if (o.t === 'all') { if (!o.i) coming = []; coming[o.i] = o; if (coming.filter(Boolean).length === o.no) { kept = coming; showLog(); } }
  else if (o.t === 'map') { plan = o.none ? null : o; cells = plan && unpack(plan); draw(); }
  else if (o.t === 'log') { join(carLog, o.car); join(faceLog, o.face); showLog(); }
  else if (o.t === 'bye') { turn++; fail(o.why === 'hidden' ? '폰에서 두기 화면이 닫히거나 가려졌어요.' : '다른 컴퓨터나 다른 브라우저에서 관제 화면을 열어서 여기는 멈췄어요. 여기서 보려면 "지금 다시 잇기"를 눌러 주세요.', o.why === 'hidden'); }
}
function unpack(o) { const a = new Uint8Array(o.w * o.h); let i = 0; for (const q of o.cells.split(',')) if (q) { const n = q.length > 1 ? parseInt(q.slice(1), 36) : 1; a.fill(+q[0], i, i += n); } return a; }

/* ── 지금 ── */
const WHY = {off:'', talk:'이야기하느라 서 있어요', busy:'다른 일을 하느라 서 있어요', charge:'충전하느라 쉬어요', low:'배터리가 적어서 쉬어요', help:'걸려서 도움을 기다려요', lift:'들려 있어서 기다려요', face:'얼굴이 보여서 마주 보고 있어요', rest:'잠깐 쉬고 있어요'};
function doing(s) {
  if (!s.on) return '탐사차와 이어지지 않았어요';
  if (s.still?.why && !s.moving) return s.still.battery && s.still.face ? s.still.face.replace(/\n/g, ' ') : `${s.still.why} 서 있어요` + (s.still.left > 0 ? `. ${Math.ceil(s.still.left)}초 뒤에 이어서 가요` : s.still.how ? `. "계속"을 누르거나 ${s.still.how}라고 시키면 움직여요` : '');
  if (s.task) return `심부름 ${s.task.go ? '가는 중' : '되묻는 중'}: ${s.task.out}`;
  if (s.following) return '사람을 따라가거나 다가가고 있어요';
  if (s.roam && !WHY[s.why] && /(가는|찾는) 중/.test(s.face?.doing)) return s.moving ? '바퀴를 굴려 가고 있어요' : '서서 길을 살피고 있어요';
  if (s.roam) return s.why && WHY[s.why] ? '돌아다니다가 ' + WHY[s.why] : s.lost ? '어디인지 몰라서 새로 살펴보고 있어요' : '돌아다니고 있어요';
  if (s.busy) return '시킨 일을 하고 있어요';
  return s.moving ? '움직이고 있어요' : '가만히 있어요';
}
const side = (v, a, b, unit = '°') => Math.abs(v) < 3 ? '' : `${v > 0 ? a : b} ${Math.abs(Math.round(v))}${unit}`;
function rows(s) {
  const out = [];
  if (s.on) {
    const old = s.fresh > 3000;
    out.push(['앞까지', s.front === undefined ? '모름' : s.front >= 2000 ? '2m 넘게 트임' : Math.round(s.front / 10) + 'cm', old || s.front < 200 ? 'warn' : '']);
    out.push(['고개', [side(s.pan, '왼쪽', '오른쪽'), side(s.nod, '위', '아래')].filter(Boolean).join(', ') || '정면', '']);
    out.push(['허브 배터리', s.power?.level ? `${s.power.level} (${(s.power.mv / 1000).toFixed(1)}V)${s.power.charging ? ', 충전 중' : ''}` : '모름', /적음/.test(s.power?.level) ? 'warn' : '']);
    if (!s.wheels) out.push(['바퀴', '지금은 쓸 수 없음', 'warn']);
    if (old) out.push(['허브 소식', `${Math.round(s.fresh / 1000)}초째 없음`, 'bad']);
  }
  out.push(['보이는 얼굴', s.here ? `${s.who || '누구인지 모름'}, ${(s.dist / 1000).toFixed(1)}m쯤` : '없음', '']);
  out.push(['귀', s.deaf ? '말소리 무시 중. 단추와 화면 톡만 들어요' : (s.mum ? '조용히 하는 중. ' : '') + s.ear.replace(/^[\s·]+/, ''), '']);
  out.push(['들은 말', s.heard || '아직 없음', '']);
  out.push([s.talking ? '하는 말' : '마지막 한 말', s.said || '아직 없음', '']);
  out.push(['폰', s.late < 40 ? '여유 있음' : s.late < 150 ? '조금 바쁨' : `많이 바쁨 (${s.late}ms 늦음)`, s.late < 150 ? '' : 'warn']);
  out.push(['판', s.ver + '판', '']);
  return out;
}
const MODES = {hand:'수동: 리모컨으로만 움직여요', auto:'자동: 두기가 스스로 움직여요', rest:'쉬는 중'};
function showBatt() {                                        // 허브 배터리와 쉬기 시작하는 선
  const p = fresh?.on ? fresh.power : null, has = p?.pct !== undefined; $('batt').hidden = !has; if (!has) return;
  const low = !p.charging && p.pct < p.rest, t = `배터리 ${p.pct}%` + (p.charging ? ' (충전 중)' : low ? `, ${p.again}%까지 충전해 주세요` : ` (${p.rest}% 아래면 쉬어요)`);
  $('batt').className = low ? 'low' : ''; if ($('batt').textContent !== t) $('batt').textContent = t;
}
function showMode() { const m = fresh?.on ? fresh.mode : ''; $('mode').hidden = !m; $('mode').className = m || ''; if (m && $('mode').textContent !== MODES[m]) $('mode').textContent = MODES[m]; }
function facts() {
  showFace(); version(); showMode(); showBatt();
  const s = fresh, key = s ? JSON.stringify([doing(s), rows(s)]) : ''; if (key === told) return; told = key;
  $('doing').textContent = '지금: ' + (s ? doing(s) : '두기 소식을 기다리고 있어요'); $('doing').className = s && (!s.on || s.roam && ['help', 'low', 'lift'].includes(s.why)) ? 'warn' : '';
  $('facts').replaceChildren(...(s ? rows(s) : []).flatMap(([a, b, c]) => [Object.assign(document.createElement('dt'), {textContent:a}), Object.assign(document.createElement('dd'), {textContent:b, className:c})]));
}

/* ── 폰의 판 번호와 올라간 최신 번호. 폰은 앱을 다시 열어야 새 판을 받는다 ── */
let newest = 0;
async function latest() { try { newest = +(await (await fetch('../face/index.html', {cache:'no-store'})).text()).match(/\bVERSION = (\d+)/)[1] || newest; } catch (e) {} version(); }
setInterval(latest, 60e3); latest();
function version() {
  const v = fresh?.ver, old = !!(v && newest > v), going = fresh?.on && (fresh.moving || fresh.busy || fresh.roam || fresh.following);
  $('ver').textContent = v ? `두기 ${v}판${newest ? v >= newest ? ' (최신)' : `, 최신은 ${newest}판` : ''}` : newest ? `최신 ${newest}판` : ''; $('old').hidden = !old; if (!old) return;
  $('renew').hidden = !fresh.renew; $('renew').disabled = !!going;
  const text = `폰이 옛 ${v}판이에요. 새 ${newest}판을 열어 주세요. ` + (!fresh.renew ? '폰의 Bluefy에서 새로고침(↻)을 누르면 돼요. 그다음 허브를 다시 이어 주세요.' : going ? '두기가 멈춘 뒤에 누를 수 있어요.' : fresh.renew === 2 ? '누르면 허브까지 스스로 다시 이어 볼게요. 20초쯤 걸려요.' : '열면 허브가 끊기니, 폰에서 허브를 다시 이어 주세요.');
  if ($('oldsay').textContent !== text) $('oldsay').textContent = text;
}
function ask1(t, name) { const n = ++sentNo; try { ch.send(JSON.stringify({t, n})); } catch (e) { return answerSay('보내지 못했어요.', true); } asked = name; delete $('did').dataset.idle; answerSay(`"${name}" 보내는 중이에요.`); clearTimeout(waitDid); waitDid = setTimeout(late1, 4000); }
$('renew').onclick = () => ask1('fresh', '새 판 열기'); $('logsend').onclick = () => ask1('logsend', '기록 보내기'); $('hub').onclick = () => ask1('hub', '허브 다시 잇기');

/* ── 두기 화면에 뜬 글 그대로, 알아들은 지시, 들린 말 ── */
let told1 = [];
function showFace() {
  const f = fresh?.face, put = (id, t) => { if ($(id).textContent !== t) $(id).textContent = t; };
  put('facedoing', f ? f.doing || (f.words || f.card || f.wait ? '' : '얼굴만 보여요') : fresh ? '폰에서 앱을 닫았다가 다시 열면 보여요' : ''); put('facewords', f ? [f.words, f.card && '띄운 그림: ' + f.card, f.wait].filter(Boolean).join('\n') : '');
}
const BY = {type:'글로 씀', button:'단추', voice:'말로'}, el = (tag, text, cls = '') => Object.assign(document.createElement(tag), {textContent:text, className:cls});
const howOf = r => [r.how, r.end].filter(Boolean).join(' → '), by = r => BY[r.by] + (r.score ? ` ${r.score}점` : '');
function told2(r) { const li = el('li', '', r.state === 'cannot' || r.bad ? 'cannot' : ['skip', 'noise', 'talk'].includes(r.state) ? 'no' : ''), s = el('span', ''); s.append(el('b', r.state === 'noise' ? `글자로 못 받아쓴 소리 ${r.n}번` : `“${r.text}”` + (r.n > 1 ? ` ${r.n}번` : '')), r.act ? ` (“${r.act}”로 알아들음)` : '', ' ', el('span', (r.state === 'noise' ? '넘겼어요.' : howOf(r)) + (r.score ? ` ${r.score}점.` : ''))); li.append(el('time', r.at), s); return li; }
function showTold() {
  const mine = told1.filter(r => ['did', 'cannot'].includes(r.state)).reverse(), r = mine[0];
  $('lastorder').textContent = r ? r.act || r.text : '아직 없어요'; $('lasthow').textContent = r ? `${r.at} ${by(r)}${r.act ? `, “${r.text}”` : ''} · ${howOf(r)}` : '말이나 글이나 단추로 시키면 여기에 보여요.'; $('lasthow').className = r && (r.state === 'cannot' || r.bad) ? 'fail' : '';
  $('obeyed').replaceChildren(...mine.slice(1, 20).map(told2));
  const said = told1.filter(r => r.by === 'voice' || r.state === 'skip').reverse().slice(0, 30); $('heard').replaceChildren(...(said.length ? said.map(told2) : [el('li', '아직 없어요.')]));
}
showTold();

/* ── 지도. 이 창을 연 뒤로 간 길은 가는 줄로 잇는다. 자리를 새로 맞추어 훌쩍 뛴 곳은 끊는다 ── */
let path = [];
function walk(p) {
  const last = path.at(-1); if (!p) { if (last) path.push(null); return; }
  if (last && Math.hypot(p.x - last.x, p.y - last.y) < 30) return;
  if (last && Math.hypot(p.x - last.x, p.y - last.y) > 600) path.push(null);
  path.push({x:p.x, y:p.y}); if (path.length > 3000) path.splice(0, 500);
}
const NAMES = {person:'사람', chair:'의자', couch:'소파', bed:'침대', 'dining table':'식탁', backpack:'가방', handbag:'가방', suitcase:'여행 가방', bottle:'병', cup:'컵', book:'책', 'potted plant':'화분', 'teddy bear':'인형', 'sports ball':'공', cat:'고양이', dog:'강아지', refrigerator:'냉장고', tv:'텔레비전', laptop:'노트북', vase:'꽃병', toilet:'변기', sink:'싱크대', oven:'오븐', microwave:'전자레인지', bowl:'그릇', guitar:'기타', clock:'시계', bench:'긴 의자', umbrella:'우산', bicycle:'자전거', keyboard:'키보드', mouse:'마우스', 'cell phone':'폰', remote:'리모컨'};
const FILL = ['', '#37321f', '#6b5f33', '#ffd21f', '#ff9d3b', '#ff5a4f'];
function draw() {
  const cv = $('map'), w = cv.clientWidth, h = cv.clientHeight, dpr = devicePixelRatio || 1; if (!w) return;
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h); $('nomap').hidden = !!plan;
  $('where').textContent = !plan || !fresh ? '' : fresh.pos ? '' : fresh.on ? '두기가 지금 자리를 몰라요' : '탐사차가 이어지면 두기 자리가 보여요';
  if (!plan) return;
  const pad = 30, s = Math.min((w - pad * 2) / plan.w, (h - pad * 2) / plan.h, 16), ox = (w - plan.w * s) / 2, oy = (h - plan.h * s) / 2;
  const X = x => ox + ((x - plan.x) / plan.cell + .5) * s, Y = y => h - oy - ((y - plan.y) / plan.cell + .5) * s;
  for (let j = 0; j < plan.h; j++) for (let i = 0; i < plan.w; i++) { const k = cells[j * plan.w + i]; if (k) { g.fillStyle = FILL[k]; g.fillRect(ox + i * s, h - oy - (j + 1) * s, s + .6, s + .6); } }
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 2; g.beginPath(); let up = true; for (const q of path) { if (!q) up = true; else { g[up ? 'moveTo' : 'lineTo'](X(q.x), Y(q.y)); up = false; } } g.stroke();
  const label = (t, q, size) => { if (!t) return; g.font = `700 ${size}px system-ui,sans-serif`; const half = g.measureText(t).width / 2, x = Math.max(half + 6, Math.min(w - half - 6, X(q.x))), y = Y(q.y); g.lineWidth = 4; g.strokeStyle = '#000'; g.strokeText(t, x, y); g.fillStyle = '#fff'; g.fillText(t, x, y); };
  g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.arc(X(plan.home.x), Y(plan.home.y), 5, 0, 7); g.stroke();
  for (const r of plan.sights) label(NAMES[r.k] || r.k, r, 13); for (const r of plan.things) label(r.name, r, 13); for (const r of plan.rooms) label(r.name, r, 19);
  const p = fresh?.pos;
  if (p) {                                                   // 두기: 두 눈이 몸 앞쪽, 부채꼴이 고개가 보는 쪽
    const r = Math.max(10, 160 / plan.cell * s), a = -(p.th + (fresh.pan || 0)) * Math.PI / 180; g.save(); g.translate(X(p.x), Y(p.y));
    g.fillStyle = 'rgba(255,255,255,.2)'; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, r * 3.4, a - .5, a + .5); g.fill();
    g.rotate(-p.th * Math.PI / 180); g.fillStyle = '#fff'; g.beginPath(); g.arc(0, 0, r, 0, 7); g.fill(); g.fillStyle = '#000'; for (const e of [-1, 1]) { g.beginPath(); g.arc(r * .45, e * r * .38, r * .2, 0, 7); g.fill(); } g.restore();
  }
  const m = 1000 / plan.cell * s; g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.moveTo(8, h - 6); g.lineTo(8 + m, h - 6); g.stroke(); g.textAlign = 'left'; g.font = '600 13px system-ui,sans-serif'; g.fillStyle = '#fff'; g.fillText('1m', 8, h - 17);
}
addEventListener('resize', draw);

/* ── 기록. 폰은 최근 것만 갖고 있어서, 겹치는 곳을 찾아 이어 붙인다 ── */
const carLog = [], faceLog = []; let olds = [], kept = [], coming = [];                       // kept: 폰에 남은 기록 모두. kind run 앱을 켠 동안, trip 방 찾아가기 한 번
const askLogs = () => { const s = '{"t":"logs"}'; try { ch ? ch.send(s) : tabs.postMessage({k:'up', s}); } catch (e) {} };
const whole = o => ['■ ' + o.when, ...o.car.slice().reverse(), ...(o.face.length ? ['□ 듣기 기록'] : []), ...o.face.slice().reverse()];
function join(all, add) {
  if (!add?.length) return;
  let k = Math.min(all.length, add.length); while (k && !add.slice(0, k).every((t, i) => t === all[all.length - k + i])) k--;
  all.push(...add.slice(k)); if (all.length > 2000) all.splice(0, all.length - 2000);
}
function lines() {
  const v = $('which').value;
  if (v === 'trip') { const a = kept.filter(o => o.kind === 'trip'); return a.length ? a.reverse().flatMap(whole) : ['폰에 남은 방 가기 기록이 없어요.']; }
  if (v !== 'old') return (v === 'face' ? faceLog : carLog).slice(-400).reverse();
  const runs = kept.filter(o => o.kind === 'run'), a = runs.length ? runs : olds; return a.length ? a.slice().reverse().flatMap(whole) : ['폰에 남은 지난번 기록이 없어요.'];
}
function showLog() {
  const box = $('log'), keep = box.scrollTop > 30 ? box.scrollHeight - box.scrollTop : 0;
  box.replaceChildren(...lines().map(t => { const li = document.createElement('li'), m = t.match(/^(\d\d:\d\d) ([\s\S]*)$/); li.append(Object.assign(document.createElement('time'), {textContent:m ? m[1] : ''}), Object.assign(document.createElement('span'), {textContent:m ? m[2] : t, className:/들은 말|^말로/.test(m ? m[2] : t) ? 'hear' : ''})); return li; }));
  if (keep) box.scrollTop = box.scrollHeight - keep;         // 옛 기록을 읽는 동안에는 밀리지 않게
}
$('which').onchange = () => { if ($('which').value === 'trip') askLogs(); $('log').scrollTop = 0; showLog(); };
$('copy').onclick = async () => {
  const text = ['[지금] ' + (fresh ? doing(fresh) : '이어지지 않음'), ...(fresh ? rows(fresh).map(r => r[0] + ': ' + r[1]) : []), '', '[탐사차 기록, 분:초]', ...carLog.slice(-150), '', '[듣기 기록]', ...faceLog.slice(-40), ...olds.slice(-1).flatMap(o => ['', `[지난번 기록: ${o.when}]`, ...o.car.slice(-150), '듣기 기록', ...o.face.slice(-40)])].join('\n');
  const ok = await navigator.clipboard.writeText(text).then(() => true, () => false); $('copy').textContent = ok ? '복사했어요' : '복사 안 됨'; setTimeout(() => { $('copy').textContent = '복사'; }, 2000);
};

/* ── 지시 단추. 폰이 받았다고 답할 때까지 기다렸다가 그 답을 보여 준다 ── */
const keys = [...document.querySelectorAll('#orders [data-do]')]; let sentNo = Math.floor(Math.random() * 1e9), waitDid = 0, asked = '', wantDeaf = false;
const answerSay = (text, bad) => { $('did').textContent = text; $('did').className = bad ? 'warn' : ''; };
let whyWas = null;
function buttons() {
  const up = !!ch && !!fresh, can = up && fresh.can; for (const b of keys) b.disabled = !can || b.dataset.do !== 'stop' && !fresh.on; $('deaf').disabled = !can; $('logsendbox').hidden = !(can && fresh.logsend); $('hub').hidden = !(can && !fresh.on && fresh.hub); $('hub').disabled = fresh?.hub === 2;
  const deaf = !!(can && fresh.deaf); $('deaf').classList.toggle('on', deaf); $('deaf').setAttribute('aria-pressed', deaf); $('deaf').textContent = deaf ? '말소리 다시 듣기' : '말소리 무시';
  $('say').disabled = $('send').disabled = !can || !fresh.face; rcButtons(); $('eyename').textContent = fresh?.rest ? '두기의 눈 (듣는 동안 잠깐 쉬어요)' : '두기의 눈';
  const why = !up ? '두기와 이어지면 단추로 시킬 수 있어요.' : !can ? '폰에서 앱을 닫았다가 다시 열면 단추를 쓸 수 있어요.' : !fresh.on ? fresh.hub === 2 ? '허브를 다시 잇는 중이에요.' : fresh.hub ? '허브가 끊겨 있어요. "허브 다시 잇기"를 눌러 주세요.' : '폰에서 탐사차(허브)를 이으면 시킬 수 있어요.' : '';
  if (why === whyWas) return; whyWas = why;
  if (why) { answerSay(why); $('did').dataset.idle = 1; } else if ($('did').dataset.idle) { delete $('did').dataset.idle; answerSay('글을 쓰고 Enter를 누르거나 단추를 누르면 바로 시켜요.'); }
}
function order(key, name) {
  const n = ++sentNo; try { ch.send(JSON.stringify({t:'do', n, key})); } catch (e) { return answerSay('보내지 못했어요.', true); }
  answerSay(`"${name}" 보내는 중이에요.`); clearTimeout(waitDid); waitDid = setTimeout(() => answerSay(`"${name}"에 두기가 대답하지 않았어요. 다시 눌러 주세요.`, true), 3000); asked = name;
}
function send1(text) {
  const n = ++sentNo; try { ch.send(JSON.stringify({t:'type', n, text})); } catch (e) { return answerSay('보내지 못했어요.', true); }
  asked = text; answerSay(`"${text}" 보내는 중이에요.`); clearTimeout(waitDid); waitDid = setTimeout(late1, 4000);
}
const late1 = () => answerSay(`"${asked}"에 두기가 대답하지 않았어요. 다시 보내 주세요.`, true);
$('type').onsubmit = e => { e.preventDefault(); const t = $('say').value.trim(); if (!t || !ch || $('say').disabled) return; send1(t); setTimeout(() => { $('say').value = ''; }); }; // 한글 조합이 끝난 뒤에 비운다
$('say').onkeydown = e => { if (e.key === 'Escape') $('say').blur(); }; $('say').onfocus = () => { letGo(); rcSay('글을 쓰는 동안 키보드 리모컨은 쉬어요. Esc를 누르면 다시 돼요.'); }; $('say').onblur = () => { rcWas = null; rcButtons(); };
function did(o) { if (o.n !== sentNo) return; clearTimeout(waitDid); if (o.wait) { waitDid = setTimeout(late1, asked === '허브 다시 잇기' ? 150000 : 40000); return answerSay(`"${asked}" ${o.say}`); } answerSay(`"${asked}" ${o.ok ? '받았어요' : '못 했어요'}: ${o.say}`, !o.ok); }
for (const b of keys) b.onclick = () => order(b.dataset.do, b.textContent);

/* ── 리모컨. 누르고 있는 단추를 0.12초마다 보낸다. 떼거나 이 창을 떠나면 바로 멈춘다 ── */
const holds = [...document.querySelectorAll('#rc [data-hold]')], forces = [...document.querySelectorAll('#force button')], held = new Set(); let force = 1, rcLast = 0, rcTimer = 0;
const KEYS = {ArrowUp:'x1', ArrowDown:'x-1', ArrowLeft:'y1', ArrowRight:'y-1', KeyW:'n1', KeyS:'n-1', KeyA:'p1', KeyD:'p-1'};
const rcCan = () => !!ch && !!fresh?.on && !!fresh.rc, RCHINT = '누르고 있는 동안만 움직여요. 놓은 뒤에도 새로 시키거나 "계속"을 누를 때까지 스스로 움직이지 않아요.';
function rcSay(text, bad) { $('rcsay').textContent = text; $('rcsay').className = bad ? 'warn' : ''; }
function rcSend() {
  const o = {t:'rc', x:0, y:0, p:0, n:0, f:force}; for (const h of held) o[h[0]] += +h.slice(1);
  const any = o.x || o.y || o.p || o.n; if (any) rcLast = Date.now(); else if (Date.now() - rcLast > 400) { clearInterval(rcTimer); rcTimer = 0; return; } // 떼었다는 소식은 몇 번 더 보낸다
  try { ch.send(JSON.stringify(o)); } catch (e) {}
}
function hold(h, on) {
  if (on === held.has(h) || on && !rcCan()) return; on ? held.add(h) : held.delete(h); if (on) rcSay(RCHINT);
  for (const b of holds) b.classList.toggle('down', held.has(b.dataset.hold)); rcSend(); if (!rcTimer) rcTimer = setInterval(rcSend, 120);
}
const letGo = () => { for (const h of [...held]) hold(h, false); };
for (const b of holds) {
  b.onpointerdown = e => { if (e.button) return; e.preventDefault(); b.setPointerCapture(e.pointerId); hold(b.dataset.hold, true); };
  b.onpointerup = b.onpointercancel = b.onlostpointercapture = () => hold(b.dataset.hold, false); b.oncontextmenu = e => e.preventDefault();
}
const front = () => { if (rcCan()) try { ch.send(JSON.stringify({t:'rc', x:0, y:0, p:0, n:0, f:force, front:1})); } catch (e) {} }; $('front').onclick = front;
const typing = e => e.ctrlKey || e.altKey || e.metaKey || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) || $('main').hidden;
addEventListener('keydown', e => { if (typing(e)) return; if (e.code === 'Space' && rcTimer) { e.preventDefault(); return void halt1(); } if (e.code === 'KeyF' && !e.repeat) front(); if (KEYS[e.code]) { e.preventDefault(); if (!e.repeat) hold(KEYS[e.code], true); } });
addEventListener('keyup', e => { if (KEYS[e.code]) hold(KEYS[e.code], false); });
addEventListener('blur', letGo); addEventListener('pagehide', letGo); document.addEventListener('visibilitychange', () => { if (document.hidden) letGo(); });
const halt1 = () => { letGo(); order('stop', '멈춰'); }; $('halt').onclick = halt1;
for (const b of forces) b.onclick = () => { force = +b.dataset.power; for (const f of forces) { f.classList.toggle('on', f === b); f.setAttribute('aria-pressed', f === b); } };
let rcWas = null;
function rcButtons() {
  const can = rcCan(), state = !ch || !fresh ? 'off' : !fresh.can || !fresh.rc ? 'old' : !fresh.on ? 'nohub' : fresh.tug ? 'ok' : 'oldhub'; for (const b of holds) b.disabled = !can; $('front').disabled = !can; $('halt').disabled = !(ch && fresh?.can); for (const b of forces) b.disabled = state === 'oldhub';
  if (!can) letGo(); if (state === rcWas) return; rcWas = state;
  rcSay({off:'두기와 이어지면 쓸 수 있어요.', old:'폰에서 앱을 닫았다가 다시 열면 쓸 수 있어요.', nohub:'폰에서 탐사차(허브)를 이으면 쓸 수 있어요.', ok:RCHINT, oldhub:RCHINT + ' 줄다리기 상과 중은 허브에 새 코드를 넣으면 고를 수 있어요.'}[state]);
}
function tellDeaf() { try { ch?.send(JSON.stringify({t:'deaf', on:wantDeaf})); } catch (e) {} }
$('deaf').onclick = () => { wantDeaf = !fresh?.deaf; tellDeaf(); };

/* ── 두기의 눈. 물건 이름은 폰이 쓰는 것과 같은 물건 찾기를 PC에서 돌려 붙인다(폰은 더 바빠지지 않는다) ── */
let wantEye = false, picAt = 0, finder = null, finderWait = null, painting = false, found = [];
const eyeSay = text => { $('eye').hidden = true; $('eyeoff').hidden = false; $('eyeoff').textContent = text; };
const eyeOff = () => { found = []; eyeSay(wantEye ? '이어지면 다시 보여요.' : '꺼져 있어요. 켜 두면 폰 배터리를 더 써요.'); };
const seeing = () => wantEye && !document.hidden;
function tellEye() { if (seeing()) { picAt = Date.now(); if ($('eye').hidden) eyeSay('장면을 기다리고 있어요.'); } if (lead) eyeSync(); else tabs.postMessage({k:'eye', id:ME, on:seeing()}); }
function eyeSync() {                                         // 보고 싶은 창이 하나라도 있는데 폰이 안 보내고 있으면 다시 켠다. 폰 앱이 다시 열려도 스스로 돌아온다
  if (!lead || !ch) return; for (const [id, t] of eyes) if (Date.now() - t > 9000) eyes.delete(id);
  const on = seeing() || eyes.size > 0; if (!fresh || !!fresh.eye !== on) try { ch.send(JSON.stringify({t:'eye', on})); } catch (e) {}
}
setInterval(() => {
  if (!lead && started && seeing()) tabs.postMessage({k:'eye', id:ME, on:true}); eyeSync();
  if (!seeing() || !fresh || fresh.rest || Date.now() - picAt < 4000) return; // 장면이 안 오면 까닭을 적는다
  eyeSay(!fresh.eye ? '폰에 카메라를 켜 달라고 다시 말하고 있어요.' : !fresh.cam ? '폰의 카메라가 꺼져 있어요. 폰에서 두기 얼굴 화면이 보이는지 봐 주세요.' : '장면이 늦어지고 있어요. 폰이 바쁘거나 와이파이가 약해요.');
}, 2000);
function setEye(on) { wantEye = on; try { sessionStorage.setItem('dugiEye', on ? '1' : ''); } catch (e) {} $('eyebtn').textContent = on ? '카메라 끄기' : '카메라 켜기'; $('eyebtn').classList.toggle('on', on); $('eyebtn').setAttribute('aria-pressed', on); if (!on) eyeOff(); tellEye(); if (on) loadFinder(); }
$('eyebtn').onclick = () => setEye(!wantEye);
document.addEventListener('visibilitychange', () => { if (wantEye) tellEye(); }); // 이 창을 안 보는 동안에는 폰도 쉬게 한다
function loadFinder() {
  return finderWait ||= (async () => {
    const {ObjectDetector} = await import('../face/see/vision_bundle.mjs'), S = '../face/see/';
    finder = await ObjectDetector.createFromOptions({wasmLoaderPath:S + 'vision_wasm_internal.js', wasmBinaryPath:S + 'vision_wasm_internal.wasm'}, {baseOptions:{modelAssetPath:S + 'things.tflite', delegate:'CPU'}, runningMode:'IMAGE', scoreThreshold:.35, maxResults:10});
  })().catch(e => { finderWait = null; console.warn(e); });
}
async function showEye(blob) {
  picAt = Date.now(); if (!wantEye || painting) return; painting = true;
  try {
    const im = await createImageBitmap(blob), cv = $('eye'), g = cv.getContext('2d'); if (!wantEye || !ch) return;
    cv.width = im.width; cv.height = im.height; g.drawImage(im, 0, 0); im.close();
    cv.hidden = false; $('eyeoff').hidden = true;                // 물건 찾기가 잘못되어도 장면은 보인다
    if (finder) found = finder.detect(cv).detections;
    g.lineWidth = 2; g.font = '600 15px system-ui,sans-serif'; g.textBaseline = 'top';
    for (const d of found) { const b = d.boundingBox, t = NAMES[d.categories[0].categoryName] || d.categories[0].categoryName, y = Math.max(0, b.originY); g.strokeStyle = '#ffd21f'; g.strokeRect(b.originX, b.originY, b.width, b.height); g.fillStyle = '#ffd21f'; g.fillRect(b.originX, y, g.measureText(t).width + 10, 20); g.fillStyle = '#1a1500'; g.fillText(t, b.originX + 5, y + 3); }
  } catch (e) { console.warn(e); } finally { painting = false; }
}

/* ── 암호 ── */
function open() { $('pwbox').hidden = true; $('orders').hidden = $('out').hidden = false; $('pwsay').textContent = ''; tries = 0; facts(); start(); waiting(); }
function forget() { password = ''; try { localStorage.removeItem(KEY); } catch (e) {} started = lead ? started : false; $('main').hidden = $('band').hidden = $('below').hidden = $('orders').hidden = $('out').hidden = $('wait').hidden = true; $('pwbox').hidden = false; $('pw').value = ''; say('가족 암호를 넣어 주세요.'); $('pw').focus(); }
$('pwform').onsubmit = e => { e.preventDefault(); password = $('pw').value.trim(); if (!password) return; try { localStorage.setItem(KEY, password); } catch (x) {} open(); };
$('out').onclick = () => { forget(); location.reload(); };    // 새로 열면 다른 창이 이어받는다
$('again').onclick = () => { if (!lead) return tabs.postMessage({k:'again'}); tries = 0; link(); };
if (password) open();
if (sessionStorage.getItem('dugiEye')) setEye(true);
