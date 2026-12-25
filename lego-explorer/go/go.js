'use strict';
/* 두기 리모컨: 사용자의 아이폰에서 두기의 눈을 보고 몬다. 두기 폰 쪽은 ../face/watch.js 와 ../face/remote.js, PC 화면은 ../watch/.
   서버(yuna)로는 암호와 잇는 데 필요한 주소 정보만 가고, 장면과 상태는 두기 폰에서 바로 온다. 받은 것은 저장하지 않는다.
   안전: 누르는 동안만 0.12초마다 보낸다. 손을 떼거나 화면을 벗어나면 바로 "서"를 보내고, 소식이 끊기면 두기 폰이 1.2초, 허브가 0.6초 안에 스스로 세운다 */
const $ = id => document.getElementById(id), API = 'https://yuna.hue1220.workers.dev/', KEY = 'yunaPassword';
const sleep = ms => new Promise(ok => setTimeout(ok, ms)), put = (e, t) => { if (e.textContent !== t) e.textContent = t; };
let password = ''; try { password = localStorage.getItem(KEY) || ''; } catch (e) {}
async function ask(body) {
  try { return await (await fetch(API, {method:'POST', headers:{'Content-Type':'text/plain;charset=utf-8'}, body:JSON.stringify({action:'watch', side:'pc', ...body, password}), signal:AbortSignal.timeout(15000)})).json(); }
  catch (e) { return {ok:false, error:'net'}; }
}

/* ── 잇기. 서버의 하루 쓰기 횟수를 아끼려고 못 이으면 점점 뜸하게 해 보고, 화면을 안 보는 동안에는 쉰다 ── */
const GAPS = [2e3, 10e3, 30e3, 60e3, 120e3, 300e3], LOOK = [12, 18, 24, 32, 44], NOWAY = '두기를 찾았지만 바로 이을 수 없었어요. 두 폰이 같은 와이파이인지 봐 주세요.';
let started = false, pc = null, ch = null, turn = 0, tries = 0, retry = 0, retryAt = 0, lastAt = 0, linkText = '', stopped = false, fresh = null, parts = [];
const post = o => { try { ch.send(JSON.stringify(o)); return true; } catch (e) { return false; } };
const say = text => { linkText = text; show(); };
function drop() { clearTimeout(retry); retry = retryAt = 0; const p = pc; pc = ch = fresh = null; parts = []; if (p) { p.onconnectionstatechange = null; p.close(); } letGo(); $('eye').hidden = true; awake(); }
function fail(text, again = true) {
  turn++; drop(); stopped = !again;
  if (again) { const ms = GAPS[Math.min(tries++, GAPS.length - 1)]; retryAt = Date.now() + ms; retry = setTimeout(() => { if (document.hidden) retryAt = 0; else link(); }, ms); }
  say(text);
}
async function link() {
  const me = ++turn, mine = () => me === turn; drop(); stopped = false; say('두기를 부르고 있어요. 20초쯤 걸려요.');
  try {
    const p = pc = new RTCPeerConnection({iceServers:[{urls:'stun:stun.cloudflare.com:3478'}]}), c = p.createDataChannel('dugi'); c.binaryType = 'arraybuffer';
    c.onopen = () => { if (!mine()) return; ch = c; tries = 0; lastAt = picAt = Date.now(); say('이어졌어요'); eyeSync(); awake(); };
    c.onmessage = e => { if (mine()) take(new Uint8Array(e.data)); };
    c.onclose = () => { if (mine() && ch) fail('두기와 끊겼어요.'); };
    p.onconnectionstatechange = () => { if (mine() && p.connectionState === 'failed') fail(ch ? '두기와 끊겼어요.' : NOWAY); };
    await p.setLocalDescription(await p.createOffer());
    await new Promise(ok => { if (p.iceGatheringState === 'complete') return ok(); p.onicegatheringstatechange = () => p.iceGatheringState === 'complete' && ok(); setTimeout(ok, 2500); });
    if (!mine()) return;
    const id = [...crypto.getRandomValues(new Uint8Array(12))].map(x => x.toString(16).padStart(2, '0')).join(''), r = await ask({id, sdp:p.localDescription.sdp});
    if (!mine()) return; if (!r.ok) return refused(r.error);
    const from = Date.now(), left = [...LOOK]; let n = 0;
    while (Date.now() - from < 50e3) {
      await sleep(1500); if (!mine()) return;
      const look = left.length && Date.now() - from >= left[0] * 1000 ? (left.shift(), ++n) : 0, a = await ask({id, ...(look ? {look} : {})});
      if (!mine()) return;
      if (a.ok && a.sdp) { say('두기가 대답했어요. 잇는 중이에요.'); await p.setRemoteDescription({type:'answer', sdp:a.sdp}); setTimeout(() => { if (mine() && !ch) fail(NOWAY); }, 25e3); return; }
      if (!a.ok && a.error !== 'net') return refused(a.error);
    }
    fail('두기가 대답이 없어요. 두기 폰에서 앱이 닫혔거나 화면이 꺼진 것 같아요.');
  } catch (e) { if (mine()) fail('잇지 못했어요(' + e.name + ').'); }
}
function refused(e) {
  if (e === 'password') { turn++; drop(); forget(); $('pwsay').textContent = '가족 암호가 맞지 않아요.'; return; }
  fail(e === 'locked' ? '암호를 여러 번 틀려서 잠겼어요. 10분 뒤에 다시 해 주세요.' : e === 'net' ? '인터넷이나 서버에 닿지 않아요.' : '서버가 대답하지 못했어요.', e !== 'locked');
}
/* 화면을 벗어나면 바퀴부터 세우고 장면을 쉰다. 돌아왔을 때 소식이 그대로 오면 이어 쓰고, 아니면 새로 잇는다 */
let backAt = 0;
function away() { letGo(); if (ch) post({t:'eye', on:false}); }
function back() {
  backAt = Date.now(); window.scrollTo(0, 0); if (!started || stopped) return; awake();
  if (ch) { picAt = backAt; post({t:'eye', on:wantEye}); setTimeout(() => { if (ch && lastAt < backAt) link(); }, 2500); }
  else if (retryAt || !pc) { tries = Math.min(tries, 2); link(); }
}
document.addEventListener('visibilitychange', () => document.hidden ? away() : back());
addEventListener('blur', () => letGo()); addEventListener('pagehide', () => { letGo(); post({t:'bye'}); });
addEventListener('pageshow', e => { if (e.persisted) { drop(); back(); } });
setInterval(() => { if (ch && !document.hidden && Date.now() - Math.max(lastAt, backAt) > 12000) fail('두기 소식이 끊겼어요.'); }, 2000);
let lock = null;                                             // 보고 있는 동안 아이폰 화면이 저절로 꺼지지 않게
async function awake() {
  if (ch && !document.hidden) { if (!lock || lock.released) lock = await navigator.wakeLock?.request('screen').catch(() => null) || null; }
  else if (lock) { lock.release().catch(() => {}); lock = null; }
}

/* ── 받기 ── */
function take(b) {
  lastAt = Date.now(); parts.push(b.subarray(2)); if (!b[1]) return;
  const all = parts; parts = [];
  if (b[0] === 2) return void showEye(new Blob(all, {type:'image/jpeg'}));
  let o; try { const w = new Uint8Array(all.reduce((n, x) => n + x.length, 0)); let n = 0; for (const x of all) { w.set(x, n); n += x.length; } o = JSON.parse(new TextDecoder().decode(w)); } catch (e) { return; }
  if (o.t === 's') { fresh = o; show(); }
  else if (o.t === 'did') did(o);
  else if (o.t === 'rc') tell(o.say, o.bad);
  else if (o.t === 'bye') fail(o.why === 'hidden' ? '두기 폰에서 얼굴 화면이 닫히거나 가려졌어요.' : '여러 곳에서 관제 화면을 열어서 여기는 멈췄어요. 여기서 보려면 아래를 눌러 주세요.', o.why === 'hidden');
}

/* ── 보이기 ── */
const WHY = {talk:'이야기하느라 서 있어요', charge:'충전하느라 쉬어요', low:'배터리가 적어서 쉬어요', help:'걸려서 도움을 기다려요', lift:'들려 있어서 기다려요', face:'얼굴이 보여서 마주 보고 있어요', rest:'잠깐 쉬고 있어요'};
function doing(s) {
  if (!s.on) return '두기 폰에서 허브를 이어 주세요';
  if (s.roam && WHY[s.why]) return WHY[s.why];
  if (s.face?.doing) return s.face.doing;
  return s.following ? '사람에게 다가가고 있어요' : s.roam ? '돌아다니고 있어요' : s.busy ? '시킨 일을 하고 있어요' : s.moving ? '움직이고 있어요' : '가만히 있어요';
}
let wheelAt = 0;                                             // 바퀴를 몰 때도 두기 폰은 busy라고 하므로, 몬 뒤 1.2초까지는 수동으로 본다
const driving = () => Date.now() - wheelAt < 1200, isAuto = s => !!(s.roam || s.following || s.task || s.busy);
function show() {
  const s = fresh, up = !!ch && !!s, wait = started && !ch, m = !up || !s.on ? '' : driving() ? 'manual' : s.mode ? {hand:'manual', auto:'auto', rest:'rest'}[s.mode] || '' : isAuto(s) ? 'auto' : 'rest'; // mode는 125판부터 온다
  put($('mode'), {auto:'자동', manual:'수동', rest:'쉬는 중'}[m] || '-'); $('mode').className = m; put($('link'), wait ? '안 이어짐' : up && s.other ? '다른 화면에서 몰고 있어요' : linkText); $('link').className = ch ? 'up' : '';
  $('wait').hidden = !wait; put($('waitsay'), linkText); const left = Math.ceil((retryAt - Date.now()) / 1000);
  put($('waitnext'), retryAt && left > 0 ? `${left > 90 ? Math.round(left / 60) + '분' : left + '초'} 뒤에 스스로 다시 이어 볼게요.` : ''); $('again').hidden = !retryAt && !stopped; $('again').textContent = stopped ? '여기서 다시 잇기' : '지금 다시 잇기';
  put($('doing'), up ? doing(s) : wait ? '두기와 이어지면 몰 수 있어요' : '두기 소식을 기다려요');
  for (const b of $('orders').children) b.disabled = !up || !s.can || !s.on; $('say').disabled = $('send').disabled = $('halt2').disabled = !up || !s.can;
  for (const p of document.querySelectorAll('.pad')) p.classList.toggle('off', !canDrive()); if (!canDrive()) letGo();
  $('force').hidden = !(up && s.on && s.tug);
  const out = []; if (up && s.on) { if (s.fresh > 3000) out.push([`허브 소식 ${Math.round(s.fresh / 1000)}초째 없음`, 1]); else if (s.front !== undefined) out.push([s.front >= 2000 ? '앞 2m 넘게 트임' : `앞 ${Math.round(s.front / 10)}cm`, s.front < 200]); if (s.power?.level) out.push(['배터리 ' + s.power.level, /적음/.test(s.power.level)]); if (s.nod > 3) out.push([`고개 위 ${Math.round(s.nod)}°`]); }
  const key = JSON.stringify(out); if ($('chips').dataset.key !== key) { $('chips').dataset.key = key; $('chips').replaceChildren(...out.map(([t, bad]) => Object.assign(document.createElement('span'), {textContent:t, className:bad ? 'warn' : ''}))); }
  if (up && wantEye && !s.rest && Date.now() - picAt > 4000) eyeSay(!s.cam ? '두기 폰의 카메라가 꺼져 있어요. 얼굴 화면이 보이는지 봐 주세요.' : '장면이 늦어지고 있어요. 와이파이가 약하거나 두기 폰이 바빠요.');
}
setInterval(show, 1000);

/* ── 두기의 눈. 몰려면 보여야 하므로 처음부터 켜고, 끄면 다음에도 꺼 둔다 ── */
let wantEye = true, picAt = 0, painting = false; try { wantEye = localStorage.getItem('dugiGoEye') !== 'off'; } catch (e) {}
const eyeSay = text => { $('eye').hidden = true; $('eyeoff').hidden = false; put($('eyeoff'), text); };
function eyeSync() { if (ch && !document.hidden && (!fresh || !!fresh.eye !== wantEye)) post({t:'eye', on:wantEye}); }
setInterval(eyeSync, 2000);
function eyeName() { $('eyebtn').textContent = wantEye ? '카메라 끄기' : '카메라 켜기'; $('eyebtn').setAttribute('aria-pressed', wantEye); eyeSay(wantEye ? '장면을 기다리고 있어요.' : '카메라를 껐어요.'); }
$('eyebtn').onclick = () => { wantEye = !wantEye; picAt = Date.now(); try { localStorage.setItem('dugiGoEye', wantEye ? 'on' : 'off'); } catch (e) {} eyeName(); if (ch) post({t:'eye', on:wantEye}); };
async function showEye(blob) {
  picAt = Date.now(); if (!wantEye || painting) return; painting = true;
  try { const im = await createImageBitmap(blob), cv = $('eye'); if (!wantEye || !ch) return im.close(); if (cv.width !== im.width || cv.height !== im.height) { cv.width = im.width; cv.height = im.height; } cv.getContext('2d').drawImage(im, 0, 0); im.close(); cv.hidden = false; $('eyeoff').hidden = true; }
  catch (e) {} finally { painting = false; }
}

/* ── 시키기. 두기 폰이 받았다고 답할 때까지 기다렸다가 그 답을 보여 준다 ── */
let sentNo = Math.floor(Math.random() * 1e9), waitDid = 0, asked = '';
const tell = (text, bad) => { put($('did'), text); $('did').className = bad ? 'warn' : ''; };
const late = () => tell(`"${asked}"에 두기가 대답하지 않았어요. 다시 눌러 주세요.`, true);
function send(o, name) { asked = name; clearTimeout(waitDid); if (!post({...o, n:++sentNo})) return tell('보내지 못했어요. 두기와 이어졌는지 봐 주세요.', true); tell(`"${name}" 보내는 중이에요.`); waitDid = setTimeout(late, 3500); }
function did(o) { if (o.n !== sentNo) return; clearTimeout(waitDid); if (o.wait) { waitDid = setTimeout(late, 40000); return tell(`"${asked}" ${o.say}`); } tell(`"${asked}" ${o.ok ? '받았어요' : '못 했어요'}: ${o.say}`, !o.ok); }
for (const b of $('orders').children) b.onclick = () => send({t:'do', key:b.dataset.do}, b.textContent);
const halt = () => { letGo(); send({t:'do', key:'stop'}, '멈춰'); }; $('halt2').onpointerdown = e => { e.preventDefault(); halt(); };
$('form').onsubmit = e => { e.preventDefault(); const t = $('say').value.trim(); if (!t || !ch) return; send({t:'type', text:t}, t); setTimeout(() => { $('say').value = ''; $('say').blur(); }); };

/* ── 누르는 동안만 몬다. 손가락마다 어느 단추 위인지 따로 보고, 떼지 않고 옆 단추로 미끄러뜨려도 된다 ── */
const fingers = new Map(); let held = new Set(), force = 1, rcLast = 0, rcTimer = 0;
const canDrive = () => !!ch && !!fresh?.on && !!fresh.rc;
function rcSend() {
  const o = {t:'rc', x:0, y:0, p:0, n:0, f:force}; for (const h of held) o[h[0]] += +h.slice(1);
  if (o.x || o.y) wheelAt = Date.now(); if (o.x || o.y || o.p || o.n) rcLast = Date.now(); else if (Date.now() - rcLast > 400) { clearInterval(rcTimer); rcTimer = 0; return; } // 떼었다는 소식은 몇 번 더 보낸다
  if (ch) post(o);
}
function press() {
  const next = new Set([...fingers.values()].filter(Boolean)); if (next.size === held.size && [...next].every(h => held.has(h))) return;
  held = next; for (const b of document.querySelectorAll('[data-hold]')) b.classList.toggle('down', held.has(b.dataset.hold));
  rcSend(); if (!rcTimer) rcTimer = setInterval(rcSend, 120);
}
function letGo() { if (fingers.size) { fingers.clear(); press(); } }
const keyAt = (pad, e) => [...pad.querySelectorAll('button')].find(b => { const r = b.getBoundingClientRect(); return e.clientX >= r.left - 2 && e.clientX <= r.right + 2 && e.clientY >= r.top - 2 && e.clientY <= r.bottom + 2; });
for (const pad of document.querySelectorAll('.pad')) {
  pad.onpointerdown = e => {
    if (e.button) return; e.preventDefault(); const b = keyAt(pad, e); if (!b) return;
    if (b.dataset.tap === 'stop') return halt();             // 못 모는 때에도 멈춰는 언제나 보낸다
    if (!canDrive()) return tell(!ch ? '두기와 이어지면 몰 수 있어요.' : !fresh?.on ? '두기 폰에서 허브를 이으면 몰 수 있어요.' : '두기 폰에서 앱을 닫았다가 다시 열어 주세요.', true);
    if (b.dataset.tap) return void post({t:'rc', x:0, y:0, p:0, n:0, f:force, front:1});
    try { pad.setPointerCapture(e.pointerId); } catch (x) {} fingers.set(e.pointerId, b.dataset.hold); tell('누르고 있는 동안만 움직이고, 떼면 멈춰요.'); press();
  };
  pad.onpointermove = e => { if (!fingers.has(e.pointerId)) return; fingers.set(e.pointerId, keyAt(pad, e)?.dataset.hold || ''); press(); }; // 단추 밖으로 나가면 선다
  pad.onpointerup = pad.onpointercancel = pad.onlostpointercapture = e => { if (fingers.delete(e.pointerId)) press(); };
}
for (const k of ['touchend', 'touchcancel']) addEventListener(k, e => { if (!e.touches.length) letGo(); }, {passive:true}); // 떼었다는 소식을 하나 놓쳐도 손이 모두 떨어지면 선다
/* 길게 눌러도 글자 고르기, 돋보기, 확대, 화면 밀림이 없게 */
for (const p of [$('pads')]) p.addEventListener('touchstart', e => e.preventDefault(), {passive:false});
addEventListener('touchmove', e => { if (!e.target.closest?.('input,#wait')) e.preventDefault(); }, {passive:false});
for (const k of ['gesturestart', 'dblclick', 'contextmenu', 'selectstart']) document.addEventListener(k, e => { if (e.target.tagName !== 'INPUT') e.preventDefault(); });
/* 힘: 1 주행(곧게 가기, 기본), 3 상과 2 중은 줄다리기용 */
const FORCE = {1:['주행', 3], 3:['힘 상', 2], 2:['힘 중', 1]}; $('force').onclick = () => { force = FORCE[force][1]; $('force').textContent = FORCE[force][0]; };

/* 자판이 올라오면 남은 높이에 맞춘다 */
const view = window.visualViewport, fit = () => { const typing = document.activeElement === $('say'); document.body.classList.toggle('typing', typing); document.documentElement.style.setProperty('--h', typing && view ? view.height + 'px' : ''); if (typing) window.scrollTo(0, 0); };
view?.addEventListener('resize', fit); $('say').onfocus = () => { letGo(); fit(); }; $('say').onblur = () => { setTimeout(() => { fit(); window.scrollTo(0, 0); }, 50); };

/* ── 암호 ── */
function open() { $('pwbox').hidden = true; $('pwsay').textContent = ''; $('pw').blur(); started = true; tries = 0; eyeName(); link(); }
function forget() { password = ''; try { localStorage.removeItem(KEY); } catch (e) {} started = false; $('pwbox').hidden = false; $('pw').value = ''; show(); }
$('pwform').onsubmit = e => { e.preventDefault(); password = $('pw').value.trim(); if (!password) return; try { localStorage.setItem(KEY, password); } catch (x) {} open(); };
$('out').onclick = () => { turn++; drop(); forget(); }; $('again').onclick = () => { tries = 0; link(); };
if (password) open(); else show();
