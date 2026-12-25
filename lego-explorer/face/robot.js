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
const log = text => { logLines.push(new Date().toTimeString().slice(3, 8) + ' ' + text); if (logLines.length > 150) logLines.shift(); };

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
<div id="carB" hidden style="display:grid;gap:7px"><div class="g" id="poseA"><button id="carLevel">기본자세 맞추기</button></div>
<div class="g" id="poseB"><button id="pL" class="plain">두기 왼쪽</button><button id="pU" class="plain">위로</button><button id="pD" class="plain">아래로</button><button id="pR" class="plain">두기 오른쪽</button></div>
<div class="g"><button id="carZero">네, 정면이에요</button><button id="carKeep" class="plain">아니요, 지난 위치에서 이어서</button></div></div>
<div id="carC" hidden style="display:grid;gap:7px">
<div class="g"><button id="hR" class="plain">◀ 고개</button><button id="hF" class="plain">정면</button><button id="hL" class="plain">고개 ▶</button></div>
<div class="g"><button id="wF" class="plain">앞 20cm</button><button id="wB" class="plain">뒤 10cm</button><button id="wL" class="plain">왼쪽 90°</button><button id="wR" class="plain">오른쪽 90°</button></div>
<div class="g"><button id="carPose" class="plain">기본자세 다시 맞추기</button></div>
<div class="g"><button id="nU" class="plain">카메라 조금 위로</button><button id="nD" class="plain">조금 아래로</button></div>
<div class="g"><button id="fL" class="plain">왼 바퀴 거꾸로</button><button id="fR" class="plain">오른 바퀴 거꾸로</button></div>
<div class="g"><button id="carTune">바퀴 맞추기</button><input id="tuneIn" type="number" inputmode="decimal" placeholder="자로 잰 값" aria-label="자로 잰 값" style="min-width:0;min-height:44px;font-size:16px;padding:0 8px;box-sizing:border-box"><button id="tuneSave" class="plain">잰 값 넣기</button></div>
<div class="g"><button id="carShake" class="plain">덜 떨리는 속도 찾기</button></div><div class="g" id="paces" hidden style="display:none"></div>
<div class="g"><button id="carFind">음료병 찾기</button><button id="carFollow">따라가기</button><button id="carStop" class="stop">멈춤</button></div></div>
<div class="g"><button id="carOff" class="plain" hidden>연결 끊기</button><button id="carLog" class="plain">기록</button><button id="carClose">닫기</button></div>
<pre id="carlog" hidden style="margin:0;font-size:12px;white-space:pre-wrap;max-height:none"></pre>`;
el('who').append(box);
const line = (text, quiet) => { el('carsay').textContent = text; if (!quiet) log(text); };
const part = name => { for (const k of ['A', 'B', 'C']) { el('car' + k).hidden = k !== name; el('car' + k).style.display = k !== name ? 'none' : 'grid'; } el('carOff').hidden = name === 'A'; };
part('A');
const closeBox = () => { box.hidden = true; closeWho(); };
openBtn.onclick = () => { show('car'); rest(); box.hidden = false; };
el('carClose').onclick = closeBox;
for (const id of ['talk', 'reg']) el(id).addEventListener('click', () => { box.hidden = true; }, true);
el('carLog').onclick = () => { const p = el('carlog'); p.hidden = !p.hidden; showLog(); };
const showLog = () => { const p = el('carlog'); if (p.hidden) return; const t = logLines.slice(-40).reverse().join('\n'); if (p.textContent !== t) p.textContent = t; }; // 최근 것이 맨 위
setInterval(showLog, 700);

/* ── 허브와 말하기. 블루투스 쓰기는 한 번에 하나씩만 할 수 있어 줄을 세운다 ── */
const SERVICE = 'c5f50001-8280-46da-89f4-6d8051e4aeef', CONTROL = 'c5f50002-8280-46da-89f4-6d8051e4aeef';
let device = null, control = null, queue = [], writing = false, text = '', running = false, heartbeat = 0, turnNo = 0;
let on = false, helloCame = null, saved = {pan:0, nod:0}, canDrive = false, canFollow = false, hasFloor = false, canPose = false, canNear = false, canTug = false, halt = false;
let now1 = {pan:0, nod:0, moving:false, front:2000, at:0}, moveDone = null, headStuck = false;
// 카메라가 정면을 보려면 허브가 아는 0도보다 얼마나 더 들어야 하는지(도). 폰에서만 셈하므로 허브 코드는 그대로다
let trim = 0; try { trim = clamp(+localStorage.getItem('dugiNod') || 0, 0, 20); } catch (e) {}
// 앞뒤로 가는 속도(mm/초). 12/24 사용자 "속도가 너무 느려. 속도 전반적으로 증가시켜": 전에 고른 덜 떨리는 속도(dugiPace)보다 이 부탁이 먼저다. 그 뒤에 다시 고르면(dugiPace2) 그것을 쓴다
let pace = 0, canFast = false; try { pace = +localStorage.getItem('dugiPace2') || 0; } catch (e) {}
const PACE1 = () => canFast ? [80, 120, 160, 200, 230] : [60, 90, 120, 160], topPace = () => PACE1().at(-1), stepPace = () => Math.min(pace || (canFast ? 200 : 160), topPace()), longPace = () => Math.min(pace || topPace(), topPace());   // canFast: 속도를 올린 새 허브 코드. 옛 허브 코드는 초속 16cm가 가장 빠르다
const keepTrim = v => { trim = v; try { localStorage.setItem('dugiNod', v); } catch (e) {} };
const nodTo = v => tell('N' + Math.round(clamp(v + trim, 0, 45)));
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
      await soon(control.writeValueWithResponse ? control.writeValueWithResponse(bytes) : control.writeValue(bytes), 4000); // 끊기면 영영 대답이 없을 때가 있다
      ok();
    } catch (e) { no(e); }
  }
  writing = false;
}
let gateNow = 0;                                             // 허브에 알려 둔 바닥 끝 기준
let lastTold = '';                                           // 끊겼을 때 까닭을 찾으려고 남긴다
// 관제 화면에서 "멈춰"나 리모컨을 누르면 수동(yunaCar.manual). 그동안은 리모컨(yunaCar.byRemote)이 아닌 고개·바퀴 명령을 허브로 보내지 않는다
const locked = s => { const c = window.yunaCar; return !!c?.manual && !c.byRemote && /^[PNDTVF]/.test(s) && s !== 'V0,0'; };
const tell = (s, urgent) => { if (locked(s)) return Promise.resolve(); if (s !== 'K') lastTold = s; if (/^G\d+$/.test(s)) gateNow = +s.slice(1); return send([6, ...new TextEncoder().encode(s + '\n')], urgent).catch(e => log('보내기 실패 ' + s + ': ' + e.message)); };
function onEvent(e) {
  const v = e.target.value;
  if (!v.byteLength) return;
  if (v.getUint8(0) === 0) {
    const was = running; running = !!(v.getUint32(1, true) & 64);
    if (was && !running && (on || heartbeat)) lost('허브 프로그램이 멈췄어요. 다시 연결해 주세요.', on && Date.now() - beatAt < 1200 && Date.now() - busyAt > 4000 && Date.now() - backAt > 8000 && !queue.length && !writing);
  } else if (v.getUint8(0) === 1) {
    text += new TextDecoder().decode(new Uint8Array(v.buffer, v.byteOffset + 1, v.byteLength - 1));
    const lines = text.split(/\r?\n/); text = lines.pop(); lines.forEach(onLine);
  }
}
function onLine(s) {
  const p = s.split(',');
  if (p[0] === 'H') { saved = {pan:+p[2], nod:+p[3]}; canDrive = (p[5] || '')[0] === '1'; canFollow = canDrive && p[5][2] === '1'; hasFloor = p[5]?.[3] === '1'; canPose = p[5]?.[4] === '1'; canNear = p[5]?.[5] === '1'; canFast = p[5]?.[6] === '1'; canTug = p[5]?.[7] === '1'; saved.away = p[6] ? +p[6] : null; helloCame?.(p[4] === '2' ? 'ok' : 'old'); }
  else if (p[0] === 'S') {
    const still = p[3] !== '1' && now1.pan === +p[1] && now1.nod === +p[2] - trim ? (now1.still || 0) + 1 : 0;
    now1 = {still, pan:+p[1], nod:+p[2] - trim, moving:p[3] === '1', front:p[4] === undefined ? 2000 : +p[4], floor:+(p[5] ?? -1), went:+(p[6] ?? 0), heading:p[7] === undefined ? undefined : +p[7] / 10, at:Date.now()};
    if (on && !finding && !box.hidden && !shown) line(`연결됨 · 앞까지 ${now1.front >= 2000 ? '2m 넘음' : Math.round(now1.front / 10) + 'cm'}${power.level ? ' · 허브 배터리 ' + power.level : ''}`, true);
  } else if (p[0] === 'M') { log('허브: ' + s); now1.moving = false; /* 다음 소식(0.25초 뒤)을 기다리지 않고 바로 이어서 움직인다 */ p[1] === 'V' ? (walked('V', +p[2], +p[4] || 0), rollEnd(p[3]), glideDone?.({went:+p[2], why:p[3], gyro:+p[4] || 0})) : moveDone ? moveDone({went:+p[2], why:p[3], gyro:p[4] === undefined ? null : +p[4]}) : walked(p[1] === 'U' ? 'V' : p[1], +p[2], p[1] === 'U' ? +p[4] || 0 : 0); window.yunaCar?.onmove?.(p[1], p[3]); } // 멈춘 뒤 늦게 온 것도 자리에 더한다
  else if (p[0] === 'W') { tune = {left:+p[1], right:+p[2], gyro:+p[3] / 10, wheel:+p[4] / 10, track:+p[5] / 10, spin:+p[6] / 1000}; tuneCame?.(tune); }
  else if (p[0] === 'B') powerCame(+p[1], p[2] === '1');
  else if (p[0] === 'E') {
    log('허브: ' + s);
    if (p[1] === 'M') helloCame?.('motor'); else { headStuck = true; say1((p[1] === 'P' ? '좌우' : '위아래') + ' 고개가 걸려서 멈췄어요.'); }
  } else if (s) log('허브: ' + s);
}
/* 허브 배터리. 새 허브 코드가 쉬고 있을 때 10초마다 전압(mV)을 보낸다. 퍼센트는 정확하지 않아 네 단계로만 말한다.
   7200·6800 은 Pybricks 가 "괜찮음"과 "적음"을 가르는 값(lib/pbio/sys/battery.c) */
const power = {mv:0, level:'', charging:false, low:0, empty:false, toldAt:0};
const canGo = () => canDrive && !power.empty && !power.charging;                // 아주 적으면 바퀴는 쉬고 고개와 대화만 한다
function powerCame(mv, charging) {
  if (charging && !power.charging && window.yunaCar?.manual !== 'hand' && (finding || coming || following || solo || rolling || act.busy || window.yunaCar?.roaming)) { log('충전 선이 꽂혀서 하던 일을 그만둠'); stopAll(); } // 선이 감기거나 책상에서 떨어지지 않게(12/25)
  power.mv = mv; power.charging = charging; power.level = mv >= 7700 ? '많음' : mv >= 7200 ? '보통' : mv >= 6800 ? '적음' : '아주 적음';
  power.low = mv < 7200 && !charging ? power.low + 1 : 0;    // 잠깐 떨어진 것에 속지 않게 두 번 이어서 볼 때만 믿는다
  const was = power.empty; power.empty = !charging && (was ? mv < 7000 : mv < 6800 && power.low >= 2);
  if (power.empty && !was) { power.toldAt = 0; if (following) followOff(); }
  if (power.low < 2 || Date.now() - power.toldAt < (power.empty ? 10 : 30) * 60e3 || !on || finding || act.busy || rolling || scanning || chatting() || mum && !power.empty) return; // "조용히 해"라고 한 뒤에는 급한 것만 말한다
  power.toldAt = Date.now(); log(`허브 배터리 ${mv}mV`); robotFace.say(line1(power.empty ? 'empty' : 'low'), true);
}
robotFace.battery = () => {                                  // "배터리 얼마 남았어?"의 대답
  const phone = ' 폰 배터리는 화면 위쪽 숫자를 봐 줘요!', m = l => ({reply:l + phone, mood:'curious'});
  if (!on) return m('허브 배터리는 탐사차랑 이어지면 알 수 있어요.');
  if (!power.level) return m('허브 배터리는 아직 몰라요.');
  if (power.charging) return {reply:`허브는 지금 충전하고 있어요!${phone}`, mood:'happy'};
  return {'많음':{reply:`허브 배터리는 넉넉해요!${phone}`, mood:'happy'}, '보통':{reply:`허브 배터리는 보통이에요. 아직 놀 수 있어요!${phone}`, mood:'happy'},
    '적음':{reply:`허브 배터리가 적어요. 가까운 데만 다닐게요!${phone}`, mood:'sad'}, '아주 적음':{reply:`허브 배터리가 거의 없어서 바퀴는 쉬어야 해요. 충전해 줄래요?${phone}`, mood:'sad'}}[power.level];
};
/* 어두울 때 앞 밝히기. 카메라 장면이 5초 이어 어두우면 어두운 것으로 본다. 켠 불 때문에 깜빡이지 않게 밝다고 보는 기준은 더 높다.
   밤새 켜 두지 않게 누구를 찾거나 다니거나 말하는 동안, 그리고 그 뒤 30초만 켠다. 자는 방 심부름(yunaCar.quiet)에는 약하게.
   화면은 index.html 이 'dugidark' 소식을 듣고 밝히고, 거리 센서의 불은 허브에 L 로 보낸다 */
const DARK = 38, BRIGHT = 75, GLOW = [0, 10, 80];
let gloomy = false, sameFor = 0, litAt = 0, glowSent = -1; robotFace.dark = 0;
setInterval(() => {
  if (!document.hidden && camera()) {
    tg.drawImage(video(), 0, 0, 64, 48); const d = tg.getImageData(0, 0, 64, 48).data; let sum = 0;
    for (let i = 0; i < d.length; i += 4) sum += d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11;
    const mean = sum / (64 * 48), flip = gloomy ? mean > BRIGHT : mean < DARK;
    sameFor = flip ? sameFor + 1 : 0;
    if (sameFor >= 5) { gloomy = !gloomy; sameFor = 0; log(`${gloomy ? '어두움' : '밝음'}: 장면 밝기 ${Math.round(mean)}`); }
  }
  if (finding || following || coming || scanning || window.yunaCar.roaming || window.yunaCar.quiet || chatting()) litAt = Date.now();
  const level = !gloomy || document.hidden || Date.now() - litAt > 30000 ? 0 : window.yunaCar.quiet ? 1 : 2;
  if (level !== robotFace.dark) { robotFace.dark = level; dispatchEvent(new CustomEvent('dugidark', {detail:{level}})); }
  if (!on) glowSent = -1; else if (glowSent !== level) { if (level || glowSent > 0) tell('L' + GLOW[level]); glowSent = level; }
}, 1000);
let shown = 0;                                               // 방금 보여 준 말이 거리 숫자에 바로 덮이지 않게
function say1(s) { line(s); clearTimeout(shown); shown = setTimeout(() => { shown = 0; }, 4000); }
const soon = (p, ms) => Promise.race([p, sleep(ms).then(() => { throw new Error('대답이 없음'); })]);
async function connect(again = null) {                      // again: 끊긴 허브. 있으면 목록을 띄우지 않고 그 허브에 다시 잇고, 됐으면 true
  if (!navigator.bluetooth) return say1('이 브라우저는 블루투스를 못 써요. Bluefy 앱에서 열어 주세요.');
  const me = ++turnNo; if (!again) banner('');
  el('carLink').disabled = true; running = false; text = ''; queue = []; halt = false;
  try {
    if (again) device = again;
    else {
    line('목록에서 레고 허브를 골라 주세요.');
    device = await navigator.bluetooth.requestDevice({filters:[{services:[SERVICE]}], optionalServices:[SERVICE]});
    }
    device.addEventListener('gattserverdisconnected', onGone);
    line('연결하는 중이에요.');
    const server = await soon(device.gatt.connect(), 12000);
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
    beatAt = Date.now(); heartbeat = setInterval(beat, 300); tell('K'); tell('C' + flips); tell('A' + stepPace());
    if (again) { begin('R'); loadThings().catch(() => {}); return true; } // 고개는 끊기기 전 자리를 허브가 기억한다. 기본자세를 다시 묻지 않는다
    const away = Math.abs(saved.pan) > 3 || Math.abs(saved.nod - trim) > 3;
    el('carKeep').hidden = !away || canPose; el('poseA').hidden = el('poseB').hidden = !canPose; el('poseA').style.display = el('poseB').style.display = canPose ? 'grid' : 'none';
    if (canPose) { el('carZero').disabled = false; line('연결됐어요! 폰을 거치대에 꽂고 평평한 바닥에 놓은 다음 "기본자세 맞추기"를 눌러 주세요.'); part('B'); }
    else line(away ? `연결됐어요! 지난번엔 ${saved.pan < 0 ? '오른쪽' : '왼쪽'} ${Math.abs(saved.pan)}°, 위 ${saved.nod - trim}°였어요. 지금 정면인가요?` : '연결됐어요! 고개와 폰이 정면을 보고 있나요? (허브에 새 코드를 넣으면 기본자세를 맞춰 줄 수 있어요)');
    part('B');
    loadThings().catch(e => tellNote('물건 찾기 준비 안 됨: ' + e.message));
  } catch (e) {
    helloCame = null; drop(); log(e.name + ': ' + e.message);
    say1(e.name === 'NotFoundError' ? '허브를 고르지 않았어요. 허브가 켜져 있고 PC와 연결이 끊겨 있는지 봐 주세요.' : '연결하지 못했어요. 허브를 껐다 켜고 다시 해 주세요.');
  } finally { el('carLink').disabled = false; }
}
let beatAt = 0, busyAt = 0;
function beat() {
  if (!queue.length) tell('K');                              // 앞 신호가 밀려 있으면 새로 쌓지 않는다
  const t = Date.now(), late = t - beatAt; beatAt = t;
  if (late > 1500) { log(`폰이 ${(late / 1000).toFixed(1)}초 바빴음`); busyAt = t; } // 폰이 멈춰 있던 동안의 허브 소식은 아직 줄 서 있다. 끊긴 것으로 잘못 알지 않게 2초 더 기다린다
  if (on && t - now1.at > 3500 && t - busyAt > 2000) lost('허브 소식이 끊겼어요. 허브는 스스로 멈춰요.');
}
function drop() {
  clearInterval(heartbeat); heartbeat = 0; on = false; halt = true;
  if (following) { followOff(); robotFace.say(line1('link'), true); }
  try { robotFace.seek = robotFace.follow = null; } catch (e) {}
  moveDone?.({went:0, why:'link'});
  Object.assign(power, {mv:0, level:'', low:0, empty:false}); const d = device; control = null; device = null; queue.forEach(j => j.no(new Error('끊김'))); queue = [];
  if (d) { d.removeEventListener('gattserverdisconnected', onGone); try { d.gatt.disconnect(); } catch (e) {} }
  part('A');
}
function lost(why, pressed = false) {                         // pressed: 누가 허브 단추로 멈춘 것 같을 때. 스스로 다시 켜지 않는다
  const was = on && device; if (was) log(`끊김: 마지막 허브 소식 ${((Date.now() - now1.at) / 1000).toFixed(1)}초 전, 마지막 명령 ${lastTold || '-'}, 배터리 ${power.mv}mV, 줄 선 신호 ${queue.length}`);
  helloCame?.('gone'); drop(); say1(why); tellNote('탐사차: ' + why); if (was && !pressed) comeBack(was); else if (was) banner(LOST_TEXT);
}
/* 쓰던 중에 끊기면 화면에 크게 알리고, 목록 없이 같은 허브에 스스로 다시 잇는다. 끝내 안 되면 알림을 눌러 바로 허브를 고르게 한다.
   다시 이어지면 가만히 기다린다. 돌아다니던 중이었으면 map.js 가 이어 간다 */
const sign1 = document.createElement('button'); sign1.id = 'carGone'; sign1.hidden = true;
sign1.style.cssText = 'position:fixed;left:50%;top:14px;transform:translateX(-50%);z-index:60;width:min(92vw,620px);padding:16px 18px;border:0;border-radius:16px;background:#c62828;color:#fff;font:700 22px/1.35 system-ui,sans-serif;white-space:pre-line';
document.body.append(sign1);
function banner(text) { sign1.textContent = text; sign1.hidden = !text; sign1.style.display = text ? 'block' : 'none'; }
let backing = false, backAt = 0; const LOST_TEXT = '허브와 연결이 끊겼어요\n허브 불이 켜졌는지 보고 여기를 눌러 다시 연결해 주세요';
for (const k of ['pointerdown', 'touchstart', 'mousedown']) sign1.addEventListener(k, e => e.stopPropagation());
sign1.onclick = e => { e.stopPropagation(); if (backing) return; show('car'); rest(); box.hidden = false; connect(); };
async function comeBack(dev) {                               // 이어졌으면 true
  if (backing) return false; backing = true; let ok = false; const me = turnNo; let mine = me;
  try {
    for (let n = 1; n <= 8 && !ok; n++) {
      banner(`허브와 연결이 끊겼어요\n다시 연결하는 중이에요 (${n}번째)`);
      await sleep(Math.min(1500 * n, 8000)); if (turnNo !== mine || on) break;   // 그사이 사람이 직접 이었거나 끊었다
      ok = await connect(dev) === true; if (ok) backAt = Date.now(); if (turnNo === mine + 1) mine = turnNo; else if (!ok) break;
      log(`다시 연결 ${n}번째: ${ok ? '됨' : '안 됨'}`);
    }
  } finally {
    backing = false;
    if (ok || on) { banner('다시 연결됐어요!'); setTimeout(() => { if (on) banner(''); }, 3000); }
    else banner(turnNo === mine ? LOST_TEXT : '');
  }
  return ok || on;
}
/* 관제 화면의 "허브 다시 잇기" (12/25 사용자: 폰을 꺼내지 않고 허브 연결). 한 번 이었던 허브에만 잇는다. 앱을 새로 열었으면 브라우저가 기억하는 허브에서 찾는다 */
let lastHub = null;
async function rejoinHub() {
  if (on) return {ok:true, say:'허브가 이미 이어져 있어요.'}; if (backing) return {ok:true, say:'지금 허브를 다시 잇는 중이에요.'};
  let dev = lastHub; const id = (() => { try { return localStorage.getItem('dugiHub'); } catch (e) { return ''; } })();
  if (!dev && navigator.bluetooth?.getDevices) try { const list = await soon(navigator.bluetooth.getDevices(), 6000); dev = list.find(d => d.id === id) || (list.length === 1 ? list[0] : null); } catch (e) { log('기억하는 허브 묻기 실패: ' + e.message); }
  if (on || backing) return {ok:true, say:'지금 허브를 다시 잇는 중이에요.'}; if (!dev) return {ok:false, say:'두기 폰이 허브를 기억하지 못해요. 이번에는 두기 폰에서 허브를 이어 주세요.'};
  log('관제 화면에서 허브 다시 잇기를 누름');
  return await comeBack(dev) ? {ok:true, say:'허브가 다시 이어졌어요.'} : {ok:false, say:'허브를 못 찾았어요. 허브 불이 켜져 있는지 보고 다시 눌러 주세요.'};
}
/* 새 판 열기 (12/25 사용자: 폰을 꺼내 앱을 닫았다 열고 허브를 다시 잇는 것이 번거로움). handOver 는 새로 고치기 바로 전에 허브 프로그램을 끝내고 어느 허브였는지 적어 둔다.
   새로 열린 화면의 rejoin 이 목록 없이 같은 허브에 잇는다(Bluefy 3.2의 getDevices). 고개 자리는 허브가 기억하므로 기본자세를 다시 묻지 않는다. 안 되면 화면을 눌러 고르게 한다 */
const HAND = 'dugiHand', NEED_TAP = '새 판이 열렸어요\n여기를 눌러 허브를 다시 이어 주세요';
async function handOver() {
  if (!on || !device) return false;
  stopAll(); for (const from = Date.now(); now1.moving && Date.now() - from < 2500;) await sleep(50);
  await sleep(400);                                          // 허브가 멈춘 고개 자리를 적을 틈
  try { localStorage.setItem(HAND, JSON.stringify({id:device.id, at:Date.now(), pos:{...pos}, headSign, manual:window.yunaCar.manual || '', map:window.dugiMap?.keepSpot?.() || null})); } catch (e) { return false; }
  turnNo++; clearInterval(heartbeat); heartbeat = 0; on = false; log('새 판을 열려고 허브를 잠깐 놓음');
  await Promise.race([send([0], true).catch(() => {}), sleep(2000)]); await sleep(300); drop(); return true;
}
let stayPut = false;                                         // 새 판을 여는 동안 고개도 있던 자리에 둔다
async function rejoin() {
  let was = null; try { was = JSON.parse(localStorage.getItem(HAND)); localStorage.removeItem(HAND); } catch (e) {}
  if (!was || Date.now() - was.at > 120e3) return;
  if (!navigator.bluetooth?.getDevices) { log('이 브라우저는 허브를 기억하지 못함(getDevices 없음)'); return banner(NEED_TAP); }
  backing = stayPut = true; let mine = turnNo, ok = false;
  try {
    for (let n = 1; n <= 6 && !ok; n++) {
      banner(`새 판이 열렸어요\n허브를 스스로 다시 잇는 중이에요 (${n}번째)`);
      let list = []; try { list = await soon(navigator.bluetooth.getDevices(), 6000); } catch (e) { log('기억하는 허브 묻기 실패: ' + e.message); }
      const dev = list.find(d => d.id === was.id) || (list.length === 1 ? list[0] : null); if (turnNo !== mine || on) break;
      if (!dev) { log(`기억하는 허브 ${list.length}개, 쓰던 허브가 없음`); await sleep(1500); if (n > 2) break; continue; }
      ok = await connect(dev) === true; if (ok) backAt = Date.now(); else if (turnNo === mine + 1) { mine = turnNo; await sleep(1200 * n); } else break;
      log(`새 판에서 다시 잇기 ${n}번째: ${ok ? '됨' : '안 됨'}`);
    }
  } finally {
    backing = stayPut = false;
    if (ok && on) {                                          // 두기는 그 자리에 있었다. 자리와 수동을 그대로 이어받고, 새로 시킬 때까지 스스로 움직이지 않는다
      window.yunaCar.manual = was.manual || ''; for (const from = Date.now(); now1.heading === undefined && Date.now() - from < 1500;) await sleep(50);
      headSign = was.headSign || headSign; if (was.pos) Object.assign(pos, was.pos); window.yunaCar.handled = Date.now() + 1500; if (was.map) log(`새 판에서 ${window.dugiMap?.takeSpot?.(was.map) ? '있던 자리를 이어받음' : '자리는 다시 봐야 함'}`);
    }
    if (ok || on) { banner('새 판이 열리고 허브도 이어졌어요!'); setTimeout(() => { if (on) banner(''); }, 3000); } else if (turnNo === mine) banner(NEED_TAP);
  }
}
const onGone = () => lost('탐사차와 연결이 끊겼어요. 허브는 스스로 멈춰요.');
function begin(how) {
  tell(how); on = true; halt = false; now1.at = Date.now(); part('C');
  // "정면이에요"를 누르면 허브는 지금 높이를 0도로 새로 센다. 이미 맞춘 만큼 들려 있었으면 그만큼 뺀다
  if (how === 'Z' && canPose) { keepTrim(0); now1.pan = now1.nod = 0; }
  else if (how === 'Z') { const left = trim - saved.nod; keepTrim(left > 0 && left <= 20 ? left : 0); now1.pan = 0; now1.nod = -trim; } else Object.assign(now1, {pan:saved.pan, nod:saved.nod - trim});
  if (stayPut) { tell('P' + saved.pan); tell('N' + saved.nod); } else { tell('P0'); nodTo(0); }                                      // 한 번 움직이라고 해야 고개 모터가 힘을 주고 버틴다. 안 그러면 달릴 때 덜렁거린다
  lastHub = device; try { localStorage.setItem('dugiHub', device.id || ''); } catch (e) {}
  say1(canDrive ? '준비됐어요! 바닥에 놓고 바퀴부터 시험해 주세요.' : '고개만 움직일 수 있어요. 바퀴(F, B)와 거리 센서(E)를 봐 주세요.');
  robotFace.seek = seek; robotFace.follow = follow;
  if (canDrive) askTune().then(async t => {
    if (!t) return; let kept = null; try { kept = localStorage.getItem('dugiTune'); } catch (e) {}
    if (t.wheel === 45 && t.track === 150 && t.spin === 1) { // 허브가 맞춘 값을 모른다
      if (kept) { await askTune(kept); log('바퀴 값을 허브에 다시 넣음: ' + kept); } else say1('준비됐어요! 바퀴부터 맞춰 볼까요? 평평한 벽에서 1m쯤 앞에 벽을 보게 놓고 "바퀴 맞추기"를 눌러 주세요.');
    }
  });
}
let stopNo = 0;
function stopAll(own) { if (own !== true) stopNo++; halt = true; soloNo++; solo = false; followOff(); queue = queue.filter(j => j.bytes[0] !== 6); tell('X', true); }

/* ── 움직이기. 끝날 때까지 기다린다. 그만하라고 하면 곧바로 멈춘다 ── */
class Quit extends Error {}
class Late extends Error {}
let deadline = 0;                                            // 이때까지 못 끝내면 헤매지 말고 멈춘다. 0이면 한도 없음
let off = () => false;
function check() { if (!on || halt || off()) { if (on) stopAll(true); throw new Quit(on ? 'stop' : 'link'); } if (deadline && Date.now() > deadline) throw new Late('late'); }
async function pause(ms) { for (const from = Date.now(); Date.now() - from < ms; await sleep(40)) check(); check(); }
let gaze = 0;                                                // 찾아가는 동안 볼 높이. 창문은 조금 올려다본다
async function headTo(pan, nod = gaze) {
  nod = Math.min(nod, 45 - trim); check(); headStuck = false;
  tell('P' + Math.round(pan)); nodTo(nod);
  const from = Date.now(), there = () => Math.abs(now1.pan - pan) < 3 && Math.abs(now1.nod - nod) < 3;
  now1.still = 0; await pause(120);
  while (Date.now() - from < 9000 && !headStuck && (now1.at < from + 120 || !there() && (now1.still < 3 || Date.now() - from < 1200))) await pause(30); // 늦게 온 옛 소식에 속지 않게, 안 움직인다는 소식이 이어질 때만 멈춘 것으로 본다
  if (Math.abs(now1.pan - pan) >= 8) log(`고개가 ${Math.round(pan)}°까지 못 가고 ${Math.round(now1.pan)}°에서 멈춤${headStuck ? '(걸림)' : ''}`);
  if (headStuck && Math.abs(pan) - Math.abs(now1.pan) >= 8 && pan * now1.pan >= 0) badSide[Math.sign(pan)] = Date.now(); // 이쪽으로는 고개가 다 안 돈다
  return !headStuck && Math.abs(now1.pan - pan) < 8;
}
/* 몸 기준 pan 쪽을 본다. 고개가 걸리는 쪽은 고개를 정면에 두고 몸을 대신 돌린다(12/24 실물: 오른쪽 20도에서 거듭 걸림).
   leaned 는 그러느라 몸이 돌아가 있는 각도. 다 봤으면 lookTo(0) 으로 되돌리거나, stayTurned() 로 그 방향을 그대로 쓴다 */
let badSide = {}, leaned = 0;
const stayTurned = () => { const a = leaned; leaned = 0; return a; };
async function lookTo(pan, nod = gaze) {
  const bad = () => canGo() && Date.now() - (badSide[Math.sign(pan)] || 0) < 600e3;
  if (!bad() && !leaned) { if (await headTo(pan, nod) || !bad()) return; log(`고개가 ${pan > 0 ? '왼' : '오른'}쪽에서 걸려 몸을 대신 돌림`); }
  await headTo(0, nod); const to = bad() ? pan : 0, turn = to - leaned;
  if (Math.abs(turn) > 4) { const r = await rove('T', turn); leaned += r.went; }
  if (to !== pan) await headTo(pan, nod);
}
let facing1 = 0;                                             // 찾기 시작한 뒤로 몸이 돈 각도(왼쪽 +)
let skews = [];                                              // 곧게 가다가 몸이 틀어진 자리
async function wheel(kind, value, raw = false) {                          // D: 앞(+)뒤(-) mm, T: 왼쪽(+)오른쪽(-) 도
  check(); if (power.empty) return {went:0, why:'empty'};
  let got = null;
  for (const from = Date.now(); now1.moving && Date.now() - from < 1500;) await pause(30); // 고개가 다 멈춰야 허브가 달린다
  moveDone = r => { if (r.why === 'head' && !again) { again = true; setTimeout(() => { if (on && !halt) tell(kind + Math.round(value)); }, 500); } else got = r; };
  let again = false; const head0 = now1.heading, was = Math.abs(value) >= (kind === 'D' ? 80 : 25) ? sceneNow() : null, front0 = now1.front; tell(kind + Math.round(value));
  const push = kind === 'D' && value >= 250 ? slips() : null; let pushed = false, told2 = false;
  try {
    for (const from = Date.now(); !got && Date.now() - from < 16000;) {
      await pause(40);
      if (kind === 'T' && !told2 && head0 !== undefined && now1.moving && now1.at > from) { const d = turnTo(now1.heading - head0); if (Math.abs(d) > 25 && Math.abs(d) < 150) { told2 = true; signIs(Math.sign(d) * Math.sign(value)); } } // 180도를 돌면 끝난 뒤에는 어느 쪽으로 돌았는지 모르므로 도는 동안에 본다
      if (push && !pushed && now1.moving && now1.at > from && push(Math.abs(now1.went), now1.front)) { pushed = true; tell('X', true); }
    }
  } finally { moveDone = null; }
  if (pushed && got) { walked('D', Math.max(0, got.went - push.lost()), got.gyro || 0); return {...got, went:Math.max(0, got.went - push.lost()), why:'slip'}; }
  if (!got) { stopAll(); halt = false; return {went:0, why:'none'}; }
  if (was && ['ok', 'time'].includes(got.why) && await slipped(kind, got, was, front0)) { log(`헛돎: 허브가 잰 값 ${got.went}`); return {went:0, why:'slip'}; }
  /* 똑바로 가라고 했는데 몸이 많이 틀어졌다. 바퀴 방향이 거꾸로인지는 바퀴를 맞출 때(raw)만 따진다. 12/25 실물: 의자 곁에서 40cm를 가며 -44°, +74° 틀어진 것을
     고장으로 보고 "이리 와"를 그만뒀다. 자이로만큼 방향을 고쳐 적고 이어 간다. 같은 자리에서 세 번이면 걸린 것으로 보고 다른 쪽으로 나간다 */
  if (kind === 'D' && Math.abs(got.went) >= 60 && Math.abs(got.gyro || 0) > 35) {
    if (raw) { log(`몸이 ${Math.abs(got.gyro)}° 돌았음: 한쪽 바퀴가 거꾸로`); pos.th += got.gyro; return {...got, went:0, why:'wrong'}; }
    walked(kind, got.went, got.gyro); skews = skews.filter(q => Date.now() - q.at < 60e3 && Math.hypot(q.x - pos.x, q.y - pos.y) < 500); skews.push({x:pos.x, y:pos.y, at:Date.now()});
    log(`가다가 몸이 ${got.gyro > 0 ? '왼' : '오른'}쪽으로 ${Math.abs(got.gyro)}° 틀어짐: 방향을 고쳐 적음(이 자리에서 ${skews.length}번째)`);
    if (skews.length > 2 && value > 0) { skews = []; return {...got, why:'stuck'}; }
    return {...got, skew:true};
  }
  walked(kind, got.went);
  if (kind === 'T') { facing1 += got.went; if (Math.abs(got.went) >= 40 && head0 !== undefined && now1.heading !== undefined) { const at = now1.at; for (const from = Date.now(); now1.at <= at && Date.now() - from < 300;) await pause(20); const d = turnTo(now1.heading - head0); if (Math.abs(d) > 20 && Math.abs(got.went) < 170) signIs(Math.sign(d) * Math.sign(got.went)); } }
  return got;
}
/* 서지 않고 길게 달리기. mm만큼 가거나, 앞이 막히거나, steer 가 null 을 돌려줄 때까지. steer(간 거리)는 도는 속도(도/초, 왼쪽 +)를 돌려준다.
   허브의 V(따라가기) 명령이라 앞 45cm에서는 허브가 스스로 더 안 가고, 바닥 끝과 걸림도 허브가 멈춘다 */
let glideDone = null;
async function glide(mm, steer) {
  if (!canFollow) return wheel('D', Math.min(mm, 400));      // 옛 허브 코드
  check(); if (power.empty) return {went:0, why:'empty'};
  for (const from = Date.now(); now1.moving && Date.now() - from < 1500;) await pause(30);
  let got = null, near = false; glideDone = r => { got = r; };
  let speed = longPace(); const from = Date.now(), born = now1.at, bend = bent(), slip = slips(); let caught = false, sent = false;
  try {
    while (!got) {
      speed = longPace(); const went = now1.at > born && now1.moving ? Math.abs(now1.went) : 0, turn = steer ? steer(went) : 0;
      near = now1.front < 450 + speed * .25; if (near || turn === null || went > mm - (speed = longPace()) * .25 || Date.now() - from > mm / speed * 2000 + 3000) break;
      if (now1.moving && went > 60 && (bend(turn) || slip(went, now1.front))) { caught = true; break; }
      roll(speed, turn); sent = true; await pause(90);
    }
    if (!sent) return {went:0, why:near ? 'near' : 'ok', gyro:0};   // 달리기도 전에 막혔으면 허브가 알릴 것이 없으니 기다리지 않는다
    brake(); for (const at = Date.now(); !got && Date.now() - at < 1500;) await pause(30);
  } finally { glideDone = null; brake(); }
  if (!got) return {went:0, why:'none', gyro:0};
  if (caught && !jammed(got.why) && got.why !== 'edge') { const lost = Math.min(slip.lost(), Math.max(0, got.went)), a = pos.th * RAD; pos.x -= lost * Math.cos(a); pos.y -= lost * Math.sin(a); return {...got, went:got.went - lost, why:'slip'}; }
  return got.why === 'ok' && near ? {...got, why:'near'} : got.why === 'time' ? {...got, why:'ok'} : got;
}
/* 바퀴는 돌았는데 몸은 제자리인지. 허브는 바퀴가 멈춘 것(stuck)만 알아서 폰이 따로 본다.
   카메라 장면이 그대로이고, 앞까지의 거리(갈 때)나 자이로(돌 때)도 그대로일 때만 헛돈 것으로 본다. 벽처럼 밋밋한 장면이면 모른다 */
const tiny = document.createElement('canvas'), tg = tiny.getContext('2d', {willReadFrequently:true}); tiny.width = 64; tiny.height = 48;
function sceneNow() {                                        // 작은 흑백 장면. 밝기가 변해도 견줄 수 있게 평균과 퍼진 정도를 맞춘다
  if (!camera()) return null;
  tg.drawImage(video(), 0, 0, 64, 48);
  const d = tg.getImageData(0, 0, 64, 48).data, g = new Float32Array(64 * 48); let sum = 0, sq = 0;
  for (let i = 0; i < g.length; i++) { g[i] = d[i * 4] * .3 + d[i * 4 + 1] * .59 + d[i * 4 + 2] * .11; sum += g[i]; sq += g[i] * g[i]; }
  const mean = sum / g.length, dev = Math.sqrt(Math.max(0, sq / g.length - mean * mean));
  return dev < 12 ? null : g.map(x => (x - mean) / dev);
}
async function slipped(kind, got, was, front0) {
  if (Math.abs(got.went) < (kind === 'D' ? 80 : 25)) return false;
  if (kind === 'T' && (got.gyro === null || Math.abs(got.gyro) > 5)) return false; // 옛 허브 코드는 자이로 값을 안 보낸다
  const ended = Date.now(), v = video(), at = v.currentTime;
  while (Date.now() - ended < 900 && (now1.at < ended + 60 || v.currentTime < at + .15)) await pause(30);
  if (kind === 'D' && (front0 >= 1900 || Math.abs(front0 - now1.front) > Math.abs(got.went) * .3)) return false; // 앞이 멀리 트였으면 견줄 것이 없어 모른다
  const now = sceneNow(); if (!now) return false;
  const diff = was.reduce((a, x, i) => a + Math.abs(x - now[i]), 0) / now.length;
  log(`움직인 뒤 장면 차이 ${diff.toFixed(2)}`);
  return diff < SAME_SCENE;
}
const SAME_SCENE = .12, FAR_SCENE = .07, PUSHED = 160;       // PUSHED: 바퀴가 이만큼(mm) 돌았는데도 장면이 그대로이면 무엇을 밀고 있는 것이다. 12/25 실물: 소파를 7초 밀었다
const sceneGap = (a, b) => a.reduce((s, x, i) => s + Math.abs(x - b[i]), 0) / a.length;
/* 길게 달리는 중에 얇은 다리에 걸린 것을 알아챈다. 거리 센서에는 다리가 안 보이고, 허브는 바퀴가 멈춘 것만 안다.
   bent: 1초 안에 몸이 시킨 것보다 훨씬 많이 휙 돌았으면 한쪽이 걸린 것이다.
   slips: 바퀴가 16cm(1초쯤) 도는 동안 장면이 그대로이면 밀고 있는 것이다. 앞이 멀리 트이면 장면이 천천히 변하니 25cm까지 두 번 보고, 훨씬 똑같아야 그렇게 본다 */
let headSign = 0; try { headSign = Math.sign(+localStorage.getItem('dugiHeadSign')) || 0; } catch (e) {} // 허브를 다는 방향에 달린 것이라 남겨 둔다. 앱을 새로 열고 아직 안 돌았을 때도 곧게 가게
function signIs(v) { if (!v || v === headSign) return; headSign = v; log(`허브 방향 부호 ${v}`); try { localStorage.setItem('dugiHeadSign', v); } catch (e) {} }
//                                            // 허브 방향 값의 부호(왼쪽이 + 면 1). 제자리에서 크게 돌 때 알아낸다
function bent() {
  const past = []; let asked = 0, at = Date.now();
  return turn => {
    const t = Date.now(); asked += turn * (t - at) / 1000; at = t;
    if (!headSign || now1.heading === undefined) return false;
    past.push({t, h:now1.heading * headSign, asked}); while (t - past[0].t > 1000) past.shift();
    const went = turnTo(now1.heading * headSign - past[0].h), odd = went - (asked - past[0].asked); if (Math.abs(went) < Math.abs(asked - past[0].asked) + 32) return false; // 시킨 것보다 덜 돈 것은 걸린 것이 아니다. 12/25 실물: 폭신한 바닥에서 잘 가고 있는데 15~22° 차이로 세 번 물러났다
    log(`달리다가 몸이 ${odd > 0 ? '왼' : '오른'}쪽으로 ${Math.round(Math.abs(odd))}° 틀어짐`); return true;
  };
}
function slips() {
  let old = null, lost = 0, same = 0, tried = 0;             // old: 견주는 첫 장면. 그대로이면 바꾸지 않고 두어, 천천히 변하는 것과 정말 그대로인 것을 가른다
  const f = (went, front) => {
    if (Date.now() - tried < 350) return false; tried = Date.now();
    const now = sceneNow(); if (!now) { old = null; same = lost = 0; return false; }
    if (!old) { old = {now, front, went}; return false; }
    const moved = went - old.went, far = old.front >= 1900 || front >= 1900; if (moved < (far ? 125 : PUSHED) * (same + 1)) return false;
    const gap = sceneGap(old.now, now);
    if (!far && Math.abs(old.front - front) > moved * .3 || gap >= (far ? FAR_SCENE : SAME_SCENE)) { old = {now, front, went}; same = lost = 0; return false; }
    lost = moved; if (++same < (far ? 2 : 1)) return false;  // 앞이 트였으면(소파 밑, 유리) 거리로는 알 수 없으니 한 번 더 가 보고도 첫 장면 그대로여야 믿는다
    log(`밀고 있는데 장면이 그대로임 ${gap.toFixed(2)}`); return true;
  };
  f.lost = () => lost; return f;
}
const jammed = why => why === 'stuck' || why === 'slip';
/* 걸리거나 막혔을 때 뒤로 물러난다. 뒤에는 센서가 없어서 방금 앞으로 지나온 만큼(came) 안에서만, 15cm씩 나누어 간다.
   몸을 돌린 뒤라 지나온 길을 모르면 8cm까지만. 4cm 넘게 빠져나왔으면 true */
const BACK = 200; let came = 0, freed = [], lazy = [];
async function backOff(mm = BACK) {
  let left = Math.min(mm, Math.max(80, came)), moved = 0;
  while (left >= 30) {
    const r = await wheel('D', -Math.min(canFast ? 200 : 150, left)); moved += Math.max(0, -r.went); left -= canFast ? 200 : 150;
    if (!['ok', 'time'].includes(r.why)) break;
  }
  log(`뒤로 물러남 ${Math.round(moved / 10)}cm`); return moved >= 40;
}
/* 바퀴를 굴린다. 걸리거나 헛돌면 사용자가 정한 순서(12/24)대로 한다: 뒤로 물러나기 → 사진으로 무엇에 걸렸는지 보기 → 둘러보기 → 안 막힌 쪽으로 가기(getOut).
   그러고 나면 앞으로 가던 것은 앞이 막힌 것('near', freed)으로 알린다. moved: 트인 쪽으로 옮겨 섰는지, at: 걸렸던 자리에서 물러난 곳, again: 이 근처에서 몇 번째 걸렸는지.
   돌던 것은 한 번 더 돌아 본다. 못 빠져나오거나 90초 안에 여섯 번 넘게 걸리면 'stuck': 부른 쪽이 도와 달라고 한다 */
let tight = false;                                           // 문을 지나는 중. 옆으로 옮겨 서지 않고 부른 쪽이 다시 잰다
/* 이동 금지구역(map.js 의 평면도). 이쪽으로 몇 mm 까지 가도 되는지. 지도가 자리를 모르면 막지 않는다. 이미 안에 있으면 나올 수 있게 막지 않는다 */
const banAhead = (most, turn = 0) => { try { return Math.min(most, window.dugiMap?.banRoom?.(most, pos.th + turn) ?? most); } catch (e) { return most; } };
async function rove(kind, value, steer) {                    // G: 서지 않고 길게 앞으로
  if (kind !== 'T' && value > 0) {
    const want = kind === 'G' ? Math.min(value, 6000) : value, free = banAhead(want + 40);
    if (free < want) { if (free < 80) { log('금지구역 앞이라 섬'); return {went:0, why:'near', ban:true}; } value = free; } else value = want;
  }
  const head0 = now1.heading; let r = kind === 'G' ? await glide(value, steer) : await wheel(kind, value);
  if (kind === 'T' && Math.abs(r.went) >= 20 && !tuneCame) { // 돌 때 한쪽 바퀴만 돌았는지. 허브는 자이로만 맞으면 다 돈 것으로 안다
    const t = await askTune(), [l, m] = t ? [Math.abs(t.left), Math.abs(t.right)] : [1, 1];
    if (Math.min(l, m) < Math.max(l, m) * .6) {              // 한쪽이 버티고 있다. 조금 물러나 자리를 바꾸고, 1분 안에 세 번이면 그만하고 말한다
      log(`${l < m ? '왼' : '오른'}쪽 바퀴가 덜 돎: 왼 ${l}°, 오른 ${m}°`); lazy = lazy.filter(t => Date.now() - t < 60e3); lazy.push(Date.now());
      if (lazy.length >= 3) { lazy = []; if (window.yunaCar.roaming) return {...r, why:'stuck'}; stopAll(); robotFace.say(line1('lazy'), true); check(); } // 돌아다니는 중이면 map.js 가 빠져나올 길을 찾는다
      if (['ok', 'time'].includes(r.why)) await wheel('D', -50);
    }
  }
  if (r.skew && value > 0 && ['ok', 'time', 'near'].includes(r.why)) { await wheel('D', -60); return r; } // 옆의 다리에 스쳤을 수 있다. 조금 물러나면 부른 쪽이 다시 방향을 맞춘다
  if (kind === 'T' && r.why === 'edge') {
    const did = r.went; if (!await offEdge(Math.sign(value))) return {...r, why:'stuck'};
    r = await wheel('T', value - did); r = {...r, went:r.went + did};
  }
  if (kind === 'D' && value < 0 && jammed(r.why) && await seesEdge()) return await offEdge(1) ? {...r, went:0, why:'ok'} : {...r, why:'stuck'};
  if (!jammed(r.why)) return r;
  const went = r.went; log(`걸림(${kind}${Math.round(value)}): ${r.why === 'slip' ? '헛돎' : '바퀴가 안 돎'}`);
  const side = kind === 'T' ? 0 : caughtSide(r, head0);
  freed = freed.filter(t => Date.now() - t < 90e3);
  if (kind === 'D' && value < 0 || freed.length >= 6 || !await backOff() && !await wriggle(side)) return {...r, why:'stuck'};
  freed.push(Date.now());
  if (kind !== 'T') {
    if (tight) { robotFace.say(line1('freed'), true); return {...r, went:0, why:'near', freed:true}; }
    return {...r, went:0, why:'near', freed:true, ...await getOut(side)};
  }
  r = await wheel(kind, value - went); return jammed(r.why) ? {...r, why:'stuck'} : {...r, went:r.went + went, freed:true};
}

// 어느 쪽이 걸렸는지: 걸린 쪽 궤도가 뒤처져 몸이 그쪽으로 돈다. 왼쪽 1, 오른쪽 -1, 모르면 0
function caughtSide(r, head0) {
  const turned = headSign && head0 !== undefined && now1.heading !== undefined ? turnTo(now1.heading - head0) * headSign : r.why === 'stuck' ? r.gyro || 0 : 0;
  return Math.abs(turned) >= 4 && Math.abs(turned) < 90 ? Math.sign(turned) : 0;
}
// 곧장 뒤로 못 빠질 때: 몸을 조금 비틀고 다시 물러나 본다
async function wriggle(side) {
  for (const way of side ? [-side, side] : [1, -1]) { const r = await wheel('T', 20 * way); log(`몸을 비틀어 봄 ${Math.round(r.went)}°`); if (await backOff()) return true; }
  return false;
}
/* 바닥 센서가 계속 "바닥 끝"으로 읽으면 허브는 앞으로 가기도 돌기도 거절한다(12/24 실물: 20초 동안 9번). 뒤로도 헛돌면 남는 움직임이 없다.
   먼저 뒤로 물러나고, 그래도 어두우면 끝 보기를 잠깐 끄고 제자리에서 조금씩 비틀며 뒤로 빠진다. 그동안 앞으로는 가지 않고, 끝나면 꼭 다시 켠다 */
const seesEdge = async () => { const at = Date.now(); while (now1.at < at + 150 && Date.now() - at < 800) await pause(30); return gateNow > 0 && now1.floor >= 0 && now1.floor < gateNow; };
async function offEdge(way) {
  if (!await seesEdge()) return true;
  log(`바닥이 계속 어두움(${now1.floor}, 기준 ${gateNow}): 뒤로 빠져 봄`); await backOff(); if (!await seesEdge()) return true;
  const gate = gateNow;
  for (const turn of [25 * way, -25 * way, -30 * way, 50 * way]) {
    let r; try { tell('G0'); r = await wheel('T', turn); } finally { if (on) tell('G' + gate); }
    const b = await wheel('D', -80); log(`비틀며 뒤로: ${Math.round(r.went)}°, ${Math.round(-b.went / 10)}cm`);
    if (!await seesEdge()) { log('바닥이 다시 보임'); return true; }
  }
  log('바닥이 계속 어두워서 못 빠져나옴'); return false;
}
let jams = [];                                               // 걸렸던 자리 {x, y, at}
const NEARBY = new Set(['의자', '탁자', '소파', '침대', '사람', '화분', '가방', '여행 가방', '자전거', '강아지', '고양이']); // 거리 센서가 놓치기 쉬운, 다리나 틈이 있는 것
async function getOut(side) {
  const at = {...pos}, a = pos.th * RAD, h = pos.th; at.x -= 70 * side * Math.sin(a); at.y += 70 * side * Math.cos(a);
  jams = jams.filter(j => Date.now() - j.at < 180e3); const again = jams.filter(j => Math.hypot(j.x - at.x, j.y - at.y) < 1000).length + 1; jams.push({x:at.x, y:at.y, at:Date.now()});
  // 1. 무엇에 걸렸는지. 폰이 먼저 보고, 모르면 사진을 보내 놓고 대답이 오는 동안 둘러본다. 사람이 보이면 사진은 안 보낸다
  let by = null, asked = null; const net = new AbortController(), found = () => ({at, again, by, side:side > 0 ? 'left' : side < 0 ? 'right' : 'front', what:by?.name || ''});
  try {
    if (camera()) {
      if (Math.abs(now1.pan) > 4) await headTo(0, now1.nod);
      by = await blocker(); if (!by && things) await ready(50);
      if (!by?.sure && !(things && (await detect()).some(d => d.k === 'person' && d.score > .3))) asked = askWhat(copyOf(768), net, '사진은 바닥을 달리는 작은 로봇이 앞을 본 거야. 방금 앞으로 가다가 바퀴가 무엇에 걸려서 조금 물러났어. 무엇에 걸렸을지와 그것이 사진의 어느 쪽인지 답해. 예: 의자 다리, 왼쪽 / 탁자 다리, 오른쪽 / 전선, 가운데. 이것만 짧게 말해.');
    }
    if (!side && by && Math.abs(by.angle) > 6) side = Math.sign(by.angle);
    // 2. 둘러보기. 걸린 쪽의 반대부터. 다리는 거리 센서에 안 보이니 카메라에 가까운 가구가 보이는 쪽은 덜 고른다
    const seen = [], look = async to => {
      await turnBody(turnTo(h + to - pos.th)); const free = await open2(); let what = '';
      if (things && camera()) { await ready(150); const d = (await detect()).filter(d => NEARBY.has(NAMES1[d.k]) && d.score > .4 && Math.abs(d.angle) < 22 && d.far(NAMES1[d.k] === '사람' ? 1500 : 850) < 1300)[0]; what = d ? NAMES1[d.k] : ''; }
      seen.push({to, free, what}); log(`둘러봄 ${to > 0 ? '왼쪽' : '오른쪽'} ${Math.abs(to)}°: ${free >= 2000 ? '트임' : Math.round(free / 10) + 'cm'}${what ? ', ' + what + ' 보임' : ''}`);
    };
    const first = side ? -side : 1; await look(60 * first); await look(-60 * first);
    if (asked) { for (const from = Date.now(); !asked.said && Date.now() - from < 2500;) await pause(50); const said = asked.said || '', name = said.split(/[,/]/)[0].replace(/(이|에)?\s*(왼쪽|오른쪽|가운데).*$/, '').trim(); if (name && name.length <= 10 && !/모르|몰라|없/.test(name)) by = {name, angle:0, sure:true}; if (!side) side = /왼쪽/.test(said) ? 1 : /오른쪽/.test(said) ? -1 : 0; }
    log(`걸린 까닭: ${by ? by.name + (by.sure ? '' : '?') : '모름'}, ${side > 0 ? '왼쪽이 걸림' : side < 0 ? '오른쪽이 걸림' : '어느 쪽인지 모름'}${again > 1 ? `, 이 근처에서 ${again}번째` : ''}`);
    // 3. 안 막힌 쪽 고르기. 둘 다 좁으면 더 옆과 뒤도 본다
    const worth = s => Math.min(s.free, 1500) * (s.what ? .5 : 1) * (side && Math.sign(s.to) === side && Math.abs(s.to) < 100 ? .6 : 1), open = () => seen.filter(s => !s.bad && s.free >= 600).sort((x, y) => worth(y) - worth(x));
    if (!open().length || worth(open()[0]) < 500) { await look(-115 * first); if (!open().length || worth(open()[0]) < 500) { await look(115 * first); if (!open().length) await look(180); } }
    let told = false;
    for (let i = 0; i < 3; i++) {
      const to = open()[0]; if (!to) break;
      await turnBody(turnTo(h + to.to - pos.th)); const free = await open2(); if (free < 500) { to.bad = true; continue; }
      const way = Math.abs(to.to) > 150 ? '뒤' : to.to > 0 ? '왼쪽' : '오른쪽'; log(`${way} ${Math.abs(to.to)}°로 감`);
      if (!told) { told = true; robotFace.say(by?.sure && by.name !== '사람' ? `${by.name}에 걸렸어요. ${way}으로 가 볼게요!`.replace('뒤으로', '뒤로') : line1('freed'), true); }
      // 4. 그쪽으로 가기. 같은 곳에서 거듭 걸리면 더 멀리 떠난다
      let gone = 0, bad = false;
      for (let n = 0; n < (again > 2 ? 3 : 1) && !bad; n++) { const r = await wheel('D', Math.min(clamp(now1.front - 280, 100, 400), Math.max(40, banAhead(440) - 40))); gone += Math.max(0, r.went); if (r.why === 'edge') { await wheel('D', -100); bad = true; } else if (jammed(r.why)) { log('그쪽도 걸림'); if (!await backOff()) return {why:'stuck'}; bad = true; } else if (r.why !== 'ok') break; }
      if (gone >= 120 && !bad) return {moved:true, ...found()};
      to.bad = true;
    }
    log('둘러봐도 트인 쪽이 없음'); return {moved:false, ...found()};
  } catch (e) { if (e instanceof Bad) return jammed(e.message) ? {why:'stuck'} : {moved:false, ...found()}; throw e; } finally { net.abort(); }
}
/* 옮겨 선 뒤: 걸렸던 것을 옆에 두고 처음 가던 방향(way)으로 나란히 지나간다. 바로 목표로 꺾으면 같은 다리에 또 걸린다 */
async function passBy(way, far = 350) {
  await turnBody(turnTo(way - pos.th)); if (await open2() < 450) return {why:'near', went:0};
  return rove('D', clamp(far, 100, 400));
}

/* ── 막힌 길 돌아가기 ──
   거리 센서는 몸 앞에 하나뿐이라 몸을 돌려 옆을 잰다. 바퀴와 자이로로 어림한 자리(pos)로 가던 곳을 잊지 않는다.
   goal 쪽이 막히면 50도, 90도로 비켜 보고, 다시 goal 을 보았을 때 앞이 트이면 'ok'. 한쪽이 다 막히면 반대쪽을 본다.
   길이 없으면 'noway'. 그때는 backTrack() 으로 왔던 자리(trail)를 거꾸로 밟아 돌아간다 */
const RAD = Math.PI / 180, pos = {x:0, y:0, th:0}; let trail = [];
const newTrail = () => { trail = [{x:pos.x, y:pos.y}]; };
function walked(kind, went, turn = 0) {                      // 몸의 자리를 고쳐 적는다. V(따라가기)는 돈 각도의 반쯤 방향으로 갔다고 본다
  if (kind === 'T') { pos.th += went; if (Math.abs(went) > 20) came = 0; return; } // 돈 뒤에는 뒤쪽이 지나온 길이 아니다
  came = Math.abs(turn) > 20 ? 0 : clamp(came + went, 0, 600);
  const a = (pos.th + turn / 2) * Math.PI / 180; pos.x += went * Math.cos(a); pos.y += went * Math.sin(a); pos.th += turn;
  if (Math.abs(went) > 60) trail.push({x:pos.x, y:pos.y}); if (trail.length > 60) trail.splice(1, 1);
}
const placeAt = (angle, far) => { const a = (pos.th + angle) * Math.PI / 180; return {x:pos.x + far * Math.cos(a), y:pos.y + far * Math.sin(a)}; };
const wayTo = g => ({angle:turnTo(Math.atan2(g.y - pos.y, g.x - pos.x) * 180 / Math.PI - pos.th), far:Math.hypot(g.x - pos.x, g.y - pos.y)});
class Bad extends Error {}
async function turnBody(angle) {
  if (Math.abs(angle) < 5) return;
  const r = await rove('T', angle); if (!['ok', 'time'].includes(r.why)) throw new Bad(r.why);
}
// 앞이 얼마나 트였는지. 금지구역도 벽처럼 친다. 벽까지 재어 자리를 맞추는 일에는 room()을 그대로 쓴다
const open2 = async () => { const d = await room(); return Math.min(d, banAhead(2000)); };
async function room() {                                      // 멈춘 뒤 새로 잰 앞 거리. 두 번 재어 가까운 쪽을 믿는다
  let least = 2000;
  for (let i = 0; i < 2; i++) { const at = now1.at, from = Date.now(); while (now1.at <= at && Date.now() - from < 700) await pause(30); if (i || now1.at > at) least = Math.min(least, now1.front); }
  return least;
}
const NAMES1 = {person:'사람', chair:'의자', couch:'소파', bed:'침대', 'dining table':'탁자', backpack:'가방', handbag:'가방', suitcase:'여행 가방', bottle:'병', cup:'컵', book:'책', 'potted plant':'화분', 'teddy bear':'인형', 'sports ball':'공', cat:'고양이', dog:'강아지', bicycle:'자전거', refrigerator:'냉장고', tv:'텔레비전', laptop:'노트북', vase:'꽃병', umbrella:'우산', skateboard:'스케이트보드', bench:'의자', toilet:'변기', sink:'세면대', oven:'오븐', bowl:'그릇', box:'상자'};
// 무엇이 막았는지 폰 안에서 본다: {name, angle}. 모르면 null. 조금 물러난 뒤에 불러야 넓게 보인다
async function blocker() {
  if (!things || !camera()) return null;
  await ready(250); const all = (await detect()).filter(d => NAMES1[d.k] && d.score > .4 && Math.abs(d.angle) < 25).sort((a, b) => b.score - a.score)[0];
  return all ? {name:NAMES1[all.k], angle:all.angle, sure:all.score > .6} : null;
}
const ga1 = w => { const c = w.charCodeAt(w.length - 1) - 0xAC00; return w + (c >= 0 && c % 28 ? '이' : '가'); };
// 막히면 먼저 뒤로 물러나 무엇이 막았는지 보고 말한 뒤(speak) 돌아간다. what: 이미 아는 이름
async function around(goal, speak = null, what = '', hops = 8) { // hops: 몇 번까지 비켜 볼지
  const ahead0 = pos.th + wayTo(goal).angle;
  if (now1.front < 450) await backOff();
  await turnBody(turnTo(ahead0 - pos.th)).catch(e => { if (!(e instanceof Bad)) throw e; });
  const by = what ? {name:what, angle:0, sure:true} : await blocker().then(b => b?.name === '사람' && !finding ? null : b, e => { if (e instanceof Quit) throw e; return null; }); // 따라가는 중에 보이는 사람은 막은 것이 아니라 가려는 곳이다
  log(`막은 것: ${by ? by.name + (by.sure ? '' : '?') + (by.angle ? ` ${Math.round(by.angle)}°` : '') : '모름'}, 앞 ${Math.round(now1.front / 10)}cm`);
  if (by?.sure && by.name === '사람') {                                 // 사람은 비켜 줄 수 있으니 잠깐 기다린다
    speak?.('앞에 누가 있네요. 조금만 비켜 줄래요?'); for (const from = Date.now(); Date.now() - from < 5000;) { await pause(300); if (await open2() > 700) return 'ok'; }
  } else speak?.(by?.sure ? `${ga1(by.name)} 길을 막았네요. 돌아서 가 볼게요!` : line1('detour'));
  let side = wayTo(goal).angle < 0 ? -1 : 1, switched = false; const ahead1 = pos.th + wayTo(goal).angle, start = {...pos};
  if (by && Math.abs(by.angle) > 5 && Math.abs(wayTo(goal).angle) < 15) side = by.angle > 0 ? -1 : 1; // 막은 것이 덜 튀어나온 쪽부터
  log(`막힘: 돌아갈 길 찾기, 남은 거리 ${Math.round(wayTo(goal).far / 10)}cm`);
  try {
    for (let hop = 0; hop < hops; hop++) {
      let moved = false;
      for (const lean of [50, 90]) {
        await turnBody(turnTo(wayTo(goal).angle + lean * side));
        const free = await open2(); log(`${side > 0 ? '왼쪽' : '오른쪽'} ${lean}°: ${free >= 2000 ? '트임' : Math.round(free / 10) + 'cm'}`);
        if (free < 650) continue;
        const r = await rove('D', 400); if (r.why === 'edge') { await rove('D', -100); continue; } if (!['ok', 'near', 'time'].includes(r.why)) return r.why;
        if (r.went > 120) { moved = true; break; }
      }
      if (!moved) { if (switched) return 'noway'; switched = true; side = -side; continue; }
      // 비킨 자리에서 바로 goal 로 꺾으면 모서리에 몸이 닿는다. 먼저 처음 가던 방향으로 나란히 지나간다
      const a = ahead1 * RAD, done = (pos.x - start.x) * Math.cos(a) + (pos.y - start.y) * Math.sin(a), rest = (goal.x - start.x) * Math.cos(a) + (goal.y - start.y) * Math.sin(a) - done - 250;
      if (rest > 80) {
        await turnBody(turnTo(ahead1 - pos.th)); if (await open2() < 450) continue;
        const r = await rove('D', Math.min(400, rest)); if (r.why === 'edge') { await rove('D', -100); continue; } if (!['ok', 'near', 'time'].includes(r.why)) return r.why;
      }
      const w = wayTo(goal); await turnBody(w.angle);
      if (await open2() > Math.min(700, Math.max(300, w.far - 150))) { log('돌아왔음, 다시 앞으로'); return 'ok'; }
    }
    return 'noway';
  } catch (e) { if (e instanceof Bad) return e.message; throw e; }
}
async function backTrack() {
  const path = trail.slice(0, -1).reverse(); log(`돌아가기: ${path.length}곳`);
  try {
    for (const p of path) for (let i = 0; i < 12; i++) {
      const w = wayTo(p); if (w.far < 150) break;
      await turnBody(w.angle);
      const r = await rove('D', clamp(w.far, 40, 400)); if (!['ok', 'time'].includes(r.why)) return r.why;
    }
    return 'ok';
  } catch (e) { if (e instanceof Bad) return e.message; throw e; } finally { newTrail(); }
}

/* ── 바퀴 맞추기 ──
   평평한 벽을 보고 앞뒤로 움직여, 거리 센서로 잰 거리와 바퀴가 돈 각도로 바퀴 지름을 구한다.
   그다음 한 바퀴를 돌아 카메라 장면이 처음과 얼마나 어긋났는지로 자이로를, 바퀴가 돈 각도로 궤도 사이를 구한다.
   값은 허브가 저장하고(W 명령) 폰에도 하나 남긴다. 새 허브 코드가 있어야 한다 */
let tune = null, tuneCame = null, lastTest = '';
async function askTune(values = '') {                        // 마지막 움직임의 값과 지금 쓰는 값. 옛 허브 코드면 null
  const got = new Promise(ok => { tuneCame = ok; }); tell('W' + values);
  return Promise.race([got, sleep(1500).then(() => null)]).finally(() => { tuneCame = null; });
}
async function setTune(wheel, track, spin) {
  const v = [wheel * 10, track * 10, spin * 1000].map(Math.round).join(','), t = await askTune(v);
  if (!t || [t.wheel * 10, t.track * 10, t.spin * 1000].map(Math.round).join(',') !== v) return false;
  try { localStorage.setItem('dugiTune', v); } catch (e) {} log(`바퀴 값: 지름 ${t.wheel}mm, 궤도 ${t.track}mm, 자이로 ${t.spin}`); return true;
}
const middle = a => [...a].sort((x, y) => x - y)[a.length >> 1];
async function wallFar() {                                   // 멈춘 뒤 새로 잰 다섯 번의 가운데 값(mm)
  await pause(300); const all = [];
  for (let at = now1.at, from = Date.now(); all.length < 5 && Date.now() - from < 4000; await pause(30)) if (now1.at > at) { at = now1.at; all.push(now1.front); }
  return all.length ? middle(all) : 2000;
}
const WIDE = 160, strip = document.createElement('canvas'), wg = strip.getContext('2d', {willReadFrequently:true}); strip.width = WIDE; strip.height = 24;
function stripNow() {                                        // 옆으로 어긋난 정도를 잴 가로로 긴 흑백 장면
  if (!camera()) return null;
  wg.drawImage(video(), 0, 0, WIDE, 24); const d = wg.getImageData(0, 0, WIDE, 24).data;
  return Float32Array.from({length:WIDE * 24}, (_, i) => d[i * 4] * .3 + d[i * 4 + 1] * .59 + d[i * 4 + 2] * .11);
}
function shiftOf(a, b) {                                     // b 가 a 보다 오른쪽으로 몇 칸 갔는지. 장면이 밋밋하거나 안 닮았으면 null
  const like = s => {
    let n = 0, x = 0, y = 0, xx = 0, yy = 0, xy = 0;
    for (let row = 0; row < 24; row++) for (let c = Math.max(0, -s); c < Math.min(WIDE, WIDE - s); c++) { const p = a[row * WIDE + c], q = b[row * WIDE + c + s]; n++; x += p; y += q; xx += p * p; yy += q * q; xy += p * q; }
    const va = xx / n - x * x / n / n, vb = yy / n - y * y / n / n; return va < 60 || vb < 60 ? -1 : (xy / n - x * y / n / n) / Math.sqrt(va * vb);
  };
  let best = 0, top = -1; for (let s = -60; s <= 60; s++) { const v = like(s); if (v > top) { top = v; best = s; } }
  log(`한 바퀴 뒤 장면: ${best}칸, 닮은 정도 ${top.toFixed(2)}`); return top < .6 || Math.abs(best) > 57 ? null : best;
}
// 바퀴 방향 맞추기: 10cm만 뒤로 가 보고(뒤로 갈 때는 거리 센서가 막지 않는다) 몸이 돌면 한쪽을, 벽에 가까워지면 양쪽을 뒤집는다. 고쳤으면 true
async function fixWheels(far) {
  const other = c => c === '1' ? '0' : '1', first = flips, both = f => other(f[0]) + other(f[1]);
  const back1 = async () => { const r = await wheel('D', -100, true); if (!['ok', 'time', 'wrong'].includes(r.why)) throw new Bad(r.why); return r.why === 'wrong'; };
  let fixed = false;
  if (await back1()) {
    setFlips(both(first)); await back1();                    // 양쪽을 다 뒤집어 뒤로 가면 돈 만큼 되돌아와 다시 벽을 본다
    setFlips(other(first[0]) + first[1]); fixed = true; far = await wallFar();
    if (await back1()) throw new Bad('wrong');
  }
  if (await wallFar() < far - 40) { setFlips(both(flips)); fixed = true; await back1(); } else await wheel('D', 100);
  if (fixed) log(`바퀴 방향을 바꿈: ${first} → ${flips}`);
  return fixed;
}
async function calibrate() {                                 // 끝나면 할 말
  const old = await askTune(); if (!old) return line1('tuneOld');
  await headTo(0, 0); let far = await wallFar();
  if (far < 600 || far > 1500) return line1('tuneWall');
  robotFace.say(line1('tuneGo'), true); newTrail();
  let fixed = false; const sizes = [], move = async (kind, value) => { const r = await wheel(kind, value); if (!['ok', 'near', 'time'].includes(r.why)) throw new Bad(r.why); await pause(500); const t = await askTune(); if (!t) throw new Bad('link'); return t; };
  try {
    fixed = await fixWheels(far); far = await wallFar();
    for (const mm of [300, -150, -150, 300, -150, -150]) {
      const t = await move('D', mm), next = await wallFar(), deg = Math.abs(t.left + t.right) / 2;
      if (next < 1900 && deg > 60) { sizes.push(Math.abs(far - next) / deg * 360 / Math.PI); log(`벽까지 ${far} → ${next}mm, 바퀴 ${Math.round(deg)}°: 지름 ${sizes.at(-1).toFixed(1)}`); }
      far = next;
    }
    const mid = sizes.length ? middle(sizes) : 0, good = sizes.filter(x => Math.abs(x - mid) < mid * .08), wheel = good.reduce((a, x) => a + x, 0) / good.length;
    if (good.length < 4 || wheel < 30 || wheel > 90) { log(`잰 지름: ${sizes.map(x => x.toFixed(0)).join(' ')}`); return (fixed ? '거꾸로 돌던 바퀴는 고쳤어요. 그런데 ' : '') + line1('tuneBad'); }
    // 벽은 밋밋하므로 방 쪽을 보고 한 바퀴 돈다
    await move('T', 180); await pause(500); const from = stripNow(); let deg = 0, gyro = 0;
    for (let i = 0; i < 2; i++) { const t = await move('T', 180); deg += Math.abs(t.right - t.left) / 2; gyro += t.gyro; }
    await pause(500); const to = stripNow(), off = from && to ? shiftOf(from, to) : null;
    let spin = old.spin;
    if (off !== null && gyro > 300) { const s = (360 - angleOf(off / WIDE * 2)) / gyro; log(`자이로 ${gyro.toFixed(1)}°, 실제 ${(s * gyro).toFixed(1)}°`); if (s > .93 && s < 1.07) spin = s; }
    const track = gyro > 300 ? deg * wheel / (gyro * spin) : 0, ok = track > 100 && track < 260;
    if (!await setTune(wheel, ok ? track : old.track, spin)) return line1('tuneBad');
    await rove('T', 180);
    return (fixed ? '바퀴가 거꾸로 돌고 있어서 고쳤어요! ' : '') + line1(ok ? 'tuned' : 'tunedHalf') + (wheel > 47 ? ' 제 바퀴가 생각보다 컸어요.' : wheel < 43 ? ' 제 바퀴가 생각보다 작았어요.' : '');
  } catch (e) { if (e instanceof Bad) return trouble(e.message, line1('tuneBad')); throw e; }
}
// 자로 잰 값 넣기: 바로 앞에 누른 "앞 20cm"나 "왼쪽 90°"에서 실제로 움직인 값(cm 또는 도)
async function tuneByHand(real) {
  const t = await askTune(); if (!t) return line1('tuneOld');
  if (!lastTest || !(real > 0)) return '"앞 20cm"나 "왼쪽 90°"를 누르고, 실제로 움직인 만큼 숫자를 적어 주세요.';
  let {wheel, track, spin} = t;
  if (lastTest === 'D') wheel = real * 10 / (Math.abs(t.left + t.right) / 2) * 360 / Math.PI;
  else { spin = real / t.gyro; track = Math.abs(t.right - t.left) / 2 * wheel / real; }
  const fine = wheel > 30 && wheel < 90 && track > 80 && track < 300 && spin > .9 && spin < 1.1;
  const kind = lastTest; if (!fine || !await setTune(wheel, track, spin)) return '숫자가 너무 달라요. 다시 재 보거나 바퀴 연결을 봐 주세요.';
  lastTest = ''; return kind === 'D' ? '거리를 맞췄어요! 다시 "앞 20cm"를 눌러 재 보세요.' : '각도를 맞췄어요! 다시 "왼쪽 90°"를 눌러 재 보세요.';
}

/* ── 폰 안에서 흔한 물건 찾기 ── */
const THINGS = [                                             // [부르는 말, 아는 물건 이름, 대략 키(mm)]
  [/병(?!원|아리)|페트|음료수|생수|콜라|사이다/, 'bottle', 220], [/컵|머그|잔(?=[을이 ]|$)/, 'cup', 100],
  [/곰\s*인형|테디/, 'teddy bear', 250], [/공(?=[을이 ]|$)|축구공|농구공/, 'sports ball', 200],
  [/의자/, 'chair', 850], [/가방|배낭/, 'backpack', 400], [/화분/, 'potted plant', 350], [/그릇/, 'bowl', 80],
  [/바나나/, 'banana', 100], [/사과/, 'apple', 80], [/오렌지|귤/, 'orange', 70], [/강아지/, 'dog', 350], [/고양이/, 'cat', 250],
  [/소파|쇼파/, 'couch', 800], [/침대/, 'bed', 600], [/텔레비전|티비|tv/i, 'tv', 600], [/냉장고/, 'refrigerator', 1700], [/식탁|책상|테이블|탁자/, 'dining table', 730]
];
const TALLS = [[/기타|우쿨렐레/, 1000], [/피아노/, 1000], [/책장|책꽂이|옷장/, 1800], [/선풍기/, 900], [/청소기/, 1000], [/자전거/, 1000], [/스탠드/, 1400], [/휴지통|쓰레기통/, 350]]; // 폰이 모르는 물건은 사진으로 찾는다. 대략 키(mm)를 알면 거리를 어림한다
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
// 지금 장면에 보이는 것 모두. map.js 가 눈표로 쓴다. angle 은 카메라 가운데에서 왼쪽이 +, far(키 mm)는 거리 어림, tint 는 노란색일 때만
async function detect() {
  if (!things || !camera()) return [];
  const v = video(), k = Math.min(1, 640 / Math.max(v.videoWidth, v.videoHeight)); shot.width = Math.round(v.videoWidth * k); shot.height = Math.round(v.videoHeight * k); sg1.drawImage(v, 0, 0, shot.width, shot.height);
  await sleep(15); check();
  const at = now1.pan + leaned, f0 = person.here && box0 && Date.now() - seenAt < 700 ? {x:(box0.x + box0.w / 2) / v.videoWidth, y:(box0.y + box0.h / 2) / v.videoHeight, far:person.dist, id:familyId(person.who)} : null;
  const all = things.detect(shot).detections.map(d => {
    const b = d.boundingBox, x0 = Math.max(0, Math.round(b.originX + b.width * .25)), y0 = Math.max(0, Math.round(b.originY + b.height * .25)), w = Math.max(1, Math.min(shot.width - x0, Math.round(b.width / 2))), h = Math.max(1, Math.min(shot.height - y0, Math.round(b.height / 2)));
    const px = sg1.getImageData(x0, y0, w, h).data; let yellow = 0, all = 0;
    for (let i = 0; i < px.length; i += 16) { const [r, g, u] = [px[i], px[i + 1], px[i + 2]], top = Math.max(r, g, u), gap = top - Math.min(r, g, u); all++; if (top > 70 && gap > top * .4 && u < g && r >= g * .95 && g > r * .62) yellow++; }
    return {k:d.categories[0].categoryName, score:d.categories[0].score, angle:angleOf((b.originX + b.width / 2) / shot.width * 2 - 1), far:tall => farOf(b.height / k, tall), low:(b.originY + b.height) / shot.height, top:b.originY / shot.height, tint:yellow > all * .45 ? 'yellow' : '', box:[b.originX, b.originY, b.width, b.height]};
  });
  try { window.dugiBody?.tag(shot, all, {nod:now1.nod, front:now1.front, lens:LENS, angleOf:d => d.angle + at, face:f0}); } catch (e) { log('몸으로 알아보기 오류: ' + e.message); } // body.js. 폰 안에서만 셈한다
  return all;
}
// 지금 장면의 모습을 숫자로 줄인 것(Uint8Array). map.js 가 방의 모습을 견줄 때 쓴다. 처음 부를 때 읽어 들이고, 안 되면 null
let feeler = null, feelerWait = null;
async function feel() {
  if (!camera()) return null;
  feelerWait ||= (async () => {
    const {ImageEmbedder} = await import('./see/vision_bundle.mjs');
    feeler = await ImageEmbedder.createFromOptions({wasmLoaderPath:'see/vision_wasm_internal.js', wasmBinaryPath:'see/vision_wasm_internal.wasm'},
      {baseOptions:{modelAssetPath:'see/looks.tflite', delegate:'CPU'}, runningMode:'IMAGE', quantize:true, l2Normalize:true});
  })().catch(e => { log('모습 보기 준비 안 됨: ' + e.message); });
  await feelerWait; check(); if (!feeler) return null;
  const v = video(), k = Math.min(1, 320 / Math.max(v.videoWidth, v.videoHeight)); shot.width = Math.round(v.videoWidth * k); shot.height = Math.round(v.videoHeight * k); sg1.drawImage(v, 0, 0, shot.width, shot.height);
  return feeler.embed(shot).embeddings[0].quantizedEmbedding.slice();
}
const angleOf = x => { const v = video(); return -Math.atan(x / 2 * v.videoWidth / (LENS * Math.max(v.videoWidth, v.videoHeight))) * 180 / Math.PI; }; // 왼쪽이 +
const cutOff = (high, y) => high > .9 || y - high < -.97 || y + high > .97; // 화면 위나 아래에서 잘렸는지. high 는 화면에서 차지하는 높이(0~1), y 는 가운데(-1~1)
const farOf = (high, tall) => LENS * Math.max(video().videoWidth, video().videoHeight) * tall / Math.max(high, 1);

let asks = [];                                               // 사진을 보낸 때. 무료 한도가 1분에 3장이라 아껴 쓴다
const mayAsk1 = (keep = 0) => { asks = asks.filter(a => Date.now() - a < 62000); return asks.length < (typeof paid !== 'undefined' && paid ? 20 : 3) - keep; };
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
    if (best) return {angle:angleOf(best.x), far:job.tall >= 400 && cutOff(best.high / video().videoHeight, best.y) ? 0 : farOf(best.high, job.tall), score:best.score, by:'phone'}; // 가까이 간 큰 물건은 잘려 보여서 거리를 모른다
  }
  if (job.noAsk) return null;
  if (!mayAsk1(job.kind && things ? keep : 0)) {
    if (job.kind && things) return null;
    for (const from = Date.now(); !mayAsk1() && Date.now() - from < 65000;) await pause(300); // 폰이 모르는 물건은 사진 차례를 기다린다
  }
  const r = await askPhoto(job);
  return r && r.found ? {angle:r.x == null ? 0 : angleOf(r.x), far:r.size && job.tall && !(job.tall >= 400 && cutOff(r.size, r.y ?? 0)) ? farOf(r.size * video().videoHeight, job.tall) : 0, score:1, by:'photo'} : null;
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
      if (r.ok && r.found && r.x != null) { const f = frames[r.late % 3]; take({at:f.at + angleOf(r.x), far:r.size && job.tall && !(job.tall >= 400 && cutOff(r.size, r.y ?? 0)) ? LENS * Math.max(w, h) * job.tall / (r.size * h) : 0, score:.8, sure:true}); }
    } catch (e) { log('묶은 사진 오류: ' + e.message); }
  };
  const good = () => best && best.score > .33; stayTurned(); // at 은 facing1 로 세니 몸이 돌아간 채로 끝나도 맞는다
  for (let round = 0; round < (canGo() ? 2 : 1); round++) {
    if (round) {
      speak(line1('behind')); await lookTo(0);
      const r = await rove('T', 180);
      if (good()) return best;                               // 도는 동안 앞쪽 사진의 답이 왔다
      if (!['ok', 'time'].includes(r.why)) { failed = r.why; break; }
    }
    const frames = []; let work = Promise.resolve(), error = null;
    for (const pan of round ? [...LOOKS].sort((a, b) => a - b) : LOOKS) {
      const from = Date.now(); await lookTo(pan); const turned = secs(from); await ready(200);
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
  goStart:['네, 그쪽으로 가 볼게요!', '좋아요, 출발!', '알겠어요, 어디 있나 보고 갈게요!'], arrived:['다 왔어요! 여기서 보고 있을게요.', '도착! 앞이 잘 보여요.', '짜잔, 다 왔어요!'],
  found:['찾았어요! 여기 있어요!', '찾았어요! 바로 여기예요!', '짜잔, 찾았어요! 여기 있어요!'],
  there:['찾았어요! 저기 있어요!'],
  none:['한 바퀴 둘러봤는데 못 찾았어요. 다른 데 있으면 다시 찾아볼게요.', '다 둘러봤는데 안 보여요. 조금 옮겨서 다시 해 볼까요?'],
  noneHead:['고개를 돌려 봤는데 못 찾았어요.'],
  lost:['가까이 왔는데 놓쳤어요. 이 근처에 있을 거예요.'],
  far:['너무 멀어서 다 못 갔어요. 저 앞쪽에 있어요.'], hard:['가까이 가기가 어려워요. 저 앞쪽에 있어요.'],
  blocked:['저 앞에 보이는데, 길이 막혀서 더 못 가요.', '보이긴 하는데 앞이 막혔어요. 길 좀 터 줄래요?'],
  already:['지금 찾고 있어요.'], camera:['카메라가 잘 안 보여요. 다시 말해 줄래요?'], oops:['앗, 찾다가 문제가 생겼어요. 다시 말해 줄래요?'],
  link:['탐사차랑 연결이 끊겼어요. 탐사차 창에서 다시 이어 줄래요?'], 
  stuck:['바퀴가 걸렸어요! 저 좀 꺼내 줄래요?', '으앗, 꼼짝을 못 하겠어요. 도와줄래요?', '영차, 영차! 혼자서는 안 되네요. 살짝 들어서 옮겨 줄래요?', '탐험가 두기, 여기서 발이 묶였어요! 뭐가 걸렸는지 봐 줄래요?', '어라, 바퀴 밑에 뭐가 끼었나 봐요. 한번 봐 줄래요?'],
  low:['배가 살살 고파요. 허브 충전해 줄래요?', '허브 배터리가 조금 남았어요. 곧 충전해 줄래요?'], empty:['힘이 다 빠졌어요. 허브를 지금 충전해 줄래요?', '허브 배터리가 거의 없어요! 충전해 줄래요?'],
  plugged:['충전 중이라 바퀴는 쉬어요. 선을 빼고 다시 시켜 주세요!'],
  noPower:['허브 배터리가 거의 없어서 바퀴는 못 움직여요. 충전해 줄래요?'], lowFar:['배터리가 적어서 멀리는 못 가요. 저 앞쪽에 있어요!'],
  dark:['깜깜해요, 불 좀 켜 줄래요?', '어두워서 잘 안 보여요. 불 좀 켜 줄래요?', '으, 너무 캄캄해요! 불 켜 주면 다시 찾아볼게요.'],
  edge:['앗, 앞에 바닥이 없는 것 같아요! 여기서 멈출게요.', '어, 낭떠러지 같아요! 더는 안 갈래요.'], alone:['알겠어요, 저 혼자 탐험하고 있을게요!', '네! 저는 여기서 혼자 놀고 있을게요!'],
  tuneGo:['바퀴를 맞춰 볼게요! 벽 보고 왔다 갔다 할 거예요.', '제 바퀴가 얼마나 큰지 재 볼게요!'], tuned:['바퀴를 다 맞췄어요! 이제 더 잘 갈 수 있어요.', '다 쟀어요! 이제 거리를 잘 맞출 수 있어요.'],
  tunedHalf:['거리는 맞췄는데, 도는 각도는 잘 못 쟀어요.'], tuneWall:['평평한 벽에서 1미터쯤 앞에, 벽을 보게 놓아 줄래요?'],
  tuneBad:['잰 값이 들쑥날쑥해서 안 바꿨어요. 평평한 벽 앞에서 다시 해 볼까요?'], tuneOld:['허브에 새 코드를 넣어야 바퀴를 맞출 수 있어요.'],
  lateLook:['3분이나 찾았는데 안 보여요. 보이는 곳에 놓고 다시 시켜 줄래요?'], lateGo:['보이긴 하는데 가는 길이 너무 오래 걸려서 멈췄어요. 조금 가까이 놓고 다시 시켜 줄래요?'], lateDoor:['문은 봤는데 가운데를 잘 못 맞춰서 멈췄어요. 문 앞에 놓고 다시 시켜 줄래요?'],
  lazy:['한쪽 바퀴가 자꾸 안 돌아요. 바퀴에 뭐가 끼었는지 봐 줄래요?'],
  doorOut:['문밖으로 나왔어요! 여기서 멈출게요.', '짜잔, 밖으로 나왔어요!'], doorShut:['문이 닫혀 있어요. 열어 줄래요?'], doorLost:['나가는 곳이 안 보여요. 문이 닫혀 있으면 열어 줄래요?'], doorHard:['문은 보이는데 지나가기가 어려워요. 문을 활짝 열어 줄래요?'],
  nearBy:['앞이 막혀서 더는 못 가요. 저기 앞에 있어요!'],
  freed:['어이쿠, 걸렸어요! 뒤로 빠져나왔으니 다른 쪽으로 가 볼게요.', '으앗, 바퀴가 걸렸네요. 살짝 물러날게요!', '어라, 뭐에 걸렸어요. 뒤로 가서 다시 해 볼게요!'],
  detour:['앞이 막혔네요. 돌아갈 길을 찾아볼게요!', '음, 옆으로 돌아가 볼까요?', '길이 막혔어요! 다른 길을 탐험해 볼게요.'],
  noway:['돌아갈 길이 없어요. 왔던 데로 돌아갈게요!', '이쪽은 다 막혔네요. 다시 돌아갈게요!'], noPath:['가고 싶은데 길이 다 막혔어요. 이쪽으로 와 줄래요?'], cameBack:['보이긴 했는데 길이 다 막혀서 돌아왔어요. 길 좀 터 줄래요?'],
  noWheel:['바퀴가 대답을 안 해요. 연결 좀 봐 줄래요?'], wrong:['바퀴가 거꾸로 도는 것 같아요. 탐사차 창에서 방향을 바꿔 줄래요?'],
  follow:['좋아요, 같이 가요!', '신나요, 갱구당공공님 옆으로 갈게요!'], followOff:['알겠어요, 여기 있을게요.', '네, 여기서 기다릴게요.'],
  came:['갱구당공공님, 저 왔어요!', '짠, 여기까지 왔어요! 뭐 하고 있어요?', '옆에 도착했어요! 같이 놀아요.'],
  again:['어, 어디 가요? 같이 가요!', '저도 갈래요!'], where:['갱구당공공님, 어디 갔어요?'],
  front:['네, 앞으로 가요!', '좋아요, 앞으로 출발이에요!'], back:['네, 뒤로 가요!', '뒤로 살살 갈게요!'],
  left:['네, 왼쪽으로요!', '왼쪽으로 슝 가요!'], right:['네, 오른쪽으로요!', '오른쪽으로 슝 가요!'], around:['빙글 돌아요!', '돌아요, 돌아요!'],
  goOn:['네, 멈추라고 할 때까지 갈게요!', '좋아요, 쭉 가 볼게요!'], spinOn:['멈추라고 할 때까지 돌게요!'], longWay:['많이 왔어요! 더 갈까요?'],
  backMax:['뒤는 안 보여서 한 번에 15cm만 갈게요!'],
  look:['네, 볼게요!', '저 여기 있어요!'], lookLeft:['네, 왼쪽 볼게요!', '왼쪽이요? 볼게요!'], lookRight:['네, 오른쪽 볼게요!', '오른쪽이요? 볼게요!'], up:['네, 위를 볼게요!', '위에 뭐가 있나 볼게요!'], down:['아래로는 여기까지만 볼 수 있어요!'], ahead:['네, 앞을 볼게요!'],
  nod:['끄덕끄덕이에요!', '네, 네!'], shake:['도리도리예요!', '절레절레예요!'], bow:['안녕하세요! 꾸벅이에요.'], around1:['주변을 둘러볼게요!', '뭐가 있나 볼게요!'],
  dance:['신나요, 춤출게요!', '두기 춤 나가요!'], zigzag:['지그재그로 가 볼게요!'], paceUp:['네, 더 빨리 갈게요!'], paceDown:['네, 천천히 갈게요!'], paceNormal:['네, 보통 속도로 갈게요!'], come:['네, 갈게요!', '지금 가요!'], combo:['네, 차례대로 해 볼게요!', '좋아요, 순서대로 갈게요!'],
  jump:['점프는 못 해요. 대신 고개로 폴짝할게요!'], arm:['저는 팔이 없어요! 대신 고개를 흔들게요.'], tilt:['갸웃은 못 해서 옆을 살짝 볼게요!'], sit:['앉고 서는 건 못 해요. 대신 고개를 숙였다 들게요!'],
  fly:['날지는 못하지만 빙글 돌 수는 있어요!'], cant:['그건 제 몸으로 못 해요. 대신 빙글 돌게요!'],
  here:['왔어요! 저 여기 있어요.', '짠, 다 왔어요!'], nobody:['어디 있어요? 얼굴이 안 보여요.'], whoCalled:['여러 명이라 누가 불렀는지 못 찾겠어요. 손을 들어 줄래요?'], missed:['가다가 얼굴을 놓쳤어요. 여기로 와 줄래요?'],
  ban:['여기부터는 못 가는 곳이라 안 갈게요!'],
  near:['앞에 뭐가 있어서 더 못 가요!', '앞이 막혔어요. 여기까지만 갈게요!'], halted:['네, 멈췄어요!'],
  noCar:['허브가 연결되지 않았어요! 연결해 주면 움직일게요.'], canMove:['그럼요! 앞, 뒤, 왼쪽, 오른쪽으로 가고, 끄덕이고, 춤도 춰요. 시켜 봐요!'],
  noFace:['갱구당공공님 얼굴을 아직 못 외워서 못 찾아가겠어요.'], oldHub:['허브에 새 코드를 넣어야 갈 수 있어요.'],
  head:['고개가 정면으로 안 와서 못 가겠어요.'], noBack:['뒤로 돌 수가 없어요.'], noTurn:['몸을 돌릴 수가 없어요.'], noGo:['앞으로 갈 수가 없어요.']
};
const lastLine = {};
const UNSEEN = ['none', 'noneHead', 'nobody', 'where', 'lost', 'missed'];
function line1(k) {                                          // 같은 말을 이어서 하지 않게 돌려 쓴다
  if (k === 'noCar' && heartbeat) return '먼저 기본자세를 맞춰야 움직일 수 있어요. 탐사차 창에서 "기본자세 맞추기"를 눌러 주세요!';
  if (gloomy && UNSEEN.includes(k) && !window.yunaCar.quiet) k = 'dark'; // 못 찾은 까닭이 어두워서일 때
  const all = SAY[k]; lastLine[k] = lastLine[k] === undefined ? Math.floor(Math.random() * all.length) : (lastLine[k] + 1) % all.length;
  return all[lastLine[k]];
}
robotFace.lines = Object.values(SAY).flat();
let finding = false, atDoor = 0;                              // atDoor: "문 쪽으로 가"로 문 앞에 온 때
const LOOKS = [0, 50, -50];                                  // 처음 도는 순서. 뒤에서는 -50, 0, 50
async function seek({what, look, say, off:stop}) {
  if (finding) return line1('already');
  const kind = THINGS.find(k => k[0].test(what)), job = {look, kind:kind?.[1], tall:kind?.[2] || TALLS.find(k => k[0].test(what))?.[1], near:false, noAsk:!password, what, ...(lastGoal.what === what ? {name:lastGoal.name, walk:lastGoal.walk, flat:lastGoal.flat, exit:lastGoal.exit} : {}), net:new AbortController()}; // 암호가 없으면 사진을 보내지 않는다. 틀린 암호로 세면 서버가 잠긴다
  if (job.walk) halted();                                     // 어디에 가 있으라고 했으니 돌아다니기는 그만한다
  finding = true; brake(); if (act.busy) stopAll();           // 하던 움직임이 끝나기를 기다린다
  for (const from = Date.now(); (scanning || act.busy) && Date.now() - from < 6000;) await sleep(50);
  gaze = job.flat && !/벽|문(?!\()/.test(what) ? 15 : 0;
  halt = false; off = stop || (() => false); deadline = Date.now() + 180e3;
  let talk = Promise.resolve();
  const speak = s => { talk = talk.then(() => halt || off() ? 0 : say(s)).catch(() => {}); return talk; };
  try {
    if (!things && job.kind) { loadThings().catch(() => {}); }
    log(`찾기 시작: ${what.slice(0, 30)}${robotFace.heard ? ` (들은 말 "${robotFace.heard.slice(0, 40)}")` : ''}`); speak(line1(job.walk ? 'goStart' : 'start'));
    if (job.kind && !things) for (const from = Date.now(); !things && Date.now() - from < 15000;) await pause(200);
    if (job.exit) {                                          // 방금 문 앞에 왔으면 문이 너무 가까워 카메라로는 안 보인다. 거리부터 재 본다
      if (!canGo()) return line1('noWheel');
      await headTo(0);
      if (Date.now() - atDoor < 180e3 || now1.front < 600) { if (now1.front < 450) await backOff(); const gap = await findGap(pos.th, 60), end = gap && await passDoor(job, gap, speak); if (end) { atDoor = 0; await talk; return end; } }
    }
    const from = Date.now(), bad = []; facing1 = 0; newTrail();
    for (let again = 0; again < 3; again++) {
      const hit = await sweep(job, bad, speak); log(`둘러보기 ${secs(from)}`);
      if (hit?.fail) { await talk; return trouble(hit.fail, line1('noBack')); }
      if (!hit && job.exit && again < 2 && await intoRoom()) continue;
      if (!hit) break;
      // 흐릿하게 본 것은 그쪽을 보며 한 번 더 확인한다
      if (!canGo()) { await headTo(clamp(turnTo(hit.at - facing1), -70, 70)); if (!hit.sure && !await lookHere(job, 3, 0)) { bad.push(hit.at); continue; } await talk; return line1('there'); }
      if (hit.sure) speak(line1('going'));
      await headTo(0); const way = turnTo(hit.at - facing1);
      if (!hit.sure) {
        if (Math.abs(way) > 6) { const r = await rove('T', way); if (!['ok', 'time'].includes(r.why)) { await talk; return trouble(r.why, line1('noTurn')); } }
        const now = await lookHere(job, 3, 0);
        if (!now) { log(`${Math.round(hit.at)}° 쪽은 아니었음`); bad.push(hit.at); continue; }
        speak(line1('going')); const answer = await goTo(job, now.angle, now.far, speak); await talk; return answer;
      }
      const answer = await goTo(job, way, hit.far, speak);
      await talk; return answer;
    }
    await headTo(0); await talk; return job.exit ? line1('doorLost') : canGo() ? line1('none') : line1('noneHead');
  } catch (e) {
    if (e instanceof Bad) return trouble(e.message, line1('noGo'));
    if (e instanceof Late) { deadline = 0; tell('X', true); log(`3분이 지나 멈춤(${job.stage || '못 찾음'})`); return line1(job.stage === 'door' ? 'lateDoor' : job.stage ? 'lateGo' : 'lateLook'); }
    if (!(e instanceof Quit)) { stopAll(); tellNote('찾기 오류: ' + e.message); return e.message === 'camera' ? line1('camera') : line1('oops'); }
    return e.message === 'link' ? line1('link') : '';
  } finally { finding = false; deadline = 0; gaze = 0; off = () => false; job.net.abort(); }
}
const trouble = (why, text) => why === 'wrong' ? line1('wrong') : why === 'edge' ? line1('edge') : jammed(why) ? line1('stuck') : why === 'empty' ? line1(power.charging ? 'plugged' : 'noPower') : why === 'none' || why === 'link' ? line1('noWheel') : why === 'head' ? line1('head') : text;
// 다 와서: 물건을 정면으로 바라보게 몸을 돌리고 나서 찾았다고 말한다. 안 보이면 고개를 돌려 보고, 그래도 없으면 조금 물러나 넓게 본다
async function peek(job, side = 1) {
  let hit = await lookHere(job, 3, 0);
  if (!hit) {
    stayTurned(); for (const pan of side < 0 ? [-45, 45] : [45, -45]) { await lookTo(pan); hit = await lookHere(job, 3, 0); if (hit) { hit.angle += pan; break; } }
    await lookTo(0);
  }
  return hit;
}
// 바로 앞에 있는 것이 찾던 것이면 '', 다른 것이면 그 이름. 폰이 모르면 사진 한 장으로 묻는다
async function blockedBy(job) {
  const name = (job.name || job.what.replace(/\s*(좀\s*)?찾아.*$/, '')).trim();
  if (job.noAsk || !mayAsk1() || typeof askServer !== 'function') { const by = await blocker(); return by && by.sure && !name.includes(by.name) && by.name !== '사람' ? by.name : ''; }
  await ready(250);
  asks.push(Date.now()); let r = null;
  askServer({action:'look', heard:`사진에서 카메라 바로 앞에 가장 가까이 있는 물건이 ${name}이면 "${name}"이라고만 말해. 다른 물건이 앞을 막고 있으면 그 물건 이름만 한 낱말로 말해.`, image:jpeg(copyOf(768)), history:[]}, job.net).then(x => { r = x || {}; }, () => { r = {}; });
  while (!r) await pause(80);
  const said = (r.ok && r.reply || '').replace(/[.!?~"']/g, '').replace(/(이에요|예요|이요|요)$/, '').trim(); log(`막은 것 물음: ${r.ok ? said.slice(0, 30) : '오류 ' + r.error}`);
  return !said || said.length > 10 || said.includes(name) || name.includes(said) || job.flat && /창|커튼|블라인드|문|벽|유리/.test(said) ? '' : said;
}
/* 창, 벽, 문과 나란하게 마주 서기. 몸을 좌우로 25도씩 돌려 거리를 재면 어느 쪽이 똑바른 앞인지 안다.
   센서는 몸 가운데보다 9cm쯤 앞에 있다. 비스듬한 유리는 소리가 튕겨 나가 거리가 안 나올 수 있어 여러 쪽을 재 본다 */
async function sides3() {
  const got = []; let at = 0;
  for (const a of [0, 25, -25]) {
    if (a !== at) { const r = await rove('T', a - at); if (!['ok', 'time'].includes(r.why)) return {got, at, bad:r.why}; at += r.went; }
    const d = await room(); if (d < 1000) got.push({a:at, d:d + 90});
  }
  log('옆으로 재기: ' + (got.map(g => `${Math.round(g.a)}° ${Math.round(g.d / 10)}cm`).join(', ') || '아무것도 없음')); return {got, at};
}
async function squareUp() {
  for (let i = 0; i < 2; i++) {
    const {got, at, bad} = await sides3(); if (bad) return;
    let turn = 0;
    if (got.length === 1) turn = got[0].a;
    else if (got.length > 1) {
      const [p, q] = [...got].sort((x, y) => x.d - y.d), c = g => g.d * Math.cos(g.a * RAD), n = g => g.d * Math.sin(g.a * RAD);
      turn = Math.atan((c(q) - c(p)) / (n(p) - n(q) || 1e-6)) / RAD; if (Math.abs(turn) > 50) turn = p.a;
    }
    if (Math.abs(turn - at) >= 3) { const r = await rove('T', turn - at); if (!['ok', 'time'].includes(r.why)) return; }
    log(`나란히 서기: ${Math.round(turn)}° 돌림`); if (Math.abs(turn) < 10) return;
  }
}
async function arrive(job, hit = null, side = 1) {
  if (!job.flat) return faceIt(job, hit, side);
  if (hit && Math.abs(hit.angle) > 6) await rove('T', hit.angle);
  await squareUp();
  // 창 한가운데 앞이 아니면 옆으로 옮겨 선다. 너무 가까우면 한가운데가 어디인지 안 보여 조금 물러나 본다
  for (let i = 0; i < 3; i++) {
    let d = await room(); if (d < 500) { await rove('D', -150); d = await room(); }
    const now = d < 1500 ? await lookHere(job, 3, 0) : null; if (!now || Math.abs(now.angle) < 15) break;
    const far = clamp((d + 90) * Math.tan(clamp(now.angle, -60, 60) * RAD), -400, 400), side1 = Math.sign(far); log(`가운데까지 ${far > 0 ? '왼쪽' : '오른쪽'} ${Math.round(Math.abs(far) / 10)}cm`);
    await turnBody(90 * side1); const free = await room(), go = Math.min(Math.abs(far), free - 250);
    const r = go > 60 ? await rove('D', go) : {why:'near'}; await turnBody(-90 * side1); await squareUp();
    if (!['ok', 'time'].includes(r.why)) break;
  }
  for (let i = 0; i < 3; i++) { const d = await room(); if (d < 320 || d > 1500) break; const r = await rove('D', clamp(d - 240, 30, 400)); if (r.why !== 'ok') break; }
  await squareUp(); if (/문$/.test(job.name || '') && !/창문/.test(job.name)) atDoor = Date.now(); return line1(job.walk ? 'arrived' : 'found');
}
async function faceIt(job, hit = null, side = 1) {
  let backed = false;
  for (let i = 0; i < 5; i++) {
    hit = hit || await peek(job, side);
    if (!hit) {
      if (backed || i) break;
      backed = true; const r = await rove('D', -120); if (!['ok', 'time'].includes(r.why)) break; continue;
    }
    log(`마주 보기: ${Math.round(hit.angle)}° 비켜 있음`);
    if (Math.abs(hit.angle) <= 4) return line1(job.walk ? 'arrived' : 'found');
    side = Math.sign(hit.angle); const r = await rove('T', hit.angle); if (!['ok', 'time'].includes(r.why)) break;
    hit = null;
  }
  return line1(backed && !hit ? 'lost' : job.walk ? 'arrived' : 'found');
}
/* ── "문밖으로 나가" ──
   카메라로 문을 찾아 다가가며 몸을 좌우로 돌려 앞 거리를 잰다. 양옆은 가깝고 가운데만 멀리 트인 곳이 열린 문이다.
   그 가운데 앞에 문과 똑바로 선 뒤, 바닥 끝을 살피며 15cm씩 지나가 문에서 45cm 나온 곳에 멈춘다 */
const OUT = 450, SIDE = 55;                                  // 문을 지나 더 가는 거리(mm), 좌우로 재는 각도
async function turnBeams(angle, all) {                       // 돌면서 잰 거리를 모은다. a: 몸의 자리(pos.th)로 센 방향
  const base = pos.th; let at = now1.at;
  const watch = setInterval(() => { if (now1.at === at) return; at = now1.at; if (now1.moving && Math.abs(now1.went) > 2) all.push({a:base + now1.went, d:now1.front + 90}); }, 20);
  try { const r = await rove('T', angle); if (!['ok', 'time'].includes(r.why)) throw new Bad(r.why); } finally { clearInterval(watch); }
}
function gapsOf(beams, mid) {                                // 잰 거리에서 문처럼 트인 곳들. {x, y: 문 가운데, th: 나가는 방향, wide}
  const BIN = 4, n = Math.floor(2 * (SIDE + 6) / BIN), bins = Array(n).fill(0);
  for (const b of beams) { const i = Math.floor((turnTo(b.a - mid) + SIDE + 6) / BIN); if (i >= 0 && i < n) bins[i] = bins[i] ? Math.min(bins[i], b.d) : b.d; }
  const seen = bins.map((d, i) => ({d, a:mid - SIDE - 6 + (i + .5) * BIN})).filter(b => b.d), out = [];
  for (let i = 1; i < seen.length - 1; i++) for (let k = i; k < seen.length - 1; k++) {
    const l = seen[i - 1], m = seen[k + 1], edge = Math.max(l.d, m.d); if (edge > 1500) continue;
    if (Math.min(...seen.slice(i, k + 1).map(b => b.d)) < edge + 300) break;
    const [p, q] = [l, m].map(b => ({x:pos.x + b.d * Math.cos(b.a * RAD), y:pos.y + b.d * Math.sin(b.a * RAD)})), wide = Math.hypot(p.x - q.x, p.y - q.y);
    if (wide < 100 || wide > 1500) continue;
    // p 는 오른쪽, q 는 왼쪽 문틀이라 이쪽이 바깥이다. 센서가 넓게 퍼져 멀리서는 틈이 좁게 재어지므로(rough) 그때는 본 쪽으로만 다가가 다시 잰다
    const a = (l.a + m.a) / 2, rough = wide < 350, th = rough ? a : Math.atan2(q.y - p.y, q.x - p.x) / RAD - 90;
    out.push({x:(p.x + q.x) / 2, y:(p.y + q.y) / 2, th, wide, a, rough}); break;
  }
  return out;
}
let swept = [];                                              // 문틈을 찾으며 마지막으로 잰 거리들
async function findGap(toward = pos.th, within = 40) {       // toward 쪽으로 트인 문. 없으면 null. 끝나면 toward 를 본다
  const all = []; await turnBeams(turnTo(toward - SIDE - pos.th), []); await pause(150); await turnBeams(SIDE * 2, all); await pause(150); swept = all;
  const got = gapsOf(all, toward).filter(g => Math.abs(turnTo(g.a - toward)) < within).sort((a, b) => Math.abs(turnTo(a.a - toward)) - Math.abs(turnTo(b.a - toward)))[0] || null;
  log('문틈: ' + (got ? `${Math.round(turnTo(got.a - toward))}°, 너비 ${Math.round(got.wide / 10)}cm, ${Math.round(wayTo(got).far / 10)}cm 앞` : '없음'));
  await turnBody(turnTo((got ? got.a : toward) - pos.th)); return got;
}
async function doorState(job) {                              // 사진 한 장으로 묻는다: 'open', 'shut', 'no'(문이 아님), ''(모름)
  if (job.noAsk || !mayAsk1() || typeof askServer !== 'function') return '';
  await headTo(0, 15); await ready(250); asks.push(Date.now()); let r = null;
  askServer({action:'look', heard:'사진 앞쪽에 방에서 나가는 문이 있는지 봐. 가운데에 뚫린 문틀이 있어 그대로 앞으로 가면 방 밖으로 나갈 수 있으면 "열림", 문이 닫혀 있으면 "닫힘", 열린 문짝의 면이나 벽, 가구, 방 안쪽이 보이면 "아님"이라고 한 낱말로만 말해.', image:jpeg(copyOf(768)), history:[]}, job.net).then(x => { r = x || {}; }, () => { r = {}; });
  while (!r) await pause(80);
  await headTo(0, 0); const said = r.ok && r.reply || ''; log(`문 물음: ${r.ok ? said.slice(0, 20) : '오류 ' + r.error}`);
  return /닫/.test(said) ? 'shut' : /아님|아니|없/.test(said) ? 'no' : /열/.test(said) ? 'open' : '';
}
async function floorGuard() {                                // 지금 바닥 밝기의 1/4보다 어두워지면 허브가 바닥 끝으로 보고 멈춘다
  if (!hasFloor) return false;
  const all = []; for (let at = 0, from = Date.now(); all.length < 5 && Date.now() - from < 2000; await pause(40)) if (now1.at !== at) { at = now1.at; if (now1.floor >= 0) all.push(now1.floor); }
  const mid = all.length ? middle(all) : 0; if (all.length < 3 || mid < 8) return false;
  const gate = clamp(Math.round(mid * .25), 2, 3); tell('G' + gate); log(`바닥 밝기 ${mid}, 끝 기준 ${gate}`); return true;
}
async function passDoor(job, gap, speak) {                   // 문 가운데 앞에 똑바로 선 뒤 지나간다
  let asked = false;
  for (let i = 0; i < 6; i++) {
    const c = Math.cos(gap.th * RAD), s = Math.sin(gap.th * RAD), back = (gap.x - pos.x) * c + (gap.y - pos.y) * s, off1 = (gap.y - pos.y) * c - (gap.x - pos.x) * s; // 문까지 남은 거리, 가운데에서 비킨 거리
    if ((Math.abs(off1) > 60 || gap.rough) && i < 4 || back > 750) {         // 문 앞 50cm, 가운데로
      const spot1 = {x:gap.x - 500 * c, y:gap.y - 500 * s}, w = wayTo(spot1);
      if (w.far > 60 && !(gap.rough && back < 520)) {
        await turnBody(w.angle); const r = await rove('D', Math.min(400, w.far)); if (r.why === 'near' && !r.freed) { const why = await around(spot1, speak); if (why !== 'ok') return why === 'noway' ? line1('doorHard') : trouble(why, line1('noGo')); }
        else if (!['ok', 'time', 'near'].includes(r.why)) return trouble(r.why, line1('noGo'));
      }
      if (wayTo(spot1).far > 200) continue;
      await turnBody(turnTo(gap.th - pos.th)); const again = await findGap(gap.th, 35); if (again) gap = again; continue; // 가까이에서 다시 재면 더 정확하다
    }
    await turnBody(turnTo(gap.th - pos.th));
    if (!asked) { asked = true; const is = await doorState(job); if (is === 'no') return ''; if (is === 'shut') return line1('doorShut'); }
    if (gap.wide < 450) log('문틈이 좁게 재어짐');
    if (deadline) deadline = Math.max(deadline, Date.now() + 60e3); // 문 가운데까지 왔으면 문턱에서 멈추지 않고 마저 나간다
    await floorGuard(); log(`문으로 나가기: ${Math.round(back / 10)}cm 앞, 비킴 ${Math.round(off1 / 10)}cm`);
    const end = {x:gap.x + OUT * c, y:gap.y + OUT * s}; let again = false;
    tight = true; try { for (let step = 0; step < 12; step++) {
      const w = wayTo(end); if (w.far < 60 || Math.abs(w.angle) > 80) return line1('doorOut');
      if (Math.abs(w.angle) >= 5) await turnBody(clamp(w.angle, -30, 30));
      const r = await rove('D', Math.min(150, Math.max(40, w.far))), out = (pos.x - gap.x) * c + (pos.y - gap.y) * s;
      if (r.why === 'edge') { await rove('D', -150); return line1('edge'); }
      if (r.why === 'near' && !r.freed && out > 200) return line1('doorOut'); // 이미 나왔고 맞은편에 닿았다
      if (r.why === 'near') { again = true; break; }          // 문틀에 걸렸거나 앞이 막혔다. 물러나 다시 잰다
      if (!['ok', 'time'].includes(r.why)) return trouble(r.why, line1('noGo'));
    } } finally { tight = false; }
    if (!again) return line1('doorOut');
    await backOff(); const now = await findGap(gap.th, 35); if (!now) return line1('doorHard'); gap = {...now};
  }
  return line1('doorHard');
}
async function intoRoom() {                                  // 문짝 뒤나 구석에 있으면 문틀이 안 보인다. 한 바퀴 재어 가장 트인 쪽으로 나온다
  await headTo(0); const all = []; await turnBeams(175, all); await turnBeams(175, all); let best = null;
  // 구석 모서리는 소리가 안 돌아와 멀리 트인 것처럼 보인다. 가장 먼 쪽이 아니라 70cm 넘게 트인 쪽이 가장 넓게 이어진 곳의 가운데로 나온다
  const far = Array.from({length:36}, (_, i) => { const near = all.filter(b => Math.abs(turnTo(b.a - i * 10)) < 9); return near.length ? Math.min(...near.map(b => b.d)) : 0; });
  for (let i = 0; i < 36; i++) { let n = 0; while (n < 36 && far[(i + n) % 36] > 700) n++; if (n > 1 && (!best || n > best.n)) best = {n, a:(i + (n - 1) / 2) * 10, d:Math.min(far[(i + (n - 1 >> 1)) % 36], far[(i + (n >> 1)) % 36])}; }
  if (!best) return false;
  log(`트인 쪽으로: ${Math.round(turnTo(best.a - pos.th))}°, ${Math.round(best.d / 10)}cm`); await turnBody(turnTo(best.a - pos.th));
  for (let left = Math.min(900, best.d - 450); left > 60;) { const go = Math.min(400, left), r = await rove('D', go); if (jammed(r.why)) throw new Bad(r.why); if (r.why !== 'ok') break; left -= go; }
  return true;
}
async function leave(job, angle, speak) {                    // 카메라로 본 문(angle)으로 다가가 나간다
  let toward = pos.th + angle, lost = 0, skip = 0;               // skip: 둘레가 멀어서 아직 문틈을 안 재도 되는 거리(mm)
  job.stage = 'door';
  for (let i = 0; i < 14; i++) {
    let gap = null;
    if (skip > 0 && now1.front > 700) await turnBody(turnTo(toward - pos.th)); else { gap = await findGap(toward); skip = gap || !swept.length ? 0 : Math.min(...swept.map(b => b.d)) - 1100; }
    let moved = !!gap; // moved: 자리를 크게 옮겨 문이 어느 쪽인지 처음부터 다시 봐야 하는 때
    if (gap) { const end = await passDoor(job, gap, speak); if (end) return end; if (++lost > 3 || !await intoRoom()) return line1('doorLost'); }
    const free = gap ? 2000 : await room();
    if (gap) ;                                               // 트인 곳이 문이 아니었다. 자리를 옮겼으니 다시 본다
    else if (free < 650) {
      const is = await doorState(job); if (is === 'shut') return line1('doorShut');
      if (++lost > 3) return line1('doorLost');
      // 문짝이나 가구가 앞을 가렸다. 좌우 가운데 더 트인 쪽으로 비켜서 다시 본다. 둘 다 막혔으면 방 안쪽으로 나온다
      const open = side => Math.min(2000, ...swept.filter(b => Math.abs(turnTo(b.a - toward) - 55 * side) < 14).map(b => b.d)), side = open(1) > open(-1) ? 1 : -1; moved = true;
      log(`가려짐: 왼쪽 ${Math.round(open(1) / 10)}cm, 오른쪽 ${Math.round(open(-1) / 10)}cm`);
      if (open(side) > 800) { await turnBody(turnTo(toward + 55 * side - pos.th)); const r = await rove('D', Math.min(400, open(side) - 400)); if (!['ok', 'time', 'near'].includes(r.why)) return trouble(r.why, line1('noGo')); await turnBody(turnTo(toward - pos.th)); }
      else if (!await intoRoom()) return line1('doorLost');
    } else { const r = await rove('D', Math.min(400, free - 450)); skip -= r.went; if (!['ok', 'time', 'near'].includes(r.why)) return trouble(r.why, line1('noGo')); }
    let hit = await peek(job); if (!hit && moved) { const s = await sweep(job, [], speak); hit = s?.at === undefined ? null : {angle:turnTo(s.at - facing1)}; await headTo(0); }
    if (hit) toward = pos.th + hit.angle; else if (++lost > 3) return line1('doorLost'); else toward = pos.th;
  }
  return line1('doorLost');
}
async function goTo(job, angle, far, speak) {
  job.stage = 'go';
  if (job.exit) return leave(job, angle, speak);
  let gone = 0, lost = 0, turned = 0, wrong = 0, bumped = false, goal = null, sides = 0, asked = 0, looked = 0, sawFar = 0, drove = 0, front1 = 0, still1 = 0, lostWay = 0, spins = 0;
  const detour = async (what = '') => {                      // 막힌 앞을 돌아간다. 계속 가도 되면 '' 를 돌려준다
    const why = await around(goal, speak, what); if (why === 'ok') return '';
    if (why !== 'noway') return trouble(why, line1('noGo'));
    speak(line1('noway')); const r = await backTrack(); return r === 'stuck' ? line1('stuck') : line1('cameBack');
  };
  job.near = true;
  for (let step = 0; step < 30; step++) {
    if (Math.abs(angle) > 6) {
      const r = await rove('T', angle); turned = angle; bumped = false;
      if (!['ok', 'time'].includes(r.why)) return trouble(r.why, line1('noTurn'));
    } else {
      turned = 0;
      if (far && far < 270) return arrive(job);  // 거리 센서가 못 보는 투명한 병은 보이는 크기로 안다
      if (gone > 3500) return line1('far');
      if (gone > 1500 && power.level === '적음') return line1('lowFar');
      let go = far ? clamp((far - 250) * .6, 70, 350) : job.tall >= 400 ? 300 : 200;
      if (job.flat && gone - looked >= 380 && now1.front >= 600) { // 유리가 비스듬하면 앞 거리가 안 잡힌다. 40cm마다 좌우로도 재 본다
        looked = gone; const {got, at, bad} = await sides3(); if (bad) return trouble(bad, line1('noTurn'));
        const near = got.sort((x, y) => x.d - y.d)[0];
        if (near && near.d < 950) { await turnBody(near.a - at); return arrive(job); } // 면을 찾았다. 이제부터는 그 면을 따라 맞춘다
        await turnBody(-at);
      }
      front1 = now1.front; const r = await rove('D', go); drove = r.freed ? 0 : r.went; // 멀어서 크기를 모르거나 가까워서 잘렸다. 앞에 닿으면 허브가 멈춘다
      if (r.freed) {                                         // 바퀴가 걸렸다가 뒤로 빠져나왔다. 그 자리를 돌아서 간다
        if (!goal) goal = {x:r.at.x + (far || 900) * Math.cos(r.at.th * RAD), y:r.at.y + (far || 900) * Math.sin(r.at.th * RAD)};
        const side = r.moved ? await passBy(r.at.th, Math.max(100, wayTo(goal).far - 350)) : null;
        if (side && !['ok', 'near', 'time'].includes(side.why)) return trouble(side.why, line1('noGo'));
        if (!side) { const end = await detour(r.by?.sure ? r.by.name : ''); if (end) return end; } else await turnBody(wayTo(goal).angle);
        const now = await peek(job), w = wayTo(goal); angle = now ? now.angle : w.angle; far = now ? now.far || 0 : far ? w.far : 0; bumped = false; turned = 0; continue;
      }
      if (!goal && far) goal = placeAt(0, far - r.went); gone += Math.max(0, r.went); bumped = r.why === 'near'; if (far) far = Math.max(200, far - r.went);
      if (!['ok', 'near', 'time'].includes(r.why)) return trouble(r.why, line1('noGo'));
      // 앞에 있는 것이 찾던 물건인지, 가는 길을 막은 다른 것인지 가린다
      if (bumped && far && far < 550) return arrive(job);
      if (bumped && far && !await lookHere(job, 2, 0)) {     // 막은 것에 가려 안 보인다
        const end = await detour(); if (end) return end;
        const w = wayTo(goal); angle = w.angle; far = w.far; bumped = false;
      }
    }
    let hit = await lookHere(job, 3, 0);
    if (!hit && job.flat && gone) {                          // 가까워져 창문이 머리 위로 벗어났으면 올려다본다. 그래도 없으면 가던 쪽 벽까지 간다
      if (gaze < 38) { gaze = 38; await headTo(0); hit = await lookHere(job, 3, 0); }
      if (!hit && bumped) return arrive(job);
      if (!hit) {
        const {got, at, bad} = await sides3(), near = got.sort((x, y) => x.d - y.d)[0]; if (bad) return trouble(bad, line1('noTurn'));
        await turnBody((near ? near.a : 0) - at);
        if (near) return arrive(job);
      }
    }
    if (!hit) {
      if (bumped && !far) {                                  // 앞이 막혀 섰는데 정면에는 없다. 옆에 있으면 그쪽으로 돌아 마저 간다
        hit = await peek(job); if (!hit) return arrive(job);
        if (Math.abs(hit.angle) <= 12 || ++sides > 3) return arrive(job, hit);
        angle = hit.angle; far = hit.far || 0; bumped = false; continue;
      }
      if (++lost === 1) { hit = await lookHere(job, 4, 0); }
      if (!hit && lost <= 2) {                               // 고개를 조금 돌려 다시 찾는다
        stayTurned(); for (const pan of [30, -30]) { await lookTo(pan); hit = await lookHere(job, 3, 0); if (hit) { hit.angle += pan; break; } }
        await lookTo(0);
      }
      if (!hit) return line1('lost');
    } else lost = 0;
    /* 바퀴는 돌았는데 물건이 가까워지지 않는다. 12/25 실물: 화분 쪽으로 2.5m를 굴렀는데 본 거리가 65cm 그대로였다.
       가까워서 물건이 잘려 보이면 본 거리가 안 줄 수 있으니, 앞 센서의 거리도 그대로일 때만 센다 */
    if (!turned && drove >= 150 && hit.far && sawFar) {
      if (sawFar - hit.far < drove * .3 && (now1.front >= 1900 || front1 - now1.front < drove * .3)) { still1++; lostWay += drove; } else still1 = lostWay = 0;
      if (still1 >= 2) {
        log(`${Math.round(lostWay / 10)}cm를 굴렀는데 가까워지지 않음: 헛도는 것으로 보고 물러남`); const a = pos.th * RAD; pos.x -= lostWay * Math.cos(a); pos.y -= lostWay * Math.sin(a); gone -= lostWay; still1 = lostWay = drove = sawFar = 0;
        if (++spins > 2) return line1('stuck');
        came = Math.max(came, 150); await backOff(); goal = placeAt(hit.angle, hit.far + 150); const end = await detour(); if (end) return end;
        const w = wayTo(goal); angle = w.angle; far = w.far; bumped = false; turned = 0; continue;
      }
    } else if (turned && Math.abs(turned) > 30) still1 = lostWay = 0;
    if (hit.far) sawFar = hit.far; drove = 0;
    if (turned && Math.sign(hit.angle) === Math.sign(turned) && Math.abs(hit.angle) > Math.abs(turned) + 8 && ++wrong >= 1)
      return line1('wrong');
    if (hit.far) goal = placeAt(hit.angle, hit.far);
    if (bumped && hit.far > 550) { const end = await detour(); if (end) return end; const w = wayTo(goal); angle = w.angle; far = w.far; bumped = false; turned = 0; continue; }
    if (bumped && !hit.far && Math.abs(hit.angle) <= 12 && asked < 2) { // 거리를 모르는 물건이다. 바로 앞에 있는 것이 그것인지, 가는 길을 막은 다른 것인지 물어본다
      asked++; const r = await rove('D', -100); if (r.why === 'stuck') return line1('stuck');
      const what = await blockedBy(job);
      if (what) {
        goal = placeAt(hit.angle, 1000); const from = {...pos}, why = await around(goal, speak, what);
        if (why === 'noway') { const w = wayTo(from); if (w.far > 200) { await turnBody(w.angle); await rove('D', Math.min(400, w.far)); } await arrive(job); return line1('nearBy'); }
        if (why !== 'ok') return trouble(why, line1('noGo'));
        const now = await peek(job); if (!now) return line1('lost'); angle = now.angle; far = now.far || 0; bumped = false; turned = 0; continue;
      }
      await rove('D', 100);
    }
    if (bumped && (Math.abs(hit.angle) <= 12 || ++sides > 3)) return arrive(job, hit);
    angle = hit.angle; far = hit.far || far; if (!hit.far && (job.tall >= 400 || Math.abs(angle) <= 6 && hit.by === 'photo')) far = 0;
  }
  return line1('hard');
}

/* ── 갱구당공공님에게 다가가기 ──
   얼굴 화면이 갱구당공공님을 알아보면(person.who) 그쪽으로 달리고, 85cm쯤 앞에 서서 말을 건다.
   멀어지거나 옆으로 가면 다시 다가간다. 얼굴을 놓치면 서서 고개를 돌려 찾는다. 뒷모습은 아직 모른다.
   말을 듣고 대답하는 동안, 창이 열려 있는 동안, 물건을 찾는 동안에는 바퀴를 멈춘다 */
const STAND = 850, AGAIN = 1150;                             // 서는 거리, 이만큼 멀어지면 다시 간다 (mm)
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
  if (!yes) { const was = following, going = halted() || act.busy; if (going) stopAll(); followOff(); return was ? line1('followOff') : going ? line1('halted') : ''; }
  if (!canDrive) return line1('noWheel');
  if (power.empty || power.charging) return line1(power.charging ? 'plugged' : 'noPower');
  if (!canFollow) return line1('oldHub');
  if (!people.some(q => familyId(q.name) === 'ggdgg')) return line1('noFace');
  soloNo++; solo = false; if (!following) { following = true; halt = false; showFollow(); log('따라가기 켬'); followLoop(++followNo).catch(e => { log('따라가기 오류: ' + e.message); followOff(); }); }
  return line1('follow');
}
const covered = () => document.hidden || finding || !box.hidden || !el('who').hidden;
const chatting = () => speech.on || !['none', 'facing', 'left'].includes(stage);
// 지금 보이는 얼굴이 몸 정면에서 몇 도(왼쪽 +), 바닥에서 얼마나 먼지(mm). 고개를 든 만큼 셈해서 고친다
function spot() {
  if (!person.here || Date.now() - seenAt > 700) return null;
  const n = now1.nod * RAD, side = Math.tan(person.side * RAD), up = Math.tan(person.up * RAD), ahead = Math.max(.15, Math.cos(n) - up * Math.sin(n));
  return {angle:Math.atan2(side, ahead) / RAD + now1.pan + leaned, far:person.dist * Math.hypot(ahead, side), up:person.up};
}
function buddy() {                                           // 갱구당공공님일 때만. 달리다 흔들려 누구인지 잠깐 놓쳐도 얼굴이 이어지면 5초는 믿는다
  if (person.here && familyId(person.who) === 'ggdgg') sureAt1 = Date.now(); else if (person.who || guest || guestFace) sureAt1 = 0;
  return Date.now() - sureAt1 < 5000 ? spot() : null;
}
// 얼굴은 보이는데 멀어서 누구인지 모를 때. 1.7m쯤부터는 얼굴이 작아 알아보지 못해서 조금 다가가 본다
const unknown = () => person.who || guest || guestFace ? null : spot();
function sayFollow(k, gap) {                                 // 같은 말을 자주 해서 성가시지 않게
  if (mum || Date.now() - (spokeAt1[k] || 0) < gap * 60e3 || Date.now() - saidAt < 15e3) return;
  spokeAt1[k] = Date.now(); robotFace.say(line1(k), true);
}
// 사용자가 "멈춰"나 톡으로 멈춘 것을 알린다(집을 돌아다니던 map.js 가 듣는다). 혼자 놀거나 돌아다니던 중이었으면 true
let soloNo = 0, solo = false;
const halted = () => { const was = solo; soloNo++; solo = false; return !!window.yunaCar?.onstop?.() || was; };
/* "따라오지 마": 그 사람은 따라가지 않고 혼자 논다. 돌아다니기(robotFace.roam)가 있으면 그것을, 없으면 제자리에서 둘러본다 */
robotFace.alone = () => {
  if (!on) return ''; if (act.busy) stopAll(); followOff();
  const text = robotFace.roam?.(true); if (text) return text;
  playAlone(++soloNo).catch(e => log('혼자 놀기 오류: ' + e.message)); return line1('alone');
};
async function playAlone(no) {
  const mine = () => no === soloNo && on, any = a => a[Math.floor(Math.random() * a.length)]; solo = true;
  try {
    for (const from = Date.now(); mine() && Date.now() - from < 600e3;) {
      for (const at = Date.now(), wait = 4000 + Math.random() * 7000; mine() && Date.now() - at < wait;) await sleep(100);
      if (!mine() || covered() || chatting() || act.busy || finding) continue;
      const game = any([[['H', 45, 15], ['W', 900], ['H', 0, 20]], [['H', -45, 15], ['W', 900], ['H', 0, 20]], [['H', 25, 5], ['H', -25, 30], ['H', 0, 20]], [['H', 0, 38], ['W', 1200], ['H', 0, 15]],
        ...canGo() ? [[['T', 40], ['W', 1200]], [['T', -40], ['W', 1200]], [['T', 90], ['H', 20, 25], ['H', 0, 20]]] : []]);
      await act(async () => { for (const [kind, a, b] of game) { if (!mine() || chatting()) return; kind === 'W' ? await pause(a) : kind === 'H' ? await headTo(a, b) : await rove(kind, a); } })();
    }
  } finally { if (no === soloNo) solo = false; }
}
async function followLoop(no) {
  const mine = () => following && no === followNo && on;
  let bodyAt = 0, bodyGoal = null, bodyNear = 0; bodyShy = 0;
  let there = false, lostAt = Date.now(), scans = 0, last = 0, noddedAt = 0, blockedAt = 0, toldAt = 0, sharpAt = 0, whoAt = 0, shyUntil = 0, stayUntil = 0;
  if (!seeing) startEyes();
  loadReader().catch(() => {});
  newTrail(); if (now1.nod < 15) nodTo(28);                            // 낮은 곳에서 사람 얼굴을 보려면 고개를 들어야 한다
  while (mine()) {
    await sleep(60);
    if (!mine()) return;
    if (rollWhy === 'stuck') {                               // 바퀴가 걸렸다. 뒤로 빠져나와 돌아서 가 보고, 안 되면 도와 달라고 한다
      rollWhy = ''; brake(); scanning = true; let why = 'stuck'; freed = freed.filter(t => Date.now() - t < 60e3);
      try { await pause(300); const now = buddy(); if (freed.length < 3 && await backOff()) { freed.push(Date.now()); why = now ? await around(placeAt(now.angle, now.far), s => robotFace.say(s, true)) : 'ok'; } }
      catch (e) { if (!(e instanceof Quit)) throw e; why = ''; } finally { scanning = false; }
      if (!mine()) return;
      if (why === 'stuck') { followOff(); robotFace.say(line1('stuck'), true); return; }
      if (why === 'noway') stayUntil = Date.now() + 60e3; blockedAt = 0; lostAt = Date.now(); continue;
    }
    if (rollWhy === 'edge') { rollWhy = ''; followOff(); robotFace.say(line1('edge'), true); return; }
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
    if (who) bodyGoal = null, bodyNear = 0;
    if (!b && !person.here && window.dugiBody && !robotFace.listening && Date.now() > bodyShy) {
      if (Date.now() - bodyAt > 900) { bodyAt = Date.now(); const d = window.dugiBody.find(await detect(), 'ggdgg'); if (d) bodyGoal = {...placeAt(d.angle + now1.pan + leaned, clamp(d.far(tallOf1(d)), 500, 4000)), at:Date.now()}; if (!mine()) return; }
      if (bodyGoal && Date.now() - bodyGoal.at < 3000) {
        const w = wayTo(bodyGoal); b = {angle:w.angle, far:Math.max(w.far, 1060), up:0, body:true};
        if (w.far < 1300 || now1.front < 900 && Math.abs(w.angle) < 15) { // 다 왔다. 멈춰서 올려다보며 얼굴을 기다린다
          brake(); bodyNear ||= Date.now(); if (now1.nod < 32) nodTo(38); lostAt = Date.now();
          if (Date.now() - bodyNear > 8000) { bodyShy = Date.now() + 45e3; bodyNear = 0; bodyGoal = null; log('몸은 갱구당공공님 같은데 얼굴을 못 봄'); }
          continue;
        }
      } else bodyNear = 0;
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
    if (Math.abs(b.up) > 9 && Date.now() - noddedAt > 900) { const to = clamp(now1.nod + b.up * .7, 5, 45); if (Math.abs(to - now1.nod) > 5) { noddedAt = Date.now(); nodTo(to); } }
    if (Math.abs(now1.pan) > 6) { brake(); await headTo(0, now1.nod).catch(() => {}); continue; }
    if (there && who) {
      if (far < AGAIN && Math.abs(angle) < 20) { brake(); continue; }
      if (far >= AGAIN + 250) { sayFollow('again', 3); if (speech.on) { there = false; continue; } }
      there = false;
    }
    const wall = now1.front < 520;                           // 다리나 물건이 바로 앞에 있다. 허브도 45cm 앞에서 스스로 선다
    if (!who && (far < stand || wall && far < AGAIN + 300) && Math.abs(angle) < 12) { brake(); continue; }
    if ((far < STAND || wall && far < AGAIN + 300) && Math.abs(angle) < 12) {
      there = true; brake(); log(`옆에 옴 ${angle.toFixed(0)}°, ${Math.round(far / 10)}cm`); sayFollow('came', 3); continue;
    }
    // 얼굴이 화면에서 너무 빨리 지나가면 놓치므로, 멀리 있어 작게 보일 때는 천천히 돈다
    const most = clamp((box0?.w || 60) / video().videoWidth * 320, 10, 30), turn = Math.abs(angle) < 4 ? 0 : clamp(angle * .8, -most, most);
    let speed = Math.abs(angle) < 25 && far > stand ? clamp((far - stand) * .35, 50, 160) : 0;
    if (wall && speed) { blockedAt ||= Date.now(); speed = 0; if (Date.now() - blockedAt > 1500 && Date.now() > stayUntil) {
      brake(); scanning = true; let why = 'stop';
      try { await pause(400); const goal = placeAt(angle, far); why = await around(goal, s => robotFace.say(s, true)); if (why === 'noway') { robotFace.say(line1('noway'), true); why = await backTrack() === 'stuck' ? 'stuck' : why; } }
      catch (e) { if (!(e instanceof Quit)) throw e; } finally { scanning = false; }
      if (!mine()) return;
      if (why === 'stuck') { followOff(); robotFace.say(line1('stuck'), true); return; }
      if (why !== 'ok') stayUntil = Date.now() + 60e3;       // 길이 없으면 1분은 다시 해 보지 않는다
      blockedAt = 0; lostAt = Date.now(); continue;
    } } else if (!wall) blockedAt = 0;
    if (speed && banAhead(300) < 120) speed = 0;             // 금지구역 앞에서는 몸만 돌려 본다
    if (speed || turn) roll(speed, turn); else brake();
    if (Date.now() - toldAt > (blockedAt ? 15000 : 2000)) { toldAt = Date.now(); log(`가는 중 ${angle.toFixed(0)}°, ${Math.round(far / 10)}cm${who ? '' : b.body ? ', 몸으로 봄' : ', 누구인지 보러'}${blockedAt ? ', 앞이 막힘' : ''}`); }
    await sleep(90);
  }
}
/* ── 말로 시키는 동작 ──
   움직이라는 말이면 {reply, mood}를 돌려주고 곧바로 움직인다. 아니면 null. 앞으로는 시킨 거리만큼, 뒤로는 센서가 없어 15cm까지만 간다.
   "앞으로 잘 부탁해"나 "뒤로 가지 마"에 움직이지 않게, 말 전체가 시키는 말일 때만 알아듣는다. "앞으로 갔다가 왼쪽으로 돌아"처럼 이어도 된다.
   움직임은 [종류, 값, 값]: D 앞뒤 mm, F 앞으로 멀리 mm, T 돌기 도, H 고개(좌우, 위. null 은 그대로), W 쉬기 ms, C 부른 사람에게 가기 */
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
  [like1('(?:(?:고개|머리)(?:를|을|만|좀)*)?(왼쪽|왼|오른쪽|오른)(?:으로|을|에)?(?:고개|머리)?(?:를|을|만|좀)*(?:봐|보|쳐다)'), (z, m) => [m[1][0] === '왼' ? 'lookLeft' : 'lookRight', ['H', (m[1][0] === '왼' ? 1 : -1) * clamp(z.deg || 50 * z.size, 10, 70), null]]],
  [like1(`(?:고개|머리)(?:를|을|만|좀)*(왼쪽|왼|오른쪽|오른)?(?:으로)?${HOW}(?:${SPIN}|움직여)`), (z, m) => [(m[1] || '왼')[0] === '왼' ? 'lookLeft' : 'lookRight', ['H', ((m[1] || '왼')[0] === '왼' ? 1 : -1) * clamp(z.deg || 50 * z.size, 10, 70), null]]],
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
  [like1(`(?:제자리에서|제자리)?${HOW}(?:빙글빙글|빙글|빙그르르)?${HOW}(?:${SPIN})`), z => z.on ? ['spinOn', ['G', 'T']] : null],
  [like1(`(?:제자리에서|제자리)?${HOW}(?:한바퀴|빙글빙글|빙글|빙그르르)${HOW}(?:${SPIN})?`), z => ['around', ...Array(Math.min(z.times || 1, 3) * 2).fill(['T', 180])]],
  [like1(`유턴|반바퀴${HOW}(?:${SPIN})?|뒤(?:로|쪽으로)?${HOW}(?:${SPIN})|뒤(?:를|쪽을|에|쪽)?(?:봐|보)`), () => ['around', ['T', 180]]],
  [like1(`(왼쪽|왼|좌|오른쪽|오른|우)(?:으로|로|편으로)?${HOW}(?:${SPIN}|틀어|꺾어)`), (z, m) => side(m[1], z, false)],
  [like1(`(왼쪽|왼편|좌측|오른쪽|오른편|우측|옆)(?:으로|로)${HOW}(?:${GO})?`), (z, m) => side(m[1], z, true)],
  [like1(`(?:뒤|뒤쪽|뒷쪽|뒤쪽편)(?:으로|로)${HOW}(?:${GO}|빼|빠져)?`), z => back(z)],
  [like1(`(?:앞|앞쪽)(?:으로|로)${HOW}(?:${GO}|나가|나와)?|전진|직진|출발`), z => ahead(z)],
  [like1('(?:가|달려|움직여|움직이|뛰어|걸어)'), (z, m, t) => t.length < 2 && !z.cm ? null : ahead(z)],
  [like1('(?:이동|전진)'), z => z.cm ? ahead(z) : null],      // "5미터 이동해"
  [like1('(?:돌아|회전)'), () => ['around', ['T', 180], ['T', 180]]]
];
const bob = n => { const b = clamp(now1.nod, 12, 33); return [...Array(Math.min(n, 5))].flatMap(() => [['H', null, b + 12], ['H', null, b - 8]]).concat([['H', null, b]]); };
const wag = n => [...Array(Math.min(n, 5))].flatMap(() => [['H', 25, null], ['H', -25, null]]).concat([['H', 0, null]]);
const back = z => [z.cm > 15 || z.on ? 'backMax' : 'back', ['D', -clamp(z.cm * 10 || 150 * z.size, 30, 150)]];
const ahead = z => z.on ? ['goOn', ['G', 'D']] : ['front', z.cm > 40 ? ['F', z.cm * 10] : ['D', clamp(z.cm * 10 || 200 * z.size, 30, 400)]];
const side = (where, z, go) => {                             // "왼쪽으로 돌아"는 돌기만, "왼쪽으로 가"는 돌고 나서 앞으로
  const left = /^(왼|좌|옆)/.test(where), full = clamp(z.deg || (go ? 90 : 90 * Math.min(z.size, 1)), 5, 180);
  if (z.on && !go) return ['spinOn', ['G', 'T', left ? 1 : -1]];
  return [left ? 'left' : 'right', ['T', left ? full : -full], ...go ? [ahead(z)[1]] : []];
};
const NUMS = {한:1, 하나:1, 두:2, 세:3, 네:4, 다섯:5, 여섯:6}, TENS = '영일이삼사오육칠팔구';
const ONES = {한:1, 두:2, 세:3, 네:4, 다섯:5, 여섯:6, 일곱:7, 여덟:8, 아홉:9, 열:10};
const digits = t => t.replace(/메타|메다|미타|(?<=[\d일이삼사오육칠팔구십백점반한두세네섯곱덟홉열])m(?!m)/g, '미터').replace(/(한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)(?=미터)/g, (all, n) => ONES[n]).replace(/([\d일이삼사오육칠팔구])점([\d일이삼사오육칠팔구])미터/g, (all, a, b) => { const n = x => /\d/.test(x) ? +x : TENS.indexOf(x); return n(a) * 100 + n(b) * 10 + 'cm'; })
  .replace(/(?<=미터)([이삼사오육칠팔구])?십([일이삼사오육칠팔구])?(?!도|번|초|분)/g, (all, b, c) => (b ? TENS.indexOf(b) : 1) * 10 + (c ? TENS.indexOf(c) : 0)).replace(/([일이삼사오육칠팔구]?백)?([일이삼사오육칠팔구]?십)?([일이삼사오육칠팔구])?(?=센티|센치|cm|미터|도(?![리와]))/g, (all, a, b, c) => {
  const n = x => x ? x.length > 1 ? TENS.indexOf(x[0]) : 1 : 0, v = n(a) * 100 + n(b) * 10 + (c ? TENS.indexOf(c) : 0); return v || all; })
  .replace(/(한|두|세|네|다섯|여섯)(?=번(?!만)|걸음|바퀴)/g, (all, n) => NUMS[n]).replace(/센티미터|센티|센치/g, 'cm').replace(/(\d+)미터반/g, (all, n) => n * 100 + 50 + 'cm').replace(/반미터/g, '50cm').replace(/(\d+)미터(\d+)(?:cm)?(?!도|번|초|분|\d)/g, (all, n, k) => n * 100 + (k.length > 1 ? +k : k * 10) + 'cm').replace(/(\d+)미터/g, (all, n) => n * 100 + 'cm');
let lastMove = {go:null, at:0};
// 말을 할 일로 바꾼다: {say, steps} 또는 {ask} 또는 {stop} 또는 null
function moveWords(text) {
  let t = digits(text.replace(/(\d+)[.,](\d+)\s*(?:m(?!m)|미터|메타)/gi, (all, a, b) => Math.round(+(a + '.' + b) * 100) + 'cm').replace(/[\s,.!?~"'“”‘’]/g, '').toLowerCase().replace(/^(두기야|두기|뚜기야|야)/, '')).replace(/1번/g, '한번').replace(/1바퀴/g, '한바퀴');
  if (t.length > 45) return null;
  if (/^(?:아니야|아니)?(그만|그만해|그만돌아|그만춰|움직이지마|가만히있어|가만있어|서|스톱|stop|멈춰)(줘|요|봐)?$/.test(t)) return {stop:true};
  if (/(라고|라)하면.*(가|나|지|어|해|니|까)요?$|(갈|움직일|이동할|돌|돌릴|출|끄덕일|점프할|올|흔들)수(는|도)?있(어|니|나|지|을까)요?$|(움직여|이동해|움직이|동작)(지)?(니|나|냐)$/.test(t) && /앞|뒤|왼|오른|움직|이동|춤|끄덕|점프|고개|돌/.test(t)) return {ask:true};
  if (/지마|지말|하지않|려면|으면|(?<!하)면|왜|언제/.test(t.replace(/정면|방면/g, ''))) return null;
  if (lastMove.go && Date.now() - lastMove.at < 60000 && /^(조금만|조금|좀|한번)?(더|다시)(한번)?(가|와|돌아|움직여|해)?(봐|줘|줘요|요|볼래)?$/.test(t)) return lastMove.go;
  // 방금 고개를 움직였는데 "아니, 위쪽"처럼 고쳐 말하면 방향만 말해도 알아듣는다
  const fix = lastMove.go && Date.now() - lastMove.at < 30000 && /^(up|down|left|right|look)/.test(lastMove.go.say) && t.replace(/^(아니야|아니요|아니|그게아니라|거기말고|(왼|오른|위|아래)쪽말고)+/, '').match(/^(위|위쪽|윗쪽|아래|아래쪽|왼쪽|오른쪽|정면|앞)(이야|이라고|이요|요|말이야|이라니까|으로|로|을|를)*$/);
  if (fix) t = fix[1] + '봐'; else if (/^아니/.test(t) && /봐|보|돌|가|들|숙/.test(t)) t = t.replace(/^(아니야|아니요|아니)/, '');
  t = t.replace(/[윗웟웃]쪽/g, '위쪽').replace(/바라(?=[봐보])/g, '').replace(/(쪽|위|아래|쪽을|쪽으로|위를|위로|아래를|아래로)좀(?=봐|보)/g, '$1').replace(/보라고(요|했어|했잖아|했는데)?$|보라니까$|보랬잖아$/, '봐').replace(/(가|봐|와|돌아|들어|숙여|돌려|춰|멈춰|움직여)라(고|니까)(요|했어|했잖아)?$/, '$1').replace(/(으로|로|에|이리)오라(고|니까)요?$/, '$1와').replace(/(들|들으|숙이|돌리|돌|추|멈추|움직이|끄덕이)라(고|니까)(요|했어|했잖아)?$/, (all, v) => ({들:'들어', 들으:'들어', 숙이:'숙여', 돌리:'돌려', 돌:'돌아', 추:'춰', 멈추:'멈춰', 움직이:'움직여', 끄덕이:'끄덕여'})[v]).replace(/왼편|왼켠/g, '왼쪽')
    .replace(/^(위쪽|위|아래쪽|아래)(으로|로)(고개|머리)(를|좀)*(돌려|들어|올려|숙여|내려|움직여)/, '$1봐').replace(/^(고개|머리)(를|좀|조금)*(위쪽|위|아래쪽|아래)(으로|로)(돌려|움직여)?(?=$|줘|봐)/, '$3봐');
  t = t.replace(/(내가)?(멈추라고|서라고|그만하라고|그만이라고)할때까지|(멈출|막힐|벽이?나올|벽에?닿을)때까지|끝까지/g, '계속').replace(/(이동|전진|직진|출발|회전)하(라고|라니까|라|자|세요|시오|렴)(요|했어|했잖아|했는데)?$/, '$1해');
  t = t.replace(/좌회전/g, '왼쪽으로돌아').replace(/우회전/g, '오른쪽으로돌아').replace(/뒤돌아/g, '뒤로돌아');
  const parts = t.replace(/(갔다가|가고나서|가고|간다음에?|간뒤에?|가서)/g, '가|').replace(/(돌고나서|돌고|돈다음에?|돌아서|돌았다가)/g, '돌아|')
    .replace(/(보고나서|보고|본다음에?|봤다가)/g, '봐|').replace(/(추고나서|추고|춘다음에?)/g, '춰|').replace(/(이고나서|이고|인다음에?)/g, '여|').replace(/(하고나서|하고|한다음에?|했다가|한뒤에?)|그리고|그다음에?|그러고나서|그러고|다음에/g, '|').split('|').filter(Boolean);
  if (!parts.length || parts.length > 5) return null;
  const all = [];
  for (const q of parts) {
    const z = {cm:+(q.match(/(\d+)cm/) || [])[1] || +(q.match(/(\d+)걸음/) || [])[1] * 10 || 0, deg:+(q.match(/(\d+)도/) || [])[1] || 0, times:+(q.match(/(\d+)(?:번|바퀴)/) || [])[1] || 0,
      on:/계속|쭉/.test(q) && !/\d+(cm|걸음|도|번|바퀴)|한바퀴/.test(q), size:/조금|살짝|약간|좀만/.test(q) ? .5 : /많이|쭉|크게|계속/.test(q) ? 2 : 1};
    const bare = q.replace(/(\d+|한)바퀴만?/g, '한바퀴').replace(/^(왼쪽|오른쪽)(?:으로)?((?:\d+도)?)(고개|머리)(?:를|만|좀)?/, '$3$1으로$2').replace(/\d+(cm|도|걸음|번)(만큼|정도|만|쯤)*|한번만?/g, ''); // 숫자는 이미 읽었으니 뺀 말로 맞춘다
    let got = null; for (const [re, make] of WORDS) { const m = bare.match(re); if (m && (got = make(z, m, bare))) break; }
    if (!got) return null;
    let steps = got.slice(1); if (z.times > 1 && /^(D|F|T)$/.test(steps[0][0]) && got[0] !== 'around') steps = [...Array(Math.min(z.times, 4))].flatMap(() => steps);
    all.push({say:got[0], steps});
  }
  if (fix && all[0].steps[0][0] === 'H' && all[0].steps[0][1] === null) all[0].steps = [['H', 0, all[0].steps[0][2]]]; // 잘못 돌아간 고개를 되돌리며
  return all.length === 1 ? all[0] : {say:'combo', steps:all.flatMap(x => x.steps)};
}
/* "기타를 찾아서 기타 쪽으로 가 봐", "의자 앞으로 가": 찾아갈 물건 이름. 아니면 ''
   방 이름은 지도(map.js)가, "뒤쪽으로 가"는 moveWords 가, 사람과 인터넷에서 찾을 것은 다른 데가 맡는다 */
const NOT_THING = /사진|영상|노래|음악|정보|뉴스|소식|날씨|검색|인터넷|방법|맛집|가격|뜻|정답|일정|메모|수첩|번호|하는\s*법|는\s*법|이름|누구|사람|엄마|아빠|갱구당|마스터|퀸|아저씨|아줌마|친구|방$|거실|주방|부엌|현관|화장실|욕실|침실|서재|베란다|발코니|연구실|작업실|복도|학교|회사|집$|병원|마트|가게|식당|역$/;
const NOT_PLACE = /^(앞|뒤|왼|오른|좌|우|옆|위|윗|아래|밑|이|그|저|요|내|네|나|너|니|제|우리|반대|양|바깥|밖|안|여기|거기|저기|어느|어디|아무|다른|맞은|한|휴|두기|정면|중앙|가운데|구석|끝|\d.*)$/;
const TO = '(?:(?:이|가)?\\s*있는\\s*(?:데|곳|쪽|방향)|\\s*(?:쪽|앞|옆|곁|근처|가까이))(?:까지|으로|로|에)?|\\s*(?:한테|에게)(?:로)?|까지', WALK = '(?:(?:좀|한\\s*번|천천히|빨리|얼른|가까이)\\s*)*(?:가|다가|이동|달려|와|움직)';
const FLAT = /창가|창문|유리창|통창|커튼|블라인드|창(?=$|\s)|벽(?=$|\s)|(?:방|현관|출입|나가는\s*)?문(?=$|\s)/; // 넓고 평평한 것. 도착하면 나란하게 마주 선다
let lastGoal = {};
// "문밖으로 나가", "방에서 나가 봐". "밖에 나가고 싶어"나 "방에서 나가서 거실로 가"는 아니다
const LEAVE = /^(?:두기야|두기|야|자|그럼|이제|한번|다시|좀|천천히)*(?:(?:방문|문|방|거실|안방)밖(?:으로|에|까지)?|밖으로|(?:(?:방문|문|방)?밖(?:에있는|에|의|으로)?)?복도(?:쪽)?(?:로|으로|까지)|(?:이방|방|안방|거실|여기)에서(?:밖으로)?|(?:방문|문)(?:으로|을|를)?(?:통해서?|지나서?)?(?:밖으로)?)(?:좀|한번|천천히|조심히|조심해서)*(?:나가|나와|지나가|통과해|통과하)(?:봐|보자|볼래|볼까|줘|줄래|라|라고|자|요|세요|봐요|봐라)?$|^(?:두기야|두기)?(?:(?:방문|문|방)밖|(?:(?:방문|문|방)?밖)복도)(?:으로|로|까지)(?:좀)?(?:가|이동해)(?:봐|줘|라|자|요)?$/;
function goal(text) {
  if (LEAVE.test((text || '').replace(/[\s,.!?~"'“”‘’]/g, ''))) { lastGoal = {what:'열린 문틀(문짝이 아니라, 방 밖 복도가 보이는 뚫린 자리) 찾아봐', name:'문', walk:true, flat:true, exit:true}; return lastGoal.what; }
  let t = (text || '').replace(/[,.!?~"'“”‘’]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^((두기야|두기|뚜기야|야|자|그럼|이제|아니|이\s?방에서|이\s?방\s?안에서|방에서|방\s?안에서|여기서|여기에서|저기서|집에서|주변에서|한번|다시|가서|좀|더|조금|천천히|똑바로|빨리|얼른|쭉|곧장|계속)\s+)+/, '');
  if (t.length > 45 || /지\s*(마|말)|못|안\s*가|왜|언제|았|었|했|려면|으면/.test(t)) return '';
  const a = t.match(/^(.{1,16}?)(?:을|를|좀|도|이|가)?\s*(?:어디\s*(?:에\s*)?있(?:는지|나)\s*)?(?:좀\s*|한\s*번\s*)*찾아\s*(?:서|가|봐|보|줘|주|라|와|내|다가|$)/), b = !a && t.match(new RegExp(`^(.{1,14}?)(?:${TO})\\s*${WALK}`));
  const c = !a && !b && t.match(new RegExp(`^(.{1,10}?)(?:으로|로)\\s*${WALK}`)), known = c && (FLAT.test(c[1]) || [...THINGS, ...TALLS].some(k => k[0].test(c[1]))) ? c : null; // "창가로 가". 아는 물건일 때만
  const name = (a || b || known)?.[1].trim().replace(/^(저기|여기|거기)\s*(있는|보이는)?\s+|^(저|이|그|내|우리|제)\s+/, '').replace(/^키타$/, '기타');
  if (!name || name.replace(/\s/g, '').length > 12 || NOT_THING.test(name) && !FLAT.test(name) || NOT_PLACE.test(name)) return '';
  if (/^(뭐|뭘|무엇|무언가|아무거나|길|답|다른 거|이거|그거|저거|나|너|휴|두기)$/.test(name)) return '';
  if (!a && (moveWords(text) || /돌아|돌고|만큼/.test(name) || /(쪽|편|바퀴|센티|미터|걸음|cm|도)$/.test(name))) return '';
  const flat = name.match(FLAT)?.[0] || '', called = name === '기타' ? '기타(줄이 여섯 개인 악기)' : /창|커튼|블라인드/.test(flat) ? '창문(유리창, 커튼이나 블라인드가 쳐 있어도 됨)' : flat === '벽' ? '벽(가구에 가리지 않은 빈 벽면)' : name;
  lastGoal = {what:called + ' 찾아봐', name, walk:!a || /(가|다가|이동|와|서)\s*(가|봐|줘|라|있|서|$)|(쪽|앞|옆)(으로|에)?/.test(t.slice(a[0].length)), flat:!!flat};
  return lastGoal.what;
}
// 못 끝내고 선 까닭. 얼굴에 다음 지시까지 크게 남는다(12/25 사용자 "아무 화면도 안 떴는데 … 포기하고 가만히 있는 건가?")
const GAVE_UP = {ban:'못 가는 곳 앞이라 멈췄어요', nobody:'사람을 못 찾았어요', near:'앞이 막혀서 멈췄어요', noway:'길이 막혀서 멈췄어요', noPath:'길이 막혀서 멈췄어요', edge:'바닥이 끊겨 보여서 멈췄어요', stuck:'바퀴가 걸려서 멈췄어요', slip:'바퀴가 헛돌아서 멈췄어요', empty:'배터리가 없어서 멈췄어요', low:'배터리가 적어서 멈췄어요', none:'바퀴가 대답을 안 해서 멈췄어요', link:'연결이 끊겨서 멈췄어요', head:'고개가 걸려서 멈췄어요', longWay:'많이 와서 멈췄어요'};
let moveNo = 0, coming = false, comeStage = '';                 // comeStage: 'find' 찾는 중, 'open' 넓은 곳으로 나가는 중, 'go' 다가가는 중. 얼굴 화면이 보여 준다
// 앞을 막은 것의 이름. 폰이 알면 폰으로, 모르면 사진 한 장으로 묻는다. 사람이 보이면 사진을 보내지 않는다. 모르면 ''
async function whatBlocks(image, net) {
  const by = await blocker(); if (by && (by.sure || by.name === '사람')) return by.name;
  const q = askWhat(image, net, '사진은 바닥을 달리는 작은 로봇이 앞을 본 거야. 바로 앞에서 길을 막은 것의 이름만 한 낱말로 말해.'); if (!q) return '';
  for (const from = Date.now(); q.said === null && Date.now() - from < 8000;) await pause(80);
  return !q.said || q.said.length > 10 || /몰라|모르|없/.test(q.said) ? '' : q.said;
}
// 사진 한 장을 보내고 기다리지 않는다. 답이 오면 said 에 들어간다. 사람이 앞에 있거나 물을 수 없으면 null
function askWhat(image, net, heard) {
  if (coming || !password || !mayAsk1() || typeof askServer !== 'function' || !image || person.here) return null; // 사람에게 가는 중에는 사진을 안 보낸다
  asks.push(Date.now()); const q = {said:null};
  askServer({action:'look', heard, image:jpeg(image), history:[]}, net).catch(() => null).then(r => {
    if (net.signal.aborted) return;
    q.said = (r?.ok && r.reply || '').replace(/[.!?~"']/g, '').replace(/(이에요|예요|이요|요)$/, '').trim(); log(`막은 것 사진: ${r?.ok ? q.said.slice(0, 20) : '오류 ' + (r?.error || '늦음')}`);
  });
  return q;
}
// 벽처럼 넓은 것에 막혔을 때: 왼쪽과 오른쪽 가운데 더 트인 쪽을 보고 선다. 둘 다 막혔으면 온 쪽으로 돈다. 거기도 막혔으면 false
async function turnOpen() {
  const free = {}; await turnBody(80); free.left = await open2(); await turnBody(-160); free.right = await open2();
  log(`왼쪽 ${Math.round(free.left / 10)}cm, 오른쪽 ${Math.round(free.right / 10)}cm`);
  if (Math.max(free.left, free.right) < 600) { await turnBody(-100); const back = await open2(); log(`둘 다 좁아서 뒤로 돎: ${Math.round(back / 10)}cm`); return back > 600; }
  if (free.left > free.right) await turnBody(160); return true;
}
/* "앞으로 5m 가": 시킨 거리만큼 서지 않고 똑바로 간다(12/24 사용자). 앞 센서에 무엇이 잡히면 거기서 선다.
   걸렸다가 옆으로 비켜 섰으면 가던 쪽으로 다시 돌아 남은 만큼 간다. {why: 다 갔으면 '', went: 가던 쪽으로 나아간 mm} */
const SHORT = {ban:'여기부터는 못 가는 곳이라 섰어요.', near:'앞이 막혀서 섰어요.', edge:'바닥이 없는 것 같아서 섰어요.', stuck:'바퀴가 걸렸어요. 좀 도와줄래요?', empty:'배터리가 없어서 섰어요.', none:'바퀴가 대답을 안 해서 못 가요. 연결 좀 봐 줄래요?', link:'허브와 연결이 끊겼어요.'};
const length1 = mm => mm < 950 ? `${Math.max(0, Math.round(mm / 10))}cm` : `${Math.floor(Math.round(mm / 10) / 100)}m${Math.round(mm / 10) % 100 ? ` ${Math.round(mm / 10) % 100}cm` : ''}`;
async function goFar(mm) {
  if (Math.abs(now1.pan) > 4) await headTo(0, now1.nod);
  await floorGuard();
  const from = {...pos}, way0 = pos.th, c = Math.cos(way0 * RAD), k = Math.sin(way0 * RAD), gone = () => (pos.x - from.x) * c + (pos.y - from.y) * k, h0 = now1.heading;
  const straight = () => headSign && h0 !== undefined && now1.heading !== undefined ? clamp(-turnTo((now1.heading - h0) * headSign) * 1.5, -15, 15) : 0; // 조금씩 휘는 것을 바로잡는다
  let why = '', freed1 = 0; log(`앞으로 ${length1(mm)} 가기`);
  while (mm - gone() >= 40) {
    const left = mm - gone(), long = canFollow && left > 450 && now1.front > 560, r = long ? await rove('G', left, () => power.empty ? null : straight()) : await rove('D', clamp(left, 40, 400));
    if (r.ban) { why = 'ban'; break; }
    if (long && r.why === 'near' && !r.freed) continue;      // 길게 달리기는 45cm 앞에서 선다. 거기부터는 끊어서 더 다가간다
    if (r.freed) { if (++freed1 > 4) { why = 'stuck'; break; } await turnBody(turnTo(way0 - pos.th)); if (await open2() < 300) { why = 'near'; break; } continue; }
    if (power.empty) { why = 'empty'; break; }
    if (!['ok', 'time'].includes(r.why)) { why = r.why; break; }
    if (r.went < 10 && ++freed1 > 4) { why = 'stuck'; break; }
  }
  log(`${length1(mm)} 가운데 ${length1(gone())} 감${why ? ': ' + why : ''}`); return {why, went:Math.max(0, gone())};
}
/* "계속 앞으로 가", "계속 돌아": 멈추라고 할 때까지. 톡, "멈춰", "두기야"에 선다(잘못 들은 "두기야"면 이어서 간다). 앞으로 갈 때는 거리 한도가 없다(12/24 사용자 "센서가 앞의 장애물을 인식할때까지 계속 가야해"). 돌기만 열 바퀴에서 선다.
   앞이 막히면 서서 사진으로 무엇인지 보고, 돌아서 가던 쪽으로 계속 간다. 벽처럼 넓으면 트인 옆으로 꺾어서 간다 */
const WIDE1 = /벽|문|창|커튼|장$|장롱|책꽂이|냉장고|소파|침대|싱크대|서랍|세탁기/;
async function goOn(kind, way = 1) {
  if (Math.abs(now1.pan) > 4) await headTo(0, now1.nod);
  if (kind === 'D') await floorGuard();
  let went = 0, blocks = 0, blockAt = 0, seen = null, seenAt2 = 0, way0 = pos.th; const net = new AbortController(), speak = s => robotFace.say(s, true); log(kind === 'D' ? '계속 가기' : '계속 돌기');
  try {
    while (kind === 'D' || went < 3600) {
      const look = () => { if (now1.front < 1100 && now1.front > 400 && camera() && Date.now() - seenAt2 > 700) { seen = copyOf(768); seenAt2 = Date.now(); } }; // 너무 가까우면 무엇인지 안 보이니 다가가는 중의 장면을 붙잡아 둔다
      if (kind === 'D') look();
      const long = kind === 'D' && canFollow && now1.front > 560; // 앞이 트였으면 서지 않고 이어 달린다. 48cm 앞에서 서면 거기부터 살살 다가간다
      const r = long ? await rove('G', 100000, gone => { look(); return power.empty || power.level === '적음' && went + gone > 1500 ? null : 0; }) : await rove(kind, kind === 'D' ? 400 : 180 * way); went += Math.abs(r.went); if (went - blockAt > 1500) blocks = 0; // 잘 가고 있으면 막힌 횟수를 새로 센다
      if (long && r.why === 'near' && !r.freed && !r.ban) continue;
      if (r.freed && r.moved) {                              // 걸렸다가 트인 쪽으로 옮겨 섰다. 처음 가던 쪽으로 이어 가고, 같은 곳에서 거듭 걸리면 트인 쪽으로 아예 바꾼다
        blockAt = went; if (++blocks > 12) return 'noPath'; seen = null;
        if (r.again > 2) { way0 = pos.th; log('여기는 자꾸 걸려서 다른 쪽으로 감'); }
        else { await turnBody(turnTo(way0 - pos.th)); if (await open2() < 450) way0 = pos.th; }
        continue;
      }
      if (kind === 'D' && r.why === 'near') {
        blockAt = went; if (++blocks > 12) return 'noPath';
        if (r.ban) { log('금지구역이라 옆으로 돎'); if (!await turnOpen()) return 'ban'; way0 = pos.th; continue; }
        if (canNear && !r.freed && now1.front > 125) { tell('Q100'); try { await rove('D', 140); } finally { if (on) tell('Q220'); } } // 새 허브 코드면 10cm 앞까지 다가선다
        await ready(200); const what = await whatBlocks(seen || copyOf(768), net); seen = null;
        const wide = WIDE1.test(what) && what !== '창고'; let why = 'noway';
        if (!wide) why = await around(placeAt(turnTo(way0 - pos.th), 1100), speak, what, 2); // 두 번 비켜도 막혀 있으면 벽처럼 넓은 것이다
        else { speak(`${ga1(what)} 앞에 있네요. 옆으로 가 볼게요!`); await backOff(); }
        if (why === 'noway') { if (!await turnOpen()) return 'noPath'; way0 = pos.th; }
        else if (why !== 'ok') return why;
        else await turnBody(turnTo(way0 - pos.th));
        continue;
      }
      if (!['ok', 'time'].includes(r.why)) return r.why;
      if (kind === 'D' && power.level === '적음' && went > 1500) return 'low';
    }
    return 'longWay';
  } catch (e) { if (e instanceof Bad) return e.message; throw e; } finally { net.abort(); log(`모두 ${kind === 'D' ? Math.round(went / 10) + 'cm 감' : went + '° 돎'}`); }
}
function move(text) {
  if (/^(두기야)?(네|너의?|니)?바퀴(값|크기|를|을|도|좀|한번|다시)*(맞춰|맞추|재|보정|조정)|^(두기야)?(바퀴)?(캘리브레이션|칼리브레이션|보정)(을|좀)?(하자|해)/.test((text || '').replace(/[\s,.!?~]/g, ''))) {
    if (!on) return {reply:line1('noCar'), mood:'sad'}; if (!canDrive) return {reply:line1('noWheel'), mood:'sad'}; if (power.empty) return {reply:line1('noPower'), mood:'sad'};
    if (finding || act.busy) return {reply:'지금 하던 것부터 끝낼게요!', mood:'curious'};
    followOff(); act(async () => { await pause(1500); const s = await calibrate(); say1(s); robotFace.say(s, true); })();
    return {reply:'네, 바퀴를 맞춰 볼게요!', mood:'happy'};
  }
  const go = moveWords(text || ''); if (!go) return null;
  const say = (k, mood = 'happy') => ({reply:line1(k), mood});
  if (go.stop) { stopNo++; if (!halted() && !act.busy && !finding && !following) return null; stopAll(); return say('halted', 'calm'); }
  if (!on) return say('noCar', 'sad');
  if (go.ask) return say('canMove');
  if (!canDrive && go.steps.some(x => 'DFTCG'.includes(x[0]))) return say('noWheel', 'sad');
  if (power.empty && go.steps.some(x => 'DFTCG'.includes(x[0]))) return say('noPower', 'sad');
  followOff(); lastMove = {go, at:Date.now()};
  stayAt = 0; const no = ++moveNo; if (act.busy || finding) stopAll();   // 움직이거나 찾는 중에 다른 것을 시키면 하던 것을 멈추고 새것을 한다
  (async () => {
    while (act.busy || scanning || finding) await sleep(40);
    if (no !== moveNo || !on) return;
    // 부르면 바로 서서 듣는다. 하던 것은 거기서 끝나고, 새로 시킬 때까지 기다린다(12/24 사용자)
    let bad = '', from = Date.now(), callStop = 0, at = 0, short = null; const called = setInterval(() => { if (window.nameEar?.calledAt > from && act.busy) { from = Date.now(); log('"두기야" 듣고 멈춤'); stopAll(); callStop = stopNo; } }, 60);
    await act(async () => {
      { const h = robotFace.heard || ''; log(h && h !== text ? `들은 말 "${h.slice(0, 40)}" → AI가 고른 동작 "${text.slice(0, 20)}"` : `들은 말 "${text.slice(0, 40)}"`); } log('말로 움직이기: ' + go.steps.map(x => x[0] + x.slice(1).map(v => typeof v === 'number' ? Math.round(v) : v || '-').join('/')).join(' '));
      for (; at < go.steps.length; at++) { const [kind, a, b] = go.steps[at];
        if (kind === 'W') await pause(a);
        else if (kind === 'H') { const p = a === null ? now1.pan : a, n = b === null ? now1.nod : b; if (!await headTo(p, n)) await headTo(p, n); } // 한 번 걸리면 다시 해 본다
        else if (kind === 'L') { const f = spot(); if (f) await headTo(clamp(f.angle, -70, 70), clamp(now1.nod + f.up, 0, 45)); else bad = await lookForMe(false) ? '' : 'nobody'; }
        else if (kind === 'C') bad = await come();
        else if (kind === 'G') bad = await goOn(a, b);
        else if (kind === 'F') { const r = await goFar(a); bad = r.why; if (bad) short = r; }
        else {
          if (Math.abs(now1.pan) > 4) await headTo(0, now1.nod);
          const r = await rove(kind, a); if (!['ok', 'time'].includes(r.why)) bad = r.ban ? 'ban' : r.why;
        }
        if (bad) break;
      }
    })();
    clearInterval(called); lastMove.at = Date.now(); if (callStop) return;
    if (!bad || bad === 'stop' || no !== moveNo) return;
    for (const from = Date.now(); speech.on && Date.now() - from < 8000;) await sleep(100); // 하던 말이 끝난 뒤에 까닭이나 결과를 말한다
    if (short) { robotFace.failed?.(GAVE_UP[bad] || '더 못 가서 멈췄어요'); robotFace.say(`${length1(short.went)} 가고 ${SHORT[bad] || '더 못 가서 섰어요.'}`, true); return; }
    if (bad !== 'here') robotFace.failed?.(GAVE_UP[bad] || '더 못 가서 멈췄어요');
    robotFace.say(SAY[bad] && !['stuck', 'head', 'link', 'empty'].includes(bad) ? line1(bad) : trouble(bad, line1('noGo')), true);
  })();
  return say(go.say);
}
// 같은 뜻의 다른 말을 한 가지로: "계속해서", "멈추지 말고" → "계속", "가야 해", "갔으면 좋겠어" → "가"
const plain = text => (text || '').replace(/계속\s*해서/g, '계속').replace(/(멈추지|서지|쉬지)\s*(말고|않고|마고)/g, '계속').replace(/(^|\s)그냥\s*/g, '$1').replace(/가야\s*(해|돼|되)(요)?(?=[\s.!?~]*$)|갔으면\s*(좋겠어|해)(요)?(?=[\s.!?~]*$)/, '가');
/* "더 빨리 가", "천천히 가": 달리는 속도만 바꾼다(12/24 사용자). 도는 속도는 그대로 둔다. 바꾼 속도는 폰에 남아 돌아다니기와 계속 가기에도 쓴다.
   움직이는 중이면 멈추지 않고 대답만 돌려준다. 서 있을 때 "빨리 가"면 속도를 바꾸고 null 을 돌려주어 하던 대로 움직이게 한다 */
function speedWords(text) {
  const t = (text || '').replace(/[\s,.!?~"'“”‘’]/g, '').replace(/^두기야/, ''); if (t.length > 24 || /말|지마|라고/.test(t)) return null;
  const slow = /천천히|느리게|살살|속도.*(줄여|낮춰|내려|줄이)|너무(빨라|빠르)|속도가?빨라/.test(t), normal = /(보통|원래)(속도|대로|으로|빠르기)/.test(t), fast = !slow && /빨리|빠르게|서둘러|속도.*(올려|높여|증가|키워)|느려|느리(다|네)/.test(t); if (!slow && !fast && !normal) return null;
  const rest = t.replace(/속도|천천히|느리게|살살|빨리|빠르게|서둘러|줄여|낮춰|내려|올려|높여|증가시켜|증가|키워|너무|빨라|빠르다|빠르네|느려|느리다|느리네|보통|원래|대로|빠르기|제일|최고로?|최대로?|가장|아주|훨씬|많이|전반적으로|지금보다|조금만?|좀|더|이제|다시|그냥/g, '').replace(/^(를|을|는|가|로|으로)+/, '');
  if (rest && !/^(돌아)?(가|다녀|움직여|이동해|달려|해)?(가|봐|줘|자|라|요|죠|주세요)*$/.test(rest)) { if (!/앞|뒤|돌아다|가$|가줘|가봐|탐험/.test(rest)) return null; } // 다른 뜻이 섞인 말
  if (!on) return null;
  const all = PACE1(), now = longPace(), most = /제일|최고|최대|가장/.test(t); let to = normal ? 0 : fast ? most ? all.at(-1) : all.find(x => x > now) : most ? all[0] : [...all].reverse().find(x => x < now);
  const going = act.busy || finding || window.yunaCar.roaming || following, end = to === undefined;
  if (!end) { pace = to; try { localStorage.setItem('dugiPace2', pace || ''); } catch (e) {} tell('A' + stepPace()); }
  log(`속도: 초속 ${longPace() / 10}cm`);
  if (!going && /가|돌아|다녀|움직|이동|달려/.test(rest) || rest && /앞|뒤|돌아다|탐험/.test(rest) && !going) return null;
  return end ? {reply:fast ? canFast ? '더는 못 해요. 지금이 제일 빨라요!' : '더는 못 해요. 허브에 새 코드를 넣으면 더 빨라져요!' : '더는 못 해요. 지금이 제일 느려요!', mood:'curious'} : {reply:line1(normal ? 'paceNormal' : fast ? 'paceUp' : 'paceDown'), mood:'happy'};
}
robotFace.move = text => speedWords(text) || move(plain(text)); robotFace.goal = text => robotFace.seek ? goal(plain(text)) : '';
// 부른 사람 찾기: 고개를 돌려 얼굴을 찾는다. 누구든 좋다. 보인 얼굴의 자리(없으면 null)
async function lookForMe(turnBack) {
  coming = true; await sharpCam(true); stayTurned();
  try {
    for (let half = 0; half < (turnBack ? 2 : 1); half++) {
      if (half) { await lookTo(0, 28); const r = await rove('T', 180); if (!['ok', 'time'].includes(r.why)) return null; }
      for (const pan of [0, 45, -45]) {
        await lookTo(pan, 28);
        for (const from = Date.now(); Date.now() - from < 2200; await pause(60)) { let b = spot(); if (b) { await pause(300); b = spot() || b; return {...b, angle:b.angle - stayTurned()}; } }
      }
    }
    return null;
  } finally { coming = false; if (!following && !finding) sharpCam(false); }
}
/* ── "이리 와" ──
   두기를 보는 사람에게 간다. 여럿이면 손을 들거나 손바닥을 보인 사람에게(12/24 사용자). 얼굴과 손은 모두 폰 안에서만 본다.
   누워 있으면 얼굴도 옆으로 누워 보이므로 장면을 좌우로 90도 돌려서도 찾는다 */
let palm = null, palmWait = null;
function loadPalm() {                                        // 손바닥 알아보기(8MB). 처음 "이리 와" 할 때 받는다
  return palmWait ||= (async () => {
    const {GestureRecognizer} = await import('./see/vision_bundle.mjs');
    palm = await GestureRecognizer.createFromOptions({wasmLoaderPath:'see/vision_wasm_internal.js', wasmBinaryPath:'see/vision_wasm_internal.wasm'},
      {baseOptions:{modelAssetPath:'see/palm.task', delegate:'CPU'}, runningMode:'IMAGE', numHands:2, minHandDetectionConfidence:.4}); log('손 알아보기 준비됨');
  })().catch(e => { palmWait = null; log('손 알아보기 준비 안 됨: ' + e.message); });
}
// 지금 장면의 모든 얼굴: {angle(몸 기준, 왼쪽 +), far(바닥 거리 mm), high(카메라보다 얼마나 높은지 mm), eyes(두기를 보는지), lying, box}
async function facesNow() {
  const v = video(); if (!camera() || typeof findIn !== 'function' || !finder) return [];
  const full = copyOf(1280), W = full.videoWidth = full.width, H = full.videoHeight = full.height, pan = now1.pan + leaned, n = now1.nod * RAD, out = []; let doubt = 0;
  for (const turn of [0, 1, -1]) {
    let c = full; if (turn) { c = document.createElement('canvas'); c.width = H; c.height = W; const g = c.getContext('2d'); turn > 0 ? g.setTransform(0, 1, -1, 0, H, 0) : g.setTransform(0, -1, 1, 0, 0, W); g.drawImage(full, 0, 0); }
    const w = c.videoWidth = c.width, h = c.videoHeight = c.height, s = Math.min(Math.max(w, h) / 2, w, h), wide = w >= h, nx = wide ? 3 : 2, ny = wide ? 2 : 3, all = findIn(c, 0, 0, w, h, .5, true);
    for (let i = 0; i < 6; i++) all.push(...findIn(c, (w - s) * (i % nx) / (nx - 1), (h - s) * Math.floor(i / nx) / (ny - 1), s, s, .5, true));
    await sleep(0); check();
    const back = p => turn > 0 ? {x:p.y, y:H - p.x} : turn < 0 ? {x:W - p.y, y:p.x} : p;
    for (const d of all.sort((a, b) => b.score - a.score)) {
      const eyes = d.eyes.map(back), nose = back(d.nose), mid = {x:(eyes[0].x + eyes[1].x) / 2, y:(eyes[0].y + eyes[1].y) / 2}, gap = Math.hypot(eyes[0].x - eyes[1].x, eyes[0].y - eyes[1].y);
      if (out.some(q => Math.hypot(q.mid.x - mid.x, q.mid.y - mid.y) < Math.max(q.w, d.w) * .8)) continue;
      const sure = closeUp(c, d); if (sure < (turn ? .8 : .65)) { if (!turn) doubt = Math.max(doubt, sure); continue; }
      if (turn) {                                            // 조금 돌린 얼굴은 눕혀서 봐도 얼굴로 잡힐 때가 있다. 바로 세워 본 쪽이 비슷하면 누운 것이 아니다
        const q = [back({x:d.x, y:d.y}), back({x:d.x + d.w, y:d.y + d.h})], x = Math.min(q[0].x, q[1].x), y = Math.min(q[0].y, q[1].y), up = closeUp(full, {x, y, w:Math.abs(q[0].x - q[1].x), h:Math.abs(q[0].y - q[1].y)});
        if (up > sure - .15) continue;
      }
      const to = aim(...eyes, d.w, W, H, [0, 0]), side = Math.tan(to.side * RAD), up = Math.tan(to.up * RAD), ahead = Math.max(.15, Math.cos(n) - up * Math.sin(n));
      const off = Math.abs((nose.x - mid.x) * (eyes[1].x - eyes[0].x) + (nose.y - mid.y) * (eyes[1].y - eyes[0].y)) / (gap * gap || 1);
      out.push({angle:Math.atan2(side, ahead) / RAD + pan, far:to.dist * Math.hypot(ahead, side), high:to.dist * (Math.sin(n) + up * Math.cos(n)), eyes:off < .3 && gap > d.w * .3, lying:!!turn, w:d.w, mid, full});
    }
  }
  if (!out.length && doubt) log(`얼굴 같지만 흐릿함 ${doubt.toFixed(2)} (기준 .65)`);
  return out;
}
// 그 사람이 손바닥을 보이면 2, 얼굴 높이까지 손을 들었으면 1, 아니면 0. 얼굴 둘레만 떼어 본다
function handOf(f) {
  if (!palm) return 0;
  const s = Math.min(f.full.width, f.full.height, Math.max(240, f.w * 6)), at = (c, max) => clamp(c - s / 2, 0, max - s), x = at(f.mid.x, f.full.width), y = at(f.mid.y, f.full.height), c = document.createElement('canvas');
  c.width = c.height = 448; c.getContext('2d').drawImage(f.full, x, y, s, s, 0, 0, 448, 448);
  const r = palm.recognize(c); let best = 0;
  (r.landmarks || []).forEach((p, i) => {
    const top = Math.min(...p.map(q => q.y)) * s + y, wide = Math.hypot(p[5].x - p[17].x, p[5].y - p[17].y) * s; if (wide < f.w * .15 || wide > f.w * 1.6) return; // 이 얼굴과 크기가 안 맞는 손은 다른 사람 손이다
    if (r.gestures[i]?.[0]?.categoryName === 'Open_Palm' && r.gestures[i][0].score > .5) best = 2; else if (top < f.mid.y + f.w * .9) best = Math.max(best, 1);
  });
  return best;
}
const tellFace = f => `${Math.round(f.angle)}° ${Math.round(f.far / 10)}cm${f.eyes ? ', 두기를 봄' : ''}${f.lying ? ', 누움' : ''}${f.hand ? f.hand > 1 ? ', 손바닥' : ', 손 듦' : ''}`;
const LOOK_UP = 22;                                          // 사람을 찾을 때 고개를 드는 각도. 소파에 앉은 사람의 얼굴이 2~3m에서 가운데 온다(12/24 사용자: 20도쯤 들고 두리번)
async function findCaller(near = false, quick = false) {                                // 부른 사람. angle 은 지금 몸 기준
  // 얼굴이 안 보여도 사람 몸이 보이면 바로 그 사람에게 가고, 가까이 가서(near) 두기를 보는 얼굴을 찾는다(12/24 사용자)
  // quick: 사람 몸만 빨리 훑고, 보이는 쪽에서만 얼굴을 찾는다. 한 바퀴 36초가 15초쯤이 된다(12/25 실물: 찾는 데 1분 52초)
  let away = [], body = null;                                // away: 얼굴은 보이지만 두기를 안 보는 사람. 보는 사람이 아무도 없을 때만
  const mine = f => { const a = stayTurned(); return f && {...f, angle:turnTo(f.angle - a)}; }; stayTurned();
  for (let half = 0; half < (near ? 1 : 2); half++) {
    if (half) { await lookTo(0, LOOK_UP); await turnBody(180); away.forEach(f => { f.angle = turnTo(f.angle - 180); }); }
    const seen = [], add = (f, list) => { const same = list.find(q => Math.abs(q.angle - f.angle) < 10 && Math.abs(q.far - f.far) < 700); if (!same) list.push(f); else if (f.hand > (same.hand || 0)) same.hand = f.hand; };
    const look = async (pan, nod = LOOK_UP) => {
      await lookTo(pan, nod); await ready(200); let all = await facesNow();
      if (!all.length) {                                     // 가까이 선 사람은 다리만 보인다. 올려다보고 다시 찾는다
        const d = near ? null : await bodyNow(); if (d) log(`사람 몸이 보임 ${Math.round(d.angle)}°, ${Math.round(d.far / 10)}cm쯤 (${d.score.toFixed(2)})`);
        if (nod === LOOK_UP) { if (!d || d.far <= 1300) await lookTo(pan, 42); await ready(200); all = await facesNow(); } // 흔들린 장면이었을 수 있으니 멀리 보인 몸은 그 자리에서 한 번 더 본다
        if (!all.length && !seen.length) body = d;
      }
      if (!all.length) log(`${pan}° 쪽${nod < 10 ? ' 아래' : ''}: 얼굴 없음`);
      for (const f of all) { if (f.eyes) f.hand = handOf(f); log('얼굴: ' + tellFace(f)); add(f, f.eyes ? seen : away); }
    };
    for (const pan of [0, 50, -50]) {
      if (quick) { await lookTo(pan, LOOK_UP); await ready(120); if (!await bodyNow()) continue; }
      await look(pan); const up = seen.find(f => f.hand > 1); if (up && seen.length > 1) return mine(up); if (near && seen.length) break; /* 다가온 사람 쪽에서 두기를 보는 얼굴을 찾았다 */ if (body) return mine(body); }
    if (!quick && !seen.length && !away.length) { await look(0, 2); if (body) return mine(body); }                       // 누워 있는 사람은 낮게 보인다
    if (seen.length > 1) {                                   // 여럿이 보고 있다. 손을 든 사람을 기다린다
      if (!seen.some(f => f.hand)) { robotFace.say(line1('whoCalled'), true); await Promise.race([palmWait, sleep(6000)]); }
      const pans = [...new Set(seen.map(f => clamp(Math.round(f.angle / 25) * 25, -50, 50)))];
      for (let i = 0; i < 6 && !seen.some(f => f.hand); i++) await look(pans[i % pans.length]);
    }
    if (seen.length) return mine(seen.sort((a, b) => (b.hand || 0) - (a.hand || 0) || a.far - b.far)[0]);
  }
  return mine(away.sort((a, b) => a.far - b.far)[0] || null);
}
// 얼굴은 안 보여도 사람 몸이 보이면 그쪽으로 간다. 머리나 발이 잘렸으면 가까운 것이라 키로 잰 거리를 믿지 않는다. near: 이 방향(몸 기준) 가까이만
// 소파에 앉은 키(1.3m쯤)로 잰다. 선 키로 재면 앉은 사람이 훨씬 멀게 나온다(12/24 실물: 3m 안쪽이 모두 5m)
let bodyShy = 0;                                             // 몸으로 다가갔는데 얼굴을 못 봤으면 이때까지 다시 안 간다
const tallOf1 = d => d.who && d.box && d.box[3] > d.box[2] * 2.3 && window.dugiBody?.traits[d.who]?.tall * 10 || 1300;
async function bodyNow(near = null) {
  if (!things) return null; const pan = now1.pan + leaned;
  const d = (await detect()).filter(d => d.k === 'person' && d.score > .35 && (near === null || Math.abs(d.angle + pan - near) < 25)).sort((a, b) => b.score - a.score)[0];
  if (!d) return null; const tall = tallOf1(d);
  return {angle:d.angle + pan, far:clamp(d.top < .04 || d.low > .97 ? Math.min(1300, d.far(tall)) : d.far(tall), 500, 5000), high:1200, score:d.score, who:d.who || '', body:true, cut:d.top < .04 || d.low > .97};
}
/* 사람 앞에 닿거나, 새로 시키거나, "그만해"라고 하거나, 화면을 톡 할 때까지 스스로 그만두지 않는다(12/25 사용자 "계속 찾는 거를 멈추지 말아야지").
   못 찾거나 가다가 막히면 자리를 옮겨 다시 찾는다. 배터리가 없거나 바퀴가 거듭 대답하지 않을 때만 까닭을 돌려주고 끝낸다 */
async function come() {
  coming = true; comeStage = 'find'; sharpCam(true); newTrail(); if (!palm) loadPalm(); if (!things) await Promise.race([loadThings().catch(() => {}), sleep(4000)]);
  try {
    let jam = 0, dumb = 0;
    for (let round = 0;; round++) {
      let why = 'nobody'; check(); if (power.empty || power.charging) return 'empty';
      try {
        if (round) { comeStage = 'open'; await toWide(round); comeStage = 'find'; }
        // 처음 자리에서는 몸만 빨리 훑고 안 보이면 바로 넓은 곳으로 나간다. 나가서는 빨리 훑고, 그래도 없으면 얼굴까지 꼼꼼히 본다
        const f = things && await findCaller(false, true) || ((round || !things) && await findCaller()) || null;
        if (f) { comeStage = 'go'; why = await reach(f); }
      } catch (e) { if (!(e instanceof Bad)) throw e; why = e.message; }
      if (why === 'here') return 'here';
      if (why === 'empty') return why;
      if (why === 'none') { if (++dumb > 2) return why; } else dumb = 0;
      log(why === 'nobody' ? '부른 사람이 안 보임: 자리를 옮겨 계속 찾음' : `다가가지 못함(${why}): 계속 찾음`);
      jam = jammed(why) || why === 'head' ? jam + 1 : 0;
      if (jam > 3) { jam = 0; robotFace.say('바퀴가 자꾸 걸려요. 조금만 옮겨 줄래요?', true); await pause(10000); }
      await pause(200);
    }
  } finally { coming = false; comeStage = ''; if (!following && !finding) sharpCam(false); }
}
// 사람은 가구 틈이 아니라 거실 가운데에서 둘러봐야 잘 보인다(12/25 사용자). 지도와 평면도로 넓은 가운데로 가고(map.js), 모르면 더 트인 쪽으로 나간다
async function toWide(round) {
  await headTo(0, window.dugiMap?.carry ?? 10);
  if (round % 3 === 1 && window.dugiMap?.toOpen) {
    const r = await window.dugiMap.toOpen().catch(e => { if (e instanceof Quit) throw e; return {ok:false, why:e.message}; }); check();
    log(`넓은 가운데로: ${r?.ok ? '나옴' : '못 감 ' + (r?.why || '')}`); if (r?.ok) return;
  }
  if (!await turnOpen()) { await backOff(); return; }
  for (let i = 0; i < 3 && await open2() > 700; i++) { const r = await rove('D', 400); if (r.why !== 'ok') break; }
}
// 길게 갈 때 처음 보던 방향을 지킨다. 허브의 V 명령은 스스로 똑바로 가지 않아 50cm에 43° 틀어진 일이 있다(12/25 실물)
function straight() {
  const h0 = now1.heading; return () => power.empty ? null : headSign && h0 !== undefined && now1.heading !== undefined ? clamp(-turnTo(now1.heading - h0) * headSign * 1.5, -25, 25) : 0;
}
async function reach(f) {
  log('이 사람에게 감: ' + tellFace(f));
  let goal = placeAt(f.angle, f.far), high = f.high, low = f.lying || f.high < 250, body = !!f.body, looked = false, proof = !f.body, real = false; // proof: 얼굴이나 가까운 몸을 봐서 정말 사람인 것을 앎. real: 바로 앞에 그 사람이 있는 것을 봄
  const faceUp = async () => {                             // 몸을 보고 다가왔다. 여기서 두기를 보는 얼굴을 찾아 그 사람에게 마저 간다
    looked = true; log('사람 가까이 옴: 두기를 보는 얼굴 찾기'); const g = await findCaller(true); if (!g) return false; proof = true;
    body = false; log('이 사람에게 감: ' + tellFace(g)); goal = placeAt(g.angle, g.far); high = g.high; low = g.lying || g.high < 250; return true;
  };
  for (let step = 0; step < 30; step++) {
    if (body && !looked && wayTo(goal).far < 1200) await faceUp();
    const w = wayTo(goal), stop = low ? 800 : 480;         // 누운 사람은 몸과 머리카락이 얼굴보다 앞에 있을 수 있어 조금 더 떨어져 선다
    if (Math.abs(w.angle) > 8 && w.far > 300) { await headTo(0, 0); await turnBody(w.angle); }
    if (w.far < stop + 40) break;
    if (Math.abs(now1.pan) > 4) await headTo(0, now1.nod);
    // 멀면 서지 않고 길게 간다. 거리는 어림이니 남은 길의 반쯤, 많아야 1.5m마다 서서 다시 본다(12/24 실물: 40cm씩 끊어 가니 3.8m에 45초)
    const long = canFollow && w.far > 1900 && now1.front > 900, r = long ? await rove('G', clamp((w.far - 1100) * .6, 500, 1500), straight()) : await rove('D', clamp(w.far - stop, 60, w.far > 1500 ? 400 : low && w.far < 1300 ? 150 : 250));
    if (r.why === 'near' && !r.freed) {
      // 막은 것이 그 사람의 무릎이나 소파인지, 사이에 있는 다른 가구인지. 몸이 머리부터 발까지 다 보이면 아직 멀다
      let left = wayTo(goal);
      if (Math.abs(left.angle) < 30) {
        await headTo(0, 15); await ready(150); const d = await bodyNow(left.angle), close = (d && !d.cut ? d.far : left.far) < 1700 || !!d?.cut;
        if (close && body && !looked) { if (await faceUp() && Math.abs(wayTo(goal).angle) > 25 && wayTo(goal).far > 900) continue; left = wayTo(goal); }
        if (close && !d) { await headTo(0, 35); await ready(150); }
        if (close && (d || (await facesNow()).some(q => Math.abs(turnTo(q.angle - left.angle)) < 25))) { log('무릎이나 소파 앞이라 여기서 섬'); proof = real = true; break; }
      }
      if (left.far < (low ? 1100 : 900)) break;     // 부른 사람의 발 앞이다
      const why = await around(goal, s => robotFace.say(s, true));
      if (why === 'noway' && r.ban && proof) { log('사람이 금지구역 너머라 여기서 섬'); real = true; break; }
      if (why !== 'ok') return why;
    } else if (!['ok', 'time', 'near'].includes(r.why)) return r.why;
    const rest = wayTo(goal); await headTo(0, low ? 5 : clamp(Math.atan2(high, rest.far) / RAD - 8, 0, 45)); await ready(150);
    if (low && things && (await detect()).some(d => d.k === 'person' && d.score > .5 && Math.abs(d.angle) < 25 && d.low > .97)) { log('누운 사람 바로 앞이라 섬'); proof = real = true; break; }
    const now = (await facesNow()).filter(q => !body || q.eyes).map(q => ({q, off:Math.abs(turnTo(q.angle - rest.angle)) + Math.abs(q.far - rest.far) / 60})).sort((a, b) => a.off - b.off)[0];
    if (now && now.off < (body ? 60 : 32)) { body = false; proof = true; goal = placeAt(now.q.angle, now.q.far); high = now.q.high; low = now.q.lying || high < 250; }
    else if (body) {                                       // 몸이 잘려 보일 만큼 가까우면 앞 거리 센서를 믿는다. 다 보이면 센서에 잡힌 것은 사이에 있는 가구일 수 있다
      const d = await bodyNow(rest.angle); if (d && rest.far < 2500) proof = true; if (d) goal = placeAt(d.angle, d.cut && Math.abs(d.angle) < 12 ? now1.front < 1900 ? now1.front + 60 : Math.max(d.far, 1500) : d.far);
    } // 다가가면서도 얼굴을 계속 찾는다
  }
  const w = wayTo(goal); if (Math.abs(w.angle) > 5) await turnBody(w.angle); await headTo(0, clamp(Math.atan2(high, Math.max(300, w.far)) / RAD, 0, 45));
  if (w.far > 1200 && !real) return 'far';                   // 오래 돌아다녀도 아직 멀다. 다시 찾아 간다
  if (!real) {                                               // 밀거나 미끄러져 자리 셈이 틀렸을 수 있다. 정말 앞에 와 있는지 눈으로 본다
    await ready(150); const g = (await facesNow()).sort((a, b) => a.far - b.far)[0] || await bodyNow();
    if (g && g.far > 1500 && !g.cut) { log(`아직 ${Math.round(g.far / 10)}cm 남음`); return 'far'; }
    if (!g && proof && now1.front > 900) { log('다 온 줄 알았는데 앞에 아무도 없음'); return 'ghost'; }
  }
  if (!proof) { await ready(150); if (!(await facesNow()).length && !await bodyNow()) { log('다 왔는데 사람이 없음: 잘못 본 것이라 다시 찾음'); return 'ghost'; } }
  log(`부른 사람 앞에 섬: ${Math.round(w.far / 10)}cm`); stayAt = Date.now(); return 'here';
}
// 부른 사람 앞에 있는 동안. 마지막으로 말을 주고받은 지 15초가 지나면 대화가 끝난 것으로 본다. 그 뒤에는 map.js 가 다시 돌아다닌다
let stayAt = 0;
const staying = () => { if (stayAt && Date.now() - Math.max(stayAt, typeof spokeLast === 'number' ? spokeLast : 0, window.nameEar?.calledAt || 0) > 15000 && stage !== 'think') stayAt = 0; return stayAt; };

// 고개를 돌려 찾는다. 마지막에 보인 쪽부터. behind: 앞에 없으면 뒤로도 돌아본다
async function scan(last, behind, mine) {
  const quit = () => { if (!mine() || covered() || act.busy || ['listen', 'think', 'talk'].includes(stage)) throw new Quit('stop'); };
  const side = last < 0 ? -1 : 1; stayTurned();
  for (let half = 0; half < (behind ? 2 : 1); half++) {
    if (half) { await lookTo(0, 28); quit(); if (now1.front < 250) return false; const r = await rove('T', 180); if (!['ok', 'time'].includes(r.why)) return false; }
    for (const pan of [0, 45 * side, -45 * side]) {
      quit(); await lookTo(pan, 28);
      let b = null;                                          // 얼굴이 보이면 누구인지 알 때까지 조금 더 기다린다
      for (const from = Date.now(); !(b = buddy()) && Date.now() - from < (person.here ? 4000 : 2200); await pause(60)) quit();
      if (!b && !person.here && window.dugiBody && !robotFace.listening && Date.now() > bodyShy) { const d = window.dugiBody.find(await detect(), 'ggdgg'); quit(); if (d) b = {angle:d.angle + now1.pan + leaned, far:d.far(tallOf1(d)), body:true}; }
      if (!(b ||= unknown())) continue;
      log(`찾음 ${b.angle.toFixed(0)}°, ${Math.round(b.far / 10)}cm${b.body ? ', 몸으로 봄' : ''}`);
      for (const from = Date.now(); chatting() && Date.now() - from < 8000; await pause(60)) { quit(); b = buddy() || b; } // 인사하는 동안은 그대로 본다
      quit(); b.angle -= stayTurned(); await headTo(0, now1.nod); quit();
      if (Math.abs(b.angle) > 8) await rove('T', b.angle);
      return true;
    }
  }
  await lookTo(0, 28); return false;
}

/* ── 단추 ── */
const act = work => async () => {
  if (finding || act.busy || scanning) return say1('움직이는 중이에요. 멈추려면 "멈춤"을 눌러 주세요.');
  act.busy = true; halt = false;
  try { await work(); } catch (e) { if (!(e instanceof Quit)) say1('문제가 생겼어요: ' + e.message); } finally { act.busy = false; }
};
const WHYS = {ok:'다 했어요.', near:'앞에 뭐가 있어서 멈췄어요.', edge:'앞에 바닥이 없는 것 같아 멈췄어요.', stuck:'바퀴가 걸렸어요.', slip:'바퀴가 헛돈 것 같아요.', wrong:'몸이 돌았어요. 한쪽 바퀴가 거꾸로 도는 것 같아요. "바퀴 맞추기"를 누르면 제가 고칠게요.', empty:'허브 배터리가 거의 없어요. 충전해 주세요.', time:'시간이 오래 걸려 멈췄어요.', head:'고개를 먼저 정면으로 해 주세요.', none:'바퀴나 거리 센서가 없어요.', link:'신호가 끊겨 멈췄어요.', stop:'멈췄어요.'};
const drive = (kind, value) => act(async () => { const r = await wheel(kind, value); lastTest = r.why === 'ok' && value > 0 ? kind : ''; say1(`${WHYS[r.why] || r.why} 허브가 잰 값: ${kind === 'D' ? (r.went / 10).toFixed(0) + 'cm' : r.went + '°'}`); });
el('carLink').onclick = () => connect();
/* ── 기본자세 맞추기 ──
   켤 때마다 허브가 기억하는 고개 자리를 믿지 않고 새로 맞춘다. 위아래는 폰의 기울기(중력)로 스스로 수평을 찾고,
   좌우는 허브가 지난번 정면을 기억하면 그만큼 돌린 뒤 사람이 단추로 마저 맞춘다. "네, 정면이에요"를 눌러야 움직인다 */
let posing = false, poseEnd = null, gravity = null;
const onGravity = e => { const g = e.accelerationIncludingGravity; if (g && g.z !== null) (gravity ||= []).push([g.x, g.y, g.z]); };
async function jog(axis, deg) {                              // 고개를 지금 자리에서 조금 움직인다(왼쪽·위가 +). 걸리면 false
  headStuck = false; now1.at = 0; tell('J' + axis + Math.round(deg)); await sleep(350);
  for (const from = Date.now(); Date.now() - from < 2500 && !headStuck && (!now1.at || now1.moving || Date.now() - now1.at > 600);) await sleep(40);
  await sleep(300); return !headStuck && !!now1.at;
}
async function tilt() {                                      // 카메라가 수평보다 얼마나 위를 보는지(도). 센서가 없으면 null, 폰이 거치대에 없으면 'hand'
  gravity = []; await sleep(450); const all = gravity; if (all.length < 5) return null;
  const [x, y, z] = [0, 1, 2].map(i => middle(all.map(a => a[i]))), g = Math.hypot(x, y, z); if (g < 5) return null;
  if (Math.abs(y) > Math.abs(x) * .7 && Math.abs(y) > 3) return 'hand'; // 가로로 꽂혀 있지 않다
  return Math.asin(clamp(-z / g, -1, 1)) * 180 / Math.PI;    // 아이폰은 화면이 하늘을 보면 z 가 -9.8 이다. 다른 폰이면 아래에서 거꾸로 되는 것을 알아챈다
}
async function levelNod() {                                  // 고개를 수평으로. 'ok', 'none'(센서 없음), 'hand', 'still'(움직여도 폰이 안 기울어짐), 'stuck'
  let up = await tilt(), sign = 1, same = 0; if (up === null) return 'none';
  for (let i = 0; i < 16; i++) {
    if (up === 'hand') return 'hand'; if (up === null) return 'none';
    log(`기본자세: ${up.toFixed(1)}° ${up > 0 ? '위' : '아래'}를 봄`);
    if (Math.abs(up) < 1.5) return 'ok';
    const by = clamp(-up * sign, -10, 10), ask1 = Math.abs(by) < 1 ? Math.sign(by) : by, was = up;
    const free = await jog('N', ask1); up = await tilt(); if (typeof up !== 'number') continue;
    const moved = up - was;
    if (!free) return Math.abs(up) < 4 ? 'ok' : 'stuck';
    if (Math.abs(ask1) >= 3 && Math.abs(moved) < Math.abs(ask1) * .25) { if (++same >= 2) return 'still'; continue; }
    same = 0; if (Math.abs(ask1) >= 3 && Math.sign(moved) !== Math.sign(ask1 * sign)) sign = -sign; // 반대로 기울었으면 센서 방향이 거꾸로다
  }
  return Math.abs(up) < 4 ? 'ok' : 'still';
}
const POSED = {ok:'위아래는 맞췄어요!', none:'폰 기울기를 못 읽어서 위아래도 단추로 맞춰 주세요.', hand:'폰이 거치대에 가로로 꽂혀 있나요? 꽂고 다시 눌러 주세요.',
  still:'고개를 움직여도 폰이 안 기울어져요. 폰이 거치대에 꽂혀 있나 봐 주세요.', stuck:'고개가 받침에 닿아서 멈췄어요. 걸린 것이 없나 보고 단추로 맞춰 주세요.'};
async function pose() {
  if (posing) return; posing = true; let asked = null;
  try { asked = window.DeviceMotionEvent?.requestPermission?.(); } catch (e) {} // 아이폰은 누른 바로 그때만 허락을 물을 수 있다
  ['carLevel', 'carZero', 'pL', 'pR', 'pU', 'pD'].forEach(id => { el(id).disabled = true; });
  try {
    try { await asked; } catch (e) { log('움직임 센서를 못 씀: ' + e.message); }
    addEventListener('devicemotion', onGravity); line('천천히 기본자세를 맞추는 중이에요.');
    if (!heartbeat) return;
    let side = '';
    if (saved.away !== null && Math.abs(saved.away) > 1 && Math.abs(saved.away) <= 72) { // 허브가 기억하는 정면까지
      log(`기본자세: 지난 정면에서 ${saved.away > 0 ? '왼쪽' : '오른쪽'} ${Math.abs(saved.away)}°`);
      for (let left = -saved.away; Math.abs(left) >= 1;) { const by = clamp(left, -12, 12); if (!await jog('P', by)) { side = '좌우는 걸려서 멈췄어요. '; break; } left -= by; }
      saved.away = 0;
    }
    const how = await levelNod(); if (!heartbeat) return;
    line(side + POSED[how] + (how === 'ok' || how === 'none' || how === 'stuck' ? ' 고개가 바퀴와 같은 쪽을 보게 두기 왼쪽·오른쪽 단추로 맞추고 "네, 정면이에요"를 눌러 주세요.' : ''));
  } finally { removeEventListener('devicemotion', onGravity); posing = false; ['carLevel', 'carZero', 'pL', 'pR', 'pU', 'pD'].forEach(id => { el(id).disabled = false; }); }
}
el('carLevel').onclick = pose;
// 두기에서 본 왼쪽·오른쪽. 한 번에 좌우 5도, 위아래 3도
for (const [id, axis, deg] of [['pL', 'P', 5], ['pR', 'P', -5], ['pU', 'N', 3], ['pD', 'N', -3]]) el(id).onclick = async () => {
  if (posing) return; posing = true;
  try { line(await jog(axis, deg) ? '정면이 되면 "네, 정면이에요"를 눌러 주세요.' : '걸려서 멈췄어요. 반대쪽으로 움직여 보세요.'); } finally { posing = false; }
};
el('carPose').onclick = () => {                              // 쓰다가 어긋났을 때
  if (!canPose) return say1('허브에 새 코드를 넣어야 기본자세를 맞출 수 있어요.');
  halted(); stopAll(); on = false; try { robotFace.seek = robotFace.follow = null; } catch (e) {}
  saved.away = -0 + now1.pan; part('B'); pose();
};
el('carZero').onclick = () => { if (posing) return say1('고개가 멈춘 다음에 눌러 주세요.'); begin('Z'); };
el('carKeep').onclick = () => begin('R');
el('carOff').onclick = () => { turnNo++; banner(''); stopAll(); setTimeout(() => { drop(); say1('연결을 끊었어요.'); }, 300); };
el('hL').onclick = act(() => headTo(clamp(now1.pan + 30, -70, 70), now1.nod));
el('hR').onclick = act(() => headTo(clamp(now1.pan - 30, -70, 70), now1.nod));
el('hF').onclick = act(() => headTo(0, 0));
// 누를 때마다 2도씩 움직이고, 그 높이를 정면으로 기억한다
const lift = by => act(async () => {
  const to = clamp(trim + by, 0, 20); if (to === trim) return say1(by > 0 ? '여기까지만 올릴 수 있어요.' : '더 내리면 걸려요. 여기까지만 내릴 수 있어요.');
  now1.nod += trim - to; keepTrim(to); await headTo(now1.pan, 0); say1(`카메라를 ${Math.abs(by)}° ${by > 0 ? '올렸어요' : '내렸어요'}. 여기를 정면으로 기억할게요. (처음보다 ${to}° 위)`);
});
el('nU').onclick = lift(2); el('nD').onclick = lift(-2);
el('wF').onclick = drive('D', 200); el('wB').onclick = drive('D', -100);
el('wL').onclick = drive('T', 90); el('wR').onclick = drive('T', -90);
el('carTune').onclick = act(async () => { say1('바퀴를 맞추는 중이에요. 1분쯤 걸려요.'); const s = await calibrate(); say1(s); robotFace.say(s, true); });
// 덜 떨리는 속도 찾기: 네 가지 속도로 조금씩 가 보며 폰의 움직임 센서로 떨림을 잰다. 센서를 못 쓰면 사람이 보고 고른다
const PACES = [45, 70, 100, 140];
const setPace = i => { pace = PACES[i]; try { localStorage.setItem('dugiPace2', pace); } catch (e) {} tell('A' + pace); el('paces').querySelectorAll('button').forEach((b, n) => b.classList.toggle('on', n === i)); };
el('paces').innerHTML = PACES.map((p, i) => `<button class="plain">${i + 1}번</button>`).join('');
el('paces').querySelectorAll('button').forEach((b, i) => { b.onclick = () => { setPace(i); say1(`${i + 1}번 속도로 다닐게요. (초속 ${PACES[i] / 10}cm)`); }; });
el('carShake').onclick = act(async () => {
  let asked = null; try { asked = window.DeviceMotionEvent?.requestPermission?.(); } catch (e) {} // 아이폰은 누른 바로 그때만 허락을 물을 수 있다
  try { await asked; } catch (e) { log('움직임 센서를 못 씀: ' + e.message); }
  if (!canGo() || !canFollow) return say1('바퀴를 움직일 수 없어요. 연결과 배터리를 봐 주세요.');
  await headTo(0, 0); if (await room() < 750) return say1('앞을 1m쯤 비워 주세요.');
  const shakes = []; let all = null; const feel1 = e => { const r = e.rotationRate; if (all && r) all.push([r.alpha || 0, r.beta || 0, r.gamma || 0]); };
  addEventListener('devicemotion', feel1);
  try {
    for (const [i, speed] of PACES.entries()) {
      say1(`${i + 1}번 속도예요. 고개를 봐 주세요.`); robotFace.say(`${['일', '이', '삼', '사'][i]} 번이에요!`, true); await pause(1300);
      const from = {...pos}, began = Date.now(); rollWhy = '';
      while (Date.now() - began < 1900 && !['near', 'stuck', 'edge', 'head'].includes(rollWhy)) { if (Date.now() - began > 600) all ||= []; roll(speed, 0); await pause(60); }
      const got = all || []; all = null; brake(); await pause(700);
      const mean = [0, 1, 2].map(k => got.reduce((a, x) => a + x[k], 0) / got.length);
      if (got.length > 15) { shakes[i] = Math.sqrt(got.reduce((a, x) => a + (x[0] - mean[0]) ** 2 + (x[1] - mean[1]) ** 2 + (x[2] - mean[2]) ** 2, 0) / got.length); log(`${i + 1}번 초속 ${speed / 10}cm: 떨림 ${shakes[i].toFixed(1)}`); }
      if (rollWhy === 'stuck' || rollWhy === 'edge') return say1(WHYS[rollWhy]);
      for (let left = Math.hypot(pos.x - from.x, pos.y - from.y); left > 20; left -= 150) await wheel('D', -Math.min(left, 150));
      await pause(400);
    }
  } finally { removeEventListener('devicemotion', feel1); all = null; if (rolling) brake(); }
  el('paces').hidden = false; el('paces').style.display = 'grid';
  if (shakes.filter(x => x > 0).length === 4) { const best = shakes.indexOf(Math.min(...shakes)); setPace(best); say1(`${best + 1}번이 제일 덜 떨렸어요. 그 속도로 다닐게요. 다른 번호를 눌러 바꿔도 돼요.`); }
  else say1('몇 번이 제일 덜 떨렸나요? 번호를 눌러 주세요.');
});
el('tuneSave').onclick = act(async () => { say1(await tuneByHand(parseFloat(el('tuneIn').value))); el('tuneIn').value = ''; });
el('carStop').onclick = () => { halted(); stopAll(); say1('멈췄어요.'); };
const showFlips = () => { el('fL').classList.toggle('on', flips[0] === '1'); el('fR').classList.toggle('on', flips[1] === '1'); };
const setFlips = f => { flips = f; try { localStorage.setItem('yunaWheels', f); } catch (e) {} showFlips(); tell('C' + f); };
const flip = i => () => {
  if (act.busy || finding || now1.moving) return say1('움직이는 중에는 못 바꿔요. 다 서면 눌러 주세요.');
  setFlips( i ? flips[0] + (flips[1] === '1' ? '0' : '1') : (flips[0] === '1' ? '0' : '1') + flips[1]);
  say1('바퀴 방향을 바꿨어요. 다시 움직여 보세요.');
};
el('fL').onclick = flip(0); el('fR').onclick = flip(1); showFlips();
// 말로 부탁하지 않고 찾기만 시험한다
el('carFind').onclick = act(async () => {
  let quit = false; const what = '음료병';
  const speak = s => { line(s); robotFace.say(s); return robotFace.quiet ? Promise.resolve() : sleep(400 + s.length * 170); };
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
el('c').addEventListener('pointerdown', () => { if (on && (finding || act.busy || rolling || scanning || solo || window.yunaCar.roaming)) { halted(); stopAll(); } }, true);
addEventListener('pagehide', () => { if (on) stopAll(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && on) stopAll(); });
window.yunaCar = {handOver, rejoinHub, get joining() { return backing; }, get canRejoin() { return !!lastHub || !!navigator.bluetooth?.getDevices; }, get on() { return on; }, get finding() { return finding; }, get coming() { return coming; }, get comeStage() { return comeStage; }, speedWords, get staying() { return staying(); }, get log() { return logLines; }, get state() { return now1; }, get power() { return power; }, get moving() { return on && (rolling || scanning || now1.moving); }, get following() { return following || coming; }, seek, stop:stopAll,
  // map.js(집을 돌아다니며 지도 그리기)가 쓰는 것. 사용자가 멈추라고 하면 onstop 을 부른다
  words:t => moveWords(t || ''), kit:{headTo, lookTo, stayTurned, rove, backOff, pause, room, turnBody, around, backTrack, placeAt, wayTo, newTrail, pos, act, Quit, Bad, tell, stopAll, chatting, covered, power, log, say1, spot, trouble, detect, feel, ready, copyOf, askWhat, LENS, get canNear() { return canNear; }, nodTo, get canTug() { return canTug; }, get headSign() { return headSign; }, set headSign(v) { signIs(v); }, get clogged() { return queue.length > 0; }, unsend(kinds) { queue = queue.filter(j => j.bytes[0] !== 6 || !kinds.includes(String.fromCharCode(j.bytes[1]))); }, // 뒤의 넷은 remote.js(리모컨)
   
    get eyes() { return !!(things && camera()); },
    get canGo() { return canDrive && !power.empty; }, get canDrive() { return canDrive; }, get hasFloor() { return hasFloor; }, get busy() { return finding || !!act.busy || rolling || scanning || coming; }}};
setTimeout(rejoin, 1200);
}
