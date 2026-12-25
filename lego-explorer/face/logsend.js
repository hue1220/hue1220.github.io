'use strict';
/* "기록 보내기" (12/25 17:30). 관제 화면이나 아이폰 리모컨에서 사람이 누를 때만, 두기 폰이 움직임 기록을 잠가서 서버로 한 번 보낸다.
   잠그는 열쇠는 목소리 녹음 화면(voice-rec)과 같은 공개 열쇠라서, 서버는 열어 볼 수 없고 7일 뒤 저절로 지워진다.
   들은 말의 글은 보내지 않는다: 따옴표 안의 말은 정해 둔 지시일 때만 남기고, 듣기 기록은 점수와 멈춘 까닭 줄만 고른다 */
window.dugiLogSend = (() => {
const LOCK = 'MIIBojANBgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEAxkJZpKiNiSPunVyPNHRPjMINQDtkJ0XCICl28BKRxq7HYhmk0tN3Z4REcepYpMIbJg68T+vFaJCqwVHWr34deDTLAXka+f9lkbG6wRu4GQ6et0ygxvyCa00eKtuQmOPdxm39N1cwlD/G57c35LmqGfyQIMfozwQWk0EF3uqi5uGYt+vZxVXGVWJlBXpkap3USePeoqDdqQsvu26lXVsUgkf3TLeMjgwz0soh/kZEHMjo+9FQBbrWeN6o8evMvDiJtYJknAZuSP6qkcammzEAbihoaTG3adsrODtHdOclSInEWREa36P+jp922Ei5gTX9yKhXikvV9gsk7MSYcaH5YEibqZzbii37AGKaCCOLfuX35eK1iEWNKH0fhT+6rzllYd3hi9zY58hPh4kx9HLdxuJklk//BBl1cnrZAYHVAnlX6iuGStrcU73MbNZnim4NaAIU7/MYsNK6ge4dYiZCimt+HcLuAeaBOjT6M1n9Ew8IRlPjJhSZv7b5IB1cscmFAgMBAAE=';
const ORDER = /^(두기야)?(이제|다시)?((안방|거실|주방|화장실|휴방|연구실|내방|마스터휴님?방|(마스터)?휴님방)(으?로|에)?(가|들어가|나와|찾아가|돌아가)|이리와|돌아다녀|탐사해|계속(해|가|탐사해|돌아다녀)?|멈춰|그만(해)?|정지|앞으로(계속)?가|뒤로가|(왼쪽|오른쪽)으?로?(\d+도)?(돌아|가)|고개(들어|내려|숙여)|따라와|문밖으로나가)$/;
const known = t => ORDER.test(t.replace(/[\s,.!?~]/g, ''));
const quiet = t => t.replace(/["“]([^"”]*)["”]?/g, (a, s) => known(s) || /^(두기야|네!|네\?|멈춰|계속|안방으로 가|앞으로 가)$/.test(s) ? '"' + s + '"' : '"(말)"').replace(/((?:심부름|관제 화면에서 씀|찾아갈 것|찾기 시작): )(.*)$/, (a, h, s) => h + (known(s) ? s : '(말)'));
const EAR = /^(\d\d:\d\d )?("두기야" (준비|85점|들음|비슷)|"멈춰" 85점|폰이 들은 말: |안 듣는 중|바퀴 소리였음|시키는 말이 없어서|하던 일을 그만둠|받아쓴 글 옴|받아쓴 글에서 이름|말 끝남|마이크 |짧은 소리|심부름 중에|못 하는 움직임|다시 보냄|톡 |관제 화면|말소리|수동인데|새 판|"네)/;
const clean = o => ({ver:o.ver, at:o.at, end:o.end, ...(o.to ? {to:o.to, way:o.way} : {}), car:o.car.map(quiet), face:(o.face || []).filter(t => EAR.test(t)).map(quiet)});
async function pack(bytes) {
  try { return [new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()), true]; } catch (e) { return [bytes, false]; }
}
const b64 = async bytes => { let s = ''; for (let i = 0; i < bytes.length; i += 30000) s += String.fromCharCode(...bytes.subarray(i, i + 30000)); return btoa(s); };
async function seal(o) {
  const [body, gz] = await pack(new TextEncoder().encode(JSON.stringify(o))), head = new TextEncoder().encode(JSON.stringify({kind:'log', gz, clips:[]})), raw = new Uint8Array(4 + head.length + body.length);
  new DataView(raw.buffer).setUint32(0, head.length, true); raw.set(head, 4); raw.set(body, 4 + head.length);
  const S = crypto.subtle, pub = await S.importKey('spki', Uint8Array.from(atob(LOCK), c => c.charCodeAt(0)), {name:'RSA-OAEP', hash:'SHA-256'}, false, ['encrypt']), k = crypto.getRandomValues(new Uint8Array(32)), iv = crypto.getRandomValues(new Uint8Array(12));
  const shut = new Uint8Array(await S.encrypt({name:'AES-GCM', iv}, await S.importKey('raw', k, 'AES-GCM', false, ['encrypt']), raw)), key = new Uint8Array(await S.encrypt({name:'RSA-OAEP'}, pub, k));
  const all = new Uint8Array(key.length + 12 + shut.length); all.set(key); all.set(iv, key.length); all.set(shut, key.length + 12); return b64(all);
}
const WHY = {password:'폰의 가족 암호가 맞지 않아요.', locked:'암호를 여러 번 틀려서 잠겼어요. 10분 뒤에 다시 눌러 주세요.', limit:'서버를 오늘 쓸 수 있는 횟수만큼 다 써서 못 보냈어요. 아침 9시 뒤에 다시 눌러 주세요.'};
/* post(q): 서버에 묻는 함수. runs: 켠 동안의 기록(끝이 지금 것), trips: 방 가기 기록. 너무 크면 오래된 것부터 뺀다 */
async function sendAll(post, runs, trips, now) {
  let r = runs.map(clean), t = trips.map(clean), box;
  while ((box = await seal({now, runs:r, trips:t})).length > 1400000) { if (r.length > 1) r = r.slice(Math.ceil(r.length / 3)); else if (t.length > 1) t = t.slice(Math.ceil(t.length / 3)); else r = [{...r[0], car:r[0].car.slice(-1000)}]; }
  // 이름은 보낸 때(분까지, UTC). 서버의 목록 보기는 하루 한도가 있어서, 꺼낼 때 시각으로 찾는다
  const a = await post({action:'voicein', id:'log-' + new Date().toISOString().slice(0, 16).toLowerCase().replace(/[^0-9t]/g, ''), box});
  return a?.ok ? {ok:true, say:`움직임 기록을 보냈어요. 켠 동안 ${r.length}번, 방 가기 ${t.length}번이에요.`} : {ok:false, say:WHY[a?.error] || '서버가 받지 못했어요. 조금 뒤에 다시 눌러 주세요.'};
}
return {send:sendAll, clean, quiet};
})();
