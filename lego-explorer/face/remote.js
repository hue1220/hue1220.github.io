'use strict';
/* 두기 수동 리모컨. robot.js 다음에 불러 쓴다. 관제 화면(watch.js)이 누르고 있는 단추를 0.12초마다 보내 준다.
   바퀴: 누르고 있는 동안만 움직인다. 누르면 탐사나 방 찾아가기를 아주 멈추고, 떼어도 저절로 이어 가지 않는다.
   수동: 바퀴를 몰거나 서 있을 때 고개를 만지면 car.manual = 'hand'. 그때부터는 새로 시킬 때까지 두기가 스스로 움직이지 않는다(watch.js가 지킨다).
   고개 위아래: 다니던 일을 멈추지 않는다. 고른 각도를 yunaCar.carry 에 두면 map.js가 다닐 때 고개 각도로 쓴다.
   안전: 관제 화면 소식이 1.2초 끊기면 폰이 세우고, 폰 소식이 0.6초 끊기면 허브가 스스로 선다(허브의 U 명령).
   줄다리기에도 쓰므로 바퀴가 버티고 헛돌아도 걸림으로 보지 않는다. 버틴 시간이 8초 쌓이면 허브가 모터를 쉬게 한다 */
(() => {
const car = window.yunaCar, kit = car?.kit; if (!kit) return;
/* 힘 상(3)·중(2)은 줄다리기용: 양쪽 바퀴에 같은 힘만 주어서, 더 잘 도는 쪽이 앞서 크게 휜다(12/25 16:03 사용자 "직진 버튼을 누르면은 오른쪽으로 치우쳐져서 크게 원을 돌면서").
   주행(1): 두 바퀴를 같은 빠르기로 돌리는 명령(V, D)으로 간다. 탐사 기록에서 V는 5.8m에 1도만 휘었다 */
const POWER = {3:100, 2:60, 1:60}, OLD = {3:200, 2:120, 1:200}, GO = 200, CLOSE = 650; // 힘(%), 빠르기(mm/초), 이보다 앞이 가까우면 D로 10cm 앞까지 다가간다(V는 45cm에서 선다)
// 12/25 14:05 실물: 와이파이 소식이 1초에 한 번꼴로 0.5~0.6초씩 늦게 몰려와, 0.5초로는 누르고 있어도 자꾸 섰다
const STALE = 1200, AGAIN = 200, ZERO = {x:0, y:0, p:0, n:0, f:3};
const WHY = {near:'앞에 뭐가 있어서 멈췄어요.', hot:'바퀴가 오래 버텨서 모터가 쉬는 중이에요. 몇 초 뒤에 다시 눌러 주세요.', stuck:'바퀴가 걸렸어요.', edge:'앞에 바닥이 없는 것 같아 멈췄어요.', head:'고개가 정면으로 안 돌아와서 못 갔어요.', none:'바퀴나 거리 센서가 없어요.', link:'신호가 끊겨 멈췄어요.', stop:'멈췄어요. 단추를 떼었다가 다시 눌러 주세요.'};
let want = ZERO, at = 0, running = false, cur = '', sentAt = 0, block = '', heading = false, note = () => {};
// 수동일 때 robot.js는 리모컨이 보낸 것만 허브로 보낸다
const mine = f => (...a) => { car.byRemote = true; try { return f(...a); } finally { car.byRemote = false; } }, tell = mine(kit.tell), nodTo = mine(kit.nodTo);
const sleep = ms => new Promise(r => setTimeout(r, ms)), clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const sign = v => Math.sign(+v || 0), now = () => Date.now() - at < STALE ? want : ZERO, keyOf = w => w.x || w.y ? `${w.x},${w.y}` : '';

/* 지금 누르고 있는 것. x 앞(+)뒤(-), y 왼쪽(+)오른쪽(-), p 고개 왼쪽(+)오른쪽(-), n 고개 위(+)아래(-), f 힘(3 상, 2 중) */
function takeOver(quit) { if (car.manual === 'hand' || !car.on) return; car.manual = 'hand'; quit?.(); } // 세워 둔 일까지 모두 버린다
function set(o, quit, tellPc) {
  if ((o.front || sign(o.p) || sign(o.n)) && !window.dugiMap?.want) takeOver(quit); // 다니는 중에 고개만 만지면 다니던 일은 그대로 한다
  if (o.front) return void front().catch(() => {});          // 모는 중에 눌러도 바퀴는 그대로
  want = {x:sign(o.x), y:sign(o.y), p:sign(o.p), n:sign(o.n), f:o.f === 1 || o.f === 2 ? o.f : 3}; at = Date.now(); note = tellPc || note;
  const key = keyOf(want); if (!key) block = ''; else car.handled = at;
  if (key && key !== block && !running) drive(quit).catch(e => car.log.push('리모컨 오류: ' + e.message));
  if ((want.p || want.n) && !heading) head().catch(() => {}).finally(() => { heading = false; });
}
const refuse = text => { block = keyOf(want); note(text, true); };

/* ── 바퀴 ── */
async function drive(quit) {
  if (!car.on) return refuse('탐사차와 이어지지 않았어요. 폰에서 허브를 먼저 이어 주세요.');
  if (!kit.canGo) return refuse('바퀴를 움직일 수 없어요. 허브 배터리를 봐 주세요.');
  running = true;
  try {
    if (car.manual !== 'hand') takeOver(quit); else if (window.dugiMap?.want || kit.busy || car.moving) quit?.();
    for (const from = Date.now(); kit.busy && Date.now() - from < 3000;) { await sleep(30); if (!keyOf(now())) return; }
    if (kit.busy) return refuse('하던 일이 아직 안 끝났어요. 다시 눌러 주세요.');
    let done = false; kit.log(`리모컨: ${kit.canTug ? want.f === 1 ? '주행' : '힘 ' + POWER[want.f] + '%' : '옛 허브 코드'}`);
    await kit.act(async () => { try { await loop(); done = true; } finally { if (cur) stop1(); if (closer) { closer = false; tell('Q220'); } } })();
    if (!done && keyOf(now())) refuse(WHY.stop);              // 누르고 있는데 "멈춰"를 들었다. 떼었다가 다시 눌러야 간다
  } finally { running = false; cur = ''; }
}
const get1 = f => { try { f(); } catch (e) {} };
function stop1() {                                           // 뗐다. 밀려 있던 움직이라는 명령을 버리고 바로 세운다
  const back = cur[0] === 'D', slow = cur[0] === 'V'; cur = ''; get1(ended); headKey = ''; kit.unsend('UV'); tell(back ? 'X' : slow || !kit.canTug ? 'V0,0' : 'U0,0', true);
}
/* 곧게 가기의 방향 붙잡기 (12/25 17:08 사용자 "수동으로 똑바로 보내면 자꾸 오른쪽으로 치우쳐"). 127판은 허브 방향 값의 부호를 모르면(앱을 연 뒤 두기가 스스로 돈 적이 없으면) 바로잡지 못했고,
   틀어진 만큼만 되돌려서 한쪽으로 계속 쏠리면 비스듬히 갔다. 이제 부호를 모르면 처음 한 번 왼쪽으로 조금 돌아 알아내고, 쏠림이 이어지면 그만큼 더 돌려(sum) 처음 방향을 지킨다 */
let closer = false, head0, headKey = '', sum = 0, seenAt = 0, startAt = 0, turnedAt = 0, taught = 0, probe = null, mark = null, wroteAt = 0, worst = 0;
const raw = () => { const h = car.state.heading; return h === undefined || head0 === undefined ? 0 : ((h - head0) % 360 + 540) % 360 - 180; };
function hold() {                                            // 앞으로 갈 때 도는 빠르기(도/초, 왼쪽 +)
  const t = Date.now(), d = raw();
  if (!kit.headSign) {
    if (car.state.heading === undefined) return 0; probe ||= t;
    if (Math.abs(d) >= 6) { kit.headSign = Math.sign(d); probe = null; } else return t - probe < 1500 ? 25 : 0;
  }
  if (!mark || Math.abs(d) < 15) mark = {t, d:Math.abs(d)};
  else if (t - mark.t > 900) {                               // 바로잡는데도 0.9초에 12도 넘게 더 틀어졌다: 허브를 거꾸로 다시 달았다
    if (Math.abs(d) > 30 && Math.abs(d) - mark.d > 12) { kit.headSign = -kit.headSign; sum = 0; kit.log('바로잡을수록 더 틀어져서 허브 방향 부호를 뒤집음'); mark = {t:t + 700, d:Math.abs(d)}; } else mark = {t, d:Math.abs(d)};
  }
  const e = off(); if (car.state.at !== seenAt) { if (seenAt) sum = clamp(sum - e * Math.min(.4, (car.state.at - seenAt) / 1000) * .8, -20, 20); seenAt = car.state.at; }
  if (Math.abs(e) > Math.abs(worst)) worst = e;
  return Math.round(clamp(sum - e * 1.8, -30, 30));
}
let pulseAt = 0, pulseTo = 0;                                // U는 한쪽 힘을 줄이는 것만 되고 얼마나는 못 정한다. 새 방향을 볼 때마다 틀어진 만큼만 잠깐(1초에 60도쯤 돈다)
const nudge = d => { if (car.state.at !== pulseAt) { pulseAt = car.state.at; pulseTo = Math.abs(d) > 2 ? Date.now() + clamp(Math.abs(d) * 12, 50, 240) : 0; } return Date.now() < pulseTo ? Math.sign(d) : 0; };
const side = d => `${d > 0 ? '왼' : '오른'}쪽 ${Math.abs(d).toFixed(1)}°`;
function ended() {                                           // 한 번 누른 것이 끝났다. 얼마나 틀어졌는지 기록과 화면에
  if (!headKey || !/^-?1,0$/.test(headKey) || Date.now() - startAt < 700) return; const e = off(), s = ((Date.now() - startAt) / 1000).toFixed(1);
  kit.log(`곧게 가기 끝: ${headKey[0] === '-' ? '뒤로' : '앞으로'} ${s}초, 끝 방향 ${side(e)}, 가장 틀어진 때 ${side(worst)}, 버릇 ${sum.toFixed(1)}, 부호 ${kit.headSign}`);
  note(kit.headSign ? `곧게 가기 ${s}초: 끝에 ${side(e)} 틀어졌어요.` : '방향을 아직 못 재서 바로잡지 못했어요.');
}
const off = () => { const h = car.state.heading, s = kit.headSign; if (!s || h === undefined || head0 === undefined) return 0; return ((h - head0) * s % 360 + 540) % 360 - 180; }; // 처음 방향에서 왼쪽(+)으로 틀어진 각도
function straight(w) {                                       // 주행. 앞으로는 V, 앞이 가까우면 D, 뒤로는 U에 틀어진 만큼 한쪽 힘을 잠깐씩 줄인다
  const key = keyOf(w); if (key !== headKey) { ended(); headKey = key; head0 = car.state.heading; startAt = Date.now(); sum = seenAt = worst = 0; probe = mark = null; }
  if (w.y) { turnedAt = Date.now(); const d = raw(); if (taught !== startAt && Math.abs(d) > 20) { taught = startAt; kit.headSign = Math.sign(d) * w.y * (w.x < 0 ? -1 : 1); } }
  else if (startAt - turnedAt < 700 && Date.now() - startAt < 450) head0 = car.state.heading; // 돌다가 바로 눌렀다. 몸이 다 멈춘 방향을 처음으로
  if (!w.y && Date.now() - wroteAt > 1000) { wroteAt = Date.now(); kit.log(`곧게 가기: ${((wroteAt - startAt) / 1000).toFixed(1)}초, 보낸 것 ${cur || '-'}, 방향 ${side(off())}, 앞 ${Math.round(car.state.front / 10)}cm`); }
  if (w.x > 0) {
    if (w.y || car.state.front > CLOSE && !/^[DU]/.test(cur)) return `V${GO},${w.y ? w.y * 45 : hold()}`;
    const d = off(); if (Math.abs(d) > Math.abs(worst)) worst = d;
    if (Math.abs(d) > (cur[0] === 'U' ? 2 : 5)) return `U${POWER[1]},${-nudge(d)}`; // D는 스스로 못 바로잡는다. 틀어졌으면 한쪽 힘을 줄여 되돌린 뒤 다시 D
    if (kit.canNear && !closer) { closer = true; tell('Q100'); } return 'D400';
  }
  const d = off(); if (Math.abs(d) > Math.abs(worst)) worst = d; return `U${w.x * POWER[1]},${w.y || !w.x ? w.y : nudge(d)}`; // 뒤로 갈 때 왼쪽 바퀴를 약하게 하면 몸이 오른쪽으로 돈다
}
const command = w => kit.canTug && w.f === 1 ? straight(w) : kit.canTug ? `U${w.x * POWER[w.f]},${w.y}` : w.x < 0 ? 'D-200' : `V${w.x * OLD[w.f]},${w.y * 45}`; // 옛 허브 코드로도 천천히 몰 수 있다. 힘은 못 고른다
async function loop() {
  let idle = Date.now(), center = 0;
  for (;; await kit.pause(40)) {
    const w = now(), key = keyOf(w);
    if (!key) { if (cur) stop1(); center = 0; if (Date.now() - idle > 250) return; continue; }
    idle = Date.now(); if (key === block) continue;
    if (!cur && Math.abs(car.state.pan) > 5) {               // 고개가 옆을 보면 허브가 바퀴를 굴리지 않는다. 먼저 정면으로
      if (!center) { center = Date.now(); tell('P0'); } else if (Date.now() - center > 2500) refuse(WHY.head);
      continue;
    }
    if (!cur && center && car.state.moving && Date.now() - center < 2500) continue;
    center = 0; const full = command(w);
    if (full === cur && (full[0] === 'D' || Date.now() - sentAt < AGAIN || kit.clogged)) continue;
    if (full !== cur) kit.unsend('UV'); cur = full; sentAt = Date.now(); tell(full, true);
  }
}
car.onmove = (kind, why) => {                                // 허브가 움직임이 끝났다고 알렸다
  if (!running || !cur || why === 'new' || cur[0] !== kind) return;
  if (WHY[why] && why !== 'stop') { cur = ''; refuse(WHY[why]); } else if (kind === 'D' || why === 'time') cur = ''; // 뒤로 20cm를 다 갔거나 소식이 늦어 섰다. 누르고 있으면 이어 간다
};

/* ── 고개. 위아래는 바퀴가 도는 중에도 된다. 좌우는 바퀴가 쉴 때만(고개가 옆을 보면 허브가 달리지 않는다) ── */
async function head() {
  heading = true; let told = false; if (!car.on) return note('탐사차와 이어지지 않았어요. 폰에서 허브를 먼저 이어 주세요.', true);
  let nod = clamp(car.state.nod, 0, 45), pan = car.state.pan;
  for (let w; car.on && ((w = now()).p || w.n); await sleep(120)) {
    if (w.n) { nod = clamp(nod + w.n * 4, 0, 45); car.carry = Math.round(nod); if (!kit.clogged) nodTo(nod); }
    if (!w.p) { pan = car.state.pan; continue; }
    if (window.dugiMap?.want || running || kit.busy || keyOf(w)) { if (!told) { told = true; note('다니는 동안에는 고개를 위아래로만 움직일 수 있어요. 좌우는 멈춘 뒤에 눌러 주세요.', true); } continue; }
    pan = clamp(pan + w.p * 8, -70, 70); if (!kit.clogged) tell('P' + Math.round(pan));
  }
  if (car.carry !== undefined && car.on) { nodTo(car.carry); kit.log(`리모컨: 고개 ${car.carry}°`); }
}
/* 고개를 정면으로. 다니는 중이면 좌우는 이미 정면이고, 위아래는 다닐 때의 처음 각도(map.js의 10도)로 돌아간다 */
async function front() {
  if (!car.on) return note('탐사차와 이어지지 않았어요. 폰에서 허브를 먼저 이어 주세요.', true);
  car.carry = undefined; const roam = !!window.dugiMap?.want; if (!roam && !running && !kit.busy) tell('P0');
  nodTo(roam ? window.dugiMap.carry ?? 10 : 0); kit.log('리모컨: 고개 정면'); note('고개를 정면으로 돌려요.');
}
window.dugiRemote = {set, get on() { return running; }};
})();
