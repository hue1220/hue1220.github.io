'use strict';
/* 두기 관제 화면의 폰 쪽. PC에서 ../watch/ 를 열고 가족 암호를 넣으면 두기의 상태, 지도, 기록, 카메라 장면을 보여 준다.
   서버에는 "PC가 부르는지"만 물어보고, 이어진 뒤의 자료는 폰에서 PC로 바로 간다(WebRTC, 암호화됨). PC와 서버에는 남기지 않는다.
   앱을 닫아도 까닭을 알 수 있게 최근 열 번의 글 기록(dugiLogs)과 방 찾아가기 한 번 한 번의 기록(dugiTrips)을 이 폰 안(localStorage)에만 남긴다.
   얼굴 정보는 보내지 않는다(누구인지 이름만). 카메라 장면은 PC에서 켰을 때만 보내고, 그동안 화면 구석에 작은 빨간 점을 켠다.
   다른 파일의 값은 읽기만 한다. index.html, robot.js, map.js 를 고쳐 이름이 바뀌어도 그 칸만 빈다
   PC의 지시 단추와 글로 쓴 지시는 말로 시킨 것과 같은 길(robotFace.move)로 간다. 가족 암호로 이어진 PC에서만 온다.
   들은 말과 따른 지시 목록은 이어진 PC로만 바로 보낸다. 서버나 파일에는 남기지 않는다 */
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
    else waitTill = Date.now() + (r.error === 'net' || r.error === 'slow' ? 15e3 : r.error === 'locked' ? 300e3 : 60e3);
  } catch (e) { mark('관제 화면 잇기 실패: ' + e.name); } finally { asking = false; }
}
setInterval(poll, POLL); setTimeout(poll, 3000);

/* ── 지난번 기록. 닫히기 바로 전까지 남도록 바뀔 때마다(8초에 한 번까지) 적는다 ── */
const STORE = 'dugiLogs', KEEP = 10, ROOM = 500e3, mine = {at:Date.now(), ver:0, car:[], face:[]};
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
  let n = 0; for (let size = JSON.stringify(mine).length; n < Math.min(KEEP - 1, olds.length); n++) if ((size += JSON.stringify(olds.at(-1 - n)).length) > ROOM) break; // 지도와 얼굴이 쓸 자리를 남긴다
  for (; n >= 0; n--) if (get(() => { localStorage.setItem(STORE, JSON.stringify([...olds.slice(olds.length - n), mine])); return true; })) { keptAs = now; return; } // 자리가 모자라면 옛것부터 버린다
}
setInterval(keep, 8000);

/* 방 찾아가기 한 번 한 번 (12/25 16:35). 시킨 때부터 끝날 때까지의 기록 전체와, 2초마다의 자리[초, x, y, 방향, 앞까지(mm)]. 최근 열두 번 */
const TRIPS = 'dugiTrips', TRIPROOM = 300e3; let trip1 = null, tripKept = 0;
const trips = get(() => JSON.parse(localStorage.getItem(TRIPS) || '[]').filter(o => o && Array.isArray(o.car)), []) || [];
function keepTrips() {
  tripKept = Date.now(); while (trips.length > 12 || trips.length > 1 && JSON.stringify(trips).length > TRIPROOM) trips.shift();
  for (let n = 0; n < trips.length; n++) if (get(() => { localStorage.setItem(TRIPS, JSON.stringify(trips.slice(n))); return true; })) return;
}
setInterval(() => {
  const map = window.dugiMap, car = window.yunaCar, now = Date.now(); if (!map || !car) return;
  const q = get(() => map.errand || map.parked), to = q && (q.seek || q.out && '거실'), going = !!to && !q.done && (map.want || !!map.parked);
  if (going && (!trip1 || trip1.to !== to)) { if (trip1) trip1.car.push('■ 다른 곳을 시켜서 여기까지'); trips.push(trip1 = {to, at:now, ver:get(() => VERSION, 0), car:[], face:[], way:[], seen:now}); trip1.first = Math.max(0, car.log.length - 8); trip1.car.push(...car.log.slice(trip1.first)); delete trip1.first; }
  if (!trip1) return;
  join(trip1.car, car.log, 6000); trip1.end = now; if (going) trip1.seen = now; const p = car.kit.pos, s = car.state;
  if (now - trip1.at > trip1.way.length * 2000 && trip1.way.length < 900) trip1.way.push([Math.round((now - trip1.at) / 1000), Math.round(p.x), Math.round(p.y), Math.round(p.th), s.front]);
  if (now - trip1.seen > 40e3) { trip1.car.push(`■ 끝. 걸린 시간 ${Math.round((trip1.seen - trip1.at) / 1000)}초`); trip1 = null; return keepTrips(); } // 도착해서 한 바퀴 도는 것까지 남긴다
  if (now - tripKept > 8000) keepTrips();
}, 1000);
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
    keep(); const text = [...olds.slice(-2), mine].map(written).join('\n\n');
    let ok = await get(() => navigator.clipboard.writeText(text).then(() => true, () => false), false);
    if (!ok) { const t = Object.assign(document.createElement('textarea'), {value:text}); more.append(t); t.select(); ok = get(() => document.execCommand('copy'), false); t.remove(); }
    copy.textContent = ok ? '복사했어요' : '복사 안 됨'; setTimeout(() => { copy.textContent = '모두 복사'; }, 2000);
  };
}

/* ── 잇기 ── */
let pc = null, line = null, timers = [], eye = false, eyeBusy = 0, sent = {};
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
  put({t:'old', list:olds.slice(-2).map(o => ({when:when(o), car:o.car, face:o.face}))}); keep(); put({t:'log', car:mine.car, face:mine.face}); status(); heardNow(); logs(); chart();
  timers = [setInterval(status, 500), setInterval(heardNow, 300), setInterval(logs, 1000), setInterval(chart, 2000), setInterval(look, SEE_MS)];
}
/* PC가 달라고 하면 남아 있는 기록을 모두, 다른 소식이 밀리지 않게 하나씩 보낸다 */
function sendAll() {
  const to = line, all = [...olds.map(o => ({kind:'run', when:when(o), car:o.car, face:o.face})), ...trips.map(o => ({kind:'trip', when:`${o.to} 가기, ${when(o)}`, car:o.car, face:[], way:o.way}))], no = all.length; let i = 0;
  const next = () => { if (!to || line !== to || i >= no) return; if (!clogged()) { put({t:'all', i, no, ...all[i]}); i++; } setTimeout(next, 400); }; next();
}
function order(text) {
  const o = get(() => JSON.parse(text)); if (!o) return;
  if (o.t === 'eye') { eye = o.on === true; dot.hidden = !eye; }
  else if (o.t === 'do') { let a; try { a = obey(o.key); } catch (e) { a = {ok:false, say:'폰에서 문제가 생겼어요: ' + e.message}; } put({t:'did', n:o.n, ...a}); status(); }
  else if (o.t === 'type') typed(String(o.text || ''), (ok, say, wait) => { put({t:'did', n:o.n, ok, say, wait:!!wait}); status(); heardNow(); }).catch(e => put({t:'did', n:o.n, ok:false, say:'폰에서 문제가 생겼어요: ' + e.message}));
  else if (o.t === 'rc') get(() => dugiRemote.set(o, () => { waitingOrder = null; mark('관제 화면 리모컨으로 몲'); quitAll(); }, (say, bad) => put({t:'rc', say, bad:!!bad})));
  else if (o.t === 'logs') sendAll();
  else if (o.t === 'logsend') {                              // 사람이 "기록 보내기"를 눌렀다. 들은 말은 빼고 잠가서 보낸다(logsend.js)
    const did = a => put({t:'did', n:o.n, ...a}); if (!window.dugiLogSend) return did({ok:false, say:'폰에서 앱을 닫았다가 다시 열어 주세요.'});
    did({ok:true, say:'기록을 모아서 보내는 중이에요.', wait:true}); keep();
    const s = get(() => { const c = window.yunaCar; return {ver:VERSION, at:Date.now(), hub:c.on, mode:mode(), power:c.power.mv, sign:c.kit.headSign, doing:dugiLogSend.quiet(String(nowDoing())), why:get(() => window.dugiMap.state), front:c.state.front}; }, {});
    dugiLogSend.send(q => send(FAST, q, new AbortController()), [...olds.slice(-5), mine], trips, s).then(did, e => did({ok:false, say:'보내지 못했어요: ' + e.message}));
  }
  else if (o.t === 'fresh') renew((ok, say) => put({t:'did', n:o.n, ok, say}));
  else if (o.t === 'hub') {                                  // 허브만 끊겼을 때. 멀리서 잇는 것이므로 새로 시킬 때까지 스스로 움직이지 않는다
    if (!get(() => window.yunaCar.on)) byHand('hand'); put({t:'did', n:o.n, ok:true, say:'허브를 찾아 다시 잇고 있어요. 1분쯤 걸릴 수 있어요.', wait:true});
    get(() => window.yunaCar.rejoinHub()).then(a => { put({t:'did', n:o.n, ...a}); status(); }, e => put({t:'did', n:o.n, ok:false, say:'폰에서 문제가 생겼어요: ' + e.message}));
  }
  else if (o.t === 'deaf') { deafen(o.on === true); status(); }
  else if (o.t === 'bye') close();
}

/* ── PC의 지시 단추 (12/25 사용자: 소음 때문에 말로 시키기 어려워서) ── */
const TELL = {room:'안방으로 들어가', out:'거실로 나와', come:'이리 와', go:'계속해', stop:'멈춰'};
let held = null;                                             // 단추로 멈춘 방 찾아가기. "계속"을 누르면 다시 간다
const quitAll = () => { held = trip() || held; typeNo++; get(() => { quitJobs(); dropJobs(); }); get(() => brake()); get(() => self(() => robotFace.move('두기야 그만해'))); get(() => window.yunaCar.stop()); get(() => window.yunaCar.onstop()); }; // "멈춰"라고 하면 20초 뒤에 저절로 이어 가므로 "그만해"로 아주 멈춘다
const trip = () => get(() => { const map = window.dugiMap, q = map.want && map.errand; return q && !q.done && (q.seek || q.out) ? q : null; });
function obey(key) {
  const a = press(key); if (Object.hasOwn(TELL, key)) row({text:TELL[key], by:'button', state:a.ok ? 'did' : 'cannot', how:a.say}); return a;
}
function press(key) {
  const text = Object.hasOwn(TELL, key) ? TELL[key] : ''; if (!text) return {ok:false, say:'모르는 지시예요.'};
  const car = window.yunaCar, map = window.dugiMap;
  const stamp = new Date().toTimeString().slice(3, 8); get(() => car.log.push(`${stamp} 관제 화면에서 시킴: ${text}`)); mark('관제 화면에서 시킴: ' + text);
  get(() => { waitingOrder = null; });                       // 조금 전에 말로 들은 것이 뒤늦게 끼어들지 않게
  if (key === 'stop') {
    quitAll(); byHand('hand');
    get(() => showWords('멈췄어요.')); return {ok:true, say:'멈췄어요.'};
  }
  if (!get(() => car.on)) return {ok:false, say:'탐사차와 이어지지 않았어요. 폰에서 허브를 먼저 이어 주세요.'};
  let said = text;
  if (key === 'go') {
    if (get(() => map.want)) return {ok:true, say:'이미 가고 있어요.'};
    if (held) said = held.seek ? `${held.seek}으로 들어가` : TELL.out;
  } else if (key !== 'go') get(() => quitJobs());
  typeNo++; const a = self(() => { robotFace.heard = said; return robotFace.move('두기야 ' + said) || key === 'go' && robotFace.move('두기야 계속 탐사해'); }); // 이름을 붙여야 방을 찾아가던 중에도 새 지시로 듣는다
  if (!a) return {ok:false, say:'지금은 할 수 없어요.'};
  const ok = !['sad', 'curious'].includes(a.mood); if (ok) held = null; get(() => showWords(a.reply)); return {ok, say:a.reply};
}
/* ── 수동과 자동 (12/25 16:02 사용자 "원격 조정과 AI 움직임이 동시에 움직이는 것 같아요") ──
   yunaCar.manual: 'hand' 수동(멈춰 단추를 눌렀거나 리모컨을 썼다. 16:10 사용자 "멈춤을 누르면 완전히 자동 움직임이 끊기고 수동 조작 모드로"), '' 자동. 새로 시키거나 "계속"을 누를 때까지는
   하다 만 일을 잇거나, 얼굴을 보려고 고개를 들거나, 저절로 탐사를 시작하는 것을 모두 막는다 */
const byHand = v => { if (window.yunaCar) window.yunaCar.manual = v; };
function freed(text, f) {                                    // 새 지시를 해 보는 동안 수동을 푼다. "멈춰"이거나 할 수 없는 지시면 수동 그대로
  const was = window.yunaCar?.manual || ''; if (!was || get(() => HALT.test(bareOf(text)))) return f();
  let a; byHand(''); try { a = f(); return a; } finally { if (!a || ['sad', 'curious'].includes(a.mood)) byHand(was); }
}
let cutAt = 0;
setInterval(() => {
  const car = window.yunaCar; if (!car?.manual || !car.on) return;
  car.handled = Date.now(); get(() => { dropJobs(); }); get(() => { upFor = robotFace.calledAt || 0; raised = false; });
  if (Date.now() - cutAt > 700 && (get(() => window.dugiMap.want) || car.finding || car.coming || car.following || get(() => car.kit.busy && !window.dugiRemote.on))) { cutAt = Date.now(); const h = held; mark('수동인데 스스로 움직이려 해서 멈춤'); quitAll(); held = h; }
}, 100);
// 배터리 %. 0은 바퀴를 못 쓰는 6.8V, 100은 다 찬 8.2V(어림). 7.2V 아래면 탐사를 쉬고 7.4V부터 다시 다닌다(robot.js powerCame, map.js)
const pct = mv => Math.max(0, Math.min(100, Math.round((mv - 6800) / 14)));
const mode = () => { const c = window.yunaCar; return c?.manual || (get(() => window.dugiMap.want || c.finding || c.coming || c.following || c.kit.busy || c.moving) ? 'auto' : 'rest'); };
document.addEventListener('click', e => { const b = e.target.closest?.('[id^=car][id] button, #mapGo'); if (b && !['carStop', 'carLog', 'carClose', 'carOff'].includes(b.id)) byHand(''); }, true); // 폰의 "돌아다니기"나 탐사차 창의 단추도 새로 시킨 것이다

/* ── PC의 "새 판 열기". 새로 고치면 허브가 끊기므로 움직이거나 일을 하는 동안에는 하지 않는다 ── */
const working1 = () => !!get(() => { const c = window.yunaCar; return c.on && (c.moving || c.kit.busy || c.finding || c.coming || c.following || window.dugiMap.want); });
// 새 판의 파일을 모두 새로 받아 글이 온전한지 먼저 본다. 하나라도 못 받거나 깨졌으면 까닭을 돌려주고 지금 판에 그대로 있는다
async function sound1() {
  const load = async u => { const r = await fetch(u, {cache:'reload'}); if (!r.ok) throw new Error(`${u.split('?')[0]} 받기 실패 ${r.status}`); return r.text(); };
  const whole = (name, code) => { try { new Function(code); } catch (e) { throw new Error(`${name}에 틀린 곳이 있음(${e.message.slice(0, 60)})`); } };
  const html = await load(location.pathname), ver = +(html.match(/const VERSION = (\d+)/) || [])[1]; if (!ver || !/<\/html>\s*$/.test(html)) throw new Error('새 판을 다 받지 못함');
  const tags = [...html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)];
  await Promise.all(tags.map(async ([, a, code]) => { const src = (a.match(/src="([^"]+)"/) || [])[1]; if (/type="module"/.test(a)) return; whole(src ? src.split('?')[0] : 'index.html', src ? await load(src) : code); }));
  return ver;
}
let renewing = false;
async function renew(tell) {
  if (renewing) return tell(true, '이미 새 판을 여는 중이에요.');
  if (working1()) return tell(false, '두기가 움직이거나 일을 하는 중이에요. 먼저 "멈춰"를 눌러 주세요.');
  renewing = true; tell(true, '새 판을 받아 확인하고 있어요.'); mark('관제 화면에서 새 판 열기를 누름');
  try {
    let ver = 0; try { ver = await Promise.race([sound1(), new Promise((r, no) => setTimeout(() => no(new Error('30초 안에 다 받지 못함')), 30000))]); }
    catch (e) { mark('새 판을 안 엶: ' + e.message); return tell(false, `새 판을 열지 않고 지금 판에 그대로 있어요. ${e.message}`); }
    if (working1()) return tell(false, '그사이 두기가 움직이기 시작해서 새 판을 열지 않았어요. "멈춰"를 누르고 다시 해 주세요.');
    const had = !!get(() => window.yunaCar.on), self1 = !!get(() => navigator.bluetooth.getDevices);
    tell(true, !had ? `${ver}판을 열어요. 허브는 이어져 있지 않았어요.` : self1 ? `${ver}판을 열고 허브를 스스로 다시 이을게요. 20초쯤 걸려요.` : `${ver}판을 열어요. 열리면 폰에서 허브를 다시 이어 주세요.`);
    keep(); if (had) await get(() => window.yunaCar.handOver()); await new Promise(r => setTimeout(r, 300)); location.reload();
  } finally { setTimeout(() => { renewing = false; }, 5000); }
}

/* ── PC에서 글로 쓴 지시 (12/25 사용자). 글은 확실하므로 이름이나 점수를 따지지 않고 바로 따른다. 폰이 모르는 말이면 말로 시켰을 때처럼 서버에 뜻을 묻는다 ── */
let typeNo = 0;
async function typed(raw, tell) {
  const text = raw.replace(/\s+/g, ' ').trim().slice(0, 100), said = text.replace(/^두[기끼]야[\s,.!?~]*/, ''), bare = said.replace(/[\s,.!?~]/g, '');
  if (!said) return tell(!!text, text ? '네! 시킬 일을 이어서 써 주세요.' : '쓴 글이 없어요.');
  const stamp = new Date().toTimeString().slice(3, 8); get(() => window.yunaCar.log.push(`${stamp} 관제 화면에서 씀: ${said}`)); mark('관제 화면에서 씀: ' + said);
  get(() => { waitingOrder = null; }); const r = row({text:said, by:'type', state:'wait', how:'살펴보고 있어요.'}), no = ++typeNo;
  const end = (ok, say, act) => { Object.assign(r, {state:ok ? 'did' : 'cannot', how:say, ...(act && act !== said ? {act} : {})}); listNo++; if (ok) held = null; tell(ok, say); };
  const reply = (a, act) => { const ok = !['sad', 'curious'].includes(a.mood); if (ok) get(() => newJob('', act || said)); get(() => showWords(a.reply)); end(ok, a.reply, act); };
  if (get(() => HALT.test(bare)) && bare.length < 14 && !/지말|말고|때까지/.test(bare)) { const a = press('stop'); return end(a.ok, a.say); }
  if (/^(이제|다시|하던거|하던일)*계속(해|해줘|해라|하자|가|가줘)?$/.test(bare)) { const a = press('go'); return end(a.ok, a.say); }
  const car = window.yunaCar, on = !!get(() => car.on), busy = () => get(() => car.finding || car.coming || car.following);
  const go = words => self(() => { robotFace.heard = words; if (busy() && (get(() => car.words(words)) || /방|거실|돌아다|탐사|이리|나한테/.test(words))) get(() => quitJobs()); return get(() => followWords(words)) || robotFace.move('두기야 ' + words); });
  const goal = self(() => robotFace.goal?.(said));
  if (goal) {
    if (!on || !robotFace.seek) return end(false, '탐사차와 이어지지 않아서 찾으러 갈 수 없어요.');
    get(() => quitJobs()); byHand(''); robotFaceHeard(said); get(() => newJob('', '')); end(true, '찾으러 갈게요.'); get(() => showWords('네, 찾아볼게요!'));
    const got = await robotFace.seek({what:goal, look:() => robotFace.lookFor(goal), say:async t => get(() => showWords(t)), off:() => no !== typeNo}); if (got) { r.end = got; listNo++; get(() => showWords(got)); } return;
  }
  let a = go(said), act = ''; if (!a) { act = get(() => likeOrder(said), ''); if (act) a = go(act); }
  if (a) return reply(a, act);
  tell(true, '무슨 뜻인지 살펴보고 있어요.', true);
  const s = await askServer({action:'talk', who:'', eyes:true, faces:true, screen:true, car:on, history:[], text:said}); if (no !== typeNo) return end(false, '그 사이에 다른 지시를 받아서 넘겼어요.');
  if (s.ok && s.act) { a = go(s.act); if (a) return reply(a, s.act); }
  end(false, !on ? '탐사차와 이어지지 않았어요. 폰에서 허브를 먼저 이어 주세요.' : s.ok ? '할 수 있는 지시로 알아듣지 못했어요.' + (s.reply ? ` 두기의 대답: ${s.reply}` : '') : '할 수 있는 지시로 알아듣지 못했고, 서버에도 물어보지 못했어요.'); r.state = 'skip'; listNo++;
}

/* ── 들은 말과 따른 지시 목록. 얼굴 쪽이 남기는 글(note)과 지시를 받는 문(robotFace.move)을 곁에서 보고 적기만 한다 ──
   state: call 이름만 부름, wait 살펴보는 중, did 따름, cannot 알아들었지만 못 함, skip 넘김, talk 이야기로 들음, noise 글자로 받아쓰지 못한 소리 */
const list = []; let listNo = 0, rowNo = 0, own = 0, spoken = null, byPhone = null, resumed = 0, heardVal = window.robotFace?.heard || '', wentAt = 0;
const self = f => { own++; try { return f(); } finally { own--; } }, robotFaceHeard = v => self(() => { robotFace.heard = v; });
function row(o) { const r = {id:++rowNo, at:new Date().toTimeString().slice(0, 8), t:Date.now(), by:'voice', ...o}; list.push(r); if (list.length > 60) list.shift(); listNo++; return r; }
const set = (r, o) => { if (r) { Object.assign(r, o); listNo++; } }, recent = (r, ms) => r && Date.now() - r.t < ms ? r : null;
const skip = (r, how) => { if (r && r.state !== 'did') set(r, {state:'skip', how}); };
function heardText(v) {                                      // 서버가 받아쓴 글
  if (!v || own || recent(spoken, 4000) && [spoken.text, spoken.act].includes(v)) return;
  const p = recent(byPhone, 15000); if (p?.state === 'wait') { if (p.text !== v) set(p, {text:v}); spoken = p; byPhone = null; } else spoken = row({text:v, state:'wait', how:'살펴보고 있어요.'});
  const r = spoken; setTimeout(() => { if (r.state === 'wait') set(r, {state:'talk', how:'시킨 일이 아니라 이야기로 들었어요.'}); }, 3000);
}
function obeyed(text, a) {
  if (!a || own || Date.now() - resumed < 300) return; const t = text.replace(/^두[기끼]야[\s,.!?~]*/, '');
  let r = recent(byPhone, 16000); if (r?.text !== t || r.state === 'did') r = recent(spoken, 20000); if (!r || r.state === 'did') r = row({text:t}); spoken = r;
  set(r, {state:['sad', 'curious'].includes(a.mood) ? 'cannot' : 'did', how:a.reply || '', ...(r.text !== t ? {act:t} : {})});
}
function hear(text) {
  let m; const last = list.at(-1);
  if (m = text.match(/^"두기야" 들음 \(닮음 (\d+)/)) row({text:'두기야', state:'call', score:+m[1], how:'"네!" 하고 시킬 말을 기다렸어요.'});
  else if (m = text.match(/^폰이 들은 말: (.+?) \(닮음 (\d+)/)) {
    const r = byPhone = row({text:m[1], score:+m[2], state:'wait', how:'살펴보고 있어요.'});
    setTimeout(() => { if (r.state === 'wait' && !get(() => waitingOrder)) skip(r, get(() => window.dugiMap.trip()) === 'go' ? '가는 중에는 "두기야"와 "멈춰"만 들어서 넘겼어요.' : '이름을 부르고 바로 한 말이 아니라서 넘겼어요.'); }, 80);
  } else if (m = text.match(/^"(.+?)" 85점 아래라 지나침 \(닮음 (\d+)/)) { const o = {text:m[1], score:+m[2], state:'skip', how:'85점이 안 되어 넘겼어요.'}; if (last?.text === o.text && last.how === o.how) set(last, {...o, n:(last.n || 1) + 1, at:new Date().toTimeString().slice(0, 8)}); else row(o); }
  else if (/^"앞으로 가" 같지만/.test(text)) skip(byPhone, '"앞으로 가"인지 "안방으로 가"인지 헷갈려 넘겼어요.');
  else if (/^부르지 않은 말이라 넘김/.test(text)) skip(spoken, '이름을 부르지 않아서 넘겼어요.');
  else if (/^심부름 중에 들은 다른 말/.test(text)) skip(spoken, '가는 중에 들은 다른 말이라 넘겼어요.');
  else if (m = text.match(/^못 알아들어 다시 듣기(?:: (.*))?$/)) { const r = recent(spoken, 4000); if (r && r.state !== 'did') skip(r, '무슨 지시인지 몰라 다시 말해 달라고 했어요.'); else row({text:m[1] || '(글자로 못 받아쓴 말)', state:'skip', how:'못 알아들어서 다시 말해 달라고 했어요.'}); }
  else if (m = text.match(/^"(.+)" → "(.+)"로 알아들음/)) set(spoken, {act:m[2]});
  else if (/^찾아갈 것: /.test(text)) byHand(''), set(spoken, {state:'did', how:'찾으러 갈게요.'});
  else if (/^(하던 일을 그만둠|조용히 하기로 함)/.test(text)) set(spoken, {state:'did', how:text + '.'});
  else if (/^시키는 말이 없어서 하던 일을 이어 감/.test(text)) resumed = Date.now();
  else if (m = text.match(/^못 끝낸 까닭을 얼굴에 띄움: (.*)/)) finish(m[1], true);
  else if (/^(나에게 한 말이 아니라서|말소리가 아니라서|말을 못 알아들음|긴 이야기라서|둘레 소리라)/.test(text)) { if (last?.state === 'noise') set(last, {n:last.n + 1, at:new Date().toTimeString().slice(0, 8)}); else row({text:'', state:'noise', n:1}); }
}
function finish(text, bad) { const r = list.findLast(r => r.state === 'did'); if (r && !r.end) set(r, {end:text, bad:!!bad}); }
const upText = id => get(() => { const d = document.getElementById(id); return d.classList.contains('up') ? d.textContent : ''; }, '');
setInterval(() => {                                          // 시킨 곳에 닿았는지, 기다리던 폰 귀의 말이 버려졌는지
  if (byPhone?.state === 'wait' && Date.now() - byPhone.t > 1000 && !get(() => waitingOrder)) skip(byPhone, '다른 말을 잘못 들은 것 같아 넘겼어요.');
  const now = upText('doing'); if (/는 중$/.test(now)) wentAt = Date.now(); else if (/도착!$/.test(now)) { const r = list.findLast(r => r.state === 'did'); if (r && wentAt > r.t) finish(now); }
}, 500);
function heardNow() { if (!clogged() && sent.list !== listNo) { sent.list = listNo; put({t:'told', list:list.map(({t, ...r}) => r)}); } }
get(() => { const n = note; note = text => { n(text); get(() => hear(text)); }; });
get(() => { const f = followWords; followWords = s => { const a = freed(s, () => f(s)); obeyed(s, a); return a; }; });
get(() => { const f = cardWords; cardWords = s => { const a = freed(s, () => f(s)); obeyed(s, a); return a; }; });
if (window.robotFace) {
  const move = robotFace.move; if (move) robotFace.move = text => { const a = freed(text || '', () => move(text)); get(() => obeyed(text || '', a)); return a; };
  Object.defineProperty(robotFace, 'heard', {configurable:true, enumerable:true, get:() => heardVal, set:v => { heardVal = v; get(() => heardText(v)); }});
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
    power:get(() => ({level:car.power.level, mv:car.power.mv, charging:car.power.charging, ...(car.power.mv ? {pct:pct(car.power.mv), rest:pct(7200), again:pct(7400)} : {})})), still:get(() => window.dugiMap.waitWhy) || null, wheels:!!get(() => car.kit.canGo),
    roam:!!get(() => map.want), why:get(() => map.state, ''), task:get(() => map.task && {out:map.task.out, go:!!map.task.go}), lost:!!get(() => map.adrift),
    pos:get(() => map.placed) && pos ? {x:Math.round(pos.x), y:Math.round(pos.y), th:Math.round(pos.th)} : null,
    stage:get(() => stage, ''), mum:!!get(() => mum), ear:get(() => nowDoing(), ''), mic:!!get(() => ear && ear.mic), heard:get(() => ear && ear.heard) || get(() => robotFace.heard, '') || '',
    face:{words:upText('words'), doing:upText('doing'), card:upText('card').slice(0, 80), wait:get(() => { const w = document.getElementById('waitNote'); return w && +w.style.opacity ? w.textContent : ''; }, ''), mood:get(() => FACES[feel || STAGE_FACE[stage]].name, '')},
    talking:!!get(() => speech.on), said:get(() => speech.text, '') || '', here:!!p.here, who:p.who || '', dist:p.here ? p.dist : 0, side:p.here ? p.side : 0,
    cam:!!get(() => cam), eye, can:true, logsend:!!window.dugiLogSend, renew:get(() => navigator.bluetooth.getDevices) ? 2 : true, mode:mode(), hub:get(() => window.yunaCar.joining) ? 2 : get(() => window.yunaCar.canRejoin) ? 1 : 0, deaf, rc:!!window.dugiRemote, rest:eye && eyeRest(), tug:!!get(() => car.kit.canTug), carry:get(() => car.carry)});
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
  if (!eye || Date.now() - eyeBusy < 3000 || eyeRest() || !line || line.bufferedAmount > 20000 || !get(() => cam) || !v?.videoWidth) return;
  eyeBusy = Date.now();                                      // 화면이 가려진 사이에 끝나지 않은 사진이 있어도 3초 뒤에는 다시 찍는다
  const k = Math.min(1, 480 / Math.max(v.videoWidth, v.videoHeight)); pic.width = Math.round(v.videoWidth * k); pic.height = Math.round(v.videoHeight * k); pg.drawImage(v, 0, 0, pic.width, pic.height);
  pic.toBlob(async b => { try { if (b && eye) push(2, new Uint8Array(await b.arrayBuffer())); } finally { eyeBusy = 0; } }, 'image/jpeg', .6);
}
document.addEventListener('visibilitychange', () => { if (document.hidden) keep(); else setTimeout(poll, 300); if (document.hidden && pc) { put({t:'bye', why:'hidden'}); setTimeout(close, 100); } });
addEventListener('pagehide', () => { keep(); put({t:'bye', why:'hidden'}); close(); });
window.dugiWatch = {poll, close, keep, olds, obey, get deaf() { return deaf; }, get on() { return !!line; }, get eye() { return eye; }};
}
