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
const GAPS = [2e3, 10e3, 30e3, 60e3, 120e3, 1200e3], LOOK = [12, 18, 24, 32, 44], NOWAY = '두기를 찾았지만 바로 이을 수 없었어요. 두 폰이 같은 와이파이인지 봐 주세요.';
let started = false, pc = null, ch = null, turn = 0, tries = 0, retry = 0, retryAt = 0, lastAt = 0, linkText = '', stopped = false, fresh = null, parts = [];
const post = o => { try { ch.send(JSON.stringify(o)); return true; } catch (e) { return false; } };
const say = text => { linkText = text; show(); };
function drop() { if (job && ch) job.gone = true; clearTimeout(waitDid); clearTimeout(retry); retry = retryAt = 0; const p = pc; pc = ch = fresh = null; parts = []; if (p) { p.onconnectionstatechange = null; p.close(); } letGo(); $('eye').hidden = true; awake(); }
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
  fail(e === 'locked' ? '암호를 여러 번 틀려서 잠겼어요. 10분 뒤에 다시 해 주세요.' : e === 'limit' ? '서버를 오늘 쓸 수 있는 횟수만큼 다 썼어요. 아침 9시에 다시 풀려요.' : e === 'net' ? '인터넷이나 서버에 닿지 않아요.' : '서버가 대답하지 못했어요. 자꾸 이러면 오늘 쓸 수 있는 횟수를 다 쓴 것일 수 있어요. 그러면 아침 9시에 풀려요.', !['locked', 'limit'].includes(e));
}
/* 화면을 벗어나면 바퀴부터 세우고 장면을 쉰다. 돌아왔을 때 소식이 그대로 오면 이어 쓰고, 아니면 새로 잇는다 */
let backAt = 0;
function away() { letGo(); if (hearing) hearing(false); if (ch) post({t:'eye', on:false}); }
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
  if (o.t === 's') { fresh = o; renewed(); show(); got(o); }
  else if (o.t === 'did') did(o);
  else if (o.t === 'rc') tell(o.say, o.bad);
  else if (o.t === 'bye') fail(o.why === 'hidden' ? '두기 폰에서 얼굴 화면이 닫히거나 가려졌어요.' : '여러 곳에서 관제 화면을 열어서 여기는 멈췄어요. 여기서 보려면 아래를 눌러 주세요.', o.why === 'hidden');
  else got(o);                                               // 들은 말, 지도, 기록은 more.js
}

/* ── 보이기 ── */
const WHY = {talk:'이야기하느라 서 있어요', charge:'충전하느라 쉬어요', low:'배터리가 적어서 쉬어요', help:'걸려서 도움을 기다려요', lift:'들려 있어서 기다려요', busy:'다른 일을 하느라 서 있어요', face:'얼굴이 보여서 마주 보고 있어요', rest:'잠깐 쉬고 있어요'};
function doing(s) {
  if (!s.on) return s.hub === 2 ? '허브를 다시 잇는 중이에요' : s.hub ? '허브가 끊겨 있어요' : '두기 폰에서 허브를 이어 주세요';
  const w = s.still; if (w?.why && !s.moving) return w.battery && w.face ? w.face.replace(/\n/g, ' ') : `${w.why} 서 있어요` + (w.left > 0 ? `. ${Math.ceil(w.left)}초 뒤에 다시 가요` : w.how ? '. "계속"을 누르면 움직여요' : ''); // 133판부터. 다시 시킬 말(how)은 단추가 있어서 줄인다
  if (s.roam && WHY[s.why]) return WHY[s.why];
  if (s.face?.doing) return s.face.doing;
  return s.following ? '사람에게 다가가고 있어요' : s.roam ? s.lost ? '어디인지 몰라서 새로 살펴보고 있어요' : '돌아다니고 있어요' : s.mode === 'hand' && !s.moving ? '수동이라 서 있어요' : s.busy ? '시킨 일을 하고 있어요' : s.moving ? '움직이고 있어요' : '가만히 있어요';
}
let wheelAt = 0;                                             // 바퀴를 몰 때도 두기 폰은 busy라고 하므로, 몬 뒤 1.2초까지는 수동으로 본다
const driving = () => Date.now() - wheelAt < 1200, isAuto = s => !!(s.roam || s.following || s.task || s.busy);
function show() {
  const s = fresh, up = !!ch && !!s, wait = started && !ch, m = !up || !s.on ? '' : driving() ? 'manual' : s.mode ? {hand:'manual', auto:'auto', rest:'rest'}[s.mode] || '' : isAuto(s) ? 'auto' : 'rest'; // mode는 125판부터 온다
  put($('mode'), {auto:'자동', manual:'수동', rest:'쉬는 중'}[m] || '-'); $('mode').className = m; put($('link'), wait ? '안 이어짐' : up && s.other ? '다른 화면에서 몰고 있어요' : linkText); $('link').className = ch ? 'up' : '';
  $('wait').hidden = !wait; put($('waitsay'), opening() ? '두기가 새 판을 여는 중이에요. 1분쯤 걸려요.' : linkText); $('waitwhy').hidden = opening(); const left = Math.ceil((retryAt - Date.now()) / 1000);
  put($('waitnext'), retryAt && left > 0 ? `${left > 90 ? Math.round(left / 60) + '분' : left + '초'} 뒤에 스스로 다시 이어 볼게요.` : ''); $('again').hidden = !retryAt && !stopped; $('again').textContent = stopped ? '여기서 다시 잇기' : '지금 다시 잇기';
  put($('doing'), up ? doing(s) : wait ? '두기와 이어지면 몰 수 있어요' : '두기 소식을 기다려요');
  for (const b of $('orders').children) b.disabled = !up || !s.can || !s.on; $('say').disabled = $('send').disabled = $('halt2').disabled = !up || !s.can; $('mic').disabled = !hearing && $('say').disabled;
  for (const p of document.querySelectorAll('.pad')) p.classList.toggle('off', !canDrive()); if (!canDrive()) letGo();
  $('force').hidden = !(up && s.on && s.tug);
  battery(up && s.on ? s.power : null, up && s.on); if (up && !s.other) $('link').hidden = !$('bat').hidden; else $('link').hidden = false; version(up ? s : null); $('hub').hidden = !(up && !s.on && s.hub) || !!job; $('hub').disabled = s?.hub === 2;
  $('sendbox').hidden = !(up && s.can && s.logsend); $('deaf').disabled = !up || !s.can; put($('deaf'), up && s.deaf ? '말소리 다시 듣기' : '말소리 무시'); $('deaf').setAttribute('aria-pressed', !!(up && s.deaf));
  const out = [], shown = up && s.face && [s.face.words, s.face.card && '그림 ' + s.face.card, s.face.wait].filter(Boolean).join(' '); if (shown) out.push(['두기 화면: ' + (shown.length > 60 ? shown.slice(0, 60) + '…' : shown), 0]); if (up && s.on) { if (s.fresh > 3000) out.push([`허브 소식 ${Math.round(s.fresh / 1000)}초째 없음`, 1]); else if (s.front !== undefined) out.push([s.front >= 2000 ? '앞 2m 넘게 트임' : `앞 ${Math.round(s.front / 10)}cm`, s.front < 200]); if (s.nod > 3) out.push([`고개 위 ${Math.round(s.nod)}°`]); }
  const key = JSON.stringify(out); if ($('chips').dataset.key !== key) { $('chips').dataset.key = key; $('chips').replaceChildren(...out.map(([t, bad]) => Object.assign(document.createElement('span'), {textContent:t, className:bad ? 'warn' : ''}))); }
  if (up && wantEye && !s.rest && Date.now() - picAt > 4000) eyeSay(!s.cam ? '두기 폰의 카메라가 꺼져 있어요. 얼굴 화면이 보이는지 봐 주세요.' : '장면이 늦어지고 있어요. 와이파이가 약하거나 두기 폰이 바빠요.');
}
setInterval(show, 1000);

/* ── 두기 폰의 판과 새 판 열기. 두기 폰을 꺼내지 않고 여기서 연다. 움직이는 동안에는 두기 폰도 스스로 거절한다(../face/watch.js renew) ── */
let newest = 0, lookedAt = 0, job = null;                    // job: 새 판을 여는 동안 {at, hub 이어져 있었나, back 다시 이어진 때}
const opening = () => !!job && !job.back && Date.now() - job.at < 120e3;
async function latest() {
  if (!ch || document.hidden || Date.now() - lookedAt < 60e3) return; lookedAt = Date.now();
  try { newest = +(await (await fetch('../face/index.html', {cache:'no-cache'})).text()).match(/\bVERSION = (\d+)/)[1] || newest; } catch (e) {}
}
setInterval(latest, 2000);
// 허브는 전압만 알려 준다. 130판부터 두기 폰이 %와 쉬는 선을 셈해 보내고(pct, rest), 옛 판이면 같은 셈을 여기서 한다: 0%는 바퀴를 못 쓰는 6.8V, 100%는 8.2V, 탐사는 7.2V(29%) 아래에서 쉰다
function dugiBattery(power) {
  if (!power?.mv) return null; const percent = power.pct ?? Math.round(Math.max(0, Math.min(1, (power.mv - 6800) / 1400)) * 100), rest = power.rest ?? 29;
  return {percent, rest, level:power.charging ? 'charging' : percent <= 0 ? 'empty' : percent < rest ? 'low' : 'ok'};
}
function battery(power, on) {                                // 폰 배터리는 아이폰 웹에서 읽을 수 없어 두기(허브) 것만 보인다
  const b = dugiBattery(power), [big, small] = $('bat').children, [say1, more] = $('low').children; $('bat').hidden = !on; $('low').hidden = !b || !['low', 'empty'].includes(b.level); if (!on) return;
  $('bat').className = b ? b.level : ''; put(big, b ? `배터리 약 ${b.percent}%` : '배터리 재는 중'); put(small, !b ? '멈추면 재요' : b.level === 'charging' ? '충전 중' : b.level === 'empty' ? '바퀴도 쉼' : `${b.rest}% 아래면 쉼`);
  if ($('low').hidden) return; $('low').className = b.level; put(say1, `배터리 약 ${b.percent}%. 충전해 주세요`);
  put(more, b.level === 'empty' ? '바퀴가 모두 쉬어요. 리모컨으로도 안 움직여요.' : '탐사와 방 가기는 쉬어요. 리모컨으로는 몰 수 있어요.');
}
const MINE = (document.currentScript.src.match(/v=(\d+)/) || [])[1]; for (const e of document.querySelectorAll('.mine')) e.textContent = `리모컨 ${MINE}판`;
function version(s) {
  $('ver').hidden = !s; if (!s) return;
  const old = newest > s.ver && !job, going = !!s.on && !!(s.moving || s.busy || s.roam || s.following); $('ver').className = old ? 'old' : '';
  put($('vers'), `두기 ${s.ver}판` + (newest > s.ver ? ` · 최신 ${newest}판` : newest ? ' · 최신이에요' : ''));
  $('renew').hidden = !old || !s.renew; $('renew').disabled = going;
  put($('oldsay'), !old ? '' : !s.renew ? '두기 폰에서 새로고침(↻)을 눌러 주세요.' : going ? '두기가 멈춘 뒤에 열 수 있어요.' : s.renew === 2 || !s.on ? '' : '열면 두기 폰에서 허브를 다시 이어야 해요.'); $('oldsay').hidden = !$('oldsay').textContent;
}
$('logsend').onclick = () => send({t:'logsend'}, '기록 보내기'); $('doing').onclick = () => open1('state');
$('hub').onclick = () => send({t:'hub'}, '허브 다시 잇기');
$('renew').onclick = () => { job = {at:Date.now(), hub:!!fresh?.on, no:sentNo + 1}; send({t:'fresh'}, '새 판 열기'); show(); };
// 다시 이어진 뒤 허브까지 이어졌는지 보고 알린다. 40초를 기다려도 허브가 안 이어지면 할 일을 적는다
function renewed() {
  if (!job) return; const s = fresh, now = Date.now();
  if (!job.gone) { if (now - job.at > 60e3) job = null; return; }
  job.back = job.back || now; const wait = job.hub && !s.on;
  if (wait && now - job.back < 40e3) return tell(`${s.ver}판이 열렸어요. 허브를 다시 잇는 중이에요.`);
  tell(`${s.ver}판이 열렸어요. ` + (wait ? '허브는 스스로 못 이었어요. 두기 폰에서 허브를 이어 주세요.' : job.hub ? '허브도 다시 이어졌어요.' : '허브는 이어져 있지 않아요.'), wait); job = null;
}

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
const tell = (text, bad) => { put($('did'), text); $('did').className = bad ? 'warn' : ''; put($('sent'), asked === '기록 보내기' ? text : ''); };
const late = () => tell(`"${asked}"에 두기가 대답하지 않았어요. 다시 눌러 주세요.`, true);
function send(o, name) { asked = name; clearTimeout(waitDid); if (!post({...o, n:++sentNo})) return tell('보내지 못했어요. 두기와 이어졌는지 봐 주세요.', true); tell(`"${name}" 보내는 중이에요.`); waitDid = setTimeout(late, 3500); }
function did(o) { if (job && o.n === job.no && !o.ok) job = null; if (o.n !== sentNo) return; clearTimeout(waitDid); if (o.wait) { waitDid = setTimeout(late, {'허브 다시 잇기':150000, '기록 보내기':90000}[asked] || 40000); return tell(`"${asked}" ${o.say}`); } tell(`"${asked}" ${o.ok ? '받았어요' : '못 했어요'}: ${o.say}`, !o.ok); }
for (const b of $('orders').children) b.onclick = () => send({t:'do', key:b.dataset.do}, b.textContent);
const halt = () => { letGo(); send({t:'do', key:'stop'}, '멈춰'); }; $('halt2').onpointerdown = e => { e.preventDefault(); halt(); };
$('form').onsubmit = e => { e.preventDefault(); const t = $('say').value.trim(); if (!t || !ch) return; send({t:'type', text:t}, t); setTimeout(() => { $('say').value = ''; $('say').blur(); }); };

/* ── 말로 쓰기 (12/25 사용자: 글 입력이 느려서 말로 쓰고 싶다). 말을 글로 바꿔 입력란에 넣기만 하고, 보내기는 사용자가 누른다.
   아이폰의 말 알아듣기(SpeechRecognition)는 홈 화면에 추가한 앱에서 안 되거나 두 번째부터 못 들어서, 두기가 쓰는 서버의 받아쓰기를 쓴다. 소리는 메모리에만 있다가 버린다.
   글로만 바꾸는 길(hear)을 쓰고, 서버가 아직 그 이름을 모르면(bad) 대화 길을 빌린다. guest 와 early 는 서버가 이 말을 수첩에 적지 않고 들은 글을 돌려주게 하는 값이다. 적는 것은 보낸 뒤에 두기 폰이 시킨다 ── */
const RATE = 16000, HEARBAD = {quiet:'말이 안 들렸어요. 마이크 단추를 누르고 다시 말해 주세요.', limit:'오늘 받아쓸 수 있는 횟수를 다 썼어요.', locked:'암호를 여러 번 틀려서 잠겼어요. 10분 뒤에 다시 해 주세요.', net:'인터넷이나 서버에 닿지 않아서 글로 못 바꿨어요.'};
let hearing = null, writing = false;                         // hearing: 듣는 중이면 끝내는 함수. true면 글로 바꾸고, false면 버린다
const hint = t => { $('say').placeholder = t || '글로 시키기'; $('say').readOnly = !!t; };
function record() {
  return new Promise(async (done, no) => {
    const ctx = new (window.AudioContext || window.webkitAudioContext)(), up = ctx.resume(), parts = []; let mic = null, node = null, over = false, timer = 0;
    const end = keep => {
      if (over) return; over = true; clearTimeout(timer); hearing = null; if (node) node.onaudioprocess = null; mic?.getTracks().forEach(t => t.stop()); ctx.close().catch(() => {});
      $('form').classList.remove('hear'); $('mic').setAttribute('aria-label', '말로 쓰기'); done(keep && parts.length ? wav(parts, ctx.sampleRate) : null);
    };
    hearing = end;
    try {
      mic = await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true, noiseSuppression:true, autoGainControl:true}}); if (over) return mic.getTracks().forEach(t => t.stop());
      await up; if (over) return;
      let spoke = 0, last = performance.now(), floor = .02; const from = last;
      node = ctx.createScriptProcessor(4096, 1, 1); node.onaudioprocess = e => {
        const x = e.inputBuffer.getChannelData(0), now = performance.now(); parts.push(new Float32Array(x)); let sum = 0; for (const v of x) sum += v * v; const rms = Math.sqrt(sum / x.length);
        floor = rms < floor ? floor * .7 + rms * .3 : floor * 1.01; $('form').style.setProperty('--loud', Math.min(1, rms * 8).toFixed(2));
        if (rms > Math.max(.008, floor * 3)) { spoke++; last = now; }
        if (spoke >= 2 ? now - last > 1400 : now - from > 7000) end(spoke >= 2); else if (now - from > 25000) end(true); // 말이 끝나고 1.4초 조용하면 스스로 끝낸다
      };
      ctx.createMediaStreamSource(mic).connect(node); node.connect(ctx.destination);
      timer = setTimeout(() => { if (!parts.length) { no(new Error('dead')); end(false); } }, 4000);
      $('form').classList.add('hear'); $('mic').setAttribute('aria-label', '말 끝내기'); hint('듣는 중이에요. 말해 주세요');
    } catch (e) { no(e); end(false); }
  });
}
function wav(parts, rate) {                                  // 16kHz 한 줄짜리 WAV
  const all = new Float32Array(parts.reduce((n, x) => n + x.length, 0)); let n = 0; for (const x of parts) { all.set(x, n); n += x.length; }
  const step = Math.max(1, rate / RATE), len = Math.floor(all.length / step), out = new DataView(new ArrayBuffer(44 + len * 2)), str = (at, t) => [...t].forEach((c, i) => out.setUint8(at + i, c.charCodeAt(0)));
  str(0, 'RIFF'); out.setUint32(4, 36 + len * 2, true); str(8, 'WAVEfmt '); out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 1, true);
  const hz = Math.round(rate / step); out.setUint32(24, hz, true); out.setUint32(28, hz * 2, true); out.setUint16(32, 2, true); out.setUint16(34, 16, true); str(36, 'data'); out.setUint32(40, len * 2, true);
  for (let i = 0; i < len; i++) { const a = Math.floor(i * step), b = Math.max(a + 1, Math.floor((i + 1) * step)); let v = 0; for (let j = a; j < b; j++) v += all[j]; out.setInt16(44 + i * 2, Math.max(-1, Math.min(1, v / (b - a))) * 32767, true); }
  const bytes = new Uint8Array(out.buffer); let bin = ''; for (let i = 0; i < bytes.length; i += 32768) bin += String.fromCharCode(...bytes.subarray(i, i + 32768)); return btoa(bin);
}
$('mic').onclick = async () => {
  if (hearing) return hearing(true); if (writing) return; writing = true; $('say').blur(); const old = $('say').value; $('say').value = ''; hint('마이크를 켜고 있어요'); ask({action:'warm'});
  let text = '';
  try {
    const audio = await record(); if (document.hidden) return;
    if (!audio) return tell(HEARBAD.quiet, true);
    hint('글로 바꾸는 중이에요'); let r = await ask({action:'hear', audio, type:'audio/wav'});
    if (r.error === 'bad') r = await ask({action:'talk', audio, type:'audio/wav', soon:1, early:true, car:true, guest:{name:''}, history:[]});
    text = String(r.heard || '').trim().replace(/[.。]+$/, ''); tell(text ? '글을 확인하고 "보내기"를 눌러 주세요.' : HEARBAD[r.ok ? 'quiet' : r.error] || '글로 못 바꿨어요. 다시 말해 주세요.', !text);
  } catch (e) { tell(e.name === 'NotAllowedError' ? '마이크를 허용해야 말로 쓸 수 있어요. 앱을 닫았다가 열고 "허용"을 눌러 주세요.' : '마이크가 켜지지 않았어요. 앱을 완전히 닫았다가 다시 열어 주세요.', true); }
  finally { writing = false; hint(''); $('say').value = text || old; show(); }
};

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
addEventListener('touchmove', e => { if (!e.target.closest?.('input,#wait,.page,#low')) e.preventDefault(); }, {passive:false});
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
