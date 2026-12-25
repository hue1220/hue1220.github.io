'use strict';
/* 가족 목소리 녹음. 소리는 16000Hz 로 줄여 메모리에만 두고, "보내기"를 누르면 공개 열쇠로 잠가서 보낸다.
   푸는 열쇠는 이 저장소에 없다. 마이크 설정은 두기 얼굴 화면과 똑같이 해야 가르친 것이 맞는다 */
const API = 'https://yuna.hue1220.workers.dev/', KEY = 'yunaPassword', LOCK = 'MIIBojANBgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEAxkJZpKiNiSPunVyPNHRPjMINQDtkJ0XCICl28BKRxq7HYhmk0tN3Z4REcepYpMIbJg68T+vFaJCqwVHWr34deDTLAXka+f9lkbG6wRu4GQ6et0ygxvyCa00eKtuQmOPdxm39N1cwlD/G57c35LmqGfyQIMfozwQWk0EF3uqi5uGYt+vZxVXGVWJlBXpkap3USePeoqDdqQsvu26lXVsUgkf3TLeMjgwz0soh/kZEHMjo+9FQBbrWeN6o8evMvDiJtYJknAZuSP6qkcammzEAbihoaTG3adsrODtHdOclSInEWREa36P+jp922Ei5gTX9yKhXikvV9gsk7MSYcaH5YEibqZzbii37AGKaCCOLfuX35eK1iEWNKH0fhT+6rzllYd3hi9zY58hPh4kx9HLdxuJklk//BBl1cnrZAYHVAnlX6iuGStrcU73MbNZnim4NaAIU7/MYsNK6ge4dYiZCimt+HcLuAeaBOjT6M1n9Ew8IRlPjJhSZv7b5IB1cscmFAgMBAAE=';
const $ = id => document.getElementById(id), wait = ms => new Promise(r => setTimeout(r, ms)), RATE = 16000;
const CALLS = ['평소처럼', '크게 부르듯이', '작게', '길게 늘여서', '빠르게', '평소처럼', '옆을 보면서', '등을 돌리고'];
const turns = n => Array.from({length:n * 2}, (_, i) => ({say:i % 2 ? '멈춰' : '두기야', tag:i % 2 ? 'stop' : 'name', how:CALLS[(i >> 1) % CALLS.length], ms:2600}));
const READ = ['두부야 어디 있어?', '누구야, 문 열어 줘', '그거 두 개야', '뭐야, 이게 뭐야?', '여기 두고 가', '저녁 뭐 먹을까?', '멈추지 말고 계속해', '춤춰 봐, 재밌다', '뒤로 조금만 가 봐', '아니야, 내 거야', '오늘 학교 어땠어?', '잠깐만 기다려 줘'].map(say => ({say, tag:'talk', how:'읽어 주세요', ms:3600}));
const PARTS = {
  near:{name:'가까이서', about:'폰에서 1m 앞 · 1분쯤', list:turns(8)},
  far:{name:'멀리서', about:'폰에서 3m 떨어져서 · 1분쯤', list:turns(8)},
  roll:{name:'두기가 움직일 때', about:'허브를 연결하고 바닥에서 · 1분 45초쯤', hub:true, list:[{say:'조용히', tag:'wheels', how:'바퀴 소리만 녹음해요', ms:12000}, {say:'조용히', tag:'wheels', how:'바퀴 소리만 녹음해요', ms:12000}, ...turns(10)]},
  talk:{name:'다른 말 읽기', about:'잘못 듣지 않게 · 1분쯤', list:READ},
};
let who = '', password = '', now = null, sent = {}, stream, ctx, tap, stopIt = false, lock = null;
try { password = localStorage.getItem(KEY) || ''; sent = JSON.parse(localStorage.getItem('dugiVoiceSent') || '{}'); } catch (e) {}
const msg = t => { $('msg').textContent = t; };

/* ── 마이크. 이어지는 소리를 모두 받아 두고, 말할 차례마다 잘라 쓴다 ── */
const mic = {parts:[], n:0, keep:false, rate:48000};
function got(a) { if (!mic.keep) return; mic.parts.push(a); mic.n += a.length; }
async function openMic() {
  try { if (navigator.audioSession) navigator.audioSession.type = 'auto'; } catch (e) {}
  ctx = new (window.AudioContext || window.webkitAudioContext)(); const up = ctx.resume();
  stream = await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true, noiseSuppression:true}}); await Promise.race([up, wait(800)]); if (ctx.state !== 'running') await Promise.race([ctx.resume(), wait(800)]);
  const from = ctx.createMediaStreamSource(stream), mute = ctx.createGain(); mute.gain.value = 0; mute.connect(ctx.destination); mic.rate = ctx.sampleRate;
  try {
    if (!ctx.audioWorklet) throw 0;
    await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([`registerProcessor('tap', class extends AudioWorkletProcessor { process(i) { const x = i[0][0]; if (x) this.port.postMessage(x.slice()); return true; } });`], {type:'text/javascript'})));
    tap = new AudioWorkletNode(ctx, 'tap'); tap.port.onmessage = e => got(e.data);
  } catch (e) { tap = ctx.createScriptProcessor(2048, 1, 1); tap.onaudioprocess = e => got(e.inputBuffer.getChannelData(0).slice()); }
  from.connect(tap); tap.connect(mute);
}
function closeMic() { mic.keep = false; stream?.getTracks().forEach(t => t.stop()); ctx?.close().catch(() => {}); stream = ctx = tap = null; mic.parts = []; mic.n = 0; }
function cut(from) {                                         // from 부터 지금까지. 앞의 소리는 버린다
  const all = new Float32Array(mic.n); let o = 0; for (const p of mic.parts) { all.set(p, o); o += p.length; }
  const x = all.subarray(Math.max(0, from)), step = mic.rate / RATE, T = 24, c = 7200 / mic.rate, out = new Int16Array(Math.max(0, Math.floor((x.length - 1) / step)));
  mic.parts = []; mic.n = 0;
  for (let k = 0; k < out.length; k++) {                     // 높은 소리를 걸러 내며 16000Hz 로 (face/name.js 와 같은 셈)
    const at = k * step, i = Math.floor(at), f = at - i; let s = 0, w = 0;
    for (let j = 1 - T; j <= T; j++) { const d = j - f, a = Math.PI * d, h = (d ? Math.sin(2 * c * a) / a : 2 * c) * (.5 + .5 * Math.cos(Math.PI * Math.max(-1, Math.min(1, d / T)))); w += h; s += h * (x[i + j] || 0); }
    out[k] = Math.max(-1, Math.min(1, s / w)) * 32767;
  }
  return out;
}
const loud = a => { const r = []; for (let i = 0; i + 1600 <= a.length; i += 1600) { let s = 0; for (let j = 0; j < 1600; j++) s += a[i + j] ** 2; r.push(Math.sqrt(s / 1600)); } r.sort((p, q) => p - q); return {top:r.at(-1) || 0, low:r[Math.floor(r.length / 4)] || 0}; };

/* ── 녹음 ── */
async function awake() { try { lock ||= await navigator.wakeLock?.request('screen'); if (lock) lock.onrelease = () => { lock = null; }; } catch (e) {} }
function cue(t, on) { $('rec').classList.toggle('now', on); $('big').textContent = t.say; $('big').className = t.say.length > 5 ? 'long' : ''; $('hint').textContent = t.how; }
async function run(id) {
  const part = PARTS[id]; if (now) return msg('방금 한 녹음을 먼저 보내거나 지워 주세요.');
  if (!who) return msg('누구 목소리인지 먼저 골라 주세요.'); if (!password) return msg('가족 암호를 먼저 넣어 주세요.');
  msg(''); $('after').hidden = true; now = null; lockAll(true); stopIt = false; const clips = []; let quiet = 0, why = '';
  try {
    if (part.hub && !await hub.open()) return;
    await openMic(); awake(); $('rec').hidden = false;
    for (let i = 3; i && !stopIt; i--) { cue({say:String(i), how:id === 'far' ? '3m 떨어져 주세요' : id === 'near' ? '1m 앞에 서 주세요' : '곧 시작해요'}, false); await wait(id === 'far' ? 2500 : 1000); }
    if (part.hub) hub.go();
    const list = [...part.list]; let more = 4;               // 안 들린 것은 네 번까지 끝에 다시
    for (let i = 0; i < list.length && !stopIt; i++) {
      const t = list[i]; cue(t, false); $('bar').style.width = 100 * i / list.length + '%'; await wait(t.tag === 'talk' ? 1300 : 700); if (stopIt) break;
      mic.parts = []; mic.n = 0; mic.keep = true; await wait(350); cue(t, t.tag !== 'wheels'); const end = performance.now() + t.ms;
      while (performance.now() < end && !stopIt && !(part.hub && hub.bad)) await wait(50);
      $('rec').classList.remove('now'); if (part.hub && hub.bad) { why = hub.bad; break; } if (stopIt) break;
      const a = cut(0); mic.keep = false; if (a.length < RATE * t.ms / 1250) { why = '마이크 소리가 끊겼어요. 앱을 닫았다 열고 다시 해 주세요.'; break; }
      const l = loud(a), dead = l.top < 60 || !part.hub && t.tag !== 'talk' && l.top < l.low * 2;
      if (dead) { quiet++; if (more-- > 0) list.push(t); } else clips.push({tag:t.tag, how:t.how, a, top:Math.round(l.top), low:Math.round(l.low)});
    }
  } catch (e) { why = e.name === 'NotAllowedError' ? '마이크를 허락해 주세요.' : '녹음하지 못했어요: ' + (e.message || e.name); }
  finally { closeMic(); hub.close(); lock?.release().catch(() => {}); lock = null; $('rec').hidden = true; $('rec').classList.remove('now'); lockAll(false); }
  if (clips.length) { now = {id, who, clips, key:Date.now().toString(36) + Math.random().toString(36).slice(2, 6), at:0}; $('after').hidden = false; $('send').disabled = false; }
  msg([why, clips.length ? `${clips.length}개 녹음했어요.${quiet ? ` 소리가 작아 뺀 것이 ${quiet}번 있어요.` : ''} 들어 보고 보내 주세요.` : why ? '' : '녹음한 것이 없어요.'].filter(Boolean).join(' ')); draw(); $('msg').scrollIntoView({block:'center'});
}
function lockAll(x) { for (const b of document.querySelectorAll('#home button')) b.disabled = x; }

/* ── 잠가서 보내기. 네 개씩 묶는다: [글 길이 4바이트][설명 JSON][소리 16비트] → AES-GCM, 그 열쇠는 RSA 로 잠근다 ── */
const b64 = u => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.slice(r.result.indexOf(',') + 1)); r.onerror = no; r.readAsDataURL(new Blob([u])); });
async function seal(clips, info) {
  let head = new TextEncoder().encode(JSON.stringify({...info, rate:RATE, clips:clips.map(({a, ...c}) => ({...c, n:a.length}))})); if (head.length % 2) head = new Uint8Array([...head, 32]);
  const raw = new Uint8Array(4 + head.length + clips.reduce((s, c) => s + c.a.byteLength, 0)); new DataView(raw.buffer).setUint32(0, head.length, true); raw.set(head, 4); let o = 4 + head.length;
  for (const c of clips) { raw.set(new Uint8Array(c.a.buffer, c.a.byteOffset, c.a.byteLength), o); o += c.a.byteLength; }
  const S = crypto.subtle, pub = await S.importKey('spki', Uint8Array.from(atob(LOCK), c => c.charCodeAt(0)), {name:'RSA-OAEP', hash:'SHA-256'}, false, ['encrypt']);
  const k = crypto.getRandomValues(new Uint8Array(32)), iv = crypto.getRandomValues(new Uint8Array(12));
  const body = new Uint8Array(await S.encrypt({name:'AES-GCM', iv}, await S.importKey('raw', k, 'AES-GCM', false, ['encrypt']), raw)), wrapped = new Uint8Array(await S.encrypt({name:'RSA-OAEP'}, pub, k));
  return b64(new Blob([wrapped, iv, body]));
}
const WHY = {password:'가족 암호가 맞지 않아요. 다시 넣어 주세요.', locked:'암호를 여러 번 틀려서 잠겼어요. 10분 뒤에 다시 해 주세요.', bad:'서버가 녹음을 받지 못했어요.', long:'녹음이 너무 길어요.'};
async function send() {
  const n = now, total = Math.ceil(n.clips.length / 4); lockAll(true);
  try {
    for (; n.at < total; n.at++) {                           // 끊기면 보낸 다음 묶음부터 이어서 보낸다
      msg(`보내는 중이에요 (${n.at + 1}/${total})`);
      const box = await seal(n.clips.slice(n.at * 4, n.at * 4 + 4), {who:n.who, part:n.id, set:n.key, no:n.at, of:total, micRate:mic.rate}), stop = new AbortController(), timer = setTimeout(() => stop.abort(), 30000);
      const r = await fetch(API, {method:'POST', headers:{'Content-Type':'text/plain;charset=utf-8'}, body:JSON.stringify({action:'voicein', password, id:`${n.who}-${n.id}-${n.key}-${n.at}`, box}), signal:stop.signal}).then(r => r.json()).finally(() => clearTimeout(timer));
      if (!r.ok) { if (r.error === 'password') { password = ''; $('pwform').hidden = false; } throw {told:WHY[r.error] || '서버가 받지 못했어요. 조금 뒤에 다시 눌러 주세요.'}; }
    }
    (sent[n.who] ||= {})[n.id] = (sent[n.who][n.id] || 0) + n.clips.length; try { localStorage.setItem('dugiVoiceSent', JSON.stringify(sent)); } catch (e) {}
    now = null; $('after').hidden = true; const left = Object.keys(PARTS).filter(k => !sent[who]?.[k]); msg(left.length ? `보냈어요! 다음은 "${PARTS[left[0]].name}"예요.` : '모두 보냈어요! 이제 두기 스레드에 "녹음 보냈어"라고 알려 주세요.');
  } catch (e) { msg(e.told || '보내지 못했어요. 인터넷을 보고 "보내기"를 다시 눌러 주세요. 녹음은 그대로 있어요.'); }
  lockAll(false); draw();
}
async function play() {
  const c = new (window.AudioContext || window.webkitAudioContext)(); c.resume(); try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) {}
  lockAll(true); const len = now.clips.reduce((s, x) => s + x.a.length, 0), b = c.createBuffer(1, len, RATE), d = b.getChannelData(0); let o = 0; for (const x of now.clips) { for (let i = 0; i < x.a.length; i++) d[o + i] = x.a[i] / 32768; o += x.a.length; }
  const s = c.createBufferSource(); s.buffer = b; s.connect(c.destination); s.start(); $('play').disabled = false; $('play').textContent = '그만 듣기';
  await Promise.race([new Promise(r => { s.onended = r; $('play').onclick = r; }), wait(b.duration * 1000 + 1500)]); c.close().catch(() => {}); $('play').textContent = '들어 보기'; $('play').onclick = play; lockAll(false); draw();
}

/* ── 허브: 연결하고, 제자리에서 돌고 앞뒤로 조금씩 오가기만 한다. 간 만큼 되돌아와 자리를 거의 벗어나지 않는다 ── */
const hub = {dev:null, ctl:null, bad:'', beat:0, text:'', hello:null, done:null, q:Promise.resolve(), live:false};
const S1 = 'c5f50001-8280-46da-89f4-6d8051e4aeef', S2 = 'c5f50002-8280-46da-89f4-6d8051e4aeef';
hub.write = b => hub.q = hub.q.catch(() => {}).then(() => { const c = hub.ctl; if (!c) return; const v = new Uint8Array(b); return Promise.race([c.writeValueWithResponse ? c.writeValueWithResponse(v) : c.writeValue(v), wait(4000).then(() => { throw new Error('대답이 없음'); })]); });
hub.tell = s => hub.write([6, ...new TextEncoder().encode(s + '\n')]).catch(() => {});
hub.open = async () => {
  if (!navigator.bluetooth) { msg('이것만은 Bluefy 앱에서 열어야 해요. 두기를 켤 때 쓰는 그 앱이에요.'); return false; }
  Object.assign(hub, {bad:'', text:'', running:false, live:true}); const soon = (p, ms) => Promise.race([p, wait(ms).then(() => { throw new Error('대답이 없음'); })]);
  try {
    msg('목록에서 레고 허브를 골라 주세요.'); hub.dev = await navigator.bluetooth.requestDevice({filters:[{services:[S1]}], optionalServices:[S1]}); hub.dev.addEventListener('gattserverdisconnected', hub.gone);
    msg('허브에 연결하는 중이에요.'); const sv = await soon(hub.dev.gatt.connect(), 12000); hub.ctl = await (await sv.getPrimaryService(S1)).getCharacteristic(S2);
    hub.ctl.addEventListener('characteristicvaluechanged', hub.hear); await hub.ctl.startNotifications(); await wait(500);
    const hi = new Promise(r => { hub.hello = r; }); hub.running ? hub.tell('?') : hub.write([1]); const p = await soon(hi, 6000);
    if ((p[5] || '')[0] !== '1') throw new Error('바퀴나 거리 센서를 찾지 못했어요');
    hub.beat = setInterval(() => hub.tell('K'), 300); let flips = '00', nod = 0; try { flips = localStorage.getItem('yunaWheels') || '00'; nod = Math.max(0, Math.min(20, +localStorage.getItem('dugiNod') || 0)); } catch (e) {}
    for (const s of ['K', 'C' + flips, 'A200', 'R', 'P0', 'N' + Math.round(nod)]) hub.tell(s); await wait(2500); msg(''); return true;
  } catch (e) { hub.close(); msg(e.name === 'NotFoundError' ? '허브를 고르지 않았어요. 두기 화면이 열려 있으면 닫고 다시 해 주세요.' : '허브에 연결하지 못했어요 (' + e.message + '). 허브를 껐다 켜고 다시 해 주세요.'); return false; }
};
hub.hear = e => {
  const v = e.target.value; if (!v.byteLength) return;
  if (v.getUint8(0) === 0) { const was = hub.running; hub.running = !!(v.getUint32(1, true) & 64); if (was && !hub.running) hub.gone(); return; }
  if (v.getUint8(0) !== 1) return;
  hub.text += new TextDecoder().decode(new Uint8Array(v.buffer, v.byteOffset + 1, v.byteLength - 1)); const l = hub.text.split(/\r?\n/); hub.text = l.pop();
  for (const s of l) { const p = s.split(','); if (p[0] === 'H') hub.hello?.(p); else if (p[0] === 'M') hub.done?.({went:+p[2], why:p[3]}); }
};
hub.gone = () => { if (hub.live) { hub.bad ||= '허브와 연결이 끊겼어요.'; hub.done?.({went:0, why:'link'}); } };
hub.move = async s => { const r = new Promise(ok => { hub.done = ok; }); hub.tell(s); return Promise.race([r, wait(8000).then(() => ({went:0, why:'time'}))]); };
hub.go = async () => {
  const ok = r => { if (['ok', 'near', 'new'].includes(r.why)) return true; if (hub.live && !stopIt && r.why !== 'stop') hub.bad ||= r.why === 'stuck' ? '바퀴가 걸려서 멈췄어요. 둘레를 비우고 다시 해 주세요.' : '바퀴가 멈췄어요. 다시 해 주세요.'; return false; };
  while (hub.live && !stopIt && !hub.bad) {
    if (!ok(await hub.move('T70')) || !hub.live || stopIt) break; if (!ok(await hub.move('T-70')) || !hub.live || stopIt) break;
    const f = await hub.move('D150'); if (!ok(f) || !hub.live || stopIt) break; if (f.went > 10 && !ok(await hub.move('D' + -Math.round(f.went)))) break;
  }
};
hub.close = () => {
  if (!hub.live) return; hub.live = false; clearInterval(hub.beat); hub.done?.({went:0, why:'stop'}); const d = hub.dev;
  hub.tell('X'); hub.q.catch(() => {}).then(() => hub.write([0])).catch(() => {}).then(() => { hub.ctl = null; if (d) { d.removeEventListener('gattserverdisconnected', hub.gone); try { d.gatt.disconnect(); } catch (e) {} } });
};

/* ── 첫 화면 ── */
function draw() {
  for (const b of document.querySelectorAll('[data-who]')) { b.className = b.dataset.who === who ? 'go' : ''; b.setAttribute('aria-pressed', b.dataset.who === who); }
  $('parts').replaceChildren(...Object.entries(PARTS).map(([id, p]) => { const li = document.createElement('li'), b = document.createElement('button'), s = document.createElement('span'), m = document.createElement('small'), t = document.createElement('b'); s.append(p.name); m.textContent = p.about; s.append(m); t.textContent = sent[who]?.[id] ? `보냄 ${sent[who][id]}개` : '녹음하기'; b.append(s, t); b.onclick = () => run(id); li.append(b); return li; }));
  $('pwform').hidden = !!password;
}
for (const b of document.querySelectorAll('[data-who]')) b.onclick = () => { if (now) return msg('방금 한 녹음을 먼저 보내거나 지워 주세요.'); who = b.dataset.who; msg(''); draw(); };
$('pwform').onsubmit = e => { e.preventDefault(); password = $('pw').value.trim(); try { if (password) localStorage.setItem(KEY, password); } catch (x) {} draw(); msg(''); };
$('stop').onclick = () => { stopIt = true; hub.live && hub.tell('X'); }; $('send').onclick = send; $('play').onclick = play;
$('redo').onclick = () => { const id = now.id; now = null; run(id); };
document.addEventListener('visibilitychange', () => { if (document.hidden && !$('rec').hidden) stopIt = true; });
draw();
