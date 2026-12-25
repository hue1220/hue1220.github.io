'use strict';
/* 두기 관제 화면의 폰 쪽. PC에서 ../watch/ 를 열고 가족 암호를 넣으면 두기의 상태, 지도, 기록, 카메라 장면을 보여 준다.
   서버에는 "PC가 부르는지"만 물어보고, 이어진 뒤의 자료는 폰에서 PC로 바로 간다(WebRTC, 암호화됨). PC와 서버에는 남기지 않는다.
   앱을 닫아도 까닭을 알 수 있게 최근 세 번의 글 기록만 이 폰 안(localStorage dugiLogs)에 남긴다.
   얼굴 정보는 보내지 않는다(누구인지 이름만). 카메라 장면은 PC에서 켰을 때만 보내고, 그동안 화면 구석에 작은 빨간 점을 켠다.
   다른 파일의 값은 읽기만 한다. index.html, robot.js, map.js 를 고쳐 이름이 바뀌어도 그 칸만 빈다
   PC의 지시 단추는 정해 둔 다섯 가지뿐이고, 말로 시킨 것과 같은 길(robotFace.move)로 간다. 가족 암호로 이어진 PC에서만 온다 */
{
const POLL = 8000, SEE_MS = 250, PART = 15000;
const ICE = [{urls:'stun:stun.cloudflare.com:3478'}];
const get = (f, other = null) => { try { const v = f(); return v === undefined ? other : v; } catch (e) { return other; } };
const mark = text => get(() => note(text));

/* ── PC가 부르는지 묻기. 암호가 틀리면 새 암호를 넣을 때까지 묻지 않는다(자꾸 틀리면 서버가 잠긴다) ── */
let bad = '', waitTill = 0, asking = false, lastId = '';
async function poll() {
  const pw = get(() => password, '');
  if (asking || !pw || pw === bad || document.hidden || Date.now() < waitTill || !window.RTCPeerConnection) return;
  asking = true;
  try {
    const r = await send(FAST, {action:'watch', side:'dugi'}, new AbortController());
    if (r.ok) { if (r.ask && r.ask.id !== lastId) { lastId = r.ask.id; await answer(r.ask); } }
    else if (r.error === 'password') bad = pw;
    else waitTill = Date.now() + (r.error === 'net' || r.error === 'slow' ? 20e3 : 300e3);
  } catch (e) { mark('관제 화면 잇기 실패: ' + e.name); } finally { asking = false; }
}
setInterval(poll, POLL); setTimeout(poll, 3000);

/* ── 지난번 기록. 닫히기 바로 전까지 남도록 바뀔 때마다(8초에 한 번까지) 적는다 ── */
const STORE = 'dugiLogs', KEEP = 3, mine = {at:Date.now(), ver:0, car:[], face:[]};
const olds = get(() => JSON.parse(localStorage.getItem(STORE) || '[]').filter(o => o && Array.isArray(o.car) && Array.isArray(o.face)), []) || [];
function join(all, add, most) {                              // 폰은 최근 것만 갖고 있어서, 겹치는 곳을 찾아 이어 붙인다
  let k = Math.min(all.length, add.length); while (k && !add.slice(0, k).every((t, i) => t === all[all.length - k + i])) k--;
  all.push(...add.slice(k)); if (all.length > most) all.splice(0, all.length - most);
}
let keptAs = '';
function keep() {
  join(mine.car, get(() => window.yunaCar.log, []), 1500); join(mine.face, get(() => notes, []), 300); mine.ver = get(() => VERSION, 0);
  const now = [mine.car.length, mine.car.at(-1), mine.face.length, mine.face.at(-1)].join('|');
  if (now === keptAs || mine.car.length + mine.face.length < 4) return; // 새 판을 받느라 바로 다시 열린 것은 한 번으로 치지 않는다
  mine.end = Date.now();
  for (let n = KEEP - 1; n >= 0; n--) if (get(() => { localStorage.setItem(STORE, JSON.stringify([...olds.slice(olds.length - Math.min(n, olds.length)), mine])); return true; })) { keptAs = now; return; } // 자리가 모자라면 옛것부터 버린다
}
setInterval(keep, 8000);
const when = o => { const d = t => new Date(t), hm = t => d(t).toTimeString().slice(0, 5); return `${d(o.at).getMonth() + 1}/${d(o.at).getDate()} ${hm(o.at)}~${hm(o.end || o.at)}, ${o.ver}판`; };
const written = o => [`[${when(o)}]`, '탐사차 기록(분:초)', ...o.car, '', '듣기 기록', ...o.face].join('\n');
/* 탐사차 창의 "기록" 아래에 지난번 것과 복사 단추를 붙인다 */
const pre = document.getElementById('carlog'), btn = document.getElementById('carLog');
if (pre && btn) {
  const more = document.createElement('div'); more.hidden = true;
  more.innerHTML = '<div class="g"><button id="logOld" class="plain">지난번 기록 보기</button><button id="logCopy" class="plain">모두 복사</button></div><pre id="oldlog" hidden style="margin:7px 0 0;font-size:12px;white-space:pre-wrap"></pre>';
  pre.before(more); const old = more.querySelector('pre'), [see, copy] = more.querySelectorAll('button');
  btn.addEventListener('click', () => { more.hidden = pre.hidden; });
  see.onclick = () => {
    old.hidden = !old.hidden; see.textContent = old.hidden ? '지난번 기록 보기' : '지난번 기록 접기';
    old.textContent = olds.length ? olds.slice().reverse().map(o => `[${when(o)}]\n` + (o.car.length ? o.car : o.face).slice(-60).reverse().join('\n')).join('\n\n') : '아직 남은 기록이 없어요.';
  };
  copy.onclick = async () => {
    keep(); const text = [...olds.slice(1 - KEEP), mine].map(written).join('\n\n');
    let ok = await get(() => navigator.clipboard.writeText(text).then(() => true, () => false), false);
    if (!ok) { const t = Object.assign(document.createElement('textarea'), {value:text}); more.append(t); t.select(); ok = get(() => document.execCommand('copy'), false); t.remove(); }
    copy.textContent = ok ? '복사했어요' : '복사 안 됨'; setTimeout(() => { copy.textContent = '모두 복사'; }, 2000);
  };
}

/* ── 잇기 ── */
let pc = null, line = null, timers = [], eye = false, eyeBusy = false, sent = {};
function close() {
  get(() => dugiRemote.set({}));                             // PC와 끊기면 리모컨으로 몰던 바퀴를 바로 세운다
  timers.forEach(clearInterval); timers = []; eye = false; dot.hidden = true; line = null;
  const old = pc; pc = null; if (old) { old.onconnectionstatechange = null; old.close(); }
}
async function answer(ask) {
  if (pc) { put({t:'bye'}); await new Promise(ok => setTimeout(ok, 200)); close(); } // 가장 나중에 연 PC 한 대에만 보여 준다
  const me = pc = new RTCPeerConnection({iceServers:ICE});
  me.ondatachannel = e => {
    const ch = e.channel; ch.binaryType = 'arraybuffer';
    ch.onmessage = m => { if (me === pc) order(m.data); };
    ch.onclose = () => { if (me === pc) close(); };
    if (ch.readyState === 'open') begin(me, ch); else ch.onopen = () => begin(me, ch);
  };
  me.onconnectionstatechange = () => { if (me === pc && ['failed', 'closed'].includes(me.connectionState)) close(); };
  await me.setRemoteDescription({type:'offer', sdp:ask.sdp});
  await me.setLocalDescription(await me.createAnswer());
  await gathered(me);
  if (me !== pc) return;
  const r = await send(FAST, {action:'watch', side:'dugi', id:ask.id, sdp:me.localDescription.sdp}, new AbortController());
  if (!r.ok) throw Object.assign(new Error(), {name:r.error});
  setTimeout(() => { if (me === pc && !line) close(); }, 60e3);
}
const gathered = p => new Promise(ok => { if (p.iceGatheringState === 'complete') return ok(); p.addEventListener('icegatheringstatechange', () => p.iceGatheringState === 'complete' && ok()); setTimeout(ok, 2500); });
function begin(me, ch) {
  if (me !== pc || line) return;
  line = ch; sent = {}; mark('관제 화면(PC)과 이어짐');
  put({t:'old', list:olds.slice(1 - KEEP).map(o => ({when:when(o), car:o.car, face:o.face}))}); keep(); put({t:'log', car:mine.car, face:mine.face}); status(); logs(); chart();
  timers = [setInterval(status, 500), setInterval(logs, 1000), setInterval(chart, 2000), setInterval(look, SEE_MS)];
}
function order(text) {
  const o = get(() => JSON.parse(text)); if (!o) return;
  if (o.t === 'eye') { eye = o.on === true; dot.hidden = !eye; }
  else if (o.t === 'do') { let a; try { a = obey(o.key); } catch (e) { a = {ok:false, say:'폰에서 문제가 생겼어요: ' + e.message}; } put({t:'did', n:o.n, ...a}); status(); }
  else if (o.t === 'rc') get(() => dugiRemote.set(o, () => { waitingOrder = null; mark('관제 화면 리모컨으로 몲'); quitAll(); }, (say, bad) => put({t:'rc', say, bad:!!bad})));
  else if (o.t === 'deaf') { deafen(o.on === true); status(); }
  else if (o.t === 'bye') close();
}

/* ── PC의 지시 단추 (12/25 사용자: 소음 때문에 말로 시키기 어려워서) ── */
const TELL = {room:'안방으로 들어가', out:'거실로 나와', come:'이리 와', go:'계속해', stop:'멈춰'};
let held = null;                                             // 단추로 멈춘 방 찾아가기. "계속"을 누르면 다시 간다
const quitAll = () => { held = trip() || held; get(() => quitJobs()); get(() => brake()); get(() => robotFace.move('두기야 그만해')); get(() => window.yunaCar.stop()); get(() => window.yunaCar.onstop()); }; // "멈춰"라고 하면 20초 뒤에 저절로 이어 가므로 "그만해"로 아주 멈춘다
const trip = () => get(() => { const map = window.dugiMap, q = map.want && map.errand; return q && !q.done && (q.seek || q.out) ? q : null; });
function obey(key) {
  const text = Object.hasOwn(TELL, key) ? TELL[key] : ''; if (!text) return {ok:false, say:'모르는 지시예요.'};
  const car = window.yunaCar, map = window.dugiMap;
  const stamp = new Date().toTimeString().slice(3, 8); get(() => car.log.push(`${stamp} 관제 화면에서 시킴: ${text}`)); mark('관제 화면에서 시킴: ' + text);
  get(() => { waitingOrder = null; });                       // 조금 전에 말로 들은 것이 뒤늦게 끼어들지 않게
  if (key === 'stop') {
    quitAll();
    get(() => showWords('멈췄어요.')); return {ok:true, say:'멈췄어요.'};
  }
  if (!get(() => car.on)) return {ok:false, say:'탐사차와 이어지지 않았어요. 폰에서 허브를 먼저 이어 주세요.'};
  let said = text;
  if (key === 'go') {
    if (get(() => map.want)) return {ok:true, say:'이미 가고 있어요.'};
    if (held) said = held.seek ? `${held.seek}으로 들어가` : TELL.out;
  } else if (key !== 'go') get(() => quitJobs());
  robotFace.heard = said; const a = robotFace.move('두기야 ' + said) || key === 'go' && robotFace.move('두기야 계속 탐사해'); // 이름을 붙여야 방을 찾아가던 중에도 새 지시로 듣는다
  if (!a) return {ok:false, say:'지금은 할 수 없어요.'};
  const ok = !['sad', 'curious'].includes(a.mood); if (ok) held = null; get(() => showWords(a.reply)); return {ok, say:a.reply};
}
/* "말소리 무시": 마이크를 끄고 단추와 화면 톡만 듣는다. PC와 끊긴 채 1분이 지나면 저절로 다시 듣는다 */
let deaf = false, before = null, alone1 = 0;
get(() => { WHY.pcdeaf = '관제 화면에서 "말소리 무시"를 켜서 듣지 않아요.'; });
function deafen(on) {
  if (on === deaf) return; deaf = on; mark(on ? '관제 화면에서 말소리 무시를 켬' : '말소리를 다시 들음');
  if (on) { before = get(() => pause); quiet1(); } else get(() => { if (pause.why === 'pcdeaf') pause = before && before.until !== undefined ? before : {until:0, why:''}; });
}
function quiet1() { get(() => { if (pause.why !== 'pcdeaf') { before = pause; pause = {why:'pcdeaf', until:Infinity}; } waitingOrder = null; if (ear) endTalk(); }); }
setInterval(() => { if (!deaf) return; if (line) alone1 = 0; else if (Date.now() - (alone1 ||= Date.now()) > 60e3) { alone1 = 0; return deafen(false); } quiet1(); }, 300);

/* ── 보내기. 조각마다 앞 두 글자는 [종류(1 글, 2 사진), 마지막 조각인지] ── */
function push(kind, bytes) {
  if (!line || line.readyState !== 'open') return;
  try {
    for (let i = 0; i < bytes.length || !i; i += PART) {
      const part = bytes.subarray(i, i + PART), b = new Uint8Array(part.length + 2);
      b[0] = kind; b[1] = i + PART >= bytes.length ? 1 : 0; b.set(part, 2); line.send(b);
    }
  } catch (e) { close(); }                                   // 조각이 빠지면 뒤가 모두 어긋나므로 새로 잇는다
}
const put = o => push(1, new TextEncoder().encode(JSON.stringify(o)));
const clogged = () => !line || line.bufferedAmount > 60000;

/* ── 상태 ── */
let due = 0, late = 0;                                       // 폰이 얼마나 버거운지: 0.5초마다 할 일이 늦어진 만큼(ms)
function status() {
  const t = performance.now(); if (due) late = late * .8 + Math.max(0, t - due) * .2; due = t + 500;
  if (held && get(() => window.dugiMap.want)) held = null;   // 그 뒤에 다른 일을 시작했으면 잊는다
  if (clogged()) return;
  const car = window.yunaCar, map = window.dugiMap, s = get(() => car.state, {}), on = !!get(() => car.on), p = get(() => person, {}), pos = get(() => car.kit.pos);
  put({t:'s', ver:get(() => VERSION), on, late:Math.round(late), fresh:on ? Date.now() - s.at : null,
    front:s.front, floor:s.floor, pan:s.pan, nod:s.nod, moving:!!get(() => car.moving), following:!!get(() => car.following), busy:!!get(() => car.kit.busy),
    power:get(() => ({level:car.power.level, mv:car.power.mv, charging:car.power.charging})), wheels:!!get(() => car.kit.canGo),
    roam:!!get(() => map.want), why:get(() => map.state, ''), task:get(() => map.task && {out:map.task.out, go:!!map.task.go}), lost:!!get(() => map.adrift),
    pos:get(() => map.placed) && pos ? {x:Math.round(pos.x), y:Math.round(pos.y), th:Math.round(pos.th)} : null,
    stage:get(() => stage, ''), mum:!!get(() => mum), ear:get(() => nowDoing(), ''), mic:!!get(() => ear && ear.mic), heard:get(() => ear && ear.heard) || get(() => robotFace.heard, '') || '',
    talking:!!get(() => speech.on), said:get(() => speech.text, '') || '', here:!!p.here, who:p.who || '', dist:p.here ? p.dist : 0, side:p.here ? p.side : 0,
    cam:!!get(() => cam), eye, can:true, deaf, rc:!!window.dugiRemote, rest:eye && eyeRest(), tug:!!get(() => car.kit.canTug), carry:get(() => car.carry)});
}

/* ── 기록: 탐사차 기록과 듣기·얼굴 기록 ── */
function logs() {
  if (clogged()) return;
  const car = get(() => window.yunaCar.log.slice(-150), []), face = get(() => notes.slice(), []), key = car.length + '|' + car.at(-1) + '|' + face.length + '|' + face.at(-1);
  if (key !== sent.logs) { sent.logs = key; put({t:'log', car, face}); }
}

/* ── 지도. 그려진 곳만 잘라 보낸다. 칸: 0 모름, 1 빈 바닥, 2 지나감, 3 벽·물건, 4 걸린 곳, 5 바닥 끝 ── */
function chart() {
  if (clogged()) return;
  const m = get(() => window.dugiMap.map); if (!m) { if (sent.map !== '') { sent.map = ''; put({t:'map', none:true}); } return; }
  const o = get(() => {
    const n = Math.sqrt(m.mark.length), cell = m.spot(1).x - m.spot(0).x, kind = new Uint8Array(n * n); let x0 = n, x1 = -1, y0 = n, y1 = -1;
    for (let c = 0; c < n * n; c++) {
      const f = m.mark[c], k = f & 1 ? 5 : f & 4 ? 4 : m.wall(c) ? 3 : f & 2 ? 2 : m.free(c) ? 1 : 0; if (!k) continue;
      kind[c] = k; const i = c % n, j = (c - i) / n; if (i < x0) x0 = i; if (i > x1) x1 = i; if (j < y0) y0 = j; if (j > y1) y1 = j;
    }
    if (x1 < 0) return {t:'map', none:true};
    let cells = '', last = -1, run = 0; const flush = () => { if (run) cells += last + (run > 1 ? run.toString(36) : '') + ','; };
    for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) { const k = kind[j * n + i]; if (k === last) run++; else { flush(); last = k; run = 1; } }
    flush();
    const at = m.spot(y0 * n + x0), dot1 = q => ({x:Math.round(q.x), y:Math.round(q.y)});
    return {t:'map', cell, x:at.x, y:at.y, w:x1 - x0 + 1, h:y1 - y0 + 1, cells, home:dot1(m.home), rooms:m.rooms.map(r => ({...dot1(r), name:r.name})), things:m.things.map(r => ({...dot1(r), name:r.name})),
      sights:m.sights.filter(r => r.n > 1 || m.sights.length < 12).map(r => ({...dot1(r), k:r.k}))};
  });
  if (!o) return;
  const key = JSON.stringify(o); if (key !== sent.map) { sent.map = key; put(o); }
}

/* ── 카메라 장면. PC가 켰을 때만, 앞 사진이 다 나간 뒤에 다음 것을 보낸다 ── */
const pic = document.createElement('canvas'), pg = pic.getContext('2d', {alpha:false});
const dot = Object.assign(document.createElement('div'), {id:'eyedot', hidden:true});
dot.style.cssText = 'position:fixed;top:max(10px,env(safe-area-inset-top));right:max(14px,env(safe-area-inset-right));width:9px;height:9px;border-radius:50%;background:#ff3b30;z-index:40;pointer-events:none';
document.body.append(dot);
const eyeRest = () => !!get(() => robotFace.listening) && !get(() => dugiRemote.on); // 부른 뒤 10초는 폰이 듣기에만 힘쓴다. 리모컨으로 모는 중에는 보여야 하므로 쉬지 않는다
function look() {
  const v = document.getElementById('v');
  if (!eye || eyeBusy || eyeRest() || !line || line.bufferedAmount > 20000 || !get(() => cam) || !v?.videoWidth) return;
  eyeBusy = true;
  const k = Math.min(1, 480 / Math.max(v.videoWidth, v.videoHeight)); pic.width = Math.round(v.videoWidth * k); pic.height = Math.round(v.videoHeight * k); pg.drawImage(v, 0, 0, pic.width, pic.height);
  pic.toBlob(async b => { try { if (b && eye) push(2, new Uint8Array(await b.arrayBuffer())); } finally { eyeBusy = false; } }, 'image/jpeg', .6);
}
document.addEventListener('visibilitychange', () => { if (document.hidden) keep(); if (document.hidden && pc) { put({t:'bye', why:'hidden'}); setTimeout(close, 100); } });
addEventListener('pagehide', () => { keep(); put({t:'bye', why:'hidden'}); close(); });
window.dugiWatch = {poll, close, keep, olds, obey, get deaf() { return deaf; }, get on() { return !!line; }, get eye() { return eye; }};
}
