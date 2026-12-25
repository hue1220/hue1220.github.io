/* 멀리서 몸으로 식구 알아보기. 계산은 모두 이 폰 안에서 하고 사진은 남기지 않는다. 옷 빛깔을 바꾼 숫자와 적어 준 키만 이 폰에 저장한다.
   1. 가까이서 얼굴로 누구인지 알았을 때, 그날의 옷 빛깔을 배운다. 날이 바뀌면 지우고, 옷을 갈아입었으면 새로 배운다.
   2. 멀거나 뒷모습일 때 옷 빛깔, 키, 평소 옷의 밝기를 함께 따져 누구인지 정한다. 애매하면 모른다고 한다(다가가서 얼굴로 확인).
   robot.js 의 detect() 가 사람을 찾을 때마다 tag() 를 불러 who(확실할 때만), maybe(짐작), sure(0~1) 를 적어 준다 */
(() => {
const SPOT = 'dugiBody', DEG = Math.PI / 180, CAMERA = 150;   // 카메라 높이(mm) 어림
const IDS = {master:'마스터 휴님', ggdgg:'갱구당공공님', queen:'퀸님'};
const SURE = .82, MAYBE = .6, KEEP = 8;
const day = () => new Date().toDateString(), clamp = (v, a, b) => Math.max(a, Math.min(b, v));
let saved = {traits:{}, day:'', worn:{}};
try { saved = {...saved, ...JSON.parse(localStorage.getItem(SPOT))}; } catch (e) {}
const save = () => { try { localStorage.setItem(SPOT, JSON.stringify(saved)); return true; } catch (e) { return false; } };
const fresh = () => { if (saved.day !== day()) { saved.day = day(); saved.worn = {}; save(); } };

/* ── 옷 빛깔을 숫자로 ── */
const BINS = 21;                                             // 무채색 밝기 5칸 + 빛깔 8가지 × 밝기 2칸
function light(px) { let t = 0, n = 0; for (let i = 0; i < px.length; i += 64) { t += (px[i] + px[i + 1] * 2 + px[i + 2]) / 4; n++; } return t / Math.max(1, n); }
function band(px, W, x0, x1, y0, y1, scene) {                // 네모 안의 빛깔 분포. 방이 어둡고 밝은 것은 장면 전체 밝기로 나눠 줄인다
  const h = new Float32Array(BINS); let n = 0, tone = 0; const step = Math.max(1, Math.round(Math.sqrt((x1 - x0) * (y1 - y0) / 1500)));
  for (let y = y0; y < y1; y += step) for (let x = x0; x < x1; x += step) {
    const i = (y * W + x) * 4, r = px[i], g = px[i + 1], b = px[i + 2], top = Math.max(r, g, b), gap = top - Math.min(r, g, b);
    const lum = (r + g * 2 + b) / 4 / (scene + 12), v = clamp(Math.log2(lum + .05) + 2.6, 0, 3.99) / 3.99; tone += lum; n++;   // 0.12배~2배를 0~1로
    const tint = clamp((gap / (top + 20) - .16) / .14, 0, 1);  // 0 무채색, 1 빛깔
    if (tint < 1) { const p = v * 4, k = Math.min(3, p | 0); h[k] += (1 - tint) * (1 - p + k); h[k + 1] += (1 - tint) * (p - k); }
    if (tint) {
      const hue = (top === r ? ((g - b) / gap + 6) % 6 : top === g ? (b - r) / gap + 2 : (r - g) / gap + 4) / 6 * 8, a = Math.floor(hue) % 8, f = hue - Math.floor(hue), up = clamp(v * 2.4 - .7, 0, 1);
      for (const [q, w] of [[a, 1 - f], [(a + 1) % 8, f]]) { h[5 + q] += tint * w * (1 - up); h[13 + q] += tint * w * up; }
    }
  }
  if (n < 60) return null; for (let i = 0; i < BINS; i++) h[i] /= n; return {h, tone:tone / n};
}
// box: 사진 위의 네모(점). 머리가 보이면 윗옷과 아래옷을 따로, 안 보이면 보이는 옷만 본다
function look(px, W, H, box, scene) {
  const x0 = clamp(box.x, 0, W), x1 = clamp(box.x + box.w, 0, W), y0 = clamp(box.y, 0, H), y1 = clamp(box.y + box.h, 0, H), w = x1 - x0, h = y1 - y0; if (w < 14 || h < 28) return null;
  const topCut = box.y < H * .02, endCut = box.y + box.h > H * .98, at = (a, b, c, d) => band(px, W, Math.round(x0 + w * a), Math.round(x0 + w * b), Math.round(y0 + h * c), Math.round(y0 + h * d), scene);
  const whole = !topCut && !endCut && h > w * 2;             // 서 있는 온몸
  if (topCut) return {all:at(.25, .75, .1, .9)};
  if (whole) return {up:at(.3, .7, .2, .46), low:at(.3, .7, .55, .82), whole};
  const chest = clamp(w * .55 / h, .16, .4), end = clamp(w * 1.35 / h, chest + .2, .9); return {up:at(.28, .72, chest, end)}; // 앉았거나 다리가 잘림: 얼굴 아래부터
}
const near1 = (a, b) => { let s = 0; for (let i = 0; i < BINS; i++) s += Math.min(a.h ? a.h[i] : a[i], b[i]); return s; };
function alike(f, g) {                                       // 0~1. f 지금, g 배운 것 {up, low, all}
  const all = []; if (f.up && g.up) all.push([near1(f.up, g.up), 2]); if (f.low && g.low) all.push([near1(f.low, g.low), 1]);
  if (!all.length) { const mine = f.all || f.up, them = [g.all, g.up, g.low].filter(Boolean); if (!mine || !them.length) return null; all.push([Math.max(...them.map(t => near1(mine, t))), 1]); }
  return all.reduce((s, q) => s + q[0] * q[1], 0) / all.reduce((s, q) => s + q[1], 0);
}
const pack = f => Object.fromEntries(['up', 'low', 'all'].filter(k => f[k]).map(k => [k, [...f[k].h].map(v => +v.toFixed(3))]));

/* ── 배우기 ── */
function learn(id, f) {                                      // 얼굴로 확인한 사람의 옷. 전에 배운 것과 많이 다른 일이 이어지면 갈아입은 것이다
  fresh(); if (!IDS[id] || !f?.up) return ''; const list = saved.worn[id] ||= [], best = Math.max(0, ...list.map(g => alike(f, g) ?? 0)); let how = '배움';
  const off = list.length >= 2 && best < .45; learn.off[id] = off ? (learn.off[id] || 0) + 1 : 0;
  if (off) { if (learn.off[id] < 3) return '옷이 달라 보임'; list.length = 0; learn.off[id] = 0; how = '갈아입은 옷을 새로 배움'; }
  else if (best > .93 && list.length >= 3) return '이미 앎';
  list.push(pack(f)); if (list.length > KEEP) list.splice(1, 1); save(); return how;
}
learn.off = {};

/* ── 누구인지 셈하기 ── */
const bell = (v, mid, wide) => Math.exp(-(((v - mid) / wide) ** 2) / 2) / (wide * 2.5066);
function judge(f, tall) {                                    // tall: {mm, wide} 머리 꼭대기 높이와 그 어림 오차. 없어도 된다
  fresh(); const score = {};
  for (const id in IDS) {
    const t = saved.traits[id] || {}, worn = saved.worn[id]; let v = worn?.length || t.tone ? 0 : .5;               // 오늘 옷도 평소 옷도 모르는 식구는 "그 사람일 수도 있다"로 남겨 함부로 정하지 않는다
    if (worn?.length) { const s = worn.map(g => alike(f, g) ?? 0).sort((a, b) => b - a), m = s.length > 1 ? s[0] * .7 + s[1] * .3 : s[0]; v += clamp((m - .56) * 11, -3, 2.6); }
    else if (t.tone && (f.up || f.all)) { const b = clamp((Math.log2((f.up || f.all).tone + .01) + .12) * 1.8, -1, 1); v += (t.tone === 1 ? b : -b) * 1.1; }
    if (t.tall && tall) v += clamp(Math.log((bell(tall.mm, t.tall * 10, tall.wide) + .7 * bell(tall.mm, t.tall * 7, tall.wide * 1.2)) / 1.7 * 1100 + 1e-4), -3, 2);   // 섰을 때의 키 또는 소파에 앉았을 때의 키(약 0.7배)
    score[id] = Math.exp(v);
  }
  const sum = Object.values(score).reduce((a, b) => a + b, .4), [id, top] = Object.entries(score).sort((a, b) => b[1] - a[1])[0], p = top / sum; // .4: 식구가 아닌 사람
  return {id, p, who:p >= SURE ? id : '', maybe:p >= MAYBE ? id : ''};
}
// 머리 꼭대기 높이. 앞 거리 센서가 그 사람을 재고 있을 때(정면, 2m 안)나 얼굴로 거리를 알 때만 잰다
function tallOf(box, H, focal, s) {
  if (box.y < H * .02 || !s) return null; const up = (s.nod || 0) * DEG + Math.atan((H / 2 - box.y) / focal);
  const far = Math.abs(s.angle ?? 99) < 7 && s.front > 350 && s.front < 1850 ? [s.front + 110, 60] : s.face ? [s.face, s.face * .17] : null; if (!far || up < 0 || up > 1.2) return null;
  const mm = CAMERA + far[0] * Math.tan(up); if (mm < 500 || mm > 2100) return null;
  return {mm, wide:Math.hypot(50, far[1] * Math.tan(up), far[0] * 1.8 * DEG / Math.cos(up) ** 2)};
}

/* ── robot.js 가 부르는 곳 ──
   canvas: 방금 살핀 장면. list: detect() 가 찾은 것(사람은 box:[왼쪽, 위, 너비, 높이] 점). s: {nod, front, lens, angle(d)} */
let last = {}, said = '';
function tag(canvas, list, s = {}) {
  if (window.robotFace?.listening) return list;              // 부른 뒤 10초는 듣기만 한다
  const folk = list.filter(d => d.k === 'person' && d.score > .35 && d.box); if (!folk.length) return list;
  const W = canvas.width, H = canvas.height, px = canvas.getContext('2d', {willReadFrequently:true}).getImageData(0, 0, W, H).data, scene = light(px), face = s.face; // face: {x, y(사진 0~1), far, id}
  for (const d of folk) {
    const box = {x:d.box[0], y:d.box[1], w:d.box[2], h:d.box[3]}, f = look(px, W, H, box, scene); if (!f) continue;
    const mine = face && face.x * W > box.x && face.x * W < box.x + box.w && face.y * H > box.y - box.h * .05 && face.y * H < box.y + box.h * .45;
    const crowd = folk.some(o => o !== d && over(o.box, d.box) > .25), only = mine && !folk.some(o => o !== d && face.x * W > o.box[0] && face.x * W < o.box[0] + o.box[2]);
    if (mine && face.id) { if (only) { d.who = d.maybe = face.id; d.sure = 1; } if (only && !crowd) { const how = learn(face.id, f); if (/배움/.test(how)) note(`${IDS[face.id]} 오늘 옷 ${how} (${saved.worn[face.id].length}장)`); } continue; }
    if (crowd) continue;                                     // 겹쳐 있으면 옷이 섞인다
    const tall = tallOf(box, H, s.lens * Math.max(W, H), {nod:s.nod, front:s.front, angle:s.angleOf?.(d), face:mine ? face.far : 0}), r = judge(f, tall);
    d.who = r.who; d.maybe = r.maybe; d.sure = r.p; if (tall) d.tall = Math.round(tall.mm);
  }
  // 한 사람이 두 곳에 있을 수는 없다. 더 확실한 쪽만 남긴다
  for (const id in IDS) { const all = folk.filter(d => d.who === id).sort((a, b) => b.sure - a.sure); if (all.length > 1) { const tie = all[0].sure < 1 && all[0].sure - all[1].sure < .08; all.slice(tie ? 0 : 1).forEach(d => { d.who = ''; }); } }
  const text = folk.map(d => d.who ? `${IDS[d.who]} ${Math.round(d.sure * 100)}%` : d.maybe ? `${IDS[d.maybe]}인 듯 ${Math.round(d.sure * 100)}%` : '').filter(Boolean).join(', ');
  for (const d of folk) if (d.who) last[d.who] = {at:Date.now(), sure:d.sure};
  if (text && text !== said) note('몸으로 봄: ' + text); said = text; return list;
}
const over = (a, b) => { const w = Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0]), h = Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1]); return w > 0 && h > 0 ? w * h / Math.min(a[2] * a[3], b[2] * b[3]) : 0; };
const note = t => { try { window.yunaCar?.kit?.log ? window.yunaCar.kit.log(t) : console.log(t); } catch (e) {} };

window.dugiBody = {tag, look, light, judge, learn, tallOf, IDS, last:id => last[id] || null, get traits() { return saved.traits; }, get learned() { fresh(); return Object.fromEntries(Object.entries(saved.worn).map(([k, v]) => [k, v.length])); },
  // 이 식구로 보이는 몸. sure 가 아니면 짐작도 돌려준다
  find:(list, id, sure) => (list || []).filter(d => d.who === id || !sure && !d.who && d.maybe === id).sort((a, b) => !!b.who - !!a.who || b.sure - a.sure)[0] || null,
  setTraits(id, t) { saved.traits[id] = t; return save(); }, forget() { saved = {traits:{}, day:'', worn:{}}; return save(); }, clearWorn() { saved.worn = {}; return save(); }, alike};

/* ── 얼굴이 보이는 동안 그날 옷 배우기. 서 있고, 듣거나 말하지 않을 때만 잠깐 본다 ── */
let learnedAt = 0, looking = false;
setInterval(async () => {
  try {
    const k = window.yunaCar?.kit, id = person.here && familyId(person.who); if (!id || looking || !window.yunaCar.on || document.hidden || !k.eyes || k.busy || k.chatting() || robotFace.hearing || robotFace.listening || !box0) return;
    fresh(); if (Date.now() - learnedAt < ((saved.worn[id]?.length || 0) < 4 ? 4000 : 60000)) return;
    learnedAt = Date.now(); looking = true; await k.detect();
  } catch (e) {} finally { looking = false; }
}, 1000);

/* ── "얼굴 등록" 창에 키와 평소 옷 적는 곳 ── */
function form() {
  const at = document.getElementById('known'); if (!at) return; const box = document.createElement('details'), sum = document.createElement('summary'); box.id = 'bodyset'; box.style.cssText = 'margin:8px 0'; sum.textContent = '멀리서 몸으로 알아보기'; sum.style.cssText = 'padding:10px 0;font-weight:700;cursor:pointer'; box.append(sum);
  const css = 'font-size:18px;padding:8px;border-radius:10px;border:1px solid #8886;min-width:0;background:#fff;color:#222', info = document.createElement('p'); info.className = 'small';
  const tell = () => { const n = window.dugiBody.learned, got = Object.keys(IDS).filter(i => n[i]).map(i => IDS[i]); info.textContent = `키와 옷 빛깔은 이 폰에만 저장해요. 하루에 한 번 가까이서 얼굴을 보여 주면 그날 옷을 배워요. ${got.length ? '오늘 옷을 아는 식구: ' + got.join(', ') : '오늘은 아직 아무 옷도 못 배웠어요.'}`; };
  for (const id in IDS) {
    const row = document.createElement('div'), t = saved.traits[id] || {}, tall = document.createElement('input'), tone = document.createElement('select'); row.style.cssText = 'display:grid;grid-template-columns:1fr 6.5em 8.5em;gap:8px;align-items:center;margin:6px 0';
    Object.assign(tall, {type:'number', inputMode:'numeric', min:60, max:210, placeholder:'키 cm', value:t.tall || ''}); tall.setAttribute('aria-label', IDS[id] + ' 키'); tone.setAttribute('aria-label', IDS[id] + ' 평소 집에서 입는 옷'); tall.style.cssText = tone.style.cssText = css;
    [['', '평소 옷'], [1, '밝은 옷'], [2, '어두운 옷']].forEach(([v, n]) => tone.append(new Option(n, v, false, String(t.tone || '') === String(v))));
    const put = () => { const h = +tall.value; if (!window.dugiBody.setTraits(id, {...h >= 60 && h <= 210 ? {tall:h} : {}, ...+tone.value ? {tone:+tone.value} : {}})) info.textContent = '저장하지 못했어요.'; else tell(); };
    tall.onchange = tone.onchange = put; row.append(Object.assign(document.createElement('span'), {textContent:IDS[id]}), tall, tone); box.append(row);
  }
  box.ontoggle = tell; tell(); box.append(info); at.after(box);
}
form();
})();
