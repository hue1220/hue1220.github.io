'use strict';
/* 두기 관제 화면의 폰 쪽. PC에서 ../watch/ 를 열고 가족 암호를 넣으면 두기의 상태, 지도, 기록, 카메라 장면을 보여 준다.
   서버에는 "PC가 부르는지"만 물어보고, 이어진 뒤의 자료는 폰에서 PC로 바로 간다(WebRTC, 암호화됨). 어디에도 저장하지 않는다.
   얼굴 정보는 보내지 않는다(누구인지 이름만). 카메라 장면은 PC에서 켰을 때만 보내고, 그동안 화면 구석에 작은 빨간 점을 켠다.
   다른 파일의 값은 읽기만 한다. index.html, robot.js, map.js 를 고쳐 이름이 바뀌어도 그 칸만 빈다 */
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

/* ── 잇기 ── */
let pc = null, line = null, timers = [], eye = false, eyeBusy = false, sent = {};
function close() {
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
  status(); logs(); chart();
  timers = [setInterval(status, 500), setInterval(logs, 1000), setInterval(chart, 2000), setInterval(look, SEE_MS)];
}
function order(text) {
  const o = get(() => JSON.parse(text)); if (!o) return;
  if (o.t === 'eye') { eye = o.on === true; dot.hidden = !eye; }
  else if (o.t === 'bye') close();
}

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
  if (clogged()) return;
  const car = window.yunaCar, map = window.dugiMap, s = get(() => car.state, {}), on = !!get(() => car.on), p = get(() => person, {}), pos = get(() => car.kit.pos);
  put({t:'s', ver:get(() => VERSION), on, late:Math.round(late), fresh:on ? Date.now() - s.at : null,
    front:s.front, floor:s.floor, pan:s.pan, nod:s.nod, moving:!!get(() => car.moving), following:!!get(() => car.following), busy:!!get(() => car.kit.busy),
    power:get(() => ({level:car.power.level, mv:car.power.mv, charging:car.power.charging})), wheels:!!get(() => car.kit.canGo),
    roam:!!get(() => map.want), why:get(() => map.state, ''), task:get(() => map.task && {out:map.task.out, go:!!map.task.go}), lost:!!get(() => map.adrift),
    pos:get(() => map.placed) && pos ? {x:Math.round(pos.x), y:Math.round(pos.y), th:Math.round(pos.th)} : null,
    stage:get(() => stage, ''), mum:!!get(() => mum), ear:get(() => nowDoing(), ''), mic:!!get(() => ear && ear.mic), heard:get(() => ear && ear.heard) || get(() => robotFace.heard, '') || '',
    talking:!!get(() => speech.on), said:get(() => speech.text, '') || '', here:!!p.here, who:p.who || '', dist:p.here ? p.dist : 0, side:p.here ? p.side : 0,
    cam:!!get(() => cam), eye});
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
function look() {
  const v = document.getElementById('v');
  if (!eye || eyeBusy || !line || line.bufferedAmount > 20000 || !get(() => cam) || !v?.videoWidth) return;
  eyeBusy = true;
  const k = Math.min(1, 480 / Math.max(v.videoWidth, v.videoHeight)); pic.width = Math.round(v.videoWidth * k); pic.height = Math.round(v.videoHeight * k); pg.drawImage(v, 0, 0, pic.width, pic.height);
  pic.toBlob(async b => { try { if (b && eye) push(2, new Uint8Array(await b.arrayBuffer())); } finally { eyeBusy = false; } }, 'image/jpeg', .6);
}
document.addEventListener('visibilitychange', () => { if (document.hidden && pc) { put({t:'bye', why:'hidden'}); setTimeout(close, 100); } });
addEventListener('pagehide', () => { put({t:'bye', why:'hidden'}); close(); });
window.dugiWatch = {poll, close, get on() { return !!line; }, get eye() { return eye; }};
}
