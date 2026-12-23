'use strict';
/* 두기와 탐사차 잇기. index.html 다음에 불러 쓴다.
   하는 일: "탐사차" 단추와 창, 허브 연결(Bluetooth), 고개와 바퀴 움직이기,
   "음료병 찾아봐"라고 하면 둘러보고 다가가기(robotFace.seek),
   갱구당공공님 얼굴이 보이면 다가가 옆에 서기(robotFace.follow), "뒤로 가" 같은 말에 움직이기(robotFace.move).
   허브에는 phone-link/hub_yuna.py 가 들어 있어야 한다. 카메라 장면은 폰 안에서만 살피고,
   폰이 못 찾거나 확인이 필요할 때만 robotFace.lookFor 로 사진 한 장을 보낸다. */
{
const el = id => document.getElementById(id);
const sleep = ms => new Promise(ok => setTimeout(ok, ms));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const tellNote = text => { try { note(text); } catch (e) {} log(text); };
const logLines = [];
const log = text => { logLines.push(new Date().toTimeString().slice(3, 8) + ' ' + text); if (logLines.length > 60) logLines.shift(); };

/* ── 창 ── */
document.head.append(Object.assign(document.createElement('style'), {textContent:`
#car{left:calc(var(--l) + 302px);padding:0 13px}
#who .car{display:grid;gap:7px}#who .car[hidden]{display:none}
#who .car .g{display:grid;gap:7px;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr)}
#who .car button{margin:0;padding:0 4px;min-height:44px;font-size:15px}
#who .car .on{background:#f0c000;color:#0b3337}#who .car .stop{background:#d92d20;color:#fff}
#who .car p{margin:0;font-size:15px;min-height:1.35em}
@media(orientation:portrait){#car{left:auto;right:var(--r);bottom:calc(var(--b) + 108px)}#turn{bottom:calc(var(--b) + 166px)!important}}`}));
const openBtn = Object.assign(document.createElement('button'), {id:'car', className:'ui', textContent:'탐사차'});
document.body.insertBefore(openBtn, el('result'));
const box = document.createElement('div'); box.className = 'car'; box.id = 'carset'; box.hidden = true;
box.innerHTML = `<p id="carsay" role="status" aria-live="polite">허브를 켜고 "허브 연결"을 눌러 주세요.</p>
<div id="carA" class="g"><button id="carLink">허브 연결</button></div>
<div id="carB" class="g" hidden><button id="carZero">네, 정면이에요</button><button id="carKeep" class="plain">아니요, 지난 위치에서 이어서</button></div>
<div id="carC" hidden style="display:grid;gap:7px">
<div class="g"><button id="hR" class="plain">◀ 고개</button><button id="hF" class="plain">정면</button><button id="hL" class="plain">고개 ▶</button></div>
<div class="g"><button id="wF" class="plain">앞 20cm</button><button id="wB" class="plain">뒤 10cm</button><button id="wL" class="plain">왼쪽 90°</button><button id="wR" class="plain">오른쪽 90°</button></div>
<div class="g"><button id="fL" class="plain">왼 바퀴 거꾸로</button><button id="fR" class="plain">오른 바퀴 거꾸로</button></div>
<div class="g"><button id="carFind">음료병 찾기</button><button id="carFollow">따라가기</button><button id="carStop" class="stop">멈춤</button></div></div>
<div class="g"><button id="carOff" class="plain" hidden>연결 끊기</button><button id="carLog" class="plain">기록</button><button id="carClose">닫기</button></div>
<pre id="carlog" hidden style="margin:0;font-size:12px;white-space:pre-wrap;max-height:150px;overflow:hidden"></pre>`;
el('who').append(box);
const line = (text, quiet) => { el('carsay').textContent = text; if (!quiet) log(text); };
const part = name => { for (const k of ['A', 'B', 'C']) { el('car' + k).hidden = k !== name; el('car' + k).style.display = k !== name ? 'none' : 'grid'; } el('carOff').hidden = name === 'A'; };
part('A');
const closeBox = () => { box.hidden = true; closeWho(); };
openBtn.onclick = () => { show('car'); rest(); box.hidden = false; };
el('carClose').onclick = closeBox;
for (const id of ['talk', 'reg']) el(id).addEventListener('click', () => { box.hidden = true; }, true);
el('carLog').onclick = () => { const p = el('carlog'); p.textContent = logLines.slice(-14).join('\n'); p.hidden = !p.hidden; };

/* ── 허브와 말하기. 블루투스 쓰기는 한 번에 하나씩만 할 수 있어 줄을 세운다 ── */
const SERVICE = 'c5f50001-8280-46da-89f4-6d8051e4aeef', CONTROL = 'c5f50002-8280-46da-89f4-6d8051e4aeef';
let device = null, control = null, queue = [], writing = false, text = '', running = false, heartbeat = 0, turnNo = 0;
let on = false, helloCame = null, saved = {pan:0, nod:0}, canDrive = false, canFollow = false, halt = false;
let now1 = {pan:0, nod:0, moving:false, front:2000, at:0}, moveDone = null, headStuck = false;
let flips = '00';
try { flips = localStorage.getItem('yunaWheels') || flips; } catch (e) {}
function send(bytes, urgent) {
  return new Promise((ok, no) => { const job = {bytes:new Uint8Array(bytes), ok, no}; urgent ? queue.unshift(job) : queue.push(job); pump(); });
}
async function pump() {
  if (writing) return;
  writing = true;
  while (queue.length) {
    const {bytes, ok, no} = queue.shift();
    try {
      if (!control) throw new Error('연결 없음');
      await (control.writeValueWithResponse ? control.writeValueWithResponse(bytes) : control.writeValue(bytes));
      ok();
    } catch (e) { no(e); }
  }
  writing = false;
}
const tell = (s, urgent) => send([6, ...new TextEncoder().encode(s + '\n')], urgent).catch(e => log('보내기 실패 ' + s + ': ' + e.message));
function onEvent(e) {
  const v = e.target.value;
  if (!v.byteLength) return;
  if (v.getUint8(0) === 0) {
    const was = running; running = !!(v.getUint32(1, true) & 64);
    if (was && !running && (on || heartbeat)) lost('허브 프로그램이 멈췄어요. 다시 연결해 주세요.');
  } else if (v.getUint8(0) === 1) {
    text += new TextDecoder().decode(new Uint8Array(v.buffer, v.byteOffset + 1, v.byteLength - 1));
    const lines = text.split(/\r?\n/); text = lines.pop(); lines.forEach(onLine);
  }
}
function onLine(s) {
  const p = s.split(',');
  if (p[0] === 'H') { saved = {pan:+p[2], nod:+p[3]}; canDrive = (p[5] || '')[0] === '1'; canFollow = canDrive && p[5][2] === '1'; helloCame?.(p[4] === '2' ? 'ok' : 'old'); }
  else if (p[0] === 'S') {
    const still = p[3] !== '1' && now1.pan === +p[1] && now1.nod === +p[2] ? (now1.still || 0) + 1 : 0;
    now1 = {still, pan:+p[1], nod:+p[2], moving:p[3] === '1', front:p[4] === undefined ? 2000 : +p[4], at:Date.now()};
    if (!finding && !box.hidden && !shown) line(`연결됨 · 앞까지 ${now1.front >= 2000 ? '2m 넘음' : Math.round(now1.front / 10) + 'cm'}`, true);
  } else if (p[0] === 'M') { log('허브: ' + s); p[1] === 'V' ? rollEnd(p[3]) : moveDone?.({went:+p[2], why:p[3]}); }
  else if (p[0] === 'E') {
    log('허브: ' + s);
    if (p[1] === 'M') helloCame?.('motor'); else { headStuck = true; say1((p[1] === 'P' ? '좌우' : '위아래') + ' 고개가 걸려서 멈췄어요.'); }
  } else if (s) log('허브: ' + s);
}
let shown = 0;                                               // 방금 보여 준 말이 거리 숫자에 바로 덮이지 않게
function say1(s) { line(s); clearTimeout(shown); shown = setTimeout(() => { shown = 0; }, 4000); }
async function connect() {
  if (!navigator.bluetooth) return say1('이 브라우저는 블루투스를 못 써요. Bluefy 앱에서 열어 주세요.');
  const me = ++turnNo;
  el('carLink').disabled = true; running = false; text = ''; queue = []; halt = false;
  try {
    line('목록에서 레고 허브를 골라 주세요.');
    device = await navigator.bluetooth.requestDevice({filters:[{services:[SERVICE]}], optionalServices:[SERVICE]});
    device.addEventListener('gattserverdisconnected', onGone);
    line('연결하는 중이에요.');
    const server = await device.gatt.connect();
    control = await (await server.getPrimaryService(SERVICE)).getCharacteristic(CONTROL);
    control.addEventListener('characteristicvaluechanged', onEvent);
    await control.startNotifications(); await sleep(500);
    if (me !== turnNo) return;
    line('허브 프로그램을 켜는 중이에요.');
    const hello = new Promise(ok => { helloCame = ok; });
    if (running) await tell('?'); else await send([1]);
    const got = await Promise.race([hello, sleep(5000)]); helloCame = null;
    if (me !== turnNo) return;
    if (got !== 'ok') {
      await send([0], true).catch(() => {}); drop();
      return say1(got === 'motor' ? '고개 모터를 못 찾았어요. 좌우는 C, 끄덕임은 D에 꽂혔는지 봐 주세요.' : '허브에 두기 탐사차 코드(hub_yuna.py)를 넣어 주세요.');
    }
    heartbeat = setInterval(beat, 300); tell('K'); tell('C' + flips);
    const away = Math.abs(saved.pan) > 3 || Math.abs(saved.nod) > 3;
    el('carKeep').hidden = !away;
    line(away ? `연결됐어요! 지난번엔 ${saved.pan < 0 ? '오른쪽' : '왼쪽'} ${Math.abs(saved.pan)}°, 위 ${saved.nod}°였어요. 지금 정면인가요?` : '연결됐어요! 고개와 폰이 정면을 보고 있나요?');
    part('B');
    loadThings().catch(e => tellNote('물건 찾기 준비 안 됨: ' + e.message));
  } catch (e) {
    helloCame = null; drop(); log(e.name + ': ' + e.message);
    say1(e.name === 'NotFoundError' ? '허브를 고르지 않았어요. 허브가 켜져 있고 PC와 연결이 끊겨 있는지 봐 주세요.' : '연결하지 못했어요. 허브를 껐다 켜고 다시 해 주세요.');
  } finally { el('carLink').disabled = false; }
}
function beat() {
  if (!queue.length) tell('K');                              // 앞 신호가 밀려 있으면 새로 쌓지 않는다
  if (on && Date.now() - now1.at > 3500) lost('허브 소식이 끊겼어요. 허브는 스스로 멈춰요.');
}
function drop() {
  clearInterval(heartbeat); heartbeat = 0; on = false; halt = true;
  if (following) { followOff(); robotFace.say(line1('link'), true); }
  try { robotFace.seek = robotFace.follow = null; } catch (e) {}
  moveDone?.({went:0, why:'link'});
  const d = device; control = null; device = null; queue.forEach(j => j.no(new Error('끊김'))); queue = [];
  if (d) { d.removeEventListener('gattserverdisconnected', onGone); try { d.gatt.disconnect(); } catch (e) {} }
  part('A');
}
function lost(why) { helloCame?.('gone'); drop(); say1(why); tellNote('탐사차: ' + why); }
const onGone = () => lost('탐사차와 연결이 끊겼어요. 허브는 스스로 멈춰요.');
function begin(how) {
  tell(how); on = true; halt = false; now1.at = Date.now(); part('C');
  if (how === 'Z') now1.pan = now1.nod = 0; else Object.assign(now1, saved);
  say1(canDrive ? '준비됐어요! 바닥에 놓고 바퀴부터 시험해 주세요.' : '고개만 움직일 수 있어요. 바퀴(F, B)와 거리 센서(E)를 봐 주세요.');
  robotFace.seek = seek; robotFace.follow = follow;
}
function stopAll() { halt = true; followOff(); queue = queue.filter(j => j.bytes[0] !== 6); tell('X', true); }

/* ── 움직이기. 끝날 때까지 기다린다. 그만하라고 하면 곧바로 멈춘다 ── */
class Quit extends Error {}
let off = () => false;
function check() { if (!on || halt || off()) { if (on) stopAll(); throw new Quit(on ? 'stop' : 'link'); } }
async function pause(ms) { for (const from = Date.now(); Date.now() - from < ms; await sleep(40)) check(); check(); }
async function headTo(pan, nod = 0) {
  check(); headStuck = false;
  tell('P' + Math.round(pan)); tell('N' + Math.round(nod));
  const from = Date.now(), there = () => Math.abs(now1.pan - pan) < 3 && Math.abs(now1.nod - nod) < 3;
  now1.still = 0; await pause(120);
  while (Date.now() - from < 9000 && !headStuck && (now1.at < from + 120 || !there() && (now1.still < 3 || Date.now() - from < 1200))) await pause(30); // 늦게 온 옛 소식에 속지 않게, 안 움직인다는 소식이 이어질 때만 멈춘 것으로 본다
  return !headStuck && Math.abs(now1.pan - pan) < 8;
}
let facing1 = 0;                                             // 찾기 시작한 뒤로 몸이 돈 각도(왼쪽 +)
async function wheel(kind, value) {                          // D: 앞(+)뒤(-) mm, T: 왼쪽(+)오른쪽(-) 도
  check(); let got = null;
  for (const from = Date.now(); now1.moving && Date.now() - from < 1500;) await pause(30); // 고개가 다 멈춰야 허브가 달린다
  moveDone = r => { if (r.why === 'head' && !again) { again = true; setTimeout(() => { if (on && !halt) tell(kind + Math.round(value)); }, 500); } else got = r; };
  let again = false; tell(kind + Math.round(value));
  try { for (const from = Date.now(); !got && Date.now() - from < 16000;) await pause(40); } finally { moveDone = null; }
  if (!got) { stopAll(); halt = false; return {went:0, why:'none'}; }
  if (kind === 'T') facing1 += got.went;
  return got;
}

/* ── 폰 안에서 흔한 물건 찾기 ── */
const THINGS = [                                             // [부르는 말, 아는 물건 이름, 대략 키(mm)]
  [/병(?!원|아리)|페트|음료수|생수|콜라|사이다/, 'bottle', 220], [/컵|머그|잔(?=[을이 ]|$)/, 'cup', 100],
  [/곰\s*인형|테디/, 'teddy bear', 250], [/공(?=[을이 ]|$)|축구공|농구공/, 'sports ball', 200],
  [/의자/, 'chair', 850], [/가방|배낭/, 'backpack', 400], [/화분/, 'potted plant', 350], [/그릇/, 'bowl', 80],
  [/바나나/, 'banana', 100], [/사과/, 'apple', 80], [/오렌지|귤/, 'orange', 70], [/강아지/, 'dog', 350], [/고양이/, 'cat', 250]
];
let things = null, thingsWait = null;
function loadThings() {
  return thingsWait ||= (async () => {
    const from = Date.now();
    const {ObjectDetector} = await import('./see/vision_bundle.mjs');
    things = await ObjectDetector.createFromOptions(
      {wasmLoaderPath:'see/vision_wasm_internal.js', wasmBinaryPath:'see/vision_wasm_internal.wasm'},
      {baseOptions:{modelAssetPath:'see/things.tflite', delegate:'CPU'}, runningMode:'IMAGE', scoreThreshold:.25, maxResults:15});
    shot.width = shot.height = 448; sg1.fillRect(0, 0, 448, 448); things.detect(shot); const ready = Date.now(); things.detect(shot); // 첫 번째는 느려서 미리 한 번 돌린다
    log(`물건 찾기 준비 ${((ready - from) / 1000).toFixed(1)}초, 한 번 살피는 데 ${((Date.now() - ready) / 1000).toFixed(2)}초`);
  })().catch(e => { thingsWait = null; throw e; });
}
const shot = document.createElement('canvas'), sg1 = shot.getContext('2d', {willReadFrequently:true});
const video = () => el('v'), camera = () => cam && video().videoWidth && Date.now() - frameAt < 1500;
// 사진 전체와, 멀리 있는 작은 것을 위해 확대한 네모 세 개를 본다. 위치는 -1~1 (왼쪽·위가 -)
async function findOnce(kind, v = video(), middle = false) {      // middle: 가운데에 있을 때는 두 군데만 본다
  const w = v.videoWidth || v.width, h = v.videoHeight || v.height, s = Math.min(h, Math.max(w, h) * .45), found = [];
  const areas = [[0, 0, w, h]];
  for (let i = 0; i < 3; i++) if (!middle || i === 1) areas.push([(w - s) * i / 2, clamp(h * .55 - s / 2, 0, h - s), s, s]);
  for (const [x, y, aw, ah] of areas) {
    await sleep(15); check();                                // 한 번에 다 살피면 허브에 신호를 못 보내 끊긴다. 사이사이 쉰다
    const k = Math.min(1, 640 / Math.max(aw, ah));
    shot.width = Math.round(aw * k); shot.height = Math.round(ah * k);
    sg1.drawImage(v, x, y, aw, ah, 0, 0, shot.width, shot.height);
    for (const d of things.detect(shot).detections) {
      if (d.categories[0].categoryName !== kind) continue;
      const b = d.boundingBox, cx = x + (b.originX + b.width / 2) / k, cy = y + (b.originY + b.height / 2) / k;
      found.push({x:cx / w * 2 - 1, y:cy / h * 2 - 1, high:b.height / k, wide:b.width / k, score:d.categories[0].score});
    }
  }
  return found;
}
const angleOf = x => { const v = video(); return -Math.atan(x / 2 * v.videoWidth / (LENS * Math.max(v.videoWidth, v.videoHeight))) * 180 / Math.PI; }; // 왼쪽이 +
const farOf = (high, tall) => LENS * Math.max(video().videoWidth, video().videoHeight) * tall / Math.max(high, 1);

let asks = [];                                               // 사진을 보낸 때. 무료 한도가 1분에 3장이라 아껴 쓴다
const mayAsk1 = (keep = 0) => { asks = asks.filter(a => Date.now() - a < 62000); return asks.length < (typeof paid !== 'undefined' && paid ? 8 : 3) - keep; };
// 지금 보는 쪽에 있으면 {angle, far, score, by}, 없으면 null
const secs = from => ((Date.now() - from) / 1000).toFixed(1) + '초';
async function ready(ms) {                                   // 멈춘 뒤 흔들림이 가라앉고 새 장면이 올 때까지
  await pause(ms); const v = video(), at = v.currentTime, from = Date.now();
  while (v.currentTime === at || !camera()) { if (Date.now() - from > 6000) throw new Error('camera'); await pause(20); }
}
async function lookHere(job, tries = 3, keep = 1) {
  const from = Date.now(); await ready(250);
  if (job.kind && things) {
    const marks = [], enough = m => m.seen >= 2 || m.score > (job.near ? .38 : .5);
    for (let i = 0; i < tries && !marks.some(enough); i++) {
      for (const f of await findOnce(job.kind, video(), job.near && i === 0)) {
        const same = marks.find(m => Math.abs(m.x - f.x) < .1 && Math.abs(m.y - f.y) < .2);
        if (!same) marks.push({...f, seen:1, last:i});
        else { if (same.last !== i) same.seen++; same.last = i; if (f.score > same.score) Object.assign(same, {x:f.x, high:f.high, score:f.score}); }
      }
    }
    const best = marks.filter(enough).map(m => ({...m, rank:m.score - (job.near ? Math.abs(m.x) * .5 : 0)})).sort((a, b) => b.rank - a.rank)[0];
    log(`봄 ${secs(from)}: ${best ? `${angleOf(best.x).toFixed(0)}°, ${Math.round(farOf(best.high, job.tall) / 10)}cm, ${best.score.toFixed(2)}` : '안 보임'}`);
    if (best) return {angle:angleOf(best.x), far:farOf(best.high, job.tall), score:best.score, by:'phone'};
  }
  if (job.noAsk) return null;
  if (!mayAsk1(job.kind && things ? keep : 0)) {
    if (job.kind && things) return null;
    for (const from = Date.now(); !mayAsk1() && Date.now() - from < 65000;) await pause(300); // 폰이 모르는 물건은 사진 차례를 기다린다
  }
  const r = await askPhoto(job);
  return r && r.found ? {angle:r.x == null ? 0 : angleOf(r.x), far:r.size && job.tall ? farOf(r.size * video().videoHeight, job.tall) : 0, score:1, by:'photo'} : null;
}
const copyOf = max => {                                      // 지금 장면을 붙잡아 둔다. 살피는 동안 고개를 먼저 돌리려고
  const v = video(), k = Math.min(1, max / Math.max(v.videoWidth, v.videoHeight)), c = document.createElement('canvas');
  c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k); c.getContext('2d').drawImage(v, 0, 0, c.width, c.height); return c;
};
const aimed = (angle, bad) => bad.some(b => Math.abs(turnTo(b - angle)) < 12);
const turnTo = a => ((a + 180) % 360 + 360) % 360 - 180;     // -180~180
/* 둘러보기. 멈추자마자 장면을 붙잡고 바로 다음 쪽으로 돌린다. 도는 동안 폰이 그 장면을 살핀다.
   한쪽을 다 보면 세 장면을 한 장으로 묶어 사진으로도 한 번 묻고, 답을 기다리는 동안 뒤로 돈다.
   {at: 처음 방향에서 잰 각도, far, sure} 를 돌려준다. 못 돌면 {fail} */
async function sweep(job, bad, speak) {
  let best = null, asked = [], failed = null;
  const take = h => { if (!aimed(h.at, bad) && (!best || h.score > best.score)) best = h; };
  const group = async frames => {                            // 묶은 사진 한 장 묻기. 기다리지 않는다
    if (job.noAsk || !mayAsk1() || typeof askFind !== 'function') { frames.forEach(f => { f.c.width = 0; }); return; }
    asks.push(Date.now()); const from = Date.now(), w = frames[0].c.width, h = frames[0].c.height;
    try {
      const r = await askFind(job.what, sheetOf([...frames, frames[0]].map((f, i) => i < 3 ? f.c : copyLast(f.c))), true, job.net);
      if (r.error === 'looks') job.noAsk = true;
      log(`묶은 사진 ${secs(from)}: ${r.ok ? r.found ? '있음' : '없음' : '오류 ' + r.error}`);
      if (r.ok && r.found && r.x != null) { const f = frames[r.late % 3]; take({at:f.at + angleOf(r.x), far:r.size && job.tall ? LENS * Math.max(w, h) * job.tall / (r.size * h) : 0, score:.8, sure:true}); }
    } catch (e) { log('묶은 사진 오류: ' + e.message); }
  };
  const good = () => best && best.score > .33;
  for (let round = 0; round < (canDrive ? 2 : 1); round++) {
    if (round) {
      speak(line1('behind')); await headTo(0);
      const r = await wheel('T', 180);
      if (good()) return best;                               // 도는 동안 앞쪽 사진의 답이 왔다
      if (!['ok', 'time'].includes(r.why)) { failed = r.why; break; }
    }
    const frames = []; let work = Promise.resolve(), error = null;
    for (const pan of round ? [...LOOKS].sort((a, b) => a - b) : LOOKS) {
      const from = Date.now(); await headTo(pan); const turned = secs(from); await ready(200);
      const at = facing1 + now1.pan; frames.push({at, c:copyOf(640)});
      if (job.kind && things) {
        const c = copyOf(1280), grow = video().videoWidth / c.width;
        work = work.then(async () => {
          const t = Date.now(), all = good() ? [] : await findOnce(job.kind, c); c.width = 0;
          for (const f of all) take({at:at + angleOf(f.x), far:farOf(f.high * grow, job.tall), score:f.score, sure:f.score > .5});
          log(`${Math.round(at)}° 쪽: 돌리기 ${turned}, 살피기 ${secs(t)}${all.length ? ', 보임 ' + Math.max(...all.map(f => f.score)).toFixed(2) : ''}`);
        }).catch(e => { error = error || e; });
      }
      if (good()) break;
    }
    await work; if (error) throw error;
    if (good()) return best;
    asked.push(group(frames));
  }
  let waiting = true; Promise.all(asked).then(() => { waiting = false; });
  while (waiting && !good()) await pause(60);
  return best || (failed ? {fail:failed} : null);
}
function copyLast(c) { const d = document.createElement('canvas'); d.width = c.width; d.height = c.height; d.getContext('2d').drawImage(c, 0, 0); return d; }
async function askPhoto(job) {
  asks.push(Date.now());
  let r = null;
  const wait = job.look().then(x => { r = x || {}; }, () => { r = {}; });
  while (!r) await pause(80);
  await wait;
  if (r.error === 'looks') job.noAsk = true;                 // 오늘 사진을 다 씀. 폰 눈으로만 계속한다
  else if (r.error === 'busy') asks.push(Date.now(), Date.now());
  log(`사진 답: ${r.ok ? r.found ? '있음 ' + r.x : '없음' : '오류 ' + r.error}`);
  return r.ok ? r : null;
}

/* ── "음료병 찾아봐" ──
   고개 정면 → 왼쪽 → 오른쪽을 보고, 없으면 몸을 돌려 다시 본다. 보이면 몸을 그쪽으로 돌리고 조금씩 다가간다.
   달릴 때는 고개 정면. 앞 22cm 에 뭔가 있으면 허브가 스스로 멈춘다 */
// 두기가 소리 내어 하는 말. 얼굴 화면이 미리 소리로 만들어 두므로(robotFace.lines) 글자를 바꾸면 새로 만든다
const SAY = {
  start:['좋아요, 탐험 시작이에요!', '찾는 건 저한테 맡겨요!', '오, 재밌겠다! 찾아볼게요.'],
  behind:['이쪽엔 없어요. 뒤쪽도 볼게요.', '음, 여긴 없네요. 뒤로 돌아볼게요.'],
  going:['어, 저기 보여요! 가 볼게요.', '앗, 저기 있다! 지금 가고 있어요.'],
  found:['찾았어요! 여기 있어요!', '찾았어요! 바로 여기예요!', '짜잔, 찾았어요! 여기 있어요!'],
  there:['찾았어요! 저기 있어요!'],
  none:['한 바퀴 둘러봤는데 못 찾았어요. 다른 데 있으면 다시 찾아볼게요.', '다 둘러봤는데 안 보여요. 조금 옮겨서 다시 해 볼까요?'],
  noneHead:['고개를 돌려 봤는데 못 찾았어요.'],
  lost:['가까이 왔는데 놓쳤어요. 이 근처에 있을 거예요.'],
  far:['너무 멀어서 다 못 갔어요. 저 앞쪽에 있어요.'], hard:['가까이 가기가 어려워요. 저 앞쪽에 있어요.'],
  blocked:['저 앞에 보이는데, 길이 막혀서 더 못 가요.', '보이긴 하는데 앞이 막혔어요. 길 좀 터 줄래요?'],
  already:['지금 찾고 있어요.'], camera:['카메라가 잘 안 보여요. 다시 말해 줄래요?'], oops:['앗, 찾다가 문제가 생겼어요. 다시 말해 줄래요?'],
  link:['탐사차랑 연결이 끊겼어요. 탐사차 창에서 다시 이어 줄래요?'], stuck:['바퀴가 안 돌아가요. 뭐가 걸렸는지 봐 줄래요?'],
  noWheel:['바퀴가 대답을 안 해요. 연결 좀 봐 줄래요?'], wrong:['바퀴가 거꾸로 도는 것 같아요. 탐사차 창에서 방향을 바꿔 줄래요?'],
  follow:['좋아요, 같이 가요!', '신나요, 갱구당공공님 옆으로 갈게요!'], followOff:['알겠어요, 여기 있을게요.', '네, 여기서 기다릴게요.'],
  came:['갱구당공공님, 저 왔어요!', '짠, 여기까지 왔어요! 뭐 하고 있어요?', '옆에 도착했어요! 같이 놀아요.'],
  again:['어, 어디 가요? 같이 가요!', '저도 갈래요!'], where:['갱구당공공님, 어디 갔어요?'],
  front:['네, 앞으로 가요!', '좋아요, 앞으로 출발이에요!'], back:['네, 뒤로 가요!', '뒤로 살살 갈게요!'],
  left:['네, 왼쪽으로요!', '왼쪽으로 슝 가요!'], right:['네, 오른쪽으로요!', '오른쪽으로 슝 가요!'], around:['빙글 돌아요!', '돌아요, 돌아요!'],
  backMax:['뒤는 안 보여서 한 번에 15cm만 갈게요!'], frontMax:['한 번에 40cm까지만 갈 수 있어요. 가 볼게요!'],
  look:['네, 볼게요!', '어디 볼까요? 여기요?'], up:['네, 위를 볼게요!', '위에 뭐가 있나 볼게요!'], down:['아래로는 여기까지만 볼 수 있어요!'], ahead:['네, 앞을 볼게요!'],
  nod:['끄덕끄덕이에요!', '네, 네!'], shake:['도리도리예요!', '절레절레예요!'], bow:['안녕하세요! 꾸벅이에요.'], around1:['주변을 둘러볼게요!', '뭐가 있나 볼게요!'],
  dance:['신나요, 춤출게요!', '두기 춤 나가요!'], zigzag:['지그재그로 가 볼게요!'], come:['네, 갈게요!', '지금 가요!'], combo:['네, 차례대로 해 볼게요!', '좋아요, 순서대로 갈게요!'],
  jump:['점프는 못 해요. 대신 고개로 폴짝할게요!'], arm:['저는 팔이 없어요! 대신 고개를 흔들게요.'], tilt:['갸웃은 못 해서 옆을 살짝 볼게요!'], sit:['앉고 서는 건 못 해요. 대신 고개를 숙였다 들게요!'],
  fly:['날지는 못하지만 빙글 돌 수는 있어요!'], cant:['그건 제 몸으로 못 해요. 대신 빙글 돌게요!'],
  here:['왔어요! 저 여기 있어요.', '짠, 다 왔어요!'], nobody:['어디 있어요? 얼굴이 안 보여요.'], missed:['가다가 얼굴을 놓쳤어요. 여기로 와 줄래요?'],
  near:['앞에 뭐가 있어서 더 못 가요!', '앞이 막혔어요. 여기까지만 갈게요!'], halted:['네, 멈췄어요!'],
  noCar:['움직이고 싶은데 아직 탐사차랑 안 이어졌어요!'], canMove:['그럼요! 앞, 뒤, 왼쪽, 오른쪽으로 가고, 끄덕이고, 춤도 춰요. 시켜 봐요!'],
  noFace:['갱구당공공님 얼굴을 먼저 등록해 줄래요? 그래야 알아보고 갈 수 있어요.'], oldHub:['허브에 새 코드를 넣어야 갈 수 있어요.'],
  head:['고개가 정면으로 안 와서 못 가겠어요.'], noBack:['뒤로 돌 수가 없어요.'], noTurn:['몸을 돌릴 수가 없어요.'], noGo:['앞으로 갈 수가 없어요.']
};
const lastLine = {};
function line1(k) {                                          // 같은 말을 이어서 하지 않게 돌려 쓴다
  const all = SAY[k]; lastLine[k] = lastLine[k] === undefined ? Math.floor(Math.random() * all.length) : (lastLine[k] + 1) % all.length;
  return all[lastLine[k]];
}
robotFace.lines = Object.values(SAY).flat();
let finding = false;
const LOOKS = [0, 50, -50];                                  // 처음 도는 순서. 뒤에서는 -50, 0, 50
async function seek({what, look, say, off:stop}) {
  if (finding) return line1('already');
  const kind = THINGS.find(k => k[0].test(what)), job = {look, kind:kind?.[1], tall:kind?.[2], near:false, noAsk:!password, what, net:new AbortController()}; // 암호가 없으면 사진을 보내지 않는다. 틀린 암호로 세면 서버가 잠긴다
  finding = true; brake(); while (scanning) await sleep(50);  // 따라가던 중이면 하던 움직임이 끝나기를 기다린다
  halt = false; off = stop || (() => false);
  let talk = Promise.resolve();
  const speak = s => { talk = talk.then(() => halt || off() ? 0 : say(s)).catch(() => {}); return talk; };
  try {
    if (!things && job.kind) { loadThings().catch(() => {}); }
    speak(line1('start'));
    if (job.kind && !things) for (const from = Date.now(); !things && Date.now() - from < 15000;) await pause(200);
    const from = Date.now(), bad = []; facing1 = 0;
    for (let again = 0; again < 3; again++) {
      const hit = await sweep(job, bad, speak); log(`둘러보기 ${secs(from)}`);
      if (hit?.fail) { await talk; return trouble(hit.fail, line1('noBack')); }
      if (!hit) break;
      // 흐릿하게 본 것은 그쪽을 보며 한 번 더 확인한다
      if (!canDrive) { await headTo(clamp(turnTo(hit.at - facing1), -70, 70)); if (!hit.sure && !await lookHere(job, 3, 0)) { bad.push(hit.at); continue; } await talk; return line1('there'); }
      if (hit.sure) speak(line1('going'));
      await headTo(0); const way = turnTo(hit.at - facing1);
      if (!hit.sure) {
        if (Math.abs(way) > 6) { const r = await wheel('T', way); if (!['ok', 'time'].includes(r.why)) { await talk; return trouble(r.why, line1('noTurn')); } }
        const now = await lookHere(job, 3, 0);
        if (!now) { log(`${Math.round(hit.at)}° 쪽은 아니었음`); bad.push(hit.at); continue; }
        speak(line1('going')); const answer = await goTo(job, now.angle, now.far, speak); await talk; return answer;
      }
      const answer = await goTo(job, way, hit.far, speak);
      await talk; return answer;
    }
    await headTo(0); await talk; return canDrive ? line1('none') : line1('noneHead');
  } catch (e) {
    if (!(e instanceof Quit)) { stopAll(); tellNote('찾기 오류: ' + e.message); return e.message === 'camera' ? line1('camera') : line1('oops'); }
    return e.message === 'link' ? line1('link') : '';
  } finally { finding = false; off = () => false; job.net.abort(); }
}
const trouble = (why, text) => why === 'stuck' ? line1('stuck') : why === 'none' || why === 'link' ? line1('noWheel') : why === 'head' ? line1('head') : text;
async function goTo(job, angle, far, speak) {
  let walked = 0, lost = 0, turned = 0, wrong = 0, bumped = false;
  job.near = true;
  for (let step = 0; step < 30; step++) {
    if (Math.abs(angle) > 6) {
      const r = await wheel('T', angle); turned = angle; bumped = false;
      if (!['ok', 'time'].includes(r.why)) return trouble(r.why, line1('noTurn'));
    } else {
      turned = 0;
      if (far && far < 270) return line1('found');  // 거리 센서가 못 보는 투명한 병은 보이는 크기로 안다
      if (walked > 3500) return line1('far');
      const go = far ? clamp((far - 250) * .6, 70, 350) : 200, r = await wheel('D', go);
      walked += Math.max(0, r.went); bumped = r.why === 'near'; if (far) far = Math.max(200, far - r.went);
      if (!['ok', 'near', 'time'].includes(r.why)) return trouble(r.why, line1('noGo'));
      // 앞에 있는 것이 찾던 물건인지, 가는 길을 막은 다른 것인지 가린다
      if (bumped && far && far < 550) return line1('found');
    }
    let hit = await lookHere(job, 3, 0);
    if (!hit) {
      if (bumped && !far) return line1('found');
      if (++lost === 1) { hit = await lookHere(job, 4, 0); }
      if (!hit && lost <= 2) {                               // 고개를 조금 돌려 다시 찾는다
        for (const pan of [30, -30]) { await headTo(pan); hit = await lookHere(job, 3, 0); if (hit) { hit.angle += pan; break; } }
        await headTo(0);
      }
      if (!hit) return line1('lost');
    } else lost = 0;
    if (turned && Math.sign(hit.angle) === Math.sign(turned) && Math.abs(hit.angle) > Math.abs(turned) + 8 && ++wrong >= 1)
      return line1('wrong');
    if (bumped && hit.far > 550) return line1('blocked');
    if (bumped && Math.abs(hit.angle) <= 12) return line1('found');
    angle = hit.angle; far = hit.far || far; if (Math.abs(angle) <= 6 && hit.by === 'photo' && !hit.far) far = 0;
  }
  return line1('hard');
}

/* ── 갱구당공공님에게 다가가기 ──
   얼굴 화면이 갱구당공공님을 알아보면(person.who) 그쪽으로 달리고, 85cm쯤 앞에 서서 말을 건다.
   멀어지거나 옆으로 가면 다시 다가간다. 얼굴을 놓치면 서서 고개를 돌려 찾는다. 뒷모습은 아직 모른다.
   말을 듣고 대답하는 동안, 창이 열려 있는 동안, 물건을 찾는 동안에는 바퀴를 멈춘다 */
const STAND = 850, AGAIN = 1150, RAD = Math.PI / 180;        // 서는 거리, 이만큼 멀어지면 다시 간다 (mm)
let following = false, followNo = 0, rolling = false, scanning = false, sureAt1 = 0, rollWhy = '', spokeAt1 = {};
const showFollow = () => { el('carFollow').textContent = following ? '그만 따라가기' : '따라가기'; el('carFollow').classList.toggle('on', following); };
function followOff() {
  if (!following) return;
  following = false; followNo++; brake(); showFollow(); log('따라가기 끔');
  if (cam) sharpCam(finding);
}
function brake() {
  if (!rolling) return;
  rolling = false; queue = queue.filter(j => j.bytes[1] !== 86); tell('V0,0', true); // 86 = V. 밀려 있던 달리기 명령이 멈춤 뒤에 가지 않게
}
function roll(speed, turn) { rolling = true; if (!queue.length) tell(`V${Math.round(speed)},${Math.round(turn)}`); }
function rollEnd(why) { if (why !== 'ok') rolling = false; rollWhy = why; }
// 두기가 할 말을 돌려준다. 연결되지 않았으면 robotFace.follow 가 null 이다
function follow(yes) {
  if (!yes) { const was = following, going = act.busy; if (going) stopAll(); followOff(); return was ? line1('followOff') : going ? line1('halted') : ''; }
  if (!canDrive) return line1('noWheel');
  if (!canFollow) return line1('oldHub');
  if (!people.some(q => familyId(q.name) === 'ggdgg')) return line1('noFace');
  if (!following) { following = true; halt = false; showFollow(); log('따라가기 켬'); followLoop(++followNo).catch(e => { log('따라가기 오류: ' + e.message); followOff(); }); }
  return line1('follow');
}
const covered = () => document.hidden || finding || !box.hidden || !el('who').hidden;
const chatting = () => speech.on || !['none', 'facing', 'left'].includes(stage);
// 지금 보이는 얼굴이 몸 정면에서 몇 도(왼쪽 +), 바닥에서 얼마나 먼지(mm). 고개를 든 만큼 셈해서 고친다
function spot() {
  if (!person.here || Date.now() - seenAt > 700) return null;
  const n = now1.nod * RAD, side = Math.tan(person.side * RAD), up = Math.tan(person.up * RAD), ahead = Math.max(.15, Math.cos(n) - up * Math.sin(n));
  return {angle:Math.atan2(side, ahead) / RAD + now1.pan, far:person.dist * Math.hypot(ahead, side), up:person.up};
}
function buddy() {                                           // 갱구당공공님일 때만. 달리다 흔들려 누구인지 잠깐 놓쳐도 얼굴이 이어지면 5초는 믿는다
  if (person.here && familyId(person.who) === 'ggdgg') sureAt1 = Date.now(); else if (person.who || guest || guestFace) sureAt1 = 0;
  return Date.now() - sureAt1 < 5000 ? spot() : null;
}
// 얼굴은 보이는데 멀어서 누구인지 모를 때. 1.7m쯤부터는 얼굴이 작아 알아보지 못해서 조금 다가가 본다
const unknown = () => person.who || guest || guestFace ? null : spot();
function sayFollow(k, gap) {                                 // 같은 말을 자주 해서 성가시지 않게
  if (Date.now() - (spokeAt1[k] || 0) < gap * 60e3 || Date.now() - saidAt < 15e3) return;
  spokeAt1[k] = Date.now(); robotFace.say(line1(k), true);
}
async function followLoop(no) {
  const mine = () => following && no === followNo && on;
  let there = false, lostAt = Date.now(), scans = 0, last = 0, noddedAt = 0, blockedAt = 0, toldAt = 0, sharpAt = 0, whoAt = 0, shyUntil = 0;
  if (!seeing) startEyes();
  loadReader().catch(() => {});
  if (now1.nod < 15) tell('N28');                            // 낮은 곳에서 사람 얼굴을 보려면 고개를 들어야 한다
  while (mine()) {
    await sleep(60);
    if (!mine()) return;
    if (rollWhy === 'stuck') { rollWhy = ''; followOff(); robotFace.say(line1('stuck'), true); return; }
    if (covered() || act.busy) { brake(); lostAt = Date.now(); continue; }
    if (camera() && video().videoWidth < 1000 && Date.now() - sharpAt > 20000) { sharpAt = Date.now(); sharpCam(true); } // 또렷해야 2~3m 떨어진 얼굴을 알아본다
    let b = buddy(), who = !!b;
    if (chatting()) { brake(); lostAt = Date.now(); continue; }
    if (who || !person.here) whoAt = 0;
    else if (Date.now() > shyUntil && unknown()) {           // 1.5초 봐도 모르겠으면 1.1m까지만 다가가서 본다
      whoAt ||= Date.now();
      if (Date.now() - whoAt > 1500) b = unknown();
      if (b && b.far < 1100 && Math.abs(b.angle) < 15 && Date.now() - whoAt > 8000 || Date.now() - whoAt > 40000) { b = null; shyUntil = Date.now() + 60e3; log('가까이서 봐도 누구인지 모름'); }
    }
    if (!b) {
      brake();
      if (person.here) { lostAt = Math.max(lostAt, Date.now() - 2000); continue; } // 다른 사람과 있거나 누구인지 보는 중
      const gone = Date.now() - lostAt, wait = scans === 0 ? 2500 : scans < 5 ? 15000 : 40000;
      if (gone < wait || scans > 18) continue;               // 10분쯤 못 찾으면 고개를 그만 돌리고 앞만 본다
      try { scanning = true; const seen = await scan(last, scans === 1, mine); if (seen) { scans = 0; there = false; } else if (++scans === 2) sayFollow('where', 10); }
      catch (e) { if (!(e instanceof Quit)) throw e; } finally { scanning = false; }
      lostAt = Date.now(); continue;
    }
    lostAt = Date.now(); scans = 0; last = b.angle;
    const {angle, far} = b, stand = who ? STAND : 1050;
    // 고개 끄덕임: 얼굴이 화면 가운데쯤 오게 천천히
    if (Math.abs(b.up) > 9 && Date.now() - noddedAt > 900) { const to = clamp(now1.nod + b.up * .7, 5, 45); if (Math.abs(to - now1.nod) > 5) { noddedAt = Date.now(); tell('N' + Math.round(to)); } }
    if (Math.abs(now1.pan) > 6) { brake(); await headTo(0, now1.nod).catch(() => {}); continue; }
    if (there && who) {
      if (far < AGAIN && Math.abs(angle) < 20) { brake(); continue; }
      if (far >= AGAIN + 250) { sayFollow('again', 3); if (speech.on) { there = false; continue; } }
      there = false;
    }
    const wall = now1.front < 520;                           // 다리나 물건이 바로 앞에 있다. 허브도 45cm 앞에서 스스로 선다
    if (!who && (far < stand || wall) && Math.abs(angle) < 12) { brake(); continue; }
    if ((far < STAND || wall && far < AGAIN + 300) && Math.abs(angle) < 12) {
      there = true; brake(); log(`옆에 옴 ${angle.toFixed(0)}°, ${Math.round(far / 10)}cm`); sayFollow('came', 3); continue;
    }
    // 얼굴이 화면에서 너무 빨리 지나가면 놓치므로, 멀리 있어 작게 보일 때는 천천히 돈다
    const most = clamp((box0?.w || 60) / video().videoWidth * 320, 10, 30), turn = Math.abs(angle) < 4 ? 0 : clamp(angle * .8, -most, most);
    let speed = Math.abs(angle) < 25 && far > stand ? clamp((far - stand) * .35, 50, 160) : 0;
    if (wall && speed) { blockedAt ||= Date.now(); speed = 0; if (Date.now() - blockedAt > 3000) sayFollow('blocked', 5); } else if (!wall) blockedAt = 0;
    if (speed || turn) roll(speed, turn); else brake();
    if (Date.now() - toldAt > (blockedAt ? 15000 : 2000)) { toldAt = Date.now(); log(`가는 중 ${angle.toFixed(0)}°, ${Math.round(far / 10)}cm${who ? '' : ', 누구인지 보러'}${blockedAt ? ', 앞이 막힘' : ''}`); }
    await sleep(90);
  }
}
/* ── 말로 시키는 동작 ──
   움직이라는 말이면 {reply, mood}를 돌려주고 곧바로 움직인다. 아니면 null. 한 번에 앞 40cm, 뒤 15cm까지(허브가 지킨다).
   "앞으로 잘 부탁해"나 "뒤로 가지 마"에 움직이지 않게, 말 전체가 시키는 말일 때만 알아듣는다. "앞으로 갔다가 왼쪽으로 돌아"처럼 이어도 된다.
   움직임은 [종류, 값, 값]: D 앞뒤 mm, T 돌기 도, H 고개(좌우, 위. null 은 그대로), W 쉬기 ms, C 부른 사람에게 가기 */
const HOW = '(?:이제|그럼|다시|얼른|빨리|천천히|한번만?|조금만?|좀만?|살짝|약간|많이|쭉|계속|더|너|몸을?|바퀴를?|그대로|방향을?|빙글빙글|빙글|빙그르르|크게|신나게|\\d+(?:cm|도|걸음|번)(?:만큼|정도|만|쯤)*|한바퀴|반바퀴)*';
const ENDS = '(?:봐봐|봐|보세요|보자|볼래|볼까|줘|줄래|줄수있어|주세요|주라|세요|시오|라|자|요|래|해)*';
const like1 = body => new RegExp(`^${HOW}(?:${body})${ENDS}$`);
const GO = '가|와|이동|움직여|움직이|달려|전진|직진|뛰어', SPIN = '돌아가|돌아|돌려|돌|회전';
const WORDS = [                                              // 위에서부터 맞춰 본다. 뒤의 함수는 크기 정보를 받아 할 일을 돌려준다
  // 몸으로 못 하는 것. 비슷한 것을 대신한다
  [like1('점프|폴짝(?:뛰어)?|깡충(?:깡충)?(?:뛰어)?|뛰어올라'), () => ['jump', ...bob(2)]],
  [like1('(?:두)?(?:팔|손|두손)(?:을|좀)?(?:들어|흔들어|흔들|올려|뻗어|내밀어|벌려)|박수(?:쳐|치)?|하이파이브|악수|만세|(?:나|저)?(?:를)?안아'), () => ['arm', ...wag(2)]],
  [like1('(?:고개|머리)?(?:를|을)?(?:갸웃(?:갸웃)?|갸우뚱|기울여)(?:거려)?'), () => ['tilt', ['H', 20, null], ['W', 500], ['H', 0, null]]],
  [like1('앉아|누워|엎드려|일어나|일어서'), () => ['sit', ['H', 0, 0], ['W', 500], ['H', 0, 25]]],
  [like1('날아|하늘을?날아|날아가'), () => ['fly', ['T', 180], ['T', 180]]],
  [like1('(?:다리|발)(?:을|를)?(?:들어|흔들어|굴러)|굴러|뒹굴어|공중제비|물구나무(?:서기)?'), () => ['cant', ['T', 180], ['T', 180]]],
  // 고개
  [like1('(?:고개|머리)?(?:를|을)?(?:끄덕(?:끄덕)?(?:여|이)?)'), z => ['nod', ...bob(z.times || 2)]],
  [like1('인사'), () => ['bow', ...bob(1)]],
  [like1('도리도리|도리질|(?:고개|머리)(?:를|을)?(?:좌우로|옆으로|양옆으로)?(?:흔들어|저어|절레절레(?:흔들어)?)|절레절레'), z => ['shake', ...wag(z.times || 2)]],
  [like1('(?:주변|주위|사방|여기저기|이리저리)(?:을|를)?(?:둘러|살펴|봐)|둘러|두리번(?:두리번)?(?:거려)?'), () => ['around1', ['H', 50, 20], ['W', 400], ['H', -50, 20], ['W', 400], ['H', 0, 20]]],
  [like1('(?:(?:고개|머리)(?:를|을|만|좀)*)?(왼쪽|왼|오른쪽|오른)(?:으로|을|에)?(?:고개|머리)?(?:를|을|만|좀)*(?:봐|보|쳐다)'), (z, m) => ['look', ['H', (m[1][0] === '왼' ? 1 : -1) * clamp(z.deg || 50 * z.size, 10, 70), null]]],
  [like1(`(?:고개|머리)(?:를|을|만|좀)*(왼쪽|왼|오른쪽|오른)?(?:으로)?${HOW}(?:${SPIN}|움직여)`), (z, m) => ['look', ['H', ((m[1] || '왼')[0] === '왼' ? 1 : -1) * clamp(z.deg || 50 * z.size, 10, 70), null]]],
  [like1('(?:(?:고개|머리)(?:를|을|만|좀)*)?(?:위|위쪽|천장|하늘|하늘위)(?:으로|로|을|를|에)?(?:봐|보|쳐다|들어|올려)|(?:고개|머리)(?:를|을|만|좀)*(?:위로)?(?:들어|올려)'), z => ['up', ['H', null, clamp(z.deg || 45 * z.size, 10, 45)]]],
  [like1('(?:(?:고개|머리)(?:를|을|만|좀)*)?(?:아래|아래쪽|밑|바닥|땅)(?:으로|로|을|를|에)?(?:봐|보|쳐다|내려)|(?:고개|머리)(?:를|을|만|좀)*(?:아래로|밑으로)?(?:숙여|내려)'), () => ['down', ['H', null, 0]]],
  [like1('(?:(?:고개|머리)(?:를|을|만|좀)*)?(?:정면|앞|앞쪽|똑바로|가운데)(?:으로|을|에)?(?:봐|보|쳐다)|(?:고개|머리)(?:를|을|만|좀)*(?:똑바로|바로|원래대로|제자리로|정면으로)?(?:해|놔|돌려놔)?'), (z, m, t) => /^(?:고개|머리)(?:를|을|만|좀)*$/.test(t) ? null : ['ahead', ['H', 0, 0]]],
  [like1('(?:나|저|내얼굴|제얼굴)(?:를|을)?(?:좀)?(?:봐|보|쳐다)'), () => ['look', ['L']]],
  // 바퀴와 고개를 섞어서
  [like1('춤(?:을|도)?(?:춰|추|쳐)?|댄스(?:타임)?|흔들흔들(?:해)?|몸을?흔들어'), () => ['dance', ['T', 30], ['H', 0, 40], ['T', -60], ['H', 0, 15], ['T', 60], ['H', 30, 40], ['H', -30, 15], ['T', -30], ...bob(1), ['T', 180], ['T', 180]]],
  [like1('지그재그(?:로)?(?:가|달려|움직여)?'), () => ['zigzag', ['T', 35], ['D', 150], ['T', -70], ['D', 150], ['T', 35]]],
  [like1('(?:이리|일루|일로|이쪽으로|여기로|여기|내쪽으로|나한테|저한테|내옆으로|옆으로|내앞으로|가까이|이리로|내게)(?:로)?(?:가까이)?(?:와|오|올래|이동)'), () => ['come', ['C']]],
  [like1('저리(?:로)?가|비켜|물러(?:서|나)|뒤로?물러(?:서|나)|떨어져|후진'), z => back(z)],
  // 몸
  [like1(`(?:제자리에서|제자리)?${HOW}(?:한바퀴|빙글빙글|빙글|빙그르르)${HOW}(?:${SPIN})?`), z => ['around', ...Array(Math.min(z.times || 1, 3) * 2).fill(['T', 180])]],
  [like1(`유턴|반바퀴${HOW}(?:${SPIN})?|뒤(?:로|쪽으로)?${HOW}(?:${SPIN})|뒤(?:를|쪽을|에|쪽)?(?:봐|보)`), () => ['around', ['T', 180]]],
  [like1(`(왼쪽|왼|좌|오른쪽|오른|우)(?:으로|로|편으로)?${HOW}(?:${SPIN}|틀어|꺾어)`), (z, m) => side(m[1], z, false)],
  [like1(`(왼쪽|왼편|좌측|오른쪽|오른편|우측|옆)(?:으로|로)${HOW}(?:${GO})?`), (z, m) => side(m[1], z, true)],
  [like1(`(?:뒤|뒤쪽|뒷쪽|뒤쪽편)(?:으로|로)${HOW}(?:${GO}|빼|빠져)?`), z => back(z)],
  [like1(`(?:앞|앞쪽)(?:으로|로)${HOW}(?:${GO}|나가|나와)?|전진|직진|출발`), z => ahead(z)],
  [like1('(?:가|달려|움직여|움직이|뛰어|걸어)'), (z, m, t) => t.length < 2 ? null : ahead(z)],
  [like1('(?:돌아|회전)'), () => ['around', ['T', 180], ['T', 180]]]
];
const bob = n => { const b = clamp(now1.nod, 12, 33); return [...Array(Math.min(n, 5))].flatMap(() => [['H', null, b + 12], ['H', null, b - 8]]).concat([['H', null, b]]); };
const wag = n => [...Array(Math.min(n, 5))].flatMap(() => [['H', 25, null], ['H', -25, null]]).concat([['H', 0, null]]);
const back = z => [z.cm > 15 ? 'backMax' : 'back', ['D', -clamp(z.cm * 10 || 150 * z.size, 30, 150)]];
const ahead = z => [z.cm > 40 ? 'frontMax' : 'front', ['D', clamp(z.cm * 10 || 200 * z.size, 30, 400)]];
const side = (where, z, go) => {                             // "왼쪽으로 돌아"는 돌기만, "왼쪽으로 가"는 돌고 나서 앞으로
  const left = /^(왼|좌|옆)/.test(where), full = clamp(z.deg || (go ? 90 : 90 * Math.min(z.size, 1)), 5, 180);
  return [left ? 'left' : 'right', ['T', left ? full : -full], ...go ? [ahead(z)[1]] : []];
};
const NUMS = {한:1, 하나:1, 두:2, 세:3, 네:4, 다섯:5, 여섯:6}, TENS = '영일이삼사오육칠팔구';
const digits = t => t.replace(/([일이삼사오육칠팔구]?백)?([일이삼사오육칠팔구]?십)?([일이삼사오육칠팔구])?(?=센티|센치|cm|도(?![리와]))/g, (all, a, b, c) => {
  const n = x => x ? x.length > 1 ? TENS.indexOf(x[0]) : 1 : 0, v = n(a) * 100 + n(b) * 10 + (c ? TENS.indexOf(c) : 0); return v || all; })
  .replace(/(한|두|세|네|다섯|여섯)(?=번(?!만)|걸음|바퀴)/g, (all, n) => NUMS[n]).replace(/센티미터|센티|센치/g, 'cm').replace(/(\d+)(?:미터|m(?!m))/g, (all, n) => n * 100 + 'cm');
let lastMove = {go:null, at:0};
// 말을 할 일로 바꾼다: {say, steps} 또는 {ask} 또는 {stop} 또는 null
function moveWords(text) {
  let t = digits(text.replace(/[\s,.!?~"'“”‘’]/g, '').toLowerCase().replace(/^(두기야|두기|뚜기야|야)/, '')).replace(/1번/g, '한번').replace(/1바퀴/g, '한바퀴');
  if (t.length > 45) return null;
  if (/^(그만|그만해|그만돌아|그만춰|움직이지마|가만히있어|가만있어|서|스톱|stop|멈춰)(줘|요|봐)?$/.test(t)) return {stop:true};
  if (/(라고|라)하면.*(가|나|지|어|해|니|까)요?$|(갈|움직일|이동할|돌|돌릴|출|끄덕일|점프할|올|흔들)수(는|도)?있(어|니|나|지|을까)요?$|(움직여|이동해|움직이|동작)(지)?(니|나|냐)$/.test(t) && /앞|뒤|왼|오른|움직|이동|춤|끄덕|점프|고개|돌/.test(t)) return {ask:true};
  if (/지마|지말|하지않|려면|으면|(?<!하)면|왜|언제/.test(t.replace(/정면|방면/g, ''))) return null;
  if (lastMove.go && Date.now() - lastMove.at < 60000 && /^(조금만|조금|좀|한번)?(더|다시)(한번)?(가|와|돌아|움직여|해)?(봐|줘|줘요|요|볼래)?$/.test(t)) return lastMove.go;
  t = t.replace(/좌회전/g, '왼쪽으로돌아').replace(/우회전/g, '오른쪽으로돌아').replace(/뒤돌아/g, '뒤로돌아');
  const parts = t.replace(/(갔다가|가고나서|가고|간다음에?|간뒤에?|가서)/g, '가|').replace(/(돌고나서|돌고|돈다음에?|돌아서|돌았다가)/g, '돌아|')
    .replace(/(보고나서|보고|본다음에?|봤다가)/g, '봐|').replace(/(추고나서|추고|춘다음에?)/g, '춰|').replace(/(이고나서|이고|인다음에?)/g, '여|').replace(/(하고나서|하고|한다음에?|했다가|한뒤에?)|그리고|그다음에?|그러고나서|그러고|다음에/g, '|').split('|').filter(Boolean);
  if (!parts.length || parts.length > 5) return null;
  const all = [];
  for (const q of parts) {
    const z = {cm:+(q.match(/(\d+)cm/) || [])[1] || +(q.match(/(\d+)걸음/) || [])[1] * 10 || 0, deg:+(q.match(/(\d+)도/) || [])[1] || 0, times:+(q.match(/(\d+)(?:번|바퀴)/) || [])[1] || 0,
      size:/조금|살짝|약간|좀만/.test(q) ? .5 : /많이|쭉|크게|계속/.test(q) ? 2 : 1};
    const bare = q.replace(/(\d+|한)바퀴만?/g, '한바퀴').replace(/^(왼쪽|오른쪽)(?:으로)?((?:\d+도)?)(고개|머리)(?:를|만|좀)?/, '$3$1으로$2').replace(/\d+(cm|도|걸음|번)(만큼|정도|만|쯤)*|한번만?/g, ''); // 숫자는 이미 읽었으니 뺀 말로 맞춘다
    let got = null; for (const [re, make] of WORDS) { const m = bare.match(re); if (m && (got = make(z, m, bare))) break; }
    if (!got) return null;
    let steps = got.slice(1); if (z.times > 1 && /^(D|T)$/.test(steps[0][0]) && got[0] !== 'around') steps = [...Array(Math.min(z.times, 4))].flatMap(() => steps);
    all.push({say:got[0], steps});
  }
  return all.length === 1 ? all[0] : {say:'combo', steps:all.flatMap(x => x.steps)};
}
let moveNo = 0, coming = false;
function move(text) {
  const go = moveWords(text || ''); if (!go) return null;
  const say = (k, mood = 'happy') => ({reply:line1(k), mood});
  if (go.stop) { if (!act.busy && !finding && !following) return null; stopAll(); return say('halted', 'calm'); }
  if (!on) return say('noCar', 'sad');
  if (go.ask) return say('canMove');
  if (!canDrive && go.steps.some(x => 'DTC'.includes(x[0]))) return say('noWheel', 'sad');
  if (finding) return say('already');
  followOff(); lastMove = {go, at:Date.now()};
  const no = ++moveNo; if (act.busy) stopAll();              // 움직이는 중에 다른 것을 시키면 하던 것을 멈추고 새것을 한다
  (async () => {
    while (act.busy || scanning) await sleep(40);
    if (no !== moveNo || !on) return;
    let bad = '';
    await act(async () => {
      log('말로 움직이기: ' + go.steps.map(x => x[0] + x.slice(1).map(v => v === null ? '-' : Math.round(v)).join('/')).join(' '));
      for (const [kind, a, b] of go.steps) {
        if (kind === 'W') await pause(a);
        else if (kind === 'H') await headTo(a === null ? now1.pan : a, b === null ? now1.nod : b);
        else if (kind === 'L') { const f = spot(); if (f) await headTo(clamp(f.angle, -70, 70), clamp(now1.nod + f.up, 0, 45)); else bad = await lookForMe(false) ? '' : 'nobody'; }
        else if (kind === 'C') bad = await come();
        else {
          if (Math.abs(now1.pan) > 4) await headTo(0, now1.nod);
          const r = await wheel(kind, a); if (!['ok', 'time'].includes(r.why)) bad = r.why;
        }
        if (bad) break;
      }
    })();
    lastMove.at = Date.now();
    if (!bad || bad === 'stop' || no !== moveNo) return;
    for (const from = Date.now(); speech.on && Date.now() - from < 8000;) await sleep(100); // 하던 말이 끝난 뒤에 까닭이나 결과를 말한다
    robotFace.say(SAY[bad] && !['stuck', 'head', 'link'].includes(bad) ? line1(bad) : trouble(bad, line1('noGo')), true);
  })();
  return say(go.say);
}
robotFace.move = move;
// 부른 사람 찾기: 고개를 돌려 얼굴을 찾는다. 누구든 좋다. 보인 얼굴의 자리(없으면 null)
async function lookForMe(turnBack) {
  coming = true; await sharpCam(true);
  try {
    for (let half = 0; half < (turnBack ? 2 : 1); half++) {
      if (half) { await headTo(0, 28); const r = await wheel('T', 180); if (!['ok', 'time'].includes(r.why)) return null; }
      for (const pan of [0, 45, -45]) {
        await headTo(pan, 28);
        for (const from = Date.now(); Date.now() - from < 2200; await pause(60)) { const b = spot(); if (b) { await pause(300); return spot() || b; } }
      }
    }
    return null;
  } finally { coming = false; if (!following && !finding) sharpCam(false); }
}
async function come() {
  let b = spot() || await lookForMe(true); if (!b) return 'nobody';
  coming = true; sharpCam(true);
  try {
    for (let step = 0; step < 14; step++) {
      if (Math.abs(now1.pan) > 4) await headTo(0, now1.nod);
      if (Math.abs(b.angle) > 10) { const r = await wheel('T', b.angle); if (!['ok', 'time'].includes(r.why)) return r.why; }
      else if (b.far < 1050) return 'here';
      else { const r = await wheel('D', clamp((b.far - 850) * .8, 80, 400)); if (r.why === 'near') return b.far < 1600 ? 'here' : 'near'; if (!['ok', 'time'].includes(r.why)) return r.why; }
      await pause(500);
      let f = null; for (const from = Date.now(); !(f = spot()) && Date.now() - from < 2000;) await pause(60);
      if (!f) return step ? 'missed' : 'nobody';
      if (Math.abs(f.up) > 9) { await headTo(0, clamp(now1.nod + f.up * .7, 5, 45)); await pause(400); f = spot() || f; }
      b = f;
    }
    return 'here';
  } finally { coming = false; if (!following && !finding) sharpCam(false); }
}
// 고개를 돌려 찾는다. 마지막에 보인 쪽부터. behind: 앞에 없으면 뒤로도 돌아본다
async function scan(last, behind, mine) {
  const quit = () => { if (!mine() || covered() || act.busy || ['listen', 'think', 'talk'].includes(stage)) throw new Quit('stop'); };
  const side = last < 0 ? -1 : 1;
  for (let half = 0; half < (behind ? 2 : 1); half++) {
    if (half) { await headTo(0, 28); quit(); if (now1.front < 250) return false; const r = await wheel('T', 180); if (!['ok', 'time'].includes(r.why)) return false; }
    for (const pan of [0, 45 * side, -45 * side]) {
      quit(); await headTo(pan, 28);
      let b = null;                                          // 얼굴이 보이면 누구인지 알 때까지 조금 더 기다린다
      for (const from = Date.now(); !(b = buddy()) && Date.now() - from < (person.here ? 4000 : 2200); await pause(60)) quit();
      if (!(b ||= unknown())) continue;
      log(`찾음 ${b.angle.toFixed(0)}°, ${Math.round(b.far / 10)}cm`);
      for (const from = Date.now(); chatting() && Date.now() - from < 8000; await pause(60)) { quit(); b = buddy() || b; } // 인사하는 동안은 그대로 본다
      quit(); await headTo(0, now1.nod); quit();
      if (Math.abs(b.angle) > 8) await wheel('T', b.angle);
      return true;
    }
  }
  await headTo(0, 28); return false;
}

/* ── 단추 ── */
const act = work => async () => {
  if (finding || act.busy || scanning) return say1('움직이는 중이에요. 멈추려면 "멈춤"을 눌러 주세요.');
  act.busy = true; halt = false;
  try { await work(); } catch (e) { if (!(e instanceof Quit)) say1('문제가 생겼어요: ' + e.message); } finally { act.busy = false; }
};
const WHYS = {ok:'다 했어요.', near:'앞에 뭐가 있어서 멈췄어요.', stuck:'바퀴가 걸렸어요.', time:'시간이 오래 걸려 멈췄어요.', head:'고개를 먼저 정면으로 해 주세요.', none:'바퀴나 거리 센서가 없어요.', link:'신호가 끊겨 멈췄어요.', stop:'멈췄어요.'};
const drive = (kind, value) => act(async () => { const r = await wheel(kind, value); say1(`${WHYS[r.why] || r.why} 허브가 잰 값: ${kind === 'D' ? (r.went / 10).toFixed(0) + 'cm' : r.went + '°'}`); });
el('carLink').onclick = connect;
el('carZero').onclick = () => begin('Z');
el('carKeep').onclick = () => begin('R');
el('carOff').onclick = () => { turnNo++; stopAll(); setTimeout(() => { drop(); say1('연결을 끊었어요.'); }, 300); };
el('hL').onclick = act(() => headTo(clamp(now1.pan + 30, -70, 70), now1.nod));
el('hR').onclick = act(() => headTo(clamp(now1.pan - 30, -70, 70), now1.nod));
el('hF').onclick = act(() => headTo(0));
el('wF').onclick = drive('D', 200); el('wB').onclick = drive('D', -100);
el('wL').onclick = drive('T', 90); el('wR').onclick = drive('T', -90);
el('carStop').onclick = () => { stopAll(); say1('멈췄어요.'); };
const showFlips = () => { el('fL').classList.toggle('on', flips[0] === '1'); el('fR').classList.toggle('on', flips[1] === '1'); };
const flip = i => () => {
  flips = i ? flips[0] + (flips[1] === '1' ? '0' : '1') : (flips[0] === '1' ? '0' : '1') + flips[1];
  try { localStorage.setItem('yunaWheels', flips); } catch (e) {}
  showFlips(); tell('C' + flips); say1('바퀴 방향을 바꿨어요. 다시 움직여 보세요.');
};
el('fL').onclick = flip(0); el('fR').onclick = flip(1); showFlips();
// 말로 부탁하지 않고 찾기만 시험한다
el('carFind').onclick = act(async () => {
  let quit = false; const what = '음료병';
  const speak = s => { line(s); robotFace.say(s); return sleep(400 + s.length * 170); };
  await sharpCam(true);
  const answer = await seek({what, look:() => robotFace.lookFor ? robotFace.lookFor(what) : Promise.resolve({ok:false, error:'none'}), say:speak, off:() => quit}).finally(() => sharpCam(false));
  if (answer) { say1(answer); robotFace.say(answer); }
});
el('carFollow').onclick = () => {
  if (finding || act.busy) return say1('움직이는 중이에요. 멈추려면 "멈춤"을 눌러 주세요.');
  const text = follow(!following); say1(text); robotFace.say(text);
  if (following) closeBox();                                 // 창을 열어 두면 달리지 않는다
};
// 움직이는 동안 얼굴을 톡 누르면 바로 멈춘다. 따라가기도 꺼진다
el('c').addEventListener('pointerdown', () => { if (on && (finding || act.busy || rolling || scanning)) stopAll(); }, true);
addEventListener('pagehide', () => { if (on) stopAll(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && on) stopAll(); });
window.yunaCar = {get on() { return on; }, get log() { return logLines; }, get state() { return now1; }, get moving() { return on && (rolling || scanning || now1.moving); }, get following() { return following || coming; }, seek, stop:stopAll};
}
