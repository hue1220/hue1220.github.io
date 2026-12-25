'use strict';
/* 두기가 집 안을 돌아다니며 지도 그리기. robot.js 다음에 불러 쓴다.
   robotFace.roam(true/false) 켜고 끄기, "돌아다녀", "지도 보여 줘", "여기는 거실이야" 같은 말, 탐사차 창의 단추.
   충전 중, 배터리 부족, 사람과 이야기할 때, 창이 열려 있을 때는 쉬고, 끝나면 스스로 다시 다닌다.
   앞 거리 센서 하나로 재는 대강의 지도다. 지도는 이 폰 안에만 저장하고 어디로도 보내지 않는다. */
{
/* ── 지도: 5cm 칸으로 나눈 가로세로 26m. 길이는 mm, 각도는 도(왼쪽 +) ── */
const CELL = 50, N = 520, HALF = N / 2, RAD = Math.PI / 180;
const EYE = 110;                                             // 몸 가운데에서 거리 센서까지
const BODY = 160;                                            // 몸 가운데에서 가장 먼 모서리까지
const EDGE = 1, BEEN = 2, STUCK = 4, LOOKED = 8;             // 바닥 끝, 지나간 곳, 바퀴가 걸린 곳, 가까이서 확인한 벽
const turnTo = a => ((a + 180) % 360 + 360) % 360 - 180, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const disc = r => { const all = [], n = Math.ceil(r / CELL); for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) if (Math.hypot(i, j) * CELL <= r) all.push(j * N + i); return all; };
const CLIFF = 350;                                           // 바닥 끝에서 이만큼 떨어져 다닌다. 바닥 센서는 앞 가운데 하나뿐이라 옆 바퀴 쪽 끝은 못 본다
class HomeMap {
  constructor() { this.odds = new Float32Array(N * N); this.mark = new Uint8Array(N * N); this.rooms = []; this.home = {x:0, y:0, th:0}; this.last = {x:0, y:0, th:0}; this.made = Date.now(); this.grown = 1000; this.sights = []; this.links = []; this.things = []; this.asks = []; } // sights: 카메라 눈표, links: 방과 문을 잇는 길 (다음 판에서 채운다). things: 사람이 이름을 알려 준 물건, asks: 물어볼 것을 적어 둔 수첩
  at(x, y) { const i = Math.round(x / CELL) + HALF, j = Math.round(y / CELL) + HALF; return i < 6 || j < 6 || i >= N - 6 || j >= N - 6 ? -1 : j * N + i; }
  spot(c) { return {x:(c % N - HALF) * CELL, y:(Math.floor(c / N) - HALF) * CELL}; }
  wall(c) { return this.odds[c] > .5; }
  free(c) { return this.odds[c] < -.3 || !!(this.mark[c] & BEEN); }
  // 거리 한 번 잰 것. 센서는 넓게 퍼지므로 부채꼴로 적는다. 2m 는 "안 보임"이고, 비스듬한 벽도 안 보이니 조금만 믿는다
  beam(p, th, far) {
    const none = far >= 1900, end = none ? 900 : far, sx = p.x + EYE * Math.cos(th * RAD), sy = p.y + EYE * Math.sin(th * RAD), clear = new Set(), hit = new Map();
    for (let a = -12; a <= 12; a += 3) {
      const cx = Math.cos((th + a) * RAD), cy = Math.sin((th + a) * RAD);
      for (let t = 0; t < end - 60; t += 35) { const c = this.at(sx + t * cx, sy + t * cy); if (c < 0 || none && this.odds[c] > 1) break; clear.add(c); }
      if (!none) { const c = this.at(sx + (far + 15) * cx, sy + (far + 15) * cy); if (c >= 0) hit.set(c, Math.max(hit.get(c) || 0, Math.abs(a) <= 6 ? .9 : .35)); }
    }
    for (const c of clear) if (!hit.has(c)) this.odds[c] = none ? Math.min(this.odds[c], Math.max(-.7, this.odds[c] - .2)) : Math.max(-2, this.odds[c] - (this.odds[c] > 1.5 ? .2 : .4)); // 안 보였다는 것은 약한 증거다
    for (const [c, w] of hit) this.odds[c] = Math.min(4, Math.max(this.odds[c], -.4) + w); // 한 번이라도 되돌아온 소리는 믿는다
  }
  stamp(x, y, r, f) { const c = this.at(x, y); if (c >= 0) for (const d of disc(r)) f(c + d); }
  been(a, b) {                                               // 몸이 지나간 자리는 확실히 빈 곳이다
    const n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / CELL) || 1;
    for (let i = 0; i <= n; i++) this.stamp(a.x + (b.x - a.x) * i / n, a.y + (b.y - a.y) * i / n, 110, c => { this.mark[c] |= BEEN; this.odds[c] = Math.min(this.odds[c], -1.5); });
  }
  ahead(p, far, kind) {                                      // 바로 앞의 막힌 것. kind: 0 물건, EDGE, STUCK
    for (let s = -60; s <= 60; s += 30) {
      const c = this.at(p.x + far * Math.cos(p.th * RAD) - s * Math.sin(p.th * RAD), p.y + far * Math.sin(p.th * RAD) + s * Math.cos(p.th * RAD));
      if (c >= 0) { this.mark[c] = this.mark[c] & ~BEEN | kind; this.odds[c] = Math.max(this.odds[c], 2); }
    }
  }
  // 앞으로 갈 길(폭 2*side)이 모두 빈 곳으로 확인됐는지
  lane(p, far, side, bold = false) {                         // bold: 앞 센서가 트였다고 하면, 옆이 아직 모르는 칸이어도 벽만 없으면 간다
    const c = Math.cos(p.th * RAD), k = Math.sin(p.th * RAD);
    for (let f = 100; f <= far; f += 45) for (let s = -side; s <= side; s += 45) { const e = this.at(p.x + f * c - s * k, p.y + f * k + s * c); if (e < 0 || (bold ? this.mark[e] & (STUCK | EDGE) || this.odds[e] > 2.5 && s > -100 && s < 100 && f < 330 : this.wall(e) || !this.free(e))) return false; }
    return true;
  }
  // 지금 자리에서 갈 수 있는 모든 칸까지의 길. 벽 가까이는 조금 비싸게 친다
  paths(p, range, soft = false) {                            // soft: 벽이라고 적힌 곳도 비싸게 지나가 본다. 지나다닌 적이 있으면 덜 비싸다
    const shut = new Uint8Array(N * N), near = disc(BODY), wide = disc(BODY + 90), cliff = disc(CLIFF), from = this.at(p.x, p.y);
    for (let c = N * 6; c < N * (N - 6); c++) if (this.wall(c) || this.mark[c] & (EDGE | STUCK)) { const i = c % N; if (i > 5 && i < N - 6) { for (const d of wide) shut[c + d] |= 1; for (const d of near) shut[c + d] |= 2; if (this.mark[c] & (EDGE | STUCK)) for (const d of near) shut[c + d] |= 4; if (this.mark[c] & EDGE && i > 9 && i < N - 10 && c > N * 10 && c < N * (N - 10)) for (const d of cliff) shut[c + d] |= 2; } }
    if (from >= 0) for (const d of disc(200)) if (!(shut[from + d] & 4) && !this.wall(from + d)) shut[from + d] &= ~2; // 지금 서 있는 곳은 벗어날 수 있어야 한다
    const cost = new Float32Array(N * N).fill(Infinity), prev = new Int32Array(N * N).fill(-1), rows = [[from]];
    const h = this.home, tax = this.tax, ok = c => { if (soft ? shut[c] & 4 : shut[c] & 2 || !this.free(c)) return false; const s = this.spot(c); return Math.hypot(s.x - h.x, s.y - h.y) <= range; };
    if (from < 0) return {cost, prev, ok};
    cost[from] = 0;
    for (let k = 0; k < rows.length; k++) for (const c of rows[k] || []) {          // 값이 작은 묶음부터(묶음 하나는 25mm)
      if (Math.floor(cost[c] / 25) !== k) continue;
      for (const [d, w] of [[1, 50], [-1, 50], [N, 50], [-N, 50], [N + 1, 71], [N - 1, 71], [1 - N, 71], [-N - 1, 71]]) {
        const e = c + d, v = cost[c] + w * (soft && (shut[e] & 2 || !this.free(e)) ? this.mark[e] & BEEN ? 4 : 20 : shut[e] & 1 ? 2.5 : 1) * (tax && tax[e] ? 5 : 1); // 다리가 많은 가구 자리는 돌아가는 쪽이 낫다(평면도)
        if (v < cost[e] && ok(e)) { cost[e] = v; prev[e] = c; (rows[Math.floor(v / 25)] ||= []).push(e); }
      }
    }
    return {cost, prev, ok, from};
  }
  // 아는 곳과 모르는 곳의 경계 가운데 가까우면서 넓은 곳. 이미 가 본 곳(tried)은 뺀다
  border(way, tried, me) {
    const seen = new Uint8Array(N * N); let best = null;
    const at0 = way.from, near0 = c => at0 >= 0 && Math.hypot(c % N - at0 % N, (c / N | 0) - (at0 / N | 0)) < 5; // 서 있는 자리 둘레 25cm는 새 곳으로 치지 않는다
    const isEdge = c => way.cost[c] < Infinity && [1, -1, N, -N].some(d => Math.abs(this.odds[c + d]) < .15 && !this.mark[c + d]);
    for (let c = N * 6; c < N * (N - 6); c++) {
      if (seen[c] || !isEdge(c)) continue;
      const group = [c]; seen[c] = 1;
      for (let k = 0; k < group.length; k++) for (const d of [1, -1, N, -N, N + 1, N - 1, 1 - N, -N - 1]) { const e = group[k] + d; if (!seen[e] && isEdge(e)) { seen[e] = 1; group.push(e); } }
      const open = group.filter(e => { const s = this.spot(e); return !tried.some(t => Math.hypot(t.x - s.x, t.y - s.y) < 350); });
      if (open.length < 4 || open.every(near0)) continue;
      const to = open.reduce((a, e) => way.cost[e] < way.cost[a] ? e : a), value = way.cost[to] - Math.min(open.length, 25) * 40 - Math.hypot(this.spot(to).x, this.spot(to).y) + (way.cost[to] < 900 ? 600 : 0) + 8 * Math.abs(turnTo(Math.atan2(this.spot(to).y - me.y, this.spot(to).x - me.x) / RAD - me.th)); // 가깝고 넓은 곳부터, 비슷하면 처음 자리에서 먼 쪽부터
      if (!best || value < best.value) best = {...this.spot(to), value, size:open.length};
    }
    return best;
  }
  /* 아직 가까이서 보지 않은 벽. 거리 센서는 넓게 퍼져서 멀리서는 문이 벽처럼 보인다. 벽 앞 45cm 에서 똑바로 보면 문을 찾는다
     {x, y: 설 곳, wall: 볼 벽} */
  unsure(way) {
    let best = null; const turns = Array.from({length:16}, (_, i) => i * 22.5 * RAD), stand = (w, a) => { const c = this.at(w.x + 450 * Math.cos(a), w.y + 450 * Math.sin(a)); return c >= 0 && way.cost[c] < Infinity ? c : -1; };
    for (let c = N * 6; c < N * (N - 6); c++) {
      if (!this.wall(c) || this.mark[c] & (LOOKED | EDGE | STUCK)) continue;
      const w = this.spot(c); for (const a of turns) { const e = stand(w, a); if (e >= 0 && (!best || way.cost[e] < best.cost)) best = {w, c, cost:way.cost[e]}; }
    }
    if (!best) return null;
    let good = null; for (const a of turns) {                // 벽에서 가장 똑바로 물러난 자리
      const e = stand(best.w, a); if (e < 0) continue; const s = this.spot(e); let near = 1e9;
      for (let j = -9; j <= 9; j++) for (let i = -9; i <= 9; i++) if (this.wall(e + j * N + i)) near = Math.min(near, Math.hypot(i, j));
      if (!good || near > good.near) good = {...s, near};
    }
    return {...good, wall:best.w};
  }
  checked(p, far) {                                          // 벽을 똑바로 본 결과를 적는다. 벽보다 훨씬 멀리 보이면 그 사이의 벽 표시는 틀린 것이다
    for (let a = -11; a <= 11; a++) for (let t = 0; t < 700; t += 30) {
      const x = p.x + EYE * Math.cos(p.th * RAD) + t * Math.cos((p.th + a) * RAD), y = p.y + EYE * Math.sin(p.th * RAD) + t * Math.sin((p.th + a) * RAD), c = this.at(x, y); if (c < 0) continue;
      if (this.wall(c)) this.mark[c] |= LOOKED; if (far > 900 && t < far - 80 && !(this.mark[c] & (EDGE | STUCK))) this.odds[c] = Math.min(this.odds[c], -.5);
    }
  }
  // 목표까지의 길에서 곧게 갈 수 있는 가장 먼 곳
  next(way, p, goal) {
    let c = this.at(goal.x, goal.y); if (c < 0 || way.cost[c] === Infinity) return null;
    const line = [], tax = this.tax, in1 = !tax || tax[this.at(p.x, p.y)]; for (; c >= 0; c = way.prev[c]) line.push(this.spot(c));
    for (const s of line) {
      const n = Math.ceil(Math.hypot(s.x - p.x, s.y - p.y) / 40); let clear = true;
      for (let i = 1; i <= n && clear; i++) { const e = this.at(p.x + (s.x - p.x) * i / n, p.y + (s.y - p.y) * i / n); clear = way.cost[e] < Infinity && (in1 || !tax[e]); }
      if (clear && n) return s;
    }
    return line.at(-2) || null;
  }
  // 한 바퀴 잰 것이 지도와 얼마나 맞는지(0~1). 벽이 잰 자리에 있으면 1, 빈 곳이면 0
  fit(beams, x, y, th) {
    let sum = 0;
    for (const b of beams) {
      const a = (th + b.a) * RAD, c = this.at(x + (EYE + b.far + 15) * Math.cos(a), y + (EYE + b.far + 15) * Math.sin(a)); if (c < 0) continue;
      let top = this.odds[c] > .5 ? 1 : 0; if (!top) for (const d of [1, -1, N, -N, N + 1, N - 1, 1 - N, -N - 1]) if (this.odds[c + d] > .5) { top = .6; break; }
      sum += top || (Math.abs(this.odds[c]) < .15 ? .15 : 0);
    }
    return sum / beams.length;
  }
  // 미끄러져 어긋난 자리를 조금 고친다. 확실히 더 잘 맞을 때만
  settle(beams, p, wide = 1) {
    const good = beams.filter(b => b.far < 1700); if (good.length < 8) return null;
    const now = this.fit(good, p.x, p.y, p.th); let best = {score:now, x:p.x, y:p.y, th:p.th, rank:now + .06};
    for (let dt = -8 * wide; dt <= 8 * wide; dt += 2) for (let dx = -150 * wide; dx <= 150 * wide; dx += 50) for (let dy = -150 * wide; dy <= 150 * wide; dy += 50) {
      const score = this.fit(good, p.x + dx, p.y + dy, p.th + dt), rank = score - (Math.hypot(dx, dy) / 1500 + Math.abs(dt) / 100) / wide;
      if (rank > best.rank) best = {score, x:p.x + dx, y:p.y + dy, th:p.th + dt, rank};
    }
    return best.score >= .5 ? {...best, was:now} : null;
  }
  /* 켰을 때나 들어 옮긴 뒤에 지도에서 내 자리 찾기. 다녀 본 바닥 모두에 서 본 셈 치고, 잰 거리와 본 물건이 가장 잘 맞는 곳을 고른다.
     facing: 자이로가 잰 방향(들어 옮긴 때만), around: 이름을 들은 방, eyes: 지금 보이는 물건 [{k, tint, angle: beams 와 같은 기준의 각도, w}]
     비슷한 곳이 둘이면 null */
  locate(beams, {facing = null, around = null, eyes = [], seen = []} = {}) { // seen: 전에 이 지도에서 본 모습 [{x, y, th, like: 지금 장면들과 닮은 정도 [{a, v}]}]
    const good = beams.filter(b => b.far < 1700); if (good.length < 8) return null;
    const all = [], apart = (p, q) => Math.hypot(q.x - p.x, q.y - p.y) > 250 || Math.abs(turnTo(q.th - p.th)) > 25;
    const rate = (q, score) => {
      let more = facing === null ? 0 : .3 * Math.max(0, 1 - Math.abs(turnTo(q.th - facing)) / 45), hits = 0;
      for (const e of eyes) {                                // 같은 물건이 같은 쪽에 있어야 한다. 지도에 없는 물건은 모르는 일이다
        const same = this.sights.filter(s => s.k === e.k && s.tint === e.tint); if (!same.length) continue;
        const gap = Math.min(...same.map(s => Math.abs(turnTo(Math.atan2(s.y - q.y, s.x - q.x) / RAD - q.th - e.angle)) + (this.blocked(q, s) ? 60 : 0)));
        if (gap < 25) { more += .15 * e.w; hits += e.w; } else more -= .15 * e.w;
      }
      const same = seen.filter(s => Math.hypot(s.x - q.x, s.y - q.y) < 1500); let n = 0, sum = 0; // 같은 쪽을 본 장면끼리 닮았으면 방향이 맞는 것이다
      for (const s of same) for (const l of s.like) if (Math.abs(turnTo(q.th + l.a - s.th)) < 28) { n++; sum += l.v; }
      if (n > 2) { const v = sum / n; more += clamp((v - .3) * .8, -.3, .3); if (v > .5) hits++; }
      return {...q, score, hits, rank:score + more};
    };
    for (let j = 8; j < N - 8; j += 3) for (let i = 8; i < N - 8; i += 3) {
      const c = j * N + i; if (!(this.mark[c] & BEEN) && !(this.free(c) && !this.wall(c))) continue; const s = this.spot(c);
      if (around && !around.some(r => Math.hypot(r.x - s.x, r.y - s.y) < 2000)) continue;
      for (let th = 0; th < 360; th += 8) { const score = this.fit(good, s.x, s.y, th); if (score > .3) all.push({x:s.x, y:s.y, th, score}); }
    }
    all.sort((a, b) => b.score - a.score); const rough = all.slice(0, 1500).map(q => rate(q, q.score)).sort((a, b) => b.rank - a.rank), top = [];
    for (const q of rough) { if (top.every(p => apart(p, q))) top.push(q); if (top.length === 10) break; } // 비슷한 것끼리 묶어 나은 곳만 자세히 맞춰 본다
    const fine = top.map(q => { let best = q; for (let dt = -8; dt <= 8; dt += 2) for (let dx = -75; dx <= 75; dx += 25) for (let dy = -75; dy <= 75; dy += 25) { const score = this.fit(good, q.x + dx, q.y + dy, q.th + dt); if (score > best.score) best = {x:q.x + dx, y:q.y + dy, th:q.th + dt, score}; } return rate(best, best.score); }).sort((a, b) => b.rank - a.rank);
    this.tale = fine.slice(0, 3).map(q => `${Math.round(q.x)},${Math.round(q.y)},${Math.round(turnTo(q.th))}° ${q.score.toFixed(2)}+${(q.rank - q.score).toFixed(2)}`).join(' / ');
    const one = fine[0], two = fine.slice(1).find(q => apart(one, q)); if (!one) return null;
    const sure = (around || one.hits >= .8) && one.score >= .55 && /* 네모난 방은 거리만으로는 서로 닮아서, 물건이나 모습이 맞을 때만 믿는다 */ (!two || one.rank - two.rank > .06);
    return sure ? one : null;
  }
  blocked(p, s) { const far = Math.hypot(s.x - p.x, s.y - p.y), hit = this.ray(p.x, p.y, Math.atan2(s.y - p.y, s.x - p.x) / RAD, far); return hit.wall && hit.far < far - 700; }
  ray(x, y, th, max = 5000) {                                // 이쪽으로 곧게 가면 벽까지 몇 mm. 모르는 곳이나 끝까지 없으면 {far, wall:false}
    for (let t = 0; t < max; t += 40) { const c = this.at(x + t * Math.cos(th * RAD), y + t * Math.sin(th * RAD)); if (c < 0) return {far:t, wall:false}; if (this.wall(c)) return {far:t, wall:true}; }
    return {far:max, wall:false};
  }
  gap(x, y, th) { const a = this.ray(x, y, th + 90, 1300), b = this.ray(x, y, th - 90, 1300); return a.wall && b.wall ? a.far + b.far : 9999; } // th 쪽으로 지나갈 때 양옆 벽 사이
  through(p, x, y) {                                         // 사이에 문 같은 좁은 목이 있으면 true. 문 너머로 보인 물건은 다른 방 것이다
    const far = Math.hypot(x - p.x, y - p.y), th = Math.atan2(y - p.y, x - p.x) / RAD;
    for (let t = 300; t < far - 400; t += 80) { const q = [p.x + t * Math.cos(th * RAD), p.y + t * Math.sin(th * RAD)]; if (this.gap(...q, th) < 1200) return true; }
    return false;
  }
  doors() {                                                  // 양옆이 벽이고 앞뒤가 트인, 60~115cm 너비의 좁은 목
    const all = [];
    for (let c = N * 8; c < N * (N - 8); c++) {
      if (!this.free(c) || this.wall(c)) continue; const s = this.spot(c);
      for (let th = 0; th < 180; th += 22.5) {
        const l = this.ray(s.x, s.y, th + 90, 700), k = this.ray(s.x, s.y, th - 90, 700); if (!l.wall || !k.wall) continue;
        const wide = l.far + k.far; if (wide < 600 || wide > 1150 || Math.abs(l.far - k.far) > 120) continue;
        const cx = Math.cos(th * RAD), cy = Math.sin(th * RAD); if (this.ray(s.x, s.y, th, 700).wall || this.ray(s.x, s.y, th + 180, 700).wall) continue;
        const open = [600, -600].map(d => this.gap(s.x + d * cx, s.y + d * cy, th)); if (Math.max(...open) < wide + 500 || Math.min(...open) < wide + 100) continue; // 한쪽은 넓은 방, 다른 쪽도 목보다는 넓어야 한다
        if ([600, -600].some(d => { const e = this.at(s.x + d * cx, s.y + d * cy); return e < 0 || !this.free(e); })) continue;
        all.push({x:s.x, y:s.y, th, wide});
      }
    }
    all.sort((a, b) => a.wide - b.wide); const out = []; for (const d of all) if (out.every(q => Math.hypot(q.x - d.x, q.y - d.y) > 700)) out.push(d);
    return out;
  }
  roomAt(p, far = 2500) { return this.rooms.map(r => ({...r, far:Math.hypot(r.x - p.x, r.y - p.y)})).filter(r => r.far < far).sort((a, b) => a.far - b.far)[0] || null; }
  size() { let n = 0; for (let c = 0; c < N * N; c++) if (this.free(c)) n++; return n * CELL * CELL / 1e6; } // 다닐 수 있다고 본 바닥 넓이(m²)
  pack() {
    let s = ''; for (let c = 0; c < N * N; c++) s += String.fromCharCode(Math.round((this.odds[c] + 4) * 7.75) << 0 | this.mark[c] << 6);
    // 이어지는 같은 칸을 줄인다
    let out = ''; for (let i = 0; i < s.length;) { let k = 1; while (k < 9999 && s[i + k] === s[i]) k++; out += s.charCodeAt(i).toString(36) + (k > 1 ? '*' + k.toString(36) : '') + ','; i += k; }
    return JSON.stringify({v:1, n:N, cells:out, rooms:this.rooms, home:this.home, last:this.last, saved:this.saved, views:this.views, made:this.made, grown:this.grown, sights:this.sights, links:this.links, things:this.things, asks:this.asks, edges:this.edges, edgeOk:1, plan:this.plan && {...this.plan, sure:false}});
  }
  static open(text) {
    const o = JSON.parse(text), m = new HomeMap(); if (o.v !== 1) throw new Error('지도 모양이 다름'); let at0 = 0; const n = o.n || 320, gap = (N - n) / 2; // 87판까지는 320칸(16m)이었다. 가운데에 옮겨 담는다
    for (const q of o.cells.split(',')) { if (!q) continue; const [v, k] = q.split('*').map(x => parseInt(x, 36)); for (let i = 0; i < (k || 1); i++, at0++) { const c = ((at0 / n | 0) + gap) * N + at0 % n + gap; m.odds[c] = (v & 63) / 7.75 - 4; if (Math.abs(m.odds[c]) < .07) m.odds[c] = 0; m.mark[c] = v >> 6 & (o.edgeOk ? 15 : ~EDGE); } } // 99판까지의 바닥 끝 자국은 잘못 읽은 것이 많아 지운다
    return Object.assign(m, {rooms:o.rooms, home:o.home, last:o.last, saved:o.saved || 0, views:o.views || [], made:o.made, grown:o.grown || 1000, sights:o.sights || [], links:o.links || [], plan:o.plan || null, things:o.things || [], asks:o.asks || [], edges:o.edgeOk ? o.edges || [] : []});
  }
}

/* ── 저장 ── */
const KEEP = 'dugiMap', OLD = 'dugiMapOld';
const read = k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, write = (k, v) => { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } };
let map = null, savedAt = 0;
try { const t = read(KEEP); if (t) map = HomeMap.open(t); } catch (e) { map = null; }
function save(now) { if (!map || !now && Date.now() - savedAt < 10000) return; savedAt = Date.now(); if (placed) { map.last = {...kit().pos}; map.saved = Date.now(); } if (!write(KEEP, map.pack())) log('지도 저장 못 함'); }
/* 지도 선반. 켰는데 어디인지 모르면 하던 지도를 여기에 두고 새로 그린다. 나중에 알아보면 옛 지도로 돌아간다 */
const SHELF = 'dugiShelf';
let shelf = []; try { shelf = JSON.parse(read(SHELF) || '[]'); } catch (e) {}
const putShelf = m => { shelf = shelf.filter(t => { try { return JSON.parse(t).made !== m.made; } catch (e) { return false; } }); shelf.push(m.pack()); while (shelf.length > 4) shelf.shift(); while (!write(SHELF, JSON.stringify(shelf)) && shelf.length) shelf.shift(); };
const takeShelf = m => { shelf = shelf.filter(t => JSON.parse(t).made !== m.made); write(SHELF, JSON.stringify(shelf)); };
const maps = () => shelf.map(t => { try { return HomeMap.open(t); } catch (e) { return null; } }).filter(Boolean).reverse();
function fresh() { if (map) write(OLD, map.pack()); map = new HomeMap(); tried = []; done = false; }

/* ── 말 ── */
const SAY = {
  go:['좋아요, 탐험하러 가요! 지도도 그릴게요.', '신나요, 집을 한 바퀴 돌아볼게요!', '네, 두기 탐험대 출발이에요!'],
  alone:['알겠어요, 저 혼자 탐험하고 있을게요!', '네, 저는 돌아다니며 지도를 그릴게요!'],
  off:['네, 탐험은 여기까지 할게요!', '알겠어요, 이제 가만히 있을게요.'],
  done:['갈 수 있는 데는 다 가 봤어요! 지도를 보여 달라고 해 봐요.', '와, 지도를 다 그렸어요! 이제 놀러 다닐게요.'],
  small:['앞이랑 옆이 다 막혔어요. 넓은 데로 옮겨 줄래요?'],
  edge:['으앗, 바닥이 없어요! 돌아갈게요.', '여기는 낭떠러지예요. 지도에 적어 둘게요!'],
  stuck:['바퀴가 걸렸어요! 저 좀 꺼내 줄래요?', '으앗, 꼼짝을 못 하겠어요. 도와줄래요?'],
  tired:['배가 고파서 처음 자리로 돌아갈게요.'], hungry:['저 왔어요! 이제 충전해 줄래요?'],
  charge:['네, 충전할 때는 가만히 있을게요. 다 되면 다시 가자고 해 줘요!'], eating:['지금은 충전하고 있어요. 선을 빼고 다시 시켜 주세요!'], low:['배터리가 적어서 탐험은 못 해요. 충전해 줄래요?'],
  lift:['어, 저 날고 있어요!', '우와, 높다! 살살 내려 줘요.'], lost:['어, 여기가 어디예요?', '두리번두리번... 저 지금 어디에 있는 거예요?', '여기가 어딘지 모르겠어요. 어디예요?'], found:['아, 여기 알아요! 이어서 그릴게요.'],
  noCar:['허브가 연결되지 않았어요! 연결해 주면 돌아다닐게요.'], noWheel:['바퀴가 대답을 안 해요. 연결 좀 봐 줄래요?'],
  where:['저 궁금한 게 있어요! 여기는 어디예요?', '여기는 처음 보는 곳이에요. 이름이 뭐예요?'], whereMap:['저 궁금한 게 있어요! 지도에서 물음표 친 데는 어디예요?'],
  what:['전에는 없던 게 생겼어요! 지도에 물음표 친 데 있는 건 뭐예요?', '어, 지난번엔 길이었는데 뭐가 막고 있어요. 물음표 친 데 저게 뭐예요?'], later:['네, 괜찮아요! 다음에 또 물어볼게요.'], noMap:['아직 지도가 없어요. 돌아다니라고 해 주면 그려 볼게요!'],
  show:['짠, 제가 그린 지도예요!', '여기 봐요! 노란 줄이 벽이에요.'], wipe:['새 지도를 그릴게요! 옛 지도는 하나 남겨 둘게요.'], unsure:['지금 제가 지도 어디에 있는지 잘 모르겠어요.']
};
const turnOf = {}, line = k => { const a = SAY[k]; turnOf[k] = turnOf[k] === undefined ? Math.floor(Math.random() * a.length) : (turnOf[k] + 1) % a.length; return a[turnOf[k]]; };
robotFace.lines = [...(robotFace.lines || []), ...Object.values(SAY).flat()];
const hushed = () => { try { return !!mum; } catch (e) { return false; } }; // "조용히 해"라고 한 뒤(index.html). 스스로 묻는 말과 혼잣말은 안 하고, 도움이나 충전이 필요한 말만 한다
const NEED = ['stuck', 'low', 'tired', 'hungry', 'small'];
const say = k => { const no = hushed() && !NEED.includes(k); log('말: ' + k + (no ? ' (조용히)' : '')); if (!no) robotFace.say(line(k), true); };

/* ── 돌아다니기 ── */
const car = () => window.yunaCar, kit = () => window.yunaCar.kit, log = t => { try { kit().log('지도: ' + t); } catch (e) {} };
const sleep = ms => new Promise(ok => setTimeout(ok, ms));
const RANGES = [1000, 3000, 12500];                           // 처음 자리에서 이만큼 안에서만(mm)
let want = false, no = 0, placed = false, unsure = false, tried = [], done = false, state = '', restUntil = 0, help = false, meal = false, low = 0, lifted = 0, talkedAt = 0, faceFrom = 0, waitUntil = 0, floorAt = 0, gate = 0, lookedAt = null;
let range = RANGES.includes(+read('dugiRange2')) ? +read('dugiRange2') : RANGES[2], self = read('dugiSelf') === 'yes';
const now = () => car().state;
const floorOk = () => gate > 0;                              // 바닥 센서로 끝을 알아챌 수 있을 때만 멀리 간다
const SAME = .68;
const START = 5000, WIDER = 180000;                          // 12/24 사용자: 처음 5m, 안을 다 알지 못해도 1m씩 늘린다. 다닌 시간 3분마다
const reach = () => Math.min(Math.max(map?.grown || 0, START), floorOk() ? range : RANGES[0]);
class Stop extends Error {}
const face = () => { try { return person.here; } catch (e) { return false; } };
const talking = () => kit().chatting();
/* 정말 이야기하는 중인지. 폰은 바퀴 소리나 텔레비전 소리에도 잠깐 "듣는 얼굴"이 되고, 몸을 돌리다 얼굴이 다시 보여도 "반가운 얼굴"이 된다.
   그때마다 서면 돌아다니라고 해도 제자리에만 있게 된다. 소리만 난 것(두기가 대답하지 않은 것)이면 45초 동안 귀만 열고 계속 간다 */
const face1 = () => { try { return stage; } catch (e) { return ''; } }, voiced = () => { try { return speech.on; } catch (e) { return false; } };
let hearAt = 0, answered = false, noiseTill = 0, pauseFor = 12000;
function chatNow() {
  const t = Date.now(), f = face1(), soon = t - urged < 600e3;
  // "두기야" 하고 부르면 소음으로 여기던 것을 풀고 멈춰서 듣는다. 비슷한 소리(hintAt)면 3.5초만 멈춰 본다
  // 부른 뒤에 다니라고 시켰으면(urged) 부른 것은 끝난 일이다. 안 그러면 "네!" 하고도 17초를 서 있는다(80판에서 그랬음)
  // 12/24 21:57 사용자: "두기야"라고 하면 탐사를 멈추고 듣는 데 집중하고, 지시한 것만 하고, "계속 탐사해"라고 할 때까지 가만히 있는다
  const at = window.robotFace?.calledAt || 0; if (t - at < 5000 && at > urged) { noiseTill = 0; pauseFor = 12000; if (want) { const job = !!task || !!errand?.done; standBy('"두기야" 듣고 탐사를 멈춤'); if (!job) calledOnly = at; } return true; }
  if (errand?.seek || errand?.out) { hearAt = 0; answered = false; return false; } // 방을 찾아가는 동안에는 분명히 부른 이름과 멈추라는 말에만 선다. 옆에서 이야기해도 계속 간다(12/25 첫 실물 시험)
  if (t - (window.robotFace?.hintAt || 0) < 3500) { pauseFor = Math.min(pauseFor, 500); return true; }
  if (!f) { if (talking()) { pauseFor = soon && t - urged < 15000 ? 1500 : 12000; return true; } return false; }
  if (voiced() || f === 'talk') { if (!answered) pauseFor = soon ? hearAt && t - urged > 15000 ? 4000 : 1500 : 8000; answered = true; return true; }
  if (f === 'listen' || f === 'think') {
    if (f === 'listen' && !answered && soon && window.robotFace?.calledAt !== undefined) return false; // "두기야"를 따로 알아듣는 귀가 있으면 옆 사람 말소리에는 서지 않는다
    if (answered) { answered = false; hearAt = 0; }          // 대답을 마치고 다시 듣는 중
    if (!answered && t < noiseTill) { noiseTill = Math.max(noiseTill, t + 5000); return false; }
    hearAt ||= t; if (!answered && t - hearAt > 5000) { noiseTill = t + 45000; hearAt = 0; pauseFor = 0; log('소리만 이어져서 계속 감'); return false; }
    return true;
  }
  if (hearAt && !answered) { noiseTill = t + 45000; pauseFor = 0; log('나에게 한 말이 아니라서 계속 감'); }
  hearAt = 0; answered = false; return soon ? false : talking();
}
const isOpen = id => { const e = document.getElementById(id); return !!e && !e.hidden; };
function hold() {                                            // 지금 다니면 안 되는 까닭. 없으면 ''
  const t = Date.now(), k = kit(), p = k.power;
  if (!car().on) { placed = false; return 'off'; }
  if (car().staying > urged) return 'talk';                  // "이리 와"로 부른 사람 앞에 있다. 대화가 끝나면(15초 조용하면) 이어서 돌아다닌다
  if (chatNow()) { talkedAt = t; faceFrom = 0; return 'talk'; }
  if (task && !task.go) { if (t < task.from) return 'talk'; task.go = true; } // 되물은 말에 대답이 없으면 간다
  if (k.covered() && !document.hidden && !isOpen('carset') && !isOpen('who') || car().following && !car().coming) { if (t - urged < 5000 || errand?.seek && !car().following && !car().finding) return 'busy'; standBy('다른 일을 시켜서 돌아다니기를 마침'); return 'busy'; } // 찾거나 따라가라고 했으면 마친 뒤 그 자리에 있는다
  if (k.covered() || k.busy) return 'busy';
  if (p.charging || meal) { if (!floorOk()) placed = false; return 'charge'; } // 바닥 센서가 있으면 들렸는지 알 수 있다
  if (p.empty) return 'low';
  if (low === 2) { if (p.mv < 7400) return 'low'; low = 0; if (!floorOk()) placed = false; }
  if (help) return 'help';
  if (lifted) return 'lift';
  if (task) return '';                                       // 심부름 중에는 말없이 마주 봤다고 쉬지 않는다
  if (lostDue()) return 'face';                              // 여기가 어디인지 물을 차례
  const soon = t - urged < 600e3 || !!(errand?.seek || errand?.out);
  if (!(errand?.seek || errand?.out) && (t - talkedAt < pauseFor || t < waitUntil)) return 'talk'; // 말이 끝난 뒤 조금 기다린다
  if (face()) { faceFrom ||= t; if (!soon && t - faceFrom < 25000) return 'face'; } else faceFrom = 0; // 말없이 마주 보기만 하면 25초 뒤 다시 간다
  if (t < restUntil) return 'rest';
  return '';
}
function watchLift() {                                       // 가만히 있는데 바닥이 안 보이면 누가 든 것이다
  if (!floorOk() || !car().on || now().moving || Date.now() - now().at > 1000) { floorAt = 0; return; }
  if (now().floor >= 0 && now().floor < gate) { floorAt = Math.max(1, floorAt || Date.now()); if (!lifted && Date.now() - floorAt > 1500) { lifted = Date.now(); placed = false; help = false; log('들림'); if (want) say('lift'); } }
  else { floorAt = 0; if (lifted && Date.now() - lifted > 1500) { lifted = 0; talkedAt = Date.now() - 8000; log('내려놓음'); } }
}
async function floorStart() {                                // 지금 바닥의 밝기로 바닥 끝 기준을 정한다. 너무 어둡게 보이면 못 쓴다
  gate = 0; kit().tell('G0'); if (!kit().hasFloor) return;
  const all = []; for (let at = 0, from = Date.now(); all.length < 5 && Date.now() - from < 3000; await kit().pause(40)) if (now().at !== at) { at = now().at; if (now().floor >= 0) all.push(now().floor); }
  const mid = all.sort((a, b) => a - b)[all.length >> 1]; if (all.length > 2 && mid >= 8) { gate = clamp(Math.round(mid * .25), 2, 3); /* 12/25 실물: 어두운 바닥이 3.9~5.3 으로 읽혀 기준 6에서 거듭 섰다. 허공은 0 가까이 */ /* 밝은 깔개 위에서 재면 기준이 올라가 어두운 마루(10~22)를 바닥 끝으로 읽었다(12/24 실물, 3분을 헤맴) */ kit().tell('G' + gate); }
  log(`바닥 밝기 ${mid ?? '모름'}, 끝 기준 ${gate || '못 씀'}`);
}
/* 서지 않고 길게 달리기. 달리면서 앞을 재어 지도에 적고, 앞길이 좁아지거나 모르는 곳이면 선다(12/24 사용자 "너무 제자리에서 돌고 움직임이 없어서") */
let stopWhy = '';
async function drive(to) {
  const p = kit().pos, from = {...p}, h0 = compass(), here = {...p}; let at = 0; stopWhy = '';
  return step('G', Math.hypot(to.x - p.x, to.y - p.y), went => {
    if (quit) return null;
    const h = compass(); here.th = h !== null && north !== null && sign ? north + sign * h : from.th; if (h0 === null) here.th = from.th;
    here.x = from.x + went * Math.cos(here.th * RAD); here.y = from.y + went * Math.sin(here.th * RAD);
    learnFloor(); if (now().at !== at) { at = now().at; map.beam(here, here.th, now().front); if (went > 40) map.been(from, here); }
    const near = careful(here); if (near || !map.lane(here, 420, 130, free1() && now().front > 600)) { stopWhy = near ? '바닥 끝 가까움' : '지도에 벽'; return null; }
    const off = turnTo(Math.atan2(to.y - here.y, to.x - here.x) / RAD - here.th); return Math.hypot(to.x - here.x, to.y - here.y) < 250 ? 0 : clamp(off * 1.5, -25, 25);
  });
}
const free1 = () => !task && (!errand || !!errand.seek);       // 심부름 길이 아니면 조금 좁아 보여도 과감하게
const good = why => ['ok', 'time', 'near'].includes(why);
/* 자이로 방향. 앞으로 갈 때도 몸이 조금씩 휘므로, 허브가 보내는 방향으로 몸의 각도를 고친다.
   허브가 달린 쪽에 따라 부호가 다를 수 있어 제자리에서 크게 돌 때 알아낸다 */
let sign = 0, north = 0;
const compass = () => { const h = now().heading; return h === undefined || !isFinite(h) || !car().on ? null : h * spinFix(); };
const spinFix = () => { const v = +(read('dugiTune') || '').split(',')[2] / 1000; return v > .9 && v < 1.1 ? v : 1; }; // '바퀴 맞추기'로 잰 자이로 배율
const setNorth = () => { const h = compass(); north = h === null || !sign ? null : kit().pos.th - sign * h; };
const carry = () => { try { return car()?.carry ?? (headLow ? 0 : 10); } catch (e) { return 10; } }; // 다닐 때와 단서 사진의 고개 높이. 바닥만 보지 않게(12/25 사용자 "고개를 살짝 한 10도 정도 들고서 다니는 게"). 거리와 바닥 센서는 몸에 있어 그대로다
async function settled() { for (const at = now().at, from = Date.now(); now().at <= at && Date.now() - from < 700;) await sleep(20); }
let quit = false, soft = false, idle2 = 0;
/* 거리 센서는 밑이 뚫린 소파를 못 본다. 카메라에 크고 가깝게 보이면 그쪽을 걸린 곳으로 적고 안 간다 */
const legsNear = () => { const b = banLink(), p = kit().pos; if (b) { const o = b.L.back(p); if (b.plan.legsAt(o.x, o.y)) return true; } return !!chairAt && Date.now() - chairAt.t < 40000 && farFrom(chairAt) < 900; }; // 의자나 식탁 다리 곁인지
let chairAt = null, bulkAt = 0, lowSeen = 0, underAt = 0, underN = 0;
/* 가구 밑인지: 화면 위쪽이 아주 어둡고 아래쪽보다 훨씬 어두운 때가 잇달아 세 번이고, 그동안 멀리 못 갔을 때 */
let underP = null;
function under() {
  const k = kit(), p = k.pos, t = Date.now(); if (t - underAt < 2500) return false; underAt = t; if (Math.abs(now().pan) > 12) return false; let dark = false;
  try { if (k.underView) dark = k.underView(); else { const s = shade(k.copyOf(96)), a = patch(s, s.w * .1 | 0, s.w * .9 | 0, 0, s.h * .35 | 0), b = patch(s, s.w * .1 | 0, s.w * .9 | 0, s.h * .6 | 0, s.h), u = a[0] + a[1] + a[2], w = b[0] + b[1] + b[2]; dark = w > 60 && u < 130 && u < w * .45; } } catch (e) { return false; }
  if (!dark || underP && Math.hypot(p.x - underP.x, p.y - underP.y) > 800) { underN = dark ? 1 : 0; underP = dark ? {x:p.x, y:p.y} : null; return false; } underP ||= {x:p.x, y:p.y}; if (++underN < 3) return false; underN = 0; underP = null; log('가구 밑인 것 같음'); return true;
}
async function bulkAhead() {
  const k = kit(), p = k.pos, s = now(); if (!k.detect || !map || errand?.within || Date.now() - bulkAt < 900 || Math.abs(s.pan) > 8) return false; bulkAt = Date.now();
  const th = p.th, at = {x:p.x, y:p.y}, all = await k.detect().catch(() => []), mid = .5 + Math.tan((s.nod || 0) * RAD) * (aspect || 1); if (!aspect) return false;
  const lows = planOf()?.o.low || [{k:['couch']}], d = all.find(d => lows.some(q => q.k.includes(d.k) && (!q.tint || q.tint === d.tint)) && d.score > .4 && Math.abs(d.angle) < (lows.find(q => q.k.includes(d.k) && (!q.tint || q.tint === d.tint)).narrow || 26) && d.top !== undefined && (d.k !== 'couch' || tallEnough(d)) && (d.low >= .97 || d.low > mid + .06 && HIGH * aspect / (d.low - mid) < 600)); if (!d) return false; lowSeen = Date.now(); if (d.k === 'chair') chairAt = {x:at.x, y:at.y, t:Date.now()};
  log(`밑이 뚫린 가구가 코앞 ${Math.round(d.angle)}°. 안 들어감`); for (const a of [-18, 0, 18]) map.ahead({...at, th:th + a}, 420, STUCK); if (map.hits) map.hits.push({x:at.x + 450 * Math.cos(th * RAD), y:at.y + 450 * Math.sin(th * RAD), r:250}); return true;
}
const banLink = () => { const plan = planOf(); return plan?.o.ban?.length && map?.plan && map.plan.made1 === map.made ? {plan, L:linkOf()} : null; };
const inBan = (pad = 0) => { const b = banLink(); if (!b) return false; const o = b.L.back(kit().pos); return b.plan.banned(o.x, o.y, pad); };
function banRoom(most, th = kit().pos.th) {                  // 이쪽으로 금지구역까지 몇 mm. 이미 안이면 나오게 막지 않는다
  const b = banLink(), p = kit().pos; if (!b || inBan(110)) return most; for (let d = 40; d <= most; d += 40) { const o = b.L.back({x:p.x + d * Math.cos(th * RAD), y:p.y + d * Math.sin(th * RAD)}); if (b.plan.banned(o.x, o.y, 150)) return d - 40; } return most;
}
async function leaveBan() {                                  // 안에 서 있으면 가장 가까운 밖으로
  const {plan, L} = banLink(), p = kit().pos, tried1 = []; log('이동 금지구역 안. 밖으로 나가기');
  for (let n = 0; n < 4 && inBan(60); n++) {
    let best = null; for (let a = 0; a < 360; a += 15) for (let d = 100; d <= 1500; d += 100) { const o = L.back({x:p.x + d * Math.cos(a * RAD), y:p.y + d * Math.sin(a * RAD)}); if (plan.at(o.x, o.y) < 0 || !plan.roomAt(o.x, o.y) || plan.gap[plan.at(o.x, o.y)] < 180) break; if (plan.banned(o.x, o.y, 170)) continue; const v = d + Math.abs(turnTo(a - p.th)) * 1.5 + (plan.avoid(o.x, o.y) ? 700 : 0) + (tried1.some(t => Math.abs(turnTo(t - a)) < 25) ? 2000 : 0); if (!best || v < best.v) best = {v, a, d}; break; }
    if (!best) break; tried1.push(best.a); const a = turnTo(best.a - p.th); if (Math.abs(a) > 5) await step('T', a); await settled(); const r = await step('D', clamp(Math.min(best.d, now().front - 200), 80, 600)); if (r.why === 'ok' && Math.abs(r.went) > 60) tried1.pop();
  }
  log(inBan(60) ? '아직 금지구역 안' : '금지구역에서 나옴');
}
let idled = 0, banAt = 0, outBanAt = 0, banQ = null, banTry = 0;
async function banFix() {                                    // 돌아다닐 때도 금지구역을 알아야 하므로 자리를 한 번 본다. 잘 모르겠으면 3분 뒤에 다시
  const plan = planOf(); if (!plan?.o.ban?.length || Date.now() - banAt < (banLink() ? idled > 1 ? 45000 : 240000 : banTry > 4 ? 180000 : 40000)) return false; idled = 0; banAt = Date.now(); const to = plan.o.stands?.[0]?.room; if (!to || !plan.door(to)) return false;
  if (banQ?.made1 !== map.made) { banQ = {seek:to, stars:0, made1:map.made}; banTry = 0; } banTry++; const b = await stars(banQ, plan); if (b.conf > (banTry > 1 ? .7 : .78)) { banQ = null; paint(plan, b); Object.assign(map.plan, {made1:map.made, sure:b.conf > .93, conf:b.conf}); log('금지구역 자리를 지도에 적음'); draw(); save(true); } return true;
}
/* 의자 다리 네 개 사이 (12/25 13:00 실물: 20~40cm씩 55초를 맴돌다, 가장 길게 트인 쪽으로 2m를 곧게 나가 빠져나옴). 최근 움직임이 짧기만 하고 멀리 못 갔으면 바로 그렇게 한다 */
const strides = []; let legsAt = 0;
const byDoor = () => { const plan = errand?.seek && map?.plan && planOf(), d = plan && plan.door(errand.seek); return !!d && farFrom(gateOf(d, linkOf())) < 2000; };
function tight() {
  const t = Date.now(), m = strides.filter(q => t - q.at < 45000); if (m.length < 5 || t - legsAt < 20000 || t - m[0].at < 12000 || m.some(q => Math.abs(q.went) > 600)) return false;
  const p = kit().pos; if ((map.legs || []).some(z => z.fail >= 2 && t - z.at < 180000 && farFrom(z) < 800)) return false; /* 두 번 해도 못 나온 자리에서는 다른 방법으로 */ return m.every(q => Math.hypot(q.x - p.x, q.y - p.y) < 750);
}
async function gapOut(cost = null) {                                    // 한 바퀴 재어 몸이 지날 가장 넓고 긴 틈을 고르고, 그 틈 가운데로 1.5m까지 방향을 바꾸지 않고 나간다. 못 나간 틈은 적어 두고 다시 안 간다
  const p = kit().pos, from = {x:p.x, y:p.y}, zone = (map.legs ||= []).find(z => Date.now() - z.at < 300000 && farFrom(z) < 800) || {x:p.x, y:p.y, at:0, bad:[]}; if (!map.legs.includes(zone)) map.legs.push(zone); zone.at = legsAt = Date.now(); map.legs = map.legs.slice(-12);
  log('다리 사이에서 맴도는 것 같음. 가장 넓은 틈 찾기'); const all = []; for (let i = 0; i < 2; i++) { const b = p.th; if ((await turnRead(180 * spinWay, (went, f) => { all.push({th:b + went, f:f + EYE}); map.beam(p, b + went, f); })).why === 'edge') break; } if (all.length < 12) return false;
  const pts = all.map(b => ({x:from.x + b.f * Math.cos(b.th * RAD), y:from.y + b.f * Math.sin(b.th * RAD), out:b.f > 1900})); for (const h of [...(map.hits || []), ...(zone.felt ||= [])]) if (farFrom(h) < 1300) pts.push({x:h.x, y:h.y}); /* 가는 다리는 거리 센서가 놓친다. 몸으로 닿은 자리도 함께 본다 */
  for (let n = 0, looks = 0; n < 3; n++) {
    let best = null; for (let a = 0; a < 360; a += 5) {
      const ahead = pts.map(b => { const f = farFrom(b), o = turnTo(Math.atan2(b.y - p.y, b.x - p.x) / RAD - a); return {c:f * Math.cos(o * RAD), s:f * Math.sin(o * RAD), f, o:Math.abs(o)}; }), near = ahead.filter(b => b.o < 7); if (!near.length) continue;
      const far = Math.min(1700, ...near.map(b => b.f)), side = k => Math.min(400, ...ahead.filter(b => b.c > 40 && b.c < Math.min(far, 1300) && b.s * k > 0).map(b => b.s * k)), l = side(1), k1 = side(-1), room1 = Math.min(l, k1); if (far < 800 || room1 < 125 || zone.bad.some(b => Math.abs(turnTo(b.th - a)) < 18 && farFrom(b) < 350)) continue;
      let been2 = 0; for (let d = 200; d <= 900; d += 100) { const c = map.at(p.x + d * Math.cos(a * RAD), p.y + d * Math.sin(a * RAD)); if (c >= 0 && map.mark[c] & BEEN) been2++; } const back = been2 * 60, /* 들어온 길은 몸이 지난 적이 있어 가장 믿을 만하다 */ x = p.x + 1000 * Math.cos(a * RAD), y = p.y + 1000 * Math.sin(a * RAD), c = map.at(x, y), bad = c >= 0 && map.mark[c] & (EDGE | STUCK) ? 900 : 0, v = far * .7 + Math.min(room1, 280) * 4 + back - bad - (cost ? cost(x, y) * .25 : 0) - Math.abs(turnTo(a - p.th)) * .8;
      if (!best || v > best.v) best = {v, a, far, room1};
    }
    if (!best) { log('몸이 지날 틈이 안 보임'); break; }
    log(`틈 ${Math.round(turnTo(best.a - p.th))}°, 폭 ${Math.round(best.room1 / 5)}cm, 깊이 ${Math.round(best.far / 10)}cm로 한 번에 나가기`); const at0 = {x:p.x, y:p.y}, end = {x:p.x + 1600 * Math.cos(best.a * RAD), y:p.y + 1600 * Math.sin(best.a * RAD)}, face = turnTo(best.a - p.th); if (Math.abs(face) > 4) await step('T', face); await settled();
    if (looks++ < 7) {                                       // 나가기 전에 그쪽 바닥을 카메라로 본다. 거리 센서가 놓친 다리가 보이면 다시 고른다
      const k = kit(); await k.headTo(0, 0); await k.ready(250); let cols = null; try { const c = k.floorView ? null : k.copyOf(512); cols = k.floorView ? k.floorView() : floorSight(c, k.LENS); } catch (e) {} let shut = 0;
      for (const q of cols || []) if (q.far < 1300) { const w = {x:p.x + (60 + q.far) * Math.cos((p.th + q.a) * RAD), y:p.y + (60 + q.far) * Math.sin((p.th + q.a) * RAD)}; pts.push(w); if (Math.abs(q.far * Math.sin(q.a * RAD)) < 130 && q.far < 900) shut++; } if (shut > 1) { n--; continue; }
    }
    const r = now().front > 420 ? await step('G', clamp(best.far - 200, 600, 1500), () => clamp(turnTo(Math.atan2(end.y - at0.y, end.x - at0.x) / RAD - (compass() !== null && north !== null && sign ? north + sign * compass() : p.th)) * 1.5, -20, 20)) : {went:0}; draw(); save();
    if (Math.hypot(p.x - from.x, p.y - from.y) > 700) { log(`틈으로 나옴 ${Math.round(farFrom(from) / 10)}cm`); strides.length = 0; roost = null; spun = 0; trap = null; legZones(); if (map.hits) map.hits.push({x:from.x, y:from.y, r:350}); return true; }
    if (r.freed || r.went) { const q = r.at || {x:at0.x + r.went * Math.cos(best.a * RAD), y:at0.y + r.went * Math.sin(best.a * RAD)}, w = {x:q.x + (r.freed ? 330 : 200) * Math.cos(best.a * RAD), y:q.y + (r.freed ? 330 : 200) * Math.sin(best.a * RAD)}; pts.push(w); zone.felt.push(w); }
    zone.bad.push({x:at0.x, y:at0.y, th:best.a}); zone.bad = zone.bad.slice(-12); if (farFrom(at0) > 200) await reverse(farFrom(at0)); if (r.why === 'edge') break;
  }
  zone.fail = (zone.fail || 0) + 1; return false;
}
function legZones() { for (const z of map.legs || []) { map.tax ||= new Uint8Array(N * N); const n = 9, c0 = map.at(z.x, z.y); if (c0 >= 0) for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) if (i * i + j * j <= n * n) map.tax[c0 + j * N + i] = 1; } } // 나온 뒤에는 그 자리를 되도록 돌아간다
async function step(kind, value, steer) {                           // 한 번 움직이고 지도에 적는다
  if (quit) throw new Stop();
  if (Math.abs(now().pan) > 5 || kind !== 'T' && car().carry !== undefined && Math.abs((now().nod ?? carry()) - carry()) > 6) await kit().headTo(0, carry());     // 고개가 8도 넘게 옆을 보면 허브가 바퀴를 굴리지 않는다
  const p = kit().pos, a = {...p}, h0 = compass(), f0 = now().front; let bulk = null; if (kind === 'G' || kind === 'D' && value > 0) { const free1b = banRoom(value + 40); if (free1b < value) { if (free1b < 80) { log('금지구역 앞. 안 들어감'); return {went:0, why:'near'}; } value = free1b; } if (kind === 'G' && steer && banLink()) { const s1 = steer, {plan, L} = banLink(), out0 = !inBan(110); steer = w => { const h = compass(), th = h !== null && north !== null && sign ? north + sign * h : a.th, m = (a.th + turnTo(th - a.th) / 2) * RAD, o = L.back({x:a.x + (w + 60) * Math.cos(m), y:a.y + (w + 60) * Math.sin(m)}); return out0 && plan.banned(o.x, o.y, 130) ? null : s1(w); }; } } if ((kind === 'G' || kind === 'D' && value > 120) && now().front > 250) { if (await bulkAhead()) return {went:0, why:'near'}; if (quit) throw new Stop(); if (kind === 'G' && steer) { const s0 = steer; let hit1 = false; bulk = setInterval(() => { bulkAhead().then(y => { if (y) hit1 = true; }, () => {}); }, 950); steer = w => hit1 ? null : s0(w); } } let went1 = 0, r; const eye1 = setInterval(() => { const s = now(); if (s.moving && Math.abs(s.went) > Math.abs(went1)) went1 = s.went; }, 40);
  try { r = await kit().rove(kind, value, kind === 'G' ? steer : undefined); } catch (e) { // 갑자기 세웠다. 허브가 마지막으로 알린 거리와 나침반으로 자리를 이어 적는다
    clearInterval(eye1); await sleep(300); const h1 = compass(), D = kind !== 'T', did = D ? Math.hypot(p.x - a.x, p.y - a.y) : Math.abs(p.th - a.th), left = did < Math.abs(went1) - (D ? 30 : 5); // 이미 적은 만큼은 더하지 않는다
    if (D && left) { p.x += went1 * Math.cos(a.th * RAD); p.y += went1 * Math.sin(a.th * RAD); } if (h1 !== null && sign && north !== null) p.th = north + sign * h1; else if (!D && left) p.th += went1;
    throw e;
  } finally { clearInterval(eye1); clearInterval(bulk); } if (kind === 'G') kind = 'D'; if (kind === 'D' && r) { strides.push({at:Date.now(), x:a.x, y:a.y, went:r.went}); if (strides.length > 14) strides.shift(); }
  if (kind === 'D' && value > 0 && r.why === 'ok' && !r.freed && r.went > 200) { // 바퀴는 굴렀는데 앞 거리가 그대로면 헛돈 것(12/25 14:12 실물: 2.5m를 굴렀는데 제자리)
    await settled(); const f1 = now().front, h1 = compass(); if (f0 < 1850 && f1 < 1850 && f0 > 60 && Math.abs(f0 - f1) < r.went * .2 && (h0 === null || h1 === null || Math.abs(h1 - h0) < 6)) { log(`헛돈 것 같음: ${Math.round(r.went / 10)}cm 굴렀는데 앞은 ${Math.round(f0 / 10)}→${Math.round(f1 / 10)}cm`); idle2 ||= {x:a.x, y:a.y, n:0}; if (++idle2.n > 1) { p.x = idle2.x; p.y = idle2.y; idle2 = 0; idled = 2; r.went = 0; r.why = 'stuck'; } } else idle2 = 0;
  }
  if (kind === 'D' && Math.abs(r.went) > 200) wiggled = 0;
  if (Math.abs(r.went) > 15) rolled = true; else if (!good(r.why)) { failed = r.why; log(`바퀴 ${kind}${Math.round(value)}: ${r.why}`); }
  if (h0 !== null) {
    await settled(); const h1 = compass();
    if (h1 !== null && kind === 'T' && Math.abs(r.went) > 60 && Math.abs(h1 - h0) > 40) { const to = Math.sign(h1 - h0) * Math.sign(r.went); if (to !== sign) { sign = to; north = null; } }
    if (h1 !== null && sign && north !== null) {
      p.th = north + sign * h1;
      if (kind === 'D' && !r.freed) { const m = (a.th + p.th) / 2 * RAD; p.x = a.x + r.went * Math.cos(m); p.y = a.y + r.went * Math.sin(m); }
    } else setNorth();
  }
  if (kind === 'T') spun += Math.abs(r.went); if (!spunAt || Math.hypot(p.x - spunAt.x, p.y - spunAt.y) > 250) { spun = 0; spunAt = {x:p.x, y:p.y}; }
  if (kind === 'D') { map.been(a, r.at || p); if (r.at) map.been(r.at, p); }
  if (r.why === 'stop') throw new Stop();
  if (r.freed && r.why === 'near') { map?.ahead(r.at || p, 330, STUCK); log('걸렸다가 빠져나옴' + (r.moved ? ', 트인 쪽으로 옮김' : '')); jammedAt(); return r; } // r.at: rove 가 20cm쯤 물러났던 자리. 그 뒤에 둘러보고 트인 쪽으로 옮겨 섰을 수 있다
  if (r.why === 'near') { const f = EYE + 60 + clamp(now().front, 60, 260), x = p.x + f * Math.cos(p.th * RAD), y = p.y + f * Math.sin(p.th * RAD), c = map.at(x, y); if (c >= 0 && map.mark[c] & BEEN && map.made < Date.now() - 600e3) wonder('what', x, y); }
  if (r.why === 'near') map.ahead(p, EYE + 15 + clamp(now().front, 60, 260), 0);
  if (r.why === 'edge' && kind === 'T' && now().floor > 20) { log(`돌다가 바닥 끝으로 잘못 읽음, 밝기 ${now().floor}`); r.why = 'ok'; } // 12/25 실물: 멈춘 자리는 밝기 53, 기준 6
  if (r.why === 'edge') {
    map.ahead(p, 165, EDGE); sawEdge(p); log(`바닥 끝, 밝기 ${now().floor}`); const b = {...p}; const q = await kit().rove('D', -100); map.been(b, p);
    if (Date.now() - edgeSaid > 60000) { edgeSaid = Date.now(); say('edge'); }
    if (q.why === 'stuck') return q;
  }
  if (kind === 'T' && r.why === 'ok' && Math.abs(value) > 25 && Math.abs(r.went) < 4 && h0 !== null) { log('돌라고 했는데 몸이 안 돎'); r.why = 'stuck'; } // 12/25 14:13 실물
  if (soft && (r.why === 'stuck' || r.why === 'slip')) return r; // 갇힘 탈출 중에는 스스로 다음 수를 고른다
  if (r.why === 'stuck') { map?.ahead(p, 130, STUCK); log('걸림'); if (!trap) trap = {x:p.x, y:p.y, tries:0, bad:[]}; else if (++trap.stuck > 6) { trap.stuck = 0; help = true; task = null; if (!errand?.seek && !errand?.out) errand = null; /* 방 찾아가기는 걸려도 잊지 않는다 */ say('stuck'); robotFace.failed?.('걸려서 못 빠져나왔어요'); } trap.stuck ||= 0; throw new Stop(); }
  if (r.why === 'slip' || r.why === 'wrong') {                // 헛돌았거나 한쪽 바퀴가 거꾸로 돌아 몸이 돌았다. 한 번은 자리를 다시 재고 이어 가고, 거듭되면 도움을 청한다
    unsure = true; log(r.why === 'slip' ? '헛돎' : '몸이 돎'); if (++odd < 2) throw new Stop();
    odd = 0; help = true; task = null; if (!errand?.seek && !errand?.out) errand = null; if (r.why === 'slip') { map.ahead(p, 130, STUCK); say('stuck'); robotFace.failed?.('바퀴가 헛돌아서 멈췄어요'); } else { robotFace.say(kit().trouble('wrong'), true); robotFace.failed?.('몸이 자꾸 돌아서 멈췄어요'); }
    throw new Stop();
  }
  if (kind === 'D' && Math.abs(r.went) > 60) odd = 0;
  if (['link', 'none', 'empty', 'head'].includes(r.why)) throw new Stop();
  return r;
}
/* 다니라고 했는데 20초가 지나도 바퀴가 한 번도 안 굴렀으면 까닭을 말한다. 아무 말 없이 서 있지 않게 */
let arrivedAt = null, helpAt = 0, wiggled = 0, rolled = false, stillTold = false, failed = '';
function whyStill() {
  if (rolled || stillTold || Date.now() - urged < 20000 || Date.now() - urged > 180000 || voiced() || document.hidden) return;
  const k = kit(), open = isOpen;
  const why = state === 'busy' ? open('who') ? '얼굴 등록 창이 열려 있어서 못 가요. 창을 닫아 줘요!' : open('carset') ? '탐사차 창이 열려 있어서 못 가요. 창을 닫아 줘요!' : '다른 일을 하는 중이라 아직 못 가요.'
    : state === 'talk' ? '말소리가 계속 들려서 기다리고 있어요. 조용해지면 바로 갈게요!' : state === 'lift' ? '제가 들려 있는 것 같아요. 바닥에 내려놔 줘요!' : state === 'low' ? '허브 배터리가 적어서 바퀴를 쉬고 있어요. 충전해 줄래요?'
    : state === 'off' ? '탐사차랑 연결이 끊겨서 못 가요. 다시 이어 줘요!' : state ? '' : failed === 'head' ? '고개가 정면으로 안 와서 바퀴를 못 굴려요. 고개를 봐 줄래요?' : failed === 'empty' ? '허브 배터리가 거의 없어서 바퀴를 못 굴려요. 충전해 줄래요?'
    : failed === 'none' || failed === 'link' ? '바퀴한테 가라고 했는데 대답이 없어요. 허브를 껐다 켜고 다시 이어 줄래요?' : '가려고 하는데 바퀴가 안 굴러가요. 바퀴를 봐 줄래요?';
  log(`20초 동안 못 감: ${state || '바퀴 ' + (failed || '모름')}`); stillTold = true; if (why) robotFace.say(why, true);
}
let chunkAt = 0, roost = null, nestTold = false, spun = 0, spunAt = null, dizzy = false;                   // 25cm도 못 가고 제자리에서 돈 각도. 다섯 바퀴면 가장 트인 쪽으로 무조건 나가 본다
let edgeSaid = 0, odd = 0;                                    // odd: 헛돌거나 몸이 돈 것이 거듭된 수
// 한 바퀴 돌며 재기. 새 허브 코드는 도는 동안의 각도를 알려 줘서 쉬지 않고 재고, 아니면 45도씩 멈춰서 잰다
async function turnRead(angle, take) {                       // 도는 동안 허브가 보내는 각도와 앞 거리를 받는다
  let at = now().at, over = false;
  const watch = setInterval(() => { const s = now(); if (over || s.at === at) return; at = s.at; if (s.moving && Math.abs(s.went) > 3) take(s.went, s.front); }, 25);
  try { return await step('T', angle); } finally { over = true; clearInterval(watch); }
}
// 처음 가는 쪽은 좌우도 살핀다. 정면만 재면 비스듬한 모서리와 가는 다리를 놓쳐 옆구리가 닿는다
async function peek() {
  const p = kit().pos, mid = p.th;
  const wide = careful(p) ? PEEK : 25;
  for (const a of [wide, -2 * wide, wide]) {
    const base = p.th, r = await turnRead(a, (went, far) => { if (Math.abs(turnTo(base + went - mid)) <= SEE) map.beam(p, base + went, far); }); if (r.why === 'edge') return false;
    
  }
  return true;
}
const known = (p, to) => { const n = Math.ceil(Math.min(400, Math.hypot(to.x - p.x, to.y - p.y)) / 40), a = Math.atan2(to.y - p.y, to.x - p.x); for (let i = 1; i <= n; i++) { const c = map.at(p.x + i * 40 * Math.cos(a), p.y + i * 40 * Math.sin(a)); if (c >= 0 && !(map.mark[c] & BEEN)) return false; } return true; };
let spinWay = -1, glanceWay = 1;                             // 도는 쪽을 따로 번갈아야 자이로 오차가 한쪽으로 쌓이지 않는다
/* 바닥 끝(턱)을 본 적이 있는 곳 가까이에서는 조심조심, 아니면 성큼성큼 간다 */
/* 한 번만 본 바닥 끝은 어두운 무늬나 깔개일 수도 있다(12/24 실물: 한 번 본 뒤 1.5m 안에서 10cm씩만 갔다). 60cm 안에서만 조심하고, 가까이서 두 번 넘게 본 것만 1m 안에서 조심한다 */
const careful = p => {
  const c0 = map.at(p.x, p.y); if (c0 < 0) return true; if ((map.edges || []).some(e => e.n > 1 && Math.hypot(e.x - p.x, e.y - p.y) < 1000)) return true;
  const n = Math.ceil(600 / CELL); for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) if (map.mark[c0 + j * N + i] & EDGE) return true; return false;
};
const sawEdge = p => { const x = Math.round(p.x + 165 * Math.cos(p.th * RAD)), y = Math.round(p.y + 165 * Math.sin(p.th * RAD)), old = (map.edges ||= []).find(e => Math.hypot(e.x - x, e.y - y) < 500); if (old) old.n++; else map.edges.push({x, y, n:1}); map.edges = map.edges.slice(-60); };
const PEEK = 75, STEP = 100, SEE = 40;                       // 처음 가는 바닥은 좌우를 넓게 살피고 10cm씩만 간다(턱과 나란히 가다 옆 바퀴가 빠지는 일을 막는다). 거리는 앞쪽 40도 안만 적는다
async function around360() {
  const p = kit().pos, beams = [], from = p.th; spinWay = -spinWay; // 늘 한쪽으로만 돌면 자이로의 작은 오차가 쌓이므로 번갈아 돈다
  if (kit().hasFloor || now().went !== undefined) {
    for (let half = 0; half < 2; half++) {
      const base = p.th, r = await turnRead(180 * spinWay, (went, far) => beams.push({a:turnTo(base - from + went), far}));
      if (r.why === 'edge') break;
    }
  } else for (let i = 0; i < 8; i++) { beams.push({a:turnTo(p.th - from), far:await kit().room()}); if ((await step('T', 45 * spinWay)).why === 'edge') break; }
  return {beams, from};
}
async function look() {                                      // 재고, 어긋난 자리를 고치고, 지도에 적기
  const h = compass(), facing = !placed && north !== null && sign && h !== null ? north + sign * h : null; if (!placed) north = null;
  const p = kit().pos, {beams, from} = await around360(), was = {x:p.x, y:p.y, th:from};
  if (!placed) {
    const old = map && map.size() > .5; let seen = null;
    if (old && Date.now() - (map.saved || 0) < 12 * 3600e3) { // 앱을 다시 열었을 뿐이면 마지막 자리 그대로다. 잰 거리가 그 자리와 잘 맞으면 사진을 살피지 않고 바로 잇는다
      const l = JSON.parse(read('dugiLast') || 'null'), q = map.settle(beams, l?.made === map.made ? l : map.last, 2); log(`마지막 자리와 맞는 정도 ${q ? q.score.toFixed(2) : '낮음'}`); if (q && q.score > SAME) seen = q;
    }
    if (seen) { Object.assign(p, {x:seen.x, y:seen.y, th:p.th - from + seen.th}); log(`지도에서 자리 찾음 ${seen.score.toFixed(2)}`); say('found'); adrift = false; }
    else {
      if (old) { if (map.size() > (map.rooms.length ? 3 : 6)) putShelf(map); adrift = true; askedLost = 0; log('모르는 곳. 새로 그리며 묻기'); }
      fresh(); Object.assign(p, {x:0, y:0, th:p.th - from}); outing = 2;
    }
    placed = true; unsure = false; tried = []; kit().newTrail();
    Object.assign(was, {x:p.x, y:p.y, th:seen ? seen.th : 0});
  } else {
    // 자이로와 바퀴가 대개 더 정확하다. 갑자기 멈췄거나 지도와 전혀 안 맞을 때만 고친다(가짜 집에서 늘 고치면 어긋남이 두 배였다)
    const seen = map.settle(beams, was, unsure ? 2 : 1), fix = seen && (unsure || seen.was < .35 && seen.score > .6) ? seen : null;
    if (fix) { log(`자리 고침 ${Math.round(Math.hypot(fix.x - was.x, fix.y - was.y) / 10)}cm ${Math.round(fix.th - was.th)}° (${fix.was.toFixed(2)}→${fix.score.toFixed(2)})`); p.x = fix.x; p.y = fix.y; p.th += fix.th - was.th; Object.assign(was, {x:fix.x, y:fix.y, th:fix.th}); kit().newTrail(); }
    unsure = false;
  }
  setNorth();
  for (const b of beams) map.beam(was, was.th + b.a, b.far);
  map.been(was, was); lookedAt = {x:p.x, y:p.y}; beams1 = {beams, x:was.x, y:was.y, th:was.th};
  if (await escape(beams, was.th, dizzy)) { lookedAt = null; save(); draw(); return; }
  if (!glanced(p) && !(!map.rooms.length && Date.now() - map.made < 90000)) { /* 새 지도로 막 나선 1분 반은 사진 살피기를 미루고 먼저 간다 */ const eyes = beams1.eyes = await glance(map); const back = adrift && await rejoin(); if (!back) learnRoom(eyes); const r = !adrift && !back && /* 막 돌아왔으면 본 자리의 기준이 다르다 */ map.roomAt(p, 2500); if (r && !map.through(p, r.x, r.y)) keepLooks(r.name, eyes.looks); }
  if (map.size() > 1) wonder('where', p.x, p.y); save(); draw();
}
/* 한 번에 길게 쭉(12/24 사용자 "한번에 길게 쭉 가면 좋겠어", "범위를 넓히면 한번에 직진하는 거리도 같이 늘게"): 가장 멀리 트이고 덜 다닌 쪽으로 돌아,
   앞 센서가 막힐 때까지 간다. 한 번의 한도는 다니는 반경과 같다(처음 5m, 반경이 늘면 함께). 새 장소에서는 재고 살피기보다 먼저 한다 */
let outing = 0, long1 = false;
async function dash(least) {
  const p = kit().pos, most = reach(), pick = () => { let best = null;
  for (let a = 0; a < 360; a += 15) {
    const rays = [-12, 0, 12].map(d => map.ray(p.x, p.y, p.th + a + d, most)), far = Math.min(...rays.map(q => q.wall ? q.far : Math.max(q.far, 2000)));
    if (far < least) continue;
    let old = 0, n = 0; for (let t = 300; t < far; t += 100, n++) { const c = map.at(p.x + t * Math.cos((p.th + a) * RAD), p.y + t * Math.sin((p.th + a) * RAD)); if (c >= 0 && map.mark[c] & BEEN) old++; }
    const legs = (map.legs || []).some(z => { const d = farFrom(z), o = Math.abs(turnTo(Math.atan2(z.y - p.y, z.x - p.x) / RAD - p.th - a)); return d > 500 && d < far + 300 && o < 90 && d * Math.sin(o * RAD) < 550; });
    const v = (far * (1 - .7 * old / Math.max(1, n)) - Math.abs(turnTo(a)) * 3) * (legs ? .3 : 1);
    if (!best || v > best.v) best = {a:turnTo(a), far, v};
  }
  return best; };
  let best = pick(); if (!best) return false;
  for (let n = 0; ; n++) {                                   // 돌아서 보니 막혔으면 그 자리에서 그다음으로 트인 쪽을 고른다. 세 번까지
    log(`길게 쭉: ${Math.round(best.a)}° ${Math.round(best.far / 10)}cm`);
    if (Math.abs(best.a) > 6) { const base = p.th; await turnRead(best.a, (went, f) => map.beam(p, base + went, f)); }
    await settled(); if (now().front >= 800) break; map.beam(p, p.th, now().front);
    if (n >= 2 || !(best = pick())) { log(`길게 쭉 그만: 앞 ${Math.round(now().front / 10)}cm`); return false; }
  }
  const from = {...p}, th = p.th * RAD; let end = ''; stopWhy = '';
  for (let i = 0; i < 3; i++) {                              // 잠깐 끊겨도 앞이 트였으면 이어 간다
    const left = most - Math.hypot(p.x - from.x, p.y - from.y); if (left < 400 || careful(p)) break;
    await settled(); if (now().front < 600) break;
    const r = await drive({x:p.x + left * Math.cos(th), y:p.y + left * Math.sin(th)}); draw(); save(); end = r.freed ? '걸림' : r.why === 'edge' ? '바닥 끝' : ''; if (r.freed || Math.abs(r.went) < 100) break;
  }
  const gone = Math.hypot(p.x - from.x, p.y - from.y); log(`길게 쭉 끝: ${Math.round(gone / 10)}cm, ${stopWhy || end || '앞이 가까움'}, 앞 ${Math.round(now().front / 10)}cm`);
  return gone > 300;
}
/* 문짝 뒤처럼 옆이 좁은 구석이면 더 재지 않고 가장 트인 쪽으로 곧장 나온다. 나왔으면 true */
async function escape(beams, base, force) {
  const by = Array(36).fill(null); for (const b of beams) { const i = Math.round(((b.a % 360) + 360) % 360 / 10) % 36; by[i] = Math.min(by[i] ?? 9999, b.far); }
  const got = by.filter(f => f !== null); if (got.length < 20 || !force && got.filter(f => f < 320).length < got.length * .4) return false;
  // 트인 쪽이 가장 넓게 이어진 곳의 가운데로 간다. 구석의 모서리는 소리가 되돌아오지 않아 트인 것처럼 보이지만 폭이 좁다
  const open = i => { const f = by[(i + 72) % 36]; return f === null || f > 700; }; let a = 0, b = -1;
  for (let i = 0; i < 36; i++) if (open(i) && !open(i - 1)) { let e = i; while (e - i < 35 && open(e + 1)) e++; if (e - i > b - a) { a = i; b = e; } }
  if (b - a < 2) return false;
  const p = kit().pos, out = {...p}; log(`좁은 구석: 트인 쪽 ${(a + b) * 5}°로 나가기`);
  await step('T', turnTo(base + (a + b) * 5 - p.th));
  for (let i = 0; i < 3; i++) { await settled(); const f = await kit().room(); map.beam(p, p.th, f); if (f < 350) break; const r = await step('D', careful(p) ? STEP : clamp(f - 250, 100, 300)); if (r.why !== 'ok') break; }
  return Math.hypot(p.x - out.x, p.y - out.y) > 150;
}
/* 갇힘 탈출(12/24 사용자 "갇힘 이나 막힘이 감지될때 탈출하는 것이 약하네"). 점점 세게 한다:
   들어온 길을 거꾸로 길게 물러나기 → 한 바퀴 재기 → 트인 쪽부터 차례로 나가 보기. 가다 걸린 쪽은 적어 두고 다시 고르지 않는다. 60cm 벗어나면 성공 */
let trap = null, jam2 = [];                                  // trap: {x, y, tries, bad: [가 봤다가 막힌 방향]}
function jammedAt() {                                        // 걸릴 때마다. 1분 안에 가까이에서 두 번째면 갇힌 것이다
  const p = kit().pos, t = Date.now(); jam2 = jam2.filter(j => t - j.at < 60000); const near = jam2.some(j => Math.hypot(j.x - p.x, j.y - p.y) < 700); jam2.push({x:p.x, y:p.y, at:t});
  if (near && !trap) { trap = {x:p.x, y:p.y, tries:0, bad:[]}; log('같은 데서 또 걸림'); }
}
async function reverse(most) {                               // 뒤 센서가 없으니 지나온 바닥으로만. 갇힌 채 켜졌으면 30cm까지
  const p = kit().pos; let gone = 0;
  while (gone < most) {
    const c = map.at(p.x - 170 * Math.cos(p.th * RAD), p.y - 170 * Math.sin(p.th * RAD)), was = c >= 0 && map.mark[c] & BEEN; if (c >= 0 && map.mark[c] & EDGE || !was && (gone >= (trap?.tries > 1 ? 750 : 300) || careful(p))) break;
    const a = {...p}, r = await kit().rove('D', -150); map.been(a, p); gone += Math.abs(r.went); if (r.why === 'stop') throw new Stop(); if (Math.abs(r.went) < 100) break;
  }
  return gone;
}
/* 몸을 돌릴 자리도 없을 때: 뒤로, 조금 틀기, 앞으로를 섞는다. 잘 움직이는 것은 거듭하고, 막히면 다른 것으로 바꾼다(좁은 데서 차를 빼듯이) */
async function shuffle(out, to = null) {                      // to: 나갈 방향. 모르면 한쪽씩 해 본다
  const p = kit().pos, from = {...p}, k = kit(); let way = trap.tries % 2 ? 1 : -1, idle = 0, spin = 0;
  if (k.canNear) k.tell('Q110');                             // 새 허브 코드면 앞 11cm까지 다가가며 뺀다(보통은 22cm에서 선다)
  const move = async (kind, v) => { const a = {...p}, r = await step(kind, v), done1 = kind === 'T' ? Math.abs(turnTo(p.th - a.th)) : Math.hypot(p.x - a.x, p.y - a.y); return done1 > (kind === 'T' ? 6 : 12) ? done1 : 0; };
  const back = async mm => { const c = map.at(p.x - 170 * Math.cos(p.th * RAD), p.y - 170 * Math.sin(p.th * RAD)); return c >= 0 && map.mark[c] & EDGE ? 0 : move('D', -mm); };
  try {
    for (let n = 0; n < 24 && !out() && idle < 8; n++) {
      if (to !== null) { const e = turnTo(to - p.th); if (Math.abs(e) < 10) { if (await move('D', clamp(now().front - 150, 60, 400))) { idle = 0; continue; } } else way = Math.sign(e); }
      let ok = await move('T', way * (to === null ? 30 : clamp(Math.abs(turnTo(to - p.th)), 10, 30)));
      if (ok) spin += ok; else ok = await back(60) || (now().front > (k.canNear ? 150 : 260) ? await move('D', 50) : 0);
      if (!ok) { ok = await move('T', -way * 20); if (to === null || idle > 3) { way = -way; if (idle > 3) to = null; } }
      if (to === null && spin > 90) { spin = 0; await move('D', clamp(now().front - 200, 60, 300)) || await back(150); }
      idle = ok ? Math.max(0, idle - 1) : idle + 1;
    }
  } finally { if (k.canNear) k.tell('Q220'); }
  log(`비비고 나오기: ${Math.round(Math.hypot(p.x - from.x, p.y - from.y) / 10)}cm ${Math.round(turnTo(p.th - from.th))}°`);
}
/* ── 사진으로 나갈 쪽 고르기 ── (12/24 사용자 "막혔거나 갇혔을때 주변을 사진찍어보고 어디로 가야하는지 파악하게")
   폰 안에서만 한다. 달려 본 바닥의 빛깔을 외워 두었다가, 사진 아래쪽에서 위로 그 빛깔이 어디까지 이어지는지 본다.
   가구 다리처럼 거리 센서가 놓치는 가는 것도 바닥을 끊으므로 막힌 것으로 보인다 */
let tones = [], toneAt = 0;                                  // 달려 본 바닥의 빛깔 [r, g, b]
const HIGH = 150;                                            // 카메라 높이(mm) 어림
const shade = c => { const k = 96 / c.width, d = document.createElement('canvas'); d.width = 96; d.height = Math.max(8, Math.round(c.height * k)); const g = d.getContext('2d', {willReadFrequently:true}); g.drawImage(c, 0, 0, d.width, d.height); return {w:d.width, h:d.height, px:g.getImageData(0, 0, d.width, d.height).data}; };
const patch = (s, x0, x1, y0, y1) => { const n = [[], [], []]; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) for (let i = 0; i < 3; i++) n[i].push(s.px[(y * s.w + x) * 4 + i]); return n.map(q => q.sort((a, b) => a - b)[q.length >> 1]); };
// 밝기는 그늘 때문에 달라지므로 넉넉히, 빛깔은 빠듯하게 견준다
const alike1 = (a, b) => { const la = a[0] + a[1] + a[2] + 30, lb = b[0] + b[1] + b[2] + 30, k = la / lb; return k > .55 && k < 1.6 && Math.abs(a[0] / la - b[0] / lb) + Math.abs(a[1] / la - b[1] / lb) + Math.abs(a[2] / la - b[2] / lb) < .07 && Math.abs(la - lb) < 190; };
function learnFloor() {                                      // 앞이 멀리 트인 채 달리는 중이면 화면 아래 가운데는 바닥이다
  if (!kit().copyOf || !kit().eyes || Date.now() - toneAt < 4000 || now().front < ((now().nod || 0) > 5 ? 1700 : 1200) || Math.abs(now().pan) > 5) return; toneAt = Date.now();
  try { const s = shade(kit().copyOf(192)), t = patch(s, s.w * .35 | 0, s.w * .65 | 0, s.h * .86 | 0, s.h); if (t[0] + t[1] + t[2] < 60) return; const i = tones.findIndex(q => alike1(q, t)); if (i >= 0) tones.splice(i, 1); tones.push(t); tones = tones.slice(-6); } catch (e) {}
}
function floorSight(c, lens) {                               // [{a: 왼쪽이 + 인 각도, far: 바닥이 이어진 거리 어림 mm}]. 너무 어두우면 null
  const s = shade(c), most = Math.max(s.w, s.h) * lens, mid = s.h / 2, own = patch(s, s.w * .3 | 0, s.w * .7 | 0, s.h * .92 | 0, s.h), known1 = tones.length ? tones : [own]; if (own[0] + own[1] + own[2] < 45 && !tones.length) return null;
  const out = [];
  for (let x = 1; x < s.w - 1; x++) {
    let y = s.h - 1, miss = 0, top = s.h;
    for (; y > mid; y--) { const i = (y * s.w + x) * 4, q = [s.px[i], s.px[i + 1], s.px[i + 2]]; if (known1.some(t => alike1(q, t))) { top = y; miss = 0; } else if (++miss > 2) break; }
    out.push({a:-Math.atan((x + .5 - s.w / 2) / most) / RAD, far:top >= s.h - 1 ? 0 : Math.min(3000, HIGH * most / Math.max(1, top - mid))});
  }
  return out;
}
async function photos(ask) {                                 // 고개를 왼쪽, 가운데, 오른쪽으로 돌려 찍고 24방향마다 {far} 로. 사람이 보이면 밖으로는 안 보낸다
  const k = kit(), p = k.pos, far = [], shots = [], turned = []; let folk = false; if (!k.floorView && (!k.copyOf || !k.eyes)) return null;
  try {                                                      // 고개가 걸려 덜 돌아갈 수 있으니 시킨 각도가 아니라 실제 각도(now().pan)로 적는다
    for (const pan of [45, 0, -45]) {
      if (quit) throw new Stop(); await k.headTo(pan, 0); await k.ready(250); const c = k.floorView ? null : k.copyOf(512), cols = k.floorView ? k.floorView() : floorSight(c, k.LENS); if (!cols) continue;
      for (const q of cols) { const th = p.th + now().pan + q.a; far.push({th, far:q.far}); }
      if (ask && c) { shots.push(c); turned.push(now().pan); if ((await k.detect()).some(d => d.k === 'person' && d.score > .3)) folk = true; }
    }
  } finally { if (!quit) await k.headTo(0, carry()); }
  if (!far.length) return null;
  const at = th => { const n = far.filter(q => Math.abs(turnTo(q.th - th)) < 13).map(q => q.far).sort((a, b) => a - b); return n.length < 4 ? null : n[n.length * .1 | 0]; }; // 몸 너비만큼에서 가장 가까이 막힌 곳
  let said = null;
  if (ask && shots.length === 3 && !folk && k.askWhat) {     // 그래도 못 나올 때만. 세 장을 한 장으로 이어 한 번만 묻는다
    const w = shots[0].width, h = shots[0].height, c = document.createElement('canvas'), net = new AbortController(); c.width = w * 3 + 20; c.height = h; const g = c.getContext('2d'); g.fillStyle = '#f0f'; g.fillRect(0, 0, c.width, h); shots.forEach((q, i) => g.drawImage(q, i * (w + 10), 0));
    const q = k.askWhat(c, net, '바닥을 달리는 너비 20센티 작은 로봇이 갇혔어. 사진 세 칸은 로봇이 왼쪽, 가운데, 오른쪽을 차례로 본 거야. 바닥이 이어져 있어 빠져나갈 수 있는 칸이 어디인지 왼쪽, 가운데, 오른쪽 가운데 한 낱말로만 답해. 셋 다 막혔으면 뒤라고 답해.');
    if (q) { for (const from = Date.now(); q.said === null && Date.now() - from < 7000;) await k.pause(60); net.abort(); const m = /왼쪽|가운데|오른쪽|뒤/.exec(q.said || ''); if (m) { said = p.th + {왼쪽:turned[0], 가운데:turned[1], 오른쪽:turned[2], 뒤:180}[m[0]]; log(`사진을 보고: ${m[0]}으로`.replace('뒤으로', '뒤로').replace('가운데으로', '가운데로')); } }
  }
  return {at, said};
}
let askedAt = [];
const eyed = (view, th) => { const f = view.at(th); return (f === null ? 0 : f < 450 ? -1200 : Math.min(f, 1500) * .8) + (view.said !== null && Math.abs(turnTo(view.said - th)) < 25 ? 2500 : 0); };
async function breakout() {
  const p = kit().pos, t = trap; t.tries++; const out = () => Math.hypot(p.x - t.x, p.y - t.y) > 600;
  if (t.tries > 1 && t.tries % 3 === 0) t.bad = [];
  soft = true;
  try {
    const back = await reverse(300 * Math.min(3, t.tries)); log(`갇힘 탈출 ${t.tries}: 뒤로 ${Math.round(back / 10)}cm`);
    if (!out() || t.tries > 1) {
      const by = Array(24).fill(null); let from = p.th, base = p.th, seen = 0;
      for (const turn of [180, 180]) { base = p.th; const r = await turnRead(turn * spinWay, (went, far) => { const i = Math.round((((base - from + went) % 360) + 360) % 360 / 15) % 24; by[i] = Math.min(by[i] ?? 9999, far); map.beam(p, base + went, far); }); seen += Math.abs(r.went); if (r.why !== 'ok') break; }
      spinWay = -spinWay;
      const mayAsk = t.tries >= 3 && t.tries % 3 === 0 && (askedAt = askedAt.filter(a => Date.now() - a < 600000)).length < 3; if (mayAsk) askedAt.push(Date.now()); // 10분에 세 번까지
      const view = await photos(mayAsk), tell1 = []; if (view) { for (const a of [60, 45, 30, 15, 0, -15, -30, -45, -60]) { const f = view.at(p.th + a); if (f !== null) tell1.push(`${a}°:${Math.round(f / 10)}`); } log('사진으로 본 바닥 ' + tell1.join(' ')); }
      if (seen < 200) {                                      // 돌 자리도 없다. 사진과 잰 거리로 가장 트인 쪽을 향해 비빈다
        let to = null, top = 600; for (let i = 0; i < 24; i++) { const th = from + i * 15, f = view?.at(th) ?? by[i] ?? 0; if (f > top && !t.bad.some(b => Math.abs(turnTo(b - th)) < 20)) { top = f; to = th; } }
        if (view?.said !== null && view) to = view.said; await shuffle(out, to); if (to !== null && !out()) t.bad.push(to);
      }
      else for (let n = 0; n < 5 && !out(); n++) {
        let best = null;
        for (let i = 0; i < 24; i++) {
          const far = Math.min(by[i] ?? 0, 1500), side = Math.min(by[(i + 1) % 24] ?? far, by[(i + 23) % 24] ?? far, 1500), th = from + i * 15; if (far < 400 || t.bad.some(b => Math.abs(turnTo(b - th)) < 20)) continue;
          const c = map.at(p.x + 300 * Math.cos(th * RAD), p.y + 300 * Math.sin(th * RAD)); if (c >= 0 && map.mark[c] & EDGE) continue;
          const v = far + side + (c >= 0 && map.mark[c] & BEEN ? 500 : 0) - (c >= 0 && map.mark[c] & STUCK ? 800 : 0) - Math.abs(turnTo(th - p.th)) * 2 + (view ? eyed(view, th) : 0);
          if (!best || v > best.v) best = {v, th};
        }
        if (!best) { t.bad = []; await shuffle(out); break; }
        log(`이쪽으로 나가 보기 ${Math.round(turnTo(best.th - p.th))}°`); const at0 = {...p}; let hit = false;
        if (Math.abs(turnTo(best.th - p.th)) > 5) { const r = await step('T', turnTo(best.th - p.th)); if (Math.abs(turnTo(best.th - p.th)) > 25) { await shuffle(out, best.th); if (!out()) t.bad.push(best.th); if (n > 1) break; continue; } }
        for (let k = 0; k < 3 && !out(); k++) { await settled(); const f = now().front; if (f < 330) { hit = true; break; } const r = await step('D', careful(p) ? STEP : clamp(f - 230, 100, 400)); if (r.freed || r.why !== 'ok') { hit = true; break; } }
        if (hit || Math.hypot(p.x - at0.x, p.y - at0.y) < 200) t.bad.push(best.th);
      }
    }
  } finally { soft = false; }
  const ok = out(); log(ok ? '빠져나옴' : '아직 갇혀 있음'); if (ok) { trap = null; jam2 = []; roost = null; tried = []; lookedAt = null; outing = 1; } else if (t.tries % 6 === 0) { help = true; say('stuck'); }
  draw(); save();
}
let adrift = false, askedLost = 0, beams1 = null;             // adrift: 어디인지 몰라 새로 그리는 중
// 선반까지 뒤져 자리를 찾는다. name: 들은 방 이름. 물건으로 방을 알 때도 그 방만 본다. 찾으면 그 지도로 바꾼다
async function recall(beams, eyes = [], facing = null, name = '') {
  let best = null; const see = eyes.filter(e => BIG[e.k][3] >= .5).map(e => ({k:e.k, tint:e.tint, angle:e.angle, w:BIG[e.k][3]})), guess = name || voteOf(eyes);
  for (const m of [...(map && !adrift ? [map] : []), ...maps()]) {
    await sleep(0); const rooms = guess ? m.rooms.filter(r => sameRoom(r.name, guess)) : null; if (guess && !rooms.length) continue;
    const q = m.locate(beams, {facing:m === map ? facing : null, around:rooms, eyes:see, seen:looks.filter(l => l.m === m.made).map(l => ({x:l.x, y:l.y, th:l.th, like:(eyes.looks || []).map(f => ({a:f.a, v:alike(l.e, f.e)}))}))}); log('자리 찾기 ' + (m.tale || '잰 것이 적음') + (q ? '' : ' 모르겠음'));
    if (q && !name) { const r = m.roomAt(q, 2000), like = r && likeness(r.name, eyes.looks); if (typeof like === 'number' && like < .35) { log(`${r.name}과 모습이 달라요 ${like.toFixed(2)}`); continue; } }
    if (q && (!best || q.rank > best.q.rank)) best = {m, q};
  }
  if (!best) return null;
  if (best.m !== map) { if (map && !adrift && map.size() > .5) putShelf(map); map = best.m; takeShelf(map); done = false; log('옛 지도를 다시 꺼냄'); }
  return best.q;
}
// 헤매던 중에 방 이름을 알게 되면 옛 지도에서 찾아본다
async function rejoin(name = '') {
  if (!adrift || !beams1) return false;
  const was = beams1, p = kit().pos, q = await recall(was.beams, Object.assign((was.eyes || []).map(e => ({...e, angle:turnTo(e.angle - was.th)})), {looks:(was.eyes?.looks || []).map(f => ({...f, a:turnTo(f.th - was.th)}))}), null, name); if (!q) { log(`${name || '여기'}: 옛 지도에서 못 찾음`); return false; }
  const turn = q.th - was.th, dx = p.x - was.x, dy = p.y - was.y, c = Math.cos(turn * RAD), k = Math.sin(turn * RAD);
  Object.assign(p, {x:q.x + dx * c - dy * k, y:q.y + dx * k + dy * c, th:p.th + turn}); setNorth(); adrift = false; if (errand?.from) { const f = errand.from, ax = f.x - was.x, ay = f.y - was.y; errand.from = {x:q.x + ax * c - ay * k, y:q.y + ax * k + ay * c}; } // 옛 지도로 바뀌면 떠난 자리도 옮겨 적는다 tried = []; kit().newTrail(); lookedAt = null; save(true); draw(); log(`옛 지도로 돌아옴 ${q.score.toFixed(2)}`); return true;
}

/* ── 카메라 눈표 ──
   한 바퀴 잰 자리에서 고개와 몸을 돌려 여섯 장면을 폰 안에서 살피고, 아는 큰 물건을 지도에 적는다. 사진은 남기지도 보내지도 않는다.
   방마다 어떤 물건이 있는지는 사람이 말로 가르친 것을 폰에만 둔다(dugiHome). 여기에는 어느 집에나 맞는 것만 적는다 */
const BIG = {couch:['소파', /소파|쇼파/, 800, 1], bed:['침대', /침대/, 600, 1], refrigerator:['냉장고', /냉장고/, 1700, 1], sink:['싱크대', /싱크대|개수대|세면대/, 250, .5], oven:['오븐', /오븐/, 600, .8], microwave:['전자레인지', /전자\s*레인지/, 300, .6],
  toilet:['변기', /변기/, 700, 1], tv:['텔레비전', /텔레비전|티비|TV/i, 600, .8], 'dining table':['테이블', /테이블|식탁|책상|탁자/, 750, .4], chair:['의자', /의자/, 850, .2], 'potted plant':['화분', /화분/, 500, .4]}; // [부르는 말, 알아듣는 말, 대략 키(mm), 믿는 정도]
let home = {belong:[], hues:[]}; try { home = {...home, ...JSON.parse(read('dugiHome') || '{}')}; } catch (e) {}
const COMMON = [['couch', '거실'], ['refrigerator', '주방'], ['toilet', '화장실']];
const plain = n => (n || '').replace(/\s|님/g, '').replace(/^갱구당공공/, '휴').replace(/쇼파/g, '소파').replace(/부엌/, '주방').replace(/욕실/, '화장실');
const sameRoom = (a, b) => plain(a) === plain(b);
/* 방의 모습. 이름을 모르는 물건(메달 벽, 선반)도 모습으로는 구별할 수 있다. 이름을 아는 방에서 본 장면을 숫자 1천 개로 줄여 폰에만 남긴다. 사진으로 되돌릴 수 없다 */
let looks = []; try { looks = JSON.parse(read('dugiLooks') || '[]').map(q => ({...q, e:Uint8Array.from(atob(q.e), c => c.charCodeAt(0))})); } catch (e) {}
const alike = (a, b) => { let ab = 0, aa = 0, bb = 0; for (let i = 0; i < a.length; i++) { const x = a[i] << 24 >> 24, y = b[i] << 24 >> 24; ab += x * y; aa += x * x; bb += y * y; } return ab / Math.sqrt(aa * bb || 1); };
function keepLooks(name, list) {
  let more = 0; for (const f of list || []) { if (looks.some(q => sameRoom(q.room, name) && q.m === map.made && alike(q.e, f.e) > .93)) continue; looks.push({room:name, m:map.made, th:Math.round(turnTo(f.th)), x:Math.round(f.x), y:Math.round(f.y), e:f.e}); more++; }
  if (!more) return; const mine = looks.filter(q => sameRoom(q.room, name)); while (mine.length > 18) looks.splice(looks.indexOf(mine.shift()), 1);
  write('dugiLooks', JSON.stringify(looks.map(q => ({...q, e:btoa(String.fromCharCode(...q.e))})))); log(`${name} 모습 ${more}장 익힘`);
}
// 이 방과 닮은 정도: 가장 닮은 세 장면의 평균. 견줄 것이 모자라면 null
const likeness = (room, list) => { const mine = looks.filter(q => sameRoom(q.room, room)); if (mine.length < 4 || (list || []).length < 4) return null; const near = list.map(f => Math.max(...mine.map(q => alike(q.e, f.e)))).sort((a, b) => b - a); return (near[0] + near[1] + near[2]) / 3; };
function looksLike(list) {                                   // 여러 장면이 한 방과 뚜렷하게 닮았을 때만 그 방 이름. 두 방 넘게 알아야 견줄 수 있다
  const names = [...new Set(looks.map(q => q.room))]; if (names.length < 2 || (list || []).length < 4) return '';
  const all = names.map(room => ({room, score:likeness(room, list) ?? -1})).sort((a, b) => b.score - a.score);
  log('모습 견주기 ' + all.slice(0, 3).map(q => `${q.room} ${q.score.toFixed(2)}`).join(', ')); return all[0].score > .5 && all[0].score - all[1].score > .08 ? all[0].room : '';
}
const roomsOf = k => { const taught = home.belong.filter(b => b.k === k).map(b => b.room); return taught.length ? taught : COMMON.filter(c => c[0] === k).map(c => c[1]); };
const glanced = p => map.views?.some(v => Math.hypot(v.x - p.x, v.y - p.y) < (looks.filter(q => sameRoom(q.room, map.roomAt(p)?.name)).length < 12 ? 1200 : 1500) && Date.now() - v.at < DAY);
async function glance(m) {                                // m: 적을 지도. 없으면 보기만 한다. [{k, x, y, far, w, near}]
  const k = kit(), p = k.pos, out = [], looks = out.looks = []; if (!k.detect || !k.eyes) return out;
  try {
    for (let half = 0; half < 2; half++) {
      if (half) await step('T', 180 * (glanceWay = -glanceWay));
      for (const pan of [45, 0, -45]) {
        if (quit) throw new Stop();
        await k.headTo(pan, headLow ? 0 : 8); await k.ready(400); const e = k.feel ? await k.feel() : null; if (e) looks.push({e, th:p.th + now().pan, x:p.x, y:p.y}); // 조금만 들어 벽 위쪽도 들어오게 한다
        for (const d of await k.detect()) {
          const b = BIG[d.k]; if (!b || d.score < .45 || ['bed', 'couch'].includes(d.k) && !tallEnough(d, now().nod)) continue; // 바닥 깔개는 침대가 아니다
          const th = p.th + now().pan + d.angle, hit = m ? m.ray(p.x, p.y, th) : {wall:false}, far = hit.wall ? hit.far : clamp(d.far(b[2]), 400, 5000), x = p.x + far * Math.cos(th * RAD), y = p.y + far * Math.sin(th * RAD);
          const old = out.find(o => o.k === d.k && o.tint === d.tint && Math.hypot(o.x - x, o.y - y) < 900); if (old) { old.score = Math.max(old.score, d.score); continue; }
          out.push({k:d.k, tint:d.tint, x, y, angle:th, far, score:d.score, near:far < 3200 && !(m && m.through(p, x, y))});
        }
      }
    }
  } catch (e) { if (!(e instanceof Stop) || quit || help) throw e; log('사진 살피기를 다 못 하고 이어 감'); } finally { if (!quit) await k.headTo(0, carry()); } // 다 못 봤다고 처음부터 다시 돌면 제자리에서만 돈다
  if (out.length) log('본 것: ' + out.map(o => `${o.tint ? '노란 ' : ''}${BIG[o.k][0]} ${Math.round(o.far / 100) / 10}m${o.near ? '' : '(다른 방일 수도)'}`).join(', '));
  if (m) {
    m.views = [...(m.views || []).filter(v => Math.hypot(v.x - p.x, v.y - p.y) > 300), {x:Math.round(p.x), y:Math.round(p.y), at:Date.now()}].slice(-60);
    for (const o of out) { const s = m.sights.find(q => q.k === o.k && q.tint === o.tint && Math.hypot(q.x - o.x, q.y - o.y) < 900); if (s) { s.x += (o.x - s.x) / Math.min(5, ++s.n); s.y += (o.y - s.y) / Math.min(5, s.n); s.at = Date.now(); s.tall = 1; } else m.sights.push({k:o.k, tall:1, tint:o.tint, x:Math.round(o.x), y:Math.round(o.y), n:1, at:Date.now()}); }
    m.sights = m.sights.slice(-80);
  }
  return out;
}
// 본 물건으로 방 이름을 짐작한다. 한 방으로 모일 때만
function voteOf(eyes) {
  const sum = {}; for (const o of eyes || []) if (o.near && o.k !== 'bed') { /* 침대는 문을 지나 확인했을 때만 믿는다(hunt) */ const rooms = roomsOf(o.k); for (const r of rooms) sum[r] = Math.max(sum[r] || 0, 0) + BIG[o.k][3] / rooms.length; }
  const [a, b] = Object.entries(sum).sort((p, q) => q[1] - p[1]); return a && a[1] >= .8 && (!b || b[1] < a[1] * .6) ? a[0] : '';
}
function learnRoom(eyes) {                                   // 물건을 보고 방을 알았으면 지도에 적는다. 사람이 알려 준 이름이 먼저다
  const name = voteOf(eyes); if (!name) return; const p = kit().pos, k = eyes.find(o => o.near && roomsOf(o.k).includes(name)).k;
  nameHere(name, p, k);
}
function nameHere(name, p, k) {
  if (map.rooms.some(r => sameRoom(r.name, name)) || map.rooms.some(r => Math.hypot(r.x - p.x, r.y - p.y) < 1500)) return;
  map.rooms.push({name, x:Math.round(p.x), y:Math.round(p.y), by:'eyes'}); map.asks = map.asks.filter(a => a.kind !== 'where' || Math.hypot(a.x - p.x, a.y - p.y) > 2500); save(true); draw();
  log(`${BIG[k][0]}${el1(BIG[k][0])} 보고 ${name}인 줄 앎`); if (face() && !hushed()) robotFace.say(`${BIG[k][0]}${ga(BIG[k][0])} 보여요! 여기는 ${name}이군요!`, true);
}
const farFrom = q => Math.hypot(q.x - kit().pos.x, q.y - kit().pos.y);
// 목표까지. 막히면 지도에 적고 길을 다시 찾는다. 'ok' 또는 'noway'
async function goTo(goal, close = 120, far = reach() + 300) {
  const p = kit().pos; let bumps = 0, peeked = null;
  for (let i = 0; i < 60; i++) {
    if (farFrom(goal) < close) return 'ok';
    const way = map.paths(p, far), to = map.next(way, p, goal); if (!to) return 'noway';
    const angle = turnTo(Math.atan2(to.y - p.y, to.x - p.x) / RAD - p.th);
    const roll = free1() && Math.abs(angle) < 20 && farFrom(to) > 500 && now().front > 700 && !careful(p); // 조금 비킨 쪽은 서서 돌지 않고 달리며 튼다
    if (Math.abs(angle) > 6 && !roll) { const base = p.th; if ((await turnRead(angle, (went, f) => map.beam(p, base + went, f))).why === 'edge') continue; }
    if (farFrom(to) > 200 && !careful(p) && now().front > 550 && map.lane(p, 400, 130, free1())) { const r = await drive(to); draw(); save(); if (r.why === 'near' && !r.freed) { map.ahead(p, EYE + 15 + clamp(now().front, 60, 480), 0); if (++bumps > 8) return 'noway'; } if (Math.abs(r.went) > 80 || r.freed) continue; }
    let wideOpen = false; if (!known(p, to) && !careful(p) && farFrom(to) > 120) { await settled(); const f = await kit().room(); map.beam(p, p.th, f); wideOpen = f > 600 && map.lane(p, 430, 180); } // 앞이 넓게 트였으면 두리번거리지 않고 곧장 간다
    if (!wideOpen && !known(p, to) && !(peeked && Math.hypot(p.x - peeked.x, p.y - peeked.y) < (careful(p) ? 60 : 200) && Math.abs(turnTo(p.th - peeked.th)) < 40)) { const was = {...p}; const fine = await peek(); peeked = was; if (fine) continue; }
    if (quit) throw new Stop();
    const free = await kit().room(); map.beam(p, p.th, free);
    if (free < 260) { map.ahead(p, EYE + 15 + free, 0); if (++bumps > 6) return 'noway'; if (free < 150) await step('D', -60); continue; }
    const r = await step('D', clamp(farFrom(to), 50, known(p, to) ? 400 : careful(p) ? STEP : wideOpen ? 300 : 200));
    if (r.why === 'near' && ++bumps > 6) return 'noway';
    draw(); save();
  }
  return 'noway';
}
/* 심부름 길. 거리 센서가 문틀을 벽으로 잘못 적어 길이 끊겨 보일 때가 많다.
   끊긴 곳 앞까지 가서 똑바로 보고, 열려 있으면 지도를 고쳐 계속 간다. 정말 막혔으면 'noway' */
async function travel(goal, close) {
  const p = kit().pos; let shut = 0;                         // 정말 막힌 것을 세 번 보면 그만둔다. 덜 그린 지도라 끊겨 보인 것이면 계속 확인하며 간다
  for (let i = 0; i < 12; i++) {
    if (await goTo(goal, close, 99999) === 'ok') return 'ok';
    const hard = map.paths(p, 99999), soft = map.paths(p, 99999, true), line = []; let c = map.at(goal.x, goal.y); if (c < 0 || soft.cost[c] === Infinity) return 'noway';
    for (; c >= 0; c = soft.prev[c]) line.unshift(c);
    const cut = line.findIndex(e => hard.cost[e] === Infinity); if (cut < 0) { await look(); continue; }
    let k = cut; while (k > 0 && Math.hypot(...['x', 'y'].map(o => map.spot(line[k])[o] - map.spot(line[cut])[o])) < 250) k--;
    const from = map.spot(line[k]), to = map.spot(line[Math.min(line.length - 1, cut + 8)]);
    await goTo(from, 90, 99999); await step('T', turnTo(Math.atan2(to.y - p.y, to.x - p.x) / RAD - p.th)); await settled();
    const free = await kit().room(); map.checked(p, free); map.beam(p, p.th, free); log(`길이 끊긴 곳 확인: 앞 ${Math.round(free / 10)}cm`);
    if (free < farFrom(to) - EYE) { map.ahead(p, EYE + 15 + free, 0); if (++shut > 2) return 'noway'; }
    else await step('D', clamp(Math.min(free - 250, farFrom(to)), 60, 400)); // 눈으로 트인 것을 봤으면 지도가 좁다고 해도 지나가 본다
  }
  return 'noway';
}
// "안방으로 가": 아는 길로 간다. 문이 닫혔으면 다른 길을 찾고, 없으면 말한다
let errand = null;
async function deliver() {
  if (errand.side !== undefined) {                           // "문은 왼쪽에 있어": 그쪽 벽을 가까이서 똑바로 본다
    const th = errand.side, p = kit().pos; errand = null;
    for (const a of [0, 25, -25, 50, -50]) {
      const hit = map.ray(p.x, p.y, th + a); await step('T', turnTo(th + a - p.th)); await settled(); let free = await kit().room();
      if (free > 700 && hit.wall && hit.far > 900) { await goTo({x:p.x + (hit.far - 450) * Math.cos((th + a) * RAD), y:p.y + (hit.far - 450) * Math.sin((th + a) * RAD)}, 150); await step('T', turnTo(th + a - p.th)); await settled(); free = await kit().room(); }
      map.checked(p, free); map.beam(p, p.th, free); if (free > 1000) { tried = []; done = false; log('알려 준 쪽이 트여 있음'); return; }
    }
    robotFace.say('그쪽은 막혀 있어요. 문이 닫혀 있나 봐요!', true); return;
  }
  const {room} = errand, why = await travel(room, 250); errand = null; log(`${room.name} 가기: ${why}`); if (why === 'ok') map.last = {...kit().pos};
  robotFace.say(why === 'ok' ? `${room.name}에 왔어요!` : `${room.name}${ro(room.name)} 가는 길이 막혔어요. 문이 닫혔나 봐요!`, true); restUntil = Date.now() + 15000;
}
/* ── 심부름: 말 전하기 ──
   "휴 방에 가서 이제 잘 시간이라고 말해 줘" → 되묻기 → 전할 말의 소리를 미리 받아 두기 → 이 방에서 찾기 → 방으로 가기 → 얼굴 찾아 다가가기
   → 말하기 → 화면 톡으로 들었다고 받기 → 돌아와 알려 주기. 방에 갔는데 어두워 얼굴이 안 보여도 말은 한다.
   갱구당공공님(휴)을 알아보는 것은 모두 폰 안에서 하고, 대답은 마이크로 듣지 않는다 */
const FOLK = [['master', '마스터 휴님', /^(마스터\s*휴|아빠)(님)?$/], ['ggdgg', '휴', /^(휴|후|유|갱구당\s*공공|아들)(님)?$/], ['queen', '퀸님', /^(퀸|엄마|아내)(님)?$/]];
const WHOM = '마스터\\s*휴(?:님)?|갱구당\\s*공공(?:님)?|퀸(?:님)?|아빠|엄마|아내|아들|휴(?:님)?|후|유';
const whom = t => FOLK.find(f => f[2].test((t || '').trim())) || null;
const batchim = c => { const n = c.charCodeAt(0) - 0xac00; return n >= 0 && n < 11172 && n % 28 > 0; };
function quote(body, tail) {                                 // 전해 달라는 말을 직접 하는 말로: "잘 시간이라고" → "잘 시간이에요", "밥 먹자고" → "밥 먹재요"
  const t = body.trim().replace(/^["'“‘]|["'”’]$/g, '').replace(/이예요$/, '이에요'), last = t.at(-1);
  if (tail === '라고' && /(요|니다|자|야|해|어|아|줘|지|[!?.])$/.test(t)) return t;
  if (tail === '이라고') return t + '이에요';
  if (tail === '라고') return t.endsWith('이') && t.length > 2 && batchim(t.at(-2)) ? t + '에요' : t + '래요';
  if (tail === '고') return last === '자' ? t.slice(0, -1) + '재요' : last === '다' ? t.slice(0, -1) + '대요' : last === '라' ? t.slice(0, -1) + '래요' : last === '냐' ? t.slice(0, -1) + '냬요' : '';
  return '';
}
function taskWords(text) {
  const t = (text || '').trim().replace(/^두기야[\s,!.]*/, '').replace(/[.!~]+$/, '');
  const m = t.match(new RegExp(`^(?:(?:지금|이제|그럼|얼른|빨리)\\s+)?(?:(${WHOM}|\\S{1,8}?)\\s*(방|거실|부엌|주방|서재)?(?:에|으로|로|에다)\\s*(?:좀\\s*)?가\\s*(?:서|가지고)[\\s,]*)?(?:(${WHOM})\\s*(?:에게|한테|께|보고|더러)\\s*(?:가서\\s*)?)?(.+?)\\s*(이라고|라고|고)\\s*(?:좀\\s*)?(?:말\\s*해|전\\s*해|얘기\\s*해|이야기\\s*해|알려|말씀\\s*드려|전달\\s*해|해(?=\\s*(?:줘|줄|주)))\\s*(?:줘|줘요|줄래|줄래요|주세요|주라|줄\\s*수\\s*있어|봐|라)?\\??$`));
  if (!m || !m[1] && !m[3]) return null;
  const owner = m[1] && whom(m[1]), to = whom(m[3]) || owner; if (!to) return null;
  const said = quote(m[4], m[5]); if (!said || said.length > 80) return null;
  return {to:to[0], name:to[1], room:m[1] ? (owner ? '' : m[1]) + (m[2] || (owner ? '방' : '')) : '', owner:owner?.[0] || '', said};
}
let task = null, tapWait = null, news1 = null;
const ro = n => { const c = n.charCodeAt(n.length - 1) - 0xac00; return batchim(n.at(-1)) && c % 28 !== 8 ? '으로' : '로'; }; // 안방으로, 거실로
const ga = n => batchim(n.at(-1)) ? '이' : '가', el1 = n => batchim(n.at(-1)) ? '을' : '를';
const roomOf = q => map && (q.room && !q.owner ? map.rooms.find(r => r.name.replace(/\s/g, '') === q.room.replace(/\s/g, '')) : map.rooms.find(r => { const w = r.name.match(/^(.+?)(님)?방$/); return w && whom(w[1])?.[0] === (q.owner || q.to); }));
const spoken = async () => { for (const from = Date.now(); Date.now() - from < 700;) await kit().pause(50); for (const from = Date.now(); talking() && Date.now() - from < 20000;) await kit().pause(80); };
const tellOut = async t => { await spoken(); robotFace.say(t); await spoken(); };
const sees = to => { try { return person.here && familyId(person.who) === to; } catch (e) { return false; } };
async function findFace(to) {                                // 고개로 앞쪽, 몸을 돌려 뒤쪽까지. 찾던 사람이면 true
  for (let half = 0; half < 2; half++) {
    if (half) { await kit().headTo(0, 28); await step('T', 180); }
    for (const pan of [0, 45, -45]) {
      await kit().headTo(pan, 28);
      for (const from = Date.now(); Date.now() - from < (face() ? 5000 : 2200); await kit().pause(60)) if (sees(to)) return true; // 얼굴이 보이면 누구인지 알 때까지 조금 더 본다
    }
  }
  await kit().headTo(0, 28); return false;
}
async function goNear() {                                    // 보이는 사람 앞 90cm쯤까지
  for (let i = 0; i < 10; i++) {
    const f = kit().spot(); if (!f) return;
    if (Math.abs(now().pan) > 4) await kit().headTo(0, now().nod);
    if (Math.abs(f.angle) > 12) await step('T', f.angle);
    else { if (f.far < 1050) return; const r = await step('D', clamp((f.far - 850) * .8, 80, 400)); if (r.why !== 'ok') return; }
    for (const from = Date.now(); Date.now() - from < 1800 && !kit().spot();) await kit().pause(60);
  }
}
async function runTask() {
  const q = task, p = kit().pos; if (++q.tries > 4) { task = null; endTask(q, 'oops'); return; }
  q.base ||= {x:p.x, y:p.y};
  if (!q.ready) { q.ready = true; const text = q.out; await Promise.race([Promise.resolve().then(() => clipOf(text)).catch(() => {}), sleep(6000)]); } // 가는 길에 와이파이가 끊겨도 말할 수 있게
  if (!q.told) {
    let seen = false, why = ''; const room = roomOf(q), here = room && farFrom(room) < 1200;
    if (!room || here) seen = await findFace(q.to);
    if (!seen && room && !here) { log('방으로 가기: ' + room.name); why = await travel(room, 300); if (why === 'ok') seen = await findFace(q.to); }
    if (seen) await goNear();
    if (seen || room && why !== 'noway') { q.told = seen ? 'face' : 'room'; await tellOut(q.out); q.heard = await waitTap(12000); if (!q.heard) { await tellOut(q.out); q.heard = await waitTap(12000); } }
    else q.told = why === 'noway' ? 'door' : q.room || room ? 'where' : 'nobody';
    log(`심부름: ${q.told}${q.heard ? ', 톡 받음' : ''}`);
  }
  if (farFrom(q.base) > 350) { q.back = await travel(q.base, 250); }
  task = null; await kit().headTo(0, 0); endTask(q);
}
function waitTap(ms) {                                       // 화면을 톡 누르면 들었다는 뜻
  let ok; const got = new Promise(y => { ok = y; }); tapWait = () => { tapWait = null; robotFace.say('고마워요! 들었다고 전할게요.'); ok(true); };
  return (async () => { let done = false; got.then(() => { done = true; }); try { for (const from = Date.now(); !done && Date.now() - from < ms;) await kit().pause(60); } finally { tapWait = null; } if (done) await spoken(); return done; })();
}
addEventListener('pointerdown', e => { if (tapWait) { e.stopImmediatePropagation(); e.preventDefault(); tapWait(); } }, true);
function endTask(q, bad) {
  const n = q.name, text = bad ? '심부름을 하다가 문제가 생겼어요. 다시 말해 줄래요?' : q.told === 'door' ? `${n} 방까지 못 갔어요. 문이 닫혔나 봐요!` : q.told === 'where' ? `${n} 방이 어디인지 아직 몰라요. 지도를 더 그리면 갈 수 있어요!` : q.told === 'nobody' ? `${n}${el1(n)} 못 찾았어요.`
    : q.heard ? `다녀왔어요! ${n}${ga(n)} 들었어요!` : q.told === 'face' ? `다녀왔어요! ${n}한테 말했는데, 톡은 안 눌러 줬어요.` : `다녀왔어요! ${n} 얼굴은 못 봤지만 방에서 말했어요.`;
  robotFace.say(text); if (!face()) news1 = {text, by:q.by, at:Date.now()}; // 부탁한 사람이 안 보이면 만났을 때 한 번 더 말한다
  if (q.only) { want = false; no++; save(true); show(); } else restUntil = Date.now() + 15000;
}
/* 평면도에서 자기 자리 알기 (12/25 사용자 "배가 별을 보고 위치를 파악해서 찾아가는 것처럼 … 특정 단서를 보고서는").
   집 구조와 단서는 여기에 적지 않는다. 가족 암호를 아는 폰만 서버에서 받는다. 여기에는 어느 집에나 쓰는 셈만 있다.
   좌표는 mm, 각도는 왼쪽으로 도는 쪽이 +. 있을 만한 자리 수천 개를 두고, 한 바퀴 잰 거리와 본 단서의 방향에 맞는 것만 남긴다(파티클 필터) */
(() => {
const RAD = Math.PI / 180, CELL = 50, turnTo = a => ((a + 180) % 360 + 360) % 360 - 180, inside = (poly, x, y) => { let on = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [a, b] = poly[i], [c, d] = poly[j]; if (b > y !== d > y && x < (c - a) * (y - b) / (d - b) + a) on = !on; } return on; };
const same = (a, b) => (a || '').replace(/\s|님/g, '') === (b || '').replace(/\s|님/g, '');
class Plan {
  constructor(o) {
    this.o = o; const xs = o.walls.flatMap(w => [w[0], w[2]]), ys = o.walls.flatMap(w => [w[1], w[3]]); this.x0 = Math.min(...xs) - 500; this.y0 = Math.min(...ys) - 500;
    this.w = Math.ceil((Math.max(...xs) + 500 - this.x0) / CELL); this.h = Math.ceil((Math.max(...ys) + 500 - this.y0) / CELL); this.wall = new Uint8Array(this.w * this.h);
    for (const [a, b, c, d] of o.walls) { const n = Math.ceil(Math.hypot(c - a, d - b) / 25); for (let i = 0; i <= n; i++) { const e = this.at(a + (c - a) * i / (n || 1), b + (d - b) * i / (n || 1)); if (e >= 0) this.wall[e] = 1; } }
    // 벽에서 얼마나 떨어졌는지(길 찾기에 쓴다)
    this.gap = new Float32Array(this.w * this.h).fill(1e9); let row = []; for (let c = 0; c < this.wall.length; c++) if (this.wall[c]) { this.gap[c] = 0; row.push(c); }
    for (let k = 1; k < 14 && row.length; k++) { const more = []; for (const c of row) for (const d of [1, -1, this.w, -this.w]) { const e = c + d; if (e >= 0 && e < this.wall.length && this.gap[e] > k * CELL) { this.gap[e] = k * CELL; more.push(e); } } row = more; }
  }
  at(x, y) { const i = Math.floor((x - this.x0) / CELL), j = Math.floor((y - this.y0) / CELL); return i < 0 || j < 0 || i >= this.w || j >= this.h ? -1 : j * this.w + i; }
  spot(c) { return {x:(c % this.w + .5) * CELL + this.x0, y:((c / this.w | 0) + .5) * CELL + this.y0}; }
  ray(x, y, th, max = 2000) { const c = Math.cos(th * RAD) * 40, s = Math.sin(th * RAD) * 40, n = max / 40; for (let i = 1; i <= n; i++) { const e = this.at(x + c * i, y + s * i); if (e < 0 || this.wall[e]) return i * 40; } return max; }
  clear(x, y, X, Y) { const far = Math.hypot(X - x, Y - y); return this.ray(x, y, Math.atan2(Y - y, X - x) / RAD, Math.max(40, far - 250)) >= far - 290; }
  room(name) { return this.o.rooms.find(r => same(r.name, name)); }
  roomAt(x, y) { return this.o.rooms.find(r => inside(r.poly, x, y))?.name || ''; }
  nogo(x, y) { const r = 130; return (this.o.nogo || []).some(g => inside(g.poly, x - r, y - r) && inside(g.poly, x + r, y - r) && inside(g.poly, x - r, y + r) && inside(g.poly, x + r, y + r)) || (this.o.avoid || []).some(g => /^sofa/.test(g.id) && inside(g.poly, x, y)) || this.banned(x, y); } // 자리마다 이미 여유를 두고 적어 두었고, 길을 찾을 때 몸의 반폭이 더해진다
  banned(x, y, pad = 0) { return (this.o.ban || []).some(g => inside(g.poly, x, y) || pad && [0, 45, 90, 135, 180, 225, 270, 315].some(a => inside(g.poly, x + pad * Math.cos(a * RAD), y + pad * Math.sin(a * RAD)))); } // 사람이 가지 말라고 한 곳
  legsAt(x, y) { return (this.o.ban || []).some(g => g.legs && inside(g.poly, x, y)); }
  avoid(x, y) { return (this.o.avoid || []).some(g => inside(g.poly, x, y)); }
  hall(room, x, y) { return (this.o.halls || []).find(h => h.rooms.includes(room) && !inside(h.poly, x, y)); } // 그 방으로 가는 길의 복도. 이미 복도 안이면 없음
  lane(x, y) { return (this.o.lanes || []).find(g => inside(g.poly, x, y)); } // 여기서 떠날 때 먼저 갈 곳
  door(name) { return this.o.doors.find(d => same(d.to, name)); }
  stand(name) { return this.o.stands.find(d => same(d.room, name)); }
  // 칸마다 지나는 값. 1 은 맨바닥, 되도록 돌아갈 자리는 비싸고, 못 가는 곳과 벽 가까이는 아주 비싸다(이미 그 안에 서 있으면 나올 수는 있게)
  tolls() {
    if (this.toll) return this.toll; const t = this.toll = new Float32Array(this.wall.length); const near = (f, x, y, r) => f(x, y) || [0, 45, 90, 135, 180, 225, 270, 315].some(a => f(x + r * Math.cos(a * RAD), y + r * Math.sin(a * RAD)));
    for (let c = 0; c < t.length; c++) { const g = this.gap[c], s = this.spot(c); t[c] = g < 150 ? 60 : g < 250 ? 3 : g < 400 ? 1.4 : 1; if (g < 100) continue; const no = (x, y) => this.nogo(x, y), av = (x, y) => this.avoid(x, y); if (near(no, s.x, s.y, 170)) t[c] = Math.max(t[c], 40); else if (near(no, s.x, s.y, 260)) t[c] = Math.max(t[c], 1.8); if (this.banned(s.x, s.y, 150)) t[c] = Math.max(t[c], 400); if (av(s.x, s.y)) t[c] = Math.max(t[c], 7); else if (near(av, s.x, s.y, 180)) t[c] = Math.max(t[c], 3.2); else if (near(av, s.x, s.y, 330)) t[c] = Math.max(t[c], 1.7); }
    return t;
  }
  // 문 한가운데로 난 길. [{x, y}] 꺾이는 자리만. bumps: 가다가 부딪힌 자리 [{x, y}]
  path(from, to, bumps = [], good = []) {   // good: 막힘없이 지나간 길 [x0, y0, x1, y1]. 조금 싸게 쳐서 되도록 다시 지난다
    const a = this.at(from.x, from.y), b = this.at(to.x, to.y); if (a < 0 || b < 0) return null; const base = this.tolls(), t = bumps.length || good.length ? Float32Array.from(base) : base; for (const [x0, y0, x1, y1] of good) for (let l = Math.hypot(x1 - x0, y1 - y0), d = 0; d <= l; d += CELL) for (const [i, j] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) { const e = this.at(x0 + (x1 - x0) * d / l + i * CELL, y0 + (y1 - y0) * d / l + j * CELL); if (e >= 0 && base[e] && t[e] === base[e]) t[e] = Math.max(.6, base[e] * .6); } for (const q of bumps) for (let c = this.at(q.x, q.y), n = Math.round((q.r || 250) / CELL), j = -n; j <= n; j++) for (let i = -n; i <= n; i++) { const e = c + j * this.w + i; if (c >= 0 && Math.hypot(i, j) <= n && t[e]) t[e] = Math.max(t[e], 25); }
    const cost = new Float32Array(this.wall.length).fill(1e9), prev = new Int32Array(this.wall.length).fill(-1), rows = [[a]]; cost[a] = 0;
    for (let k = 0, over = false; k < rows.length && !over; k++) for (const c of rows[k] || []) { if ((cost[c] / 25 | 0) !== k) continue; if (c === b) { over = true; break; }
      for (const [d, l] of [[1, 50], [-1, 50], [this.w, 50], [-this.w, 50], [this.w + 1, 71], [this.w - 1, 71], [1 - this.w, 71], [-this.w - 1, 71]]) { const e = c + d; if (e < 0 || e >= cost.length || this.wall[e]) continue; const v = cost[c] + l * t[e]; if (v < cost[e]) { cost[e] = v; prev[e] = c; (rows[v / 25 | 0] ||= []).push(e); } } }
    if (cost[b] >= 1e9) return null; const all = []; for (let c = b; c >= 0; c = prev[c]) all.unshift(this.spot(c));
    const out = []; let i = 0; while (i < all.length - 1) { let j = all.length - 1; while (j > i + 1 && !this.wide(all[i], all[j], t)) j--; out.push(all[j]); i = j; } if (out.length) Object.assign(out.at(-1), {x:to.x, y:to.y}); return out;
  }
  wide(a, b, t) { const n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 40), top = Math.max(1.8, t[this.at(a.x, a.y)], t[this.at(b.x, b.y)]); for (let i = 0; i <= n; i++) if (t[this.at(a.x + (b.x - a.x) * i / n, a.y + (b.y - a.y) * i / n)] > top) return false; return true; }
}
/* 문 앞에서 자리를 더 맞게: at(평면도에서의 어림 자리)에서 beams [{a: 몸에서 본 각도, far}] 가 벽과 가장 잘 맞는 자리. 문틀을 못 가려내도 늘 가장 그럴듯한 자리를 준다 */
function refine(plan, at, beams, loose = false) {
  const cone = [-12, -6, 0, 6, 12], see = (x, y, th) => { let m = 2000; for (const c of cone) m = Math.min(m, plan.ray(x, y, th + c)); return m; };
  const score = (x, y, th) => { let v = -((x - at.x) ** 2 + (y - at.y) ** 2) / 2 / (loose ? 450 : 190) ** 2 - turnTo(th - at.th) ** 2 / 2 / (loose ? 64 : 25); for (const b of beams) { const d = b.far - see(x, y, th + b.a), n = Math.abs(d); v += b.far >= 1950 ? d > 150 ? -.45 : 0 : n < 260 ? .9 * (1 - (n / 110) ** 2 / 5.6) : d < 0 ? -.5 : -1; } return v; };
  let best = {...at, v:score(at.x, at.y, at.th)};
  for (const [r, s, ra, sa] of [loose ? [630, 90, 12, 4] : [280, 70, 8, 4], [60, 30, 3, 1.5]]) { const o = best; for (let x = -r; x <= r; x += s) for (let y = -r; y <= r; y += s) for (let a = -ra; a <= ra; a += sa) { const v = score(o.x + x, o.y + y, o.th + a); if (v > best.v) best = {x:o.x + x, y:o.y + y, th:o.th + a, v}; } }
  return best;
}
const gauss = () => (Math.random() + Math.random() + Math.random() + Math.random() - 2) * 1.0 * 1.22;
class Locator {
  constructor(plan, name, goal = '', n = 7000) { this.plan = plan; this.all = []; const r = plan.room(name), polys = r ? [r.poly] : plan.o.rooms.map(q => q.poly); this.polys = polys; this.rest = r ? plan.o.rooms.filter(q => q !== r).map(q => q.poly) : []; /* 출발하는 곳은 알 수 없다(12/25 14:53 사용자). 열에 넷은 다른 방에 뿌린다 */ this.goal = r && plan.room(goal)?.poly || null; // 이미 가려는 방 안일 수도 있다. 열에 하나 반은 거기에
     for (const _ of Array(n)) this.all.push(this.fresh()); this.seen = 0; }
  fresh() { for (let i = 0; i < 200; i++) { const p = this.goal && Math.random() < .15 ? this.goal : this.rest.length && Math.random() < .4 ? this.rest[Math.random() * this.rest.length | 0] : this.polys[Math.random() * this.polys.length | 0], xs = p.map(q => q[0]), ys = p.map(q => q[1]), x = Math.min(...xs) + Math.random() * (Math.max(...xs) - Math.min(...xs)), y = Math.min(...ys) + Math.random() * (Math.max(...ys) - Math.min(...ys)); if (inside(p, x, y) && this.plan.gap[this.plan.at(x, y)] > 100) return {x, y, th:Math.random() * 360, w:1}; } return {x:0, y:0, th:0, w:1e-9}; }
  // 두기 지도에서 a 에서 b 로 움직인 만큼 모두 옮긴다
  move(a, b) { const dx = b.x - a.x, dy = b.y - a.y, far = Math.hypot(dx, dy), dir = Math.atan2(dy, dx) / RAD - a.th, turn = b.th - a.th; for (const q of this.all) { const l = far * (1 + gauss() * .04) + gauss() * 15, t = q.th + dir + gauss() * 2; q.x += l * Math.cos(t * RAD); q.y += l * Math.sin(t * RAD); q.th += turn + gauss() * (1 + far / 1000); } }
  /* beams: [{a, far}] 몸에서 본 각도와 거리. marks: [{id, a, far?}] 본 단서. 가구는 평면도에 없으므로 벽보다 가까운 것은 봐주고, 벽 너머까지 보이는 것은 크게 깎는다 */
  update(beams, marks) {
    const bins = []; for (let a = -180; a < 180; a += 15) { const n = beams.filter(b => Math.abs(turnTo(b.a - a)) < 8).map(b => b.far).sort((x, y) => x - y); if (n.length) bins.push({a, far:n[n.length >> 1]}); }
    const list = marks.map(m => ({m, o:this.plan.o.marks.find(o => o.id === m.id)})).filter(q => q.o); let top = -1e9;
    for (const q of this.all) {
      const c = this.plan.at(q.x, q.y); let v = 0; if (c < 0 || this.plan.gap[c] < 60 || !this.plan.roomAt(q.x, q.y)) { q.l = -60; continue; }
      for (const b of bins) { const e = this.plan.ray(q.x, q.y, q.th + b.a), d = b.far - e; v += .35 * Math.log(Math.abs(d) < 220 ? 1 : d < 0 ? .4 : b.far >= 1950 ? .4 : .12); }
      for (const {m, o} of list) {
        let best = .04; for (const [x, y] of o.at || [[o.x, o.y]]) { const far = Math.hypot(x - q.x, y - q.y), off = turnTo(Math.atan2(y - q.y, x - q.x) / RAD - q.th - m.a), sd = 9 + Math.min(50, Math.atan2(o.sd || 300, Math.max(300, far)) / RAD * .7); let l = Math.exp(-off * off / 2 / sd / sd) * (this.plan.clear(q.x, q.y, x, y) ? 1 : .3); if (m.far) l *= .35 + .65 * Math.exp(-(((m.far - far) / (500 + far * .35 + (o.sd || 300))) ** 2) / 2); best = Math.max(best, l); }
        v += Math.log(best) * .9;
      }
      q.l = v + Math.log(q.w); top = Math.max(top, q.l);
    }
    let sum = 0; for (const q of this.all) sum += q.w = Math.exp(q.l - top); this.seen++;
    const next = [], n = this.all.length, spare = n * .03 | 0; let u = Math.random() * sum / (n - spare), i = 0, acc = this.all[0].w; const before = this.best(true);
    for (let k = 0; k < n - spare; k++) { while (acc < u && i < n - 1) acc += this.all[++i].w; const q = this.all[i]; next.push({x:q.x + gauss() * 45, y:q.y + gauss() * 45, th:q.th + gauss() * 2.5, w:1}); u += sum / (n - spare); }
    for (let k = 0; k < spare; k++) next.push(this.fresh()); this.all = next; return before;
  }
  best(weighted) {                                           // 가장 많이 모인 자리. conf: 거기 모인 몫(0~1)
    const sum = this.all.reduce((s, q) => s + q.w, 0), box = {}; for (const q of this.all) { const k = [Math.round(q.x / 700), Math.round(q.y / 700), Math.round(turnTo(q.th) / 30 + 12) % 12].join(); box[k] = (box[k] || 0) + q.w; }
    const tops = Object.entries(box).sort((a, b) => b[1] - a[1]).slice(0, 5); let good = null;
    for (const [k] of tops) { const [i, j, t] = k.split(',').map(Number); let c = {x:i * 700, y:j * 700, th:t * 30}, w = 0; for (let n = 0; n < 4; n++) { let X = 0, Y = 0, C = 0, S = 0; w = 0; for (const q of this.all) if (Math.hypot(q.x - c.x, q.y - c.y) < 800 && Math.abs(turnTo(q.th - c.th)) < 28) { w += q.w; X += q.x * q.w; Y += q.y * q.w; C += Math.cos(q.th * RAD) * q.w; S += Math.sin(q.th * RAD) * q.w; } if (!w) break; c = {x:X / w, y:Y / w, th:Math.atan2(S, C) / RAD}; } if (w && (!good || w / sum > good.conf)) good = {...c, conf:w / sum}; }
    return good || {x:0, y:0, th:0, conf:0};
  }
}
// 평면도 자리를 두기 지도 자리로. me: 두기 지도의 자리, at: 평면도의 같은 자리
const link = (me, at) => { const t = me.th - at.th, c = Math.cos(t * RAD), s = Math.sin(t * RAD); return {turn:t, to:q => ({x:me.x + (q.x - at.x) * c - (q.y - at.y) * s, y:me.y + (q.x - at.x) * s + (q.y - at.y) * c, th:(q.th || 0) + t}), back:q => ({x:at.x + (q.x - me.x) * c + (q.y - me.y) * s, y:at.y - (q.x - me.x) * s + (q.y - me.y) * c, th:(q.th || 0) - t, r:q.r})}; };
const api = {refine, Plan, Locator, link}; if (typeof window !== 'undefined') window.dugiPlan = api; if (typeof module !== 'undefined') module.exports = api;
})();
/* ── 말한 방 찾아가기: "안방으로 가" ── (12/24 사용자 "안방을 찾아가게 하고 싶어 … 침대앞까지 이동하는 거야. 다시 거실로 나오라고 하면 거실로 나와서 탐사계속하면 돼")
   다녀온 적이 있으면 그 자리로 바로, 지도에 그 방 물건이 적혀 있으면 그쪽으로, 아니면 문을 하나씩 지나 보며 찾는다.
   단서(어떤 물건, 어떤 빛깔)는 사람이 말로 가르친 것을 폰에만 둔다. 사진은 폰 안에서만 살핀다. 멈추라고 할 때까지 찾는다 */
const HUES = {blue:['파란', /파란|파랑|푸른|하늘색|남색/, h => h > 195 && h < 255], red:['빨간', /빨간|빨강|붉은/, h => h < 12 || h > 345], yellow:['노란', /노란|노랑/, h => h > 42 && h < 68], green:['초록', /초록|녹색|연두/, h => h > 80 && h < 165], purple:['보라', /보라/, h => h > 262 && h < 300], pink:['분홍', /분홍|핑크/, h => h > 305 && h < 345]};
const SOFT1 = /쿠션|방석|이불|매트|러그|카펫|담요|빈백|바구니|상자|인형|의자|소파/;
const cuesOf = name => {
  const ks = home.belong.filter(b => sameRoom(b.room, name)).map(b => b.k).filter(k => BIG[k][3] >= .5), hues = (home.hues || []).filter(b => sameRoom(b.room, name)).map(b => b.hue);
  if (!ks.length) { const c = COMMON.find(q => sameRoom(q[1], name)); if (c) ks.push(c[0]); else if (/^(안방|큰방|침실)$/.test(plain(name))) ks.push('bed'); }
  return {ks, hues};
};
// 화면 아래쪽(바닥)에서 그 빛깔의 가장 큰 덩어리. {a: 왼쪽이 +, far, n} 또는 null
function hueSight(c, lens, hue) {
  const s = shade(c), most = Math.max(s.w, s.h) * lens, mid = s.h / 2, y0 = Math.ceil(mid + 2), on = new Uint8Array(s.w * s.h); let all = 0, best = null;
  for (let y = y0; y < s.h; y++) for (let x = 0; x < s.w; x++) {
    const i = (y * s.w + x) * 4, [r, g, b] = [s.px[i], s.px[i + 1], s.px[i + 2]], top = Math.max(r, g, b), gap = top - Math.min(r, g, b); if (top < 45 || gap < top * .38) continue;
    const h = ((top === r ? (g - b) / gap : top === g ? 2 + (b - r) / gap : 4 + (r - g) / gap) * 60 + 360) % 360; if (HUES[hue][2](h)) { on[y * s.w + x] = 1; all++; }
  }
  if (all > (s.h - y0) * s.w * .6) return null;              // 화면이 온통 그 빛깔이면 조명 탓이다
  for (let i = 0; i < on.length; i++) if (on[i]) {
    const pile = [i]; on[i] = 0; let n = 0, sum = 0, low = 0;
    while (pile.length) { const e = pile.pop(), x = e % s.w, y = e / s.w | 0; n++; sum += x; low = Math.max(low, y); for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + dx, Y = y + dy, k = Y * s.w + X; if (X >= 0 && X < s.w && Y >= y0 && Y < s.h && on[k]) { on[k] = 0; pile.push(k); } } }
    if (n >= 14 && (!best || n > best.n)) best = {n, a:-Math.atan((sum / n + .5 - s.w / 2) / most) / RAD, far:clamp(HIGH * most / Math.max(1, low + 1 - mid), 200, 5000)};
  }
  return best;
}
/* 바닥에 깔린 넓은 깔개를 침대로 잘못 본다(12/24 실물). 카메라는 바닥 가까이 있으니, 진짜 침대나 소파는 윗면이 눈높이보다 위에 보이고 깔개는 늘 아래에 보인다 */
const tallEnough = (d, nod = now().nod || 0) => {
  if (d.top === undefined) return true; const mid = .5 + Math.tan(nod * RAD) * (aspect || 1); if (d.top > mid - .03) return false; if (d.low >= .97) return d.top < .2; /* 코앞이면 화면을 거의 채운다 */ if (d.low <= mid + .02) return true;
  return HIGH * (d.low - d.top) / (d.low - mid) > 260;
};
let aspect = 0;
// 지금 보는 쪽에서 단서를 찾는다. 물건의 아래 끝이 화면에 있으면 바닥에 닿은 곳까지의 거리를 쓴다(고개 0도)
async function cuesNow(cue) {
  const k = kit(), p = k.pos, out = []; await k.ready(300); const pan = now().pan;
  if (!aspect && k.copyOf) { try { const c = k.copyOf(64); aspect = Math.max(c.width, c.height) * k.LENS / c.height; } catch (e) {} }
  const all = k.detect ? await k.detect() : []; // 소파를 침대로도 본다(12/24 실물). 같은 쪽에 둘 다 보이거나 전에 거기서 소파를 봤으면 소파로 친다
  for (const d of all) if (cue.ks.includes(d.k) && d.score > .42 && tallEnough(d)) {
    if (d.k === 'bed' && all.some(o => o.k === 'couch' && o.score > .25 && Math.abs(o.angle - d.angle) < 18)) continue;
    const low = d.low, eye = .5 + Math.tan((now().nod || 0) * RAD) * (aspect || 1), far = low > eye + .06 && low < .97 ? HIGH * (aspect || 1) / (low - eye) : low >= .97 ? 300 : clamp(d.far(BIG[d.k][2]), 1500, 5000); out.push({k:d.k, a:pan + d.angle, far:clamp(far, 250, 5000), score:d.score}); const o = out.at(-1), x = p.x + o.far * Math.cos((p.th + o.a) * RAD), y = p.y + o.far * Math.sin((p.th + o.a) * RAD);
    if (d.k === 'bed' && map.sights.some(q => q.k === 'couch' && Math.hypot(q.x - x, q.y - y) < 1300)) out.pop();
  }
  for (const h of cue.hues) { let q = null; try { q = k.hueView ? k.hueView(h) : k.copyOf ? hueSight(k.copyOf(192), k.LENS, h) : null; } catch (e) {} if (q) out.push({k:'hue', hue:h, a:pan + q.a, far:q.far, score:.4}); }
  return out.map(o => ({...o, x:p.x + o.far * Math.cos((p.th + o.a) * RAD), y:p.y + o.far * Math.sin((p.th + o.a) * RAD)})).sort((a, b) => (a.k === 'hue') - (b.k === 'hue') || b.score - a.score);
}
const cueName = o => o.k === 'hue' ? HUES[o.hue][0] + '색' : BIG[o.k][0];
async function scan(cue, halves = 2, bad = []) {             // 둘러보며 단서 하나. 큰 물건이 보이면 바로, 빛깔만 보이면 다 본 뒤에
  let soft1 = null; const p = kit().pos;
  for (let half = 0; half < halves; half++) {
    if (half) await step('T', 180 * (glanceWay = -glanceWay));
    for (const pan of [0, 45, -45]) {
      if (quit) throw new Stop(); await kit().headTo(pan, 0);
      for (const o of await cuesNow(cue)) { if (bad.some(b => Math.hypot(b.x - o.x, b.y - o.y) < 900)) continue; if (o.k !== 'hue') { log(`단서: ${cueName(o)} ${Math.round(o.a)}° ${Math.round(o.far / 10)}cm`); await kit().headTo(0, 0); return o; } soft1 ||= o; }
    }
  }
  await kit().headTo(0, carry()); map.views = [...(map.views || []), {x:Math.round(p.x), y:Math.round(p.y), at:Date.now()}].slice(-60);
  if (soft1) log(`단서: ${cueName(soft1)} ${Math.round(soft1.far / 10)}cm`); return soft1;
}
function standNear(t) {                                      // 그 물건 가까이에서 설 수 있는 바닥. 길이 끊겨 보여도 덜 끊긴 쪽
  const p = kit().pos, hard = map.paths(p, 99999), soft1 = map.paths(p, 99999, true), c0 = map.at(t.x, t.y), n = 28; let best = null; if (c0 < 0) return null;
  for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) {
    const c = c0 + j * N + i, d = Math.hypot(i, j) * CELL; if (c < 0 || c >= N * N || d < 350 || d > n * CELL || map.wall(c) || soft1.cost[c] === Infinity) continue;
    const v = d + (hard.cost[c] === Infinity ? 900 : 0) + soft1.cost[c] * .05; if (!best || v < best.v) best = {...map.spot(c), v};
  }
  return best;
}
/* 앞쪽을 좌우 60도까지 재어 문틀을 찾는다. 양옆 벽이 비슷한 거리에 있고 가운데가 그보다 70cm 넘게 뚫렸으면 문이다 */
async function frame(p, most) {
  const mid = p.th, all = []; for (const a of [60, -120, 60]) { const base = p.th; if ((await turnRead(a, (went, f) => { all.push({a:turnTo(base + went - mid), f:f + EYE}); map.beam(p, base + went, f); })).why === 'edge') return null; }
  const at = q => ({x:q.f * Math.cos(q.a * RAD), y:q.f * Math.sin(q.a * RAD)}), side = k => all.filter(q => q.a * k > 12 && q.f < 1700).map(at).filter(q => Math.abs(q.y) < 900), front = Math.max(0, ...all.filter(q => Math.abs(q.a) < 12).map(q => q.f)); let best = null;
  for (const l of side(1)) for (const k of side(-1)) { // 비스듬히 봐도 되게 두 문설주를 잇는 선으로 잰다. 지나는 쪽은 그 선에 수직
    const dx = l.x - k.x, dy = l.y - k.y, wide = Math.hypot(dx, dy), x = (l.x + k.x) / 2, y = (l.y + k.y) / 2; if (dy < 300 || wide < 450 || wide > 1300 || Math.abs(dx) > 650 || x < 150 || x > most || front < x + 700) continue; if (!best || wide + Math.abs(dx) * .3 < best.v) best = {v:wide + Math.abs(dx) * .3, wide, x, y, th:Math.atan2(-dx, dy) / RAD};
  }
  if (!best) return null; const c = Math.cos(mid * RAD), s = Math.sin(mid * RAD);
  const g = {x:Math.round(p.x + best.x * c - best.y * s), y:Math.round(p.y + best.x * s + best.y * c), th:Math.round(turnTo(mid + best.th)), w:Math.round(best.wide)}; log(`문틀: ${Math.round(best.x / 10)}cm 앞, 폭 ${Math.round(best.wide / 10)}cm, 비킴 ${Math.round(best.y / 10)}cm`); return g;
}
// 문 g 의 가운데를 지나 35cm 더. 이미 지났으면 그대로 둔다
async function through1(g, th = g.th) {
  const p = kit().pos, c = Math.cos(th * RAD), s = Math.sin(th * RAD), left = (g.x - p.x) * c + (g.y - p.y) * s, off = (g.y - p.y) * c - (g.x - p.x) * s; if (left < -300) return true;
  if (left > 350 && Math.abs(off) > left * .35) { const to = {x:g.x - 450 * c, y:g.y - 450 * s}; await step('T', turnTo(Math.atan2(to.y - p.y, to.x - p.x) / RAD - p.th)); await step('D', clamp(farFrom(to), 60, 600)); } // 너무 비스듬하면 문 앞 가운데로 먼저
  const to = {x:g.x + 350 * c, y:g.y + 350 * s};
  for (let n = 0; n < 7 && farFrom(to) > 120; n++) { const a = turnTo(Math.atan2(to.y - p.y, to.x - p.x) / RAD - p.th); if (Math.abs(a) > 80) break; if (Math.abs(a) > 5) await step('T', a); const r = await step('D', clamp(farFrom(to), 60, 450)); if (r.freed || r.why !== 'ok') break; }
  return (p.x - g.x) * c + (p.y - g.y) * s > 100;
}
// 아는 문으로 간다. 문 앞에서 문틀을 다시 재어 어긋난 자리를 고치고 지난다. back: 들어온 문으로 나오기
async function viaGate(g, back) {
  const p = kit().pos, th = g.th + (back ? 180 : 0), c = Math.cos(th * RAD), s = Math.sin(th * RAD); if ((p.x - g.x) * c + (p.y - g.y) * s > 200) return true;
  for (let n = 0; n < 2; n++) {
    const at = {x:g.x - (n ? 900 : 650) * c, y:g.y - (n ? 900 : 650) * s}; if (farFrom(at) > 250 && await travel(at, 200) !== 'ok') continue;
    await step('T', turnTo(th - p.th)); const f = await frame(p, 1600);
    if (f && Math.hypot(f.x - g.x, f.y - g.y) < 800) { log(`문으로 자리 고침 ${Math.round(Math.hypot(f.x - g.x, f.y - g.y) / 10)}cm`); p.x += g.x - f.x; p.y += g.y - f.y; kit().newTrail(); }
    if (await through1(g, th)) return true;
  }
  return false;
}
/* 문 찾기: 여섯 장면에서 단서가 안 보이면, 다른 방으로 이어지는 열린 문이 어느 쪽에 보이는지 사진으로 묻는다(가라고 시킨 동안만, 사람이 보이면 안 보낸다).
   한쪽 세 장을 네 칸 그림 한 장으로 묶어 한 번에 묻는다. 돌려주는 것은 지도에서의 방향들 */
const DOOR1 = '다른 방으로 들어가는 열린 문틀(닫힌 문, 창문, 가구 사이가 아니라 그대로 지나갈 수 있게 뚫린 자리) 찾아봐';
async function askDoor(halves = 2) {
  const k = kit(), p = k.pos, out = []; if (!k.doorView && (typeof askFind !== 'function' || !k.copyOf || !k.eyes)) return out;
  for (let half = 0; half < halves; half++) {
    if (half) await step('T', 180 * (glanceWay = -glanceWay)); const shots = []; let folk = false, got = null, said = '';
    for (const pan of [45, 0, -45]) {
      if (quit) throw new Stop(); await k.headTo(pan, 0); await k.ready(300); const th = p.th + now().pan; if (k.doorView) { const a = k.doorView(); if (a !== null) got ??= th + a; continue; }
      const c = k.copyOf(640); shots.push({th, c, lens:Math.max(c.width, c.height) * k.LENS}); if ((await k.detect()).some(d => d.k === 'person' && d.score > .3)) folk = true;
    }
    await k.headTo(0, carry());
    if (shots.length === 3 && !folk) {
      const w = shots[0].c.width, h = shots[0].c.height, sheet = document.createElement('canvas'), net = new AbortController(); sheet.width = w * 2; sheet.height = h * 2; const g = sheet.getContext('2d'); [...shots, shots[0]].forEach((q, i) => g.drawImage(q.c, i % 2 * w, (i >> 1) * h, w, h));
      let r = null; askFind(DOOR1, sheet, true, net).then(x => { r = x || {}; }, () => { r = {}; });
      for (const from = Date.now(); !r && Date.now() - from < 10000;) await k.pause(60); if (!r) net.abort(); said = !r ? '대답 없음' : r.ok ? '' : '오류 ' + (r.error || '');
      if (r?.ok && r.found && r.x != null) { const f = shots[(r.late || 0) % 3]; got = f.th - Math.atan(r.x / 2 * w / f.lens) / RAD; }
    }
    log(`열린 문 묻기: ${folk ? '사람이 보여 안 보냄' : got !== null ? `${Math.round(turnTo(got - p.th))}°에 있음` : said || '없음'}`); if (got !== null) out.push(got);
  }
  return out;
}
async function toDoor(q, th) {                               // th 쪽에 보인다는 문으로. 문틀을 찾아 지났으면 true
  const p = kit().pos; let from = {x:p.x, y:p.y}, stuck1 = 0;
  for (let i = 0; i < 12; i++) {
    roost = null; await step('T', turnTo(th - p.th)); const g = await frame(p, 1700); draw();
    if (g && !q.doors.some(o => Math.hypot(o.x - g.x, o.y - g.y) < 500)) { q.doors.push({x:g.x, y:g.y}); const was = {...p}; if (await through1(g)) { q.gate = g; return true; } if (Math.hypot(p.x - was.x, p.y - was.y) < 100 && ++stuck1 > 2) return false; continue; }
    if (farFrom(from) > 1300) { const w = await askDoor(1); from = {x:p.x, y:p.y}; if (w.length) th = w[0]; }
    if (Math.abs(turnTo(th - p.th)) > 6) await step('T', turnTo(th - p.th)); await settled(); const free = await kit().room();
    if (free < 500) { if (++stuck1 > 2) return false; let ok = false; for (const far of [1500, 1100]) if (await goTo({x:p.x + far * Math.cos(th * RAD), y:p.y + far * Math.sin(th * RAD)}, 200, 99999) === 'ok') { ok = true; break; } if (!ok) return false; continue; }
    const r = await step('D', clamp(free - 350, 60, 700)); if (r.freed && ++stuck1 > 2) return false;
  }
  return false;
}
const REACHED = 420;
// 보이는 단서 쪽으로 다가간다. 다가가며 다시 보고 방향을 고친다. 침대처럼 낮은 것은 거리 센서가 놓치므로 사진에서 바닥에 닿은 곳으로도 잰다. 앞에 섰으면 true
async function chase(q, cue) {
  const p = kit().pos; let t = q.t, lost = 0, blocked = 0;
  for (let i = 0; i < 30; i++) {
    roost = null; const a = turnTo(Math.atan2(t.y - p.y, t.x - p.x) / RAD - p.th); if (Math.abs(a) > 6 && farFrom(t) > 150) await step('T', a);
    let hit = null; for (const pan of lost ? [0, 35, -35] : [0]) { await kit().headTo(pan, 0); hit = (await cuesNow(cue)).find(o => (o.k === t.k || t.k === 'hue') && Math.hypot(o.x - t.x, o.y - t.y) < Math.max(1300, o.far * .5)); if (hit) break; } await kit().headTo(0, 0);
    if (hit) { t = q.t = {...hit, seen:(t.k === hit.k ? t.seen || 1 : 0) + 1}; lost = 0; if (Math.abs(hit.a) > 10) await step('T', hit.a); } else lost++;
    await settled(); const free = await kit().room(), far = farFrom(t); map.beam(p, p.th, free); draw(); save();
    log(`${cueName(t)}까지 ${Math.round(far / 10)}cm, 앞 ${Math.round(free / 10)}cm${hit ? '' : ', 안 보임'}`);
    if (far < REACHED || free < 320 && far < 1000) return (t.seen || 1) > 1 || far < 1000 && lost < 3;
    if (lost > 3) return false;
    if (free < 320) { if (++blocked > 3) return false; const s = standNear(t); if (!s || await travel(s, 250) === 'noway') return false; continue; }
    if (!q.gate && !q.inside && far > 900 && !(q.framed && farFrom(q.framed) < 450)) { // 아직 문을 못 봤으면 재며 간다. 찾으면 문 가운데로
      q.framed = {x:p.x, y:p.y}; q.gate = doorBetween(q.from, null) || await frame(p, far); draw();
      if (q.gate) { await through1(q.gate); continue; }
      const a = turnTo(Math.atan2(t.y - p.y, t.x - p.x) / RAD - p.th); if (Math.abs(a) > 6) await step('T', a);
    }
    const r = await step('D', clamp(Math.min(free - 220, far - 330), 60, hit ? 450 : 300));
    if ((r.freed || r.why === 'near') && farFrom(t) < 800) return true;
    if (r.freed) {                                           // 문설주나 가구 모서리에 걸렸다. 같은 데를 또 밀지 않고 물러나 문을 다시 재거나 트인 쪽으로 비켜 간다
      if (++blocked > 3) return false; await reverse(300); if (!q.inside) { const g = await frame(p, 1500); if (g) { q.gate = g; await through1(g); continue; } }
      const aim = p.th; let side = 0, far1 = 0; for (const k of [1, -1]) { const f = Math.min(...[30, 45, 60].map(d => map.ray(p.x, p.y, aim + k * d, 2000).far)); if (f > far1) { far1 = f; side = k; } } await step('T', side * 45); await settled(); await step('D', clamp(now().front - 250, 60, 350));
    }
  }
  return false;
}
// 떠난 자리에서 여기(그리고 그 물건)까지 오는 길에 문처럼 좁은 목이 있었나. 거실에서 본 것을 방 안의 것으로 믿지 않게 한다
function doorBetween(a, t) {
  const p = kit().pos, way = map.paths(p, 99999, true), line = [t && {x:t.x, y:t.y}, {x:p.x, y:p.y}].filter(Boolean); let c = map.at(a.x, a.y); if (c < 0 || way.cost[c] === Infinity) return null; const back = []; for (; c >= 0; c = way.prev[c]) back.push(map.spot(c)); line.push(...back.reverse());
  let best = null; for (let i = 4; i < line.length - 4; i++) { const q = line[i], th = Math.atan2(line[i - 4].y - line[i + 4].y, line[i - 4].x - line[i + 4].x) / RAD, w = map.gap(q.x, q.y, th); if (w > 450 && w < 1150 && [700, -700].every(d => map.gap(q.x + d * Math.cos(th * RAD), q.y + d * Math.sin(th * RAD), th) > w + 350) && (!best || w < best.w)) best = {x:Math.round(q.x), y:Math.round(q.y), th:Math.round(th), w:Math.round(w)}; }
  return best;
}
async function lookBack1(q) {
  const p = kit().pos, at = {...p}; log('지나온 길에 문이 있었는지 보기');
  for (let i = 0; i < 4; i++) {
    const way = map.paths(p, 99999, true), line = []; let c = map.at(q.from.x, q.from.y); if (c < 0 || way.cost[c] === Infinity) return null; for (; c >= 0; c = way.prev[c]) line.unshift(map.spot(c));
    const next = line.find(o => farFrom(o) > 600); if (!next) return null; await step('T', turnTo(Math.atan2(next.y - p.y, next.x - p.x) / RAD - p.th));
    const g = await frame(p, 1700); if (g) return {...g, th:Math.round(turnTo(g.th + 180))};
    if (Math.hypot(p.x - at.x, p.y - at.y) > 2600 || await goTo(line.find(o => farFrom(o) > 900) || next, 150, 99999) !== 'ok') return null;
  }
  return null;
}
/* 집 구조(어느 방에 무엇이 있고 어느 방이 어느 방 맞은편인지)는 공개된 이 파일에 적지 않는다. 가족 암호를 아는 폰만 서버에서 받아 폰에 둔다 */
let houseAt = 0;
const getHouse = async (soon = false) => {                   // 못 받으면 1분 뒤에, 받았으면 한 시간 뒤에 다시. 찾아가라고 하면 바로
  if (Date.now() < houseAt && !soon || typeof askServer !== 'function' || typeof password === 'undefined' || !password) return; houseAt = Date.now() + 60e3;
  try {
    const r = await askServer({action:'home'}), h = r?.ok && r.home; if (!h) return; houseAt = Date.now() + 3600e3;
    for (const b of h.belong || []) if (BIG[b.k] && !home.belong.some(q => q.k === b.k && sameRoom(q.room, b.room))) home.belong.push({k:b.k, room:b.room});
    home.hues ||= []; for (const b of h.hues || []) if (HUES[b.hue] && !home.hues.some(q => q.hue === b.hue && sameRoom(q.room, b.room))) home.hues.push({hue:b.hue, room:b.room});
    home.opposite = h.opposite || home.opposite; if (h.plan) home.plan = h.plan; write('dugiHome', JSON.stringify(home)); log('집 구조를 받아 둠');
  } catch (e) {}
};
setInterval(getHouse, 5000);
// 맞은편 방의 물건이 지도에 있으면 거기서 먼 문부터 본다. 작을수록 먼저
const lean1 = (name, d) => {
  const facing = (home.opposite || []).filter(o => o.some(n => sameRoom(n, name))).map(o => o.find(n => !sameRoom(n, name))), ks = home.belong.filter(b => facing.some(f => sameRoom(b.room, f))).map(b => b.k), s = map.sights.filter(q => ks.includes(q.k));
  return s.length ? -.8 * Math.min(4000, ...s.map(q => Math.hypot(q.x - d.x, q.y - d.y))) : 0;
};
let been1 = null;                                            // 방금 찾아간 방. "거실로 나와"와 "여기 아니야"에 쓴다
async function arrived(q) {
  if (!q.roam && !q.done) { const s = await sureHere(q); if (errand !== q || !want) return; if (!s.ok) { // 단서가 모자라면 도착이라 하지 않고 자리를 다시 본다. 목표는 그대로다
      log(`${q.seek}인 줄 알았는데 단서가 모자라 다시 별 보기`); q.notIn = (q.notIn || 0) + 1; if (q.notIn % 3 === 0) await dash(900); Object.assign(q, {within:false, guess:false, linked:false, noPlan:false, stars:0, settles:0, loc:null, nearLoc:true, gate:null, t:null}); if (map.plan) map.plan.sure = false; return;
    } q.sure = s.why; log(`${q.seek} 안: ${s.why}`); }
  const p = kit().pos, old = map.rooms.find(r => sameRoom(r.name, q.seek)), at = {x:Math.round(p.x), y:Math.round(p.y)}, r = {...old, name:old?.name || q.seek, ...at, by:'been', stand:{...at, th:Math.round(p.th)}, from:q.from || old?.from, gate:q.gate || old?.gate};
  map.rooms = map.rooms.filter(o => o !== old && !(o.by === 'eyes' && Math.hypot(o.x - at.x, o.y - at.y) < 1000)).concat(r); map.asks = map.asks.filter(a => a.kind !== 'where' || Math.hypot(a.x - p.x, a.y - p.y) > 2500);
  been1 = {q:{...q, t:null}, at}; save(true); draw(); arrivedAt = {name:r.name, at:Date.now()}; log(`${r.name}에 도착${q.t ? ', ' + cueName(q.t) + ' 앞' : ''}`); if (q.roam) { errand = null; return; }
  q.done = true; try { let turn1 = 0; for (let i = 0; i < 9 && turn1 < 345; i++) turn1 += Math.abs((await step('T', clamp(360 - turn1, 20, 120) * (spinWay || 1))).went); log(`도착해서 ${Math.round(turn1)}° 돎`); } catch (e) { if (!(e instanceof Stop)) throw e; } if (!want) return; // 12/25 사용자 "목적지에 도착하면 한 바퀴 돌게 만들자"
  standBy(`${r.name} 찾아가기를 마침`); badge(`${r.name}에 왔어요${/하나만|못 물어/.test(q.sure || '') ? ' · ' + q.sure : ''} · "거실로 나와"라고 하면 나가요`);
}
// 한 번에 한 걸음. 할 것이 있었으면 true, 더 돌아다녀 봐야 하면 false
async function hunt() {
  if (errand.noPlan && Date.now() - (errand.noAt ||= Date.now()) > 120000) Object.assign(errand, {noPlan:false, noAt:0, stars:0, missed:0, linked:false}); // 다른 방법으로 2분 해 보고도 못 갔으면 다시 평면도로
  const q = errand, p = kit().pos, all1 = cuesOf(q.seek), cue = q.gate || q.inside || !all1.ks.length ? all1 : {ks:all1.ks, hues:[]} /* 빛깔은 거실에도 있을 수 있어 문을 지난 뒤에만 */, room = map.rooms.find(r => sameRoom(r.name, q.seek)); q.bad ||= []; q.scans ||= []; q.doors ||= [];
  if (q.made !== map.made) { q.made = map.made; q.bad = []; q.scans = []; q.doors = []; q.ways = []; q.t = null; q.skip = false; q.linked = false; }
  if (q.within && planOf() && map.plan) return settleIn(q, planOf());
  const plan = !q.noPlan && !q.t && !q.gate && !q.inside && planOf(); if (plan && plan.door(q.seek)) { q.from ||= {x:p.x, y:p.y}; if (await byPlan(q, plan)) return true; }
  if (adrift && !q.looked) { q.looked = true; map.views = []; lookedAt = null; await look(); return true; } // 새로 그리는 중이면 먼저 둘러보고, 전에 가 본 지도에서 자리를 찾아본다
  q.from ||= room?.stand && farFrom(room) < 1500 ? room.from : {x:p.x, y:p.y};
  if (q.t) {
    if ((q.t.tries = (q.t.tries || 0) + 1) > 4 || !await chase(q, cue)) { log(`${cueName(q.t)} 쪽은 아님`); if (!q.inside) q.gate = null; q.bad.push({x:q.t.x, y:q.t.y}); q.t = null; return true; }
    if (q.t.k !== 'hue' || !cue.ks.length) {
      const gate1 = q.inside || q.gate || doorBetween(q.from, q.t);    // 문을 지나야 다른 방이다
      if (!gate1 && !q.t.back) { q.t.back = true; const t = {...q.t}, g = await lookBack1(q); if (g) { q.gate = g; q.t = {...t, tries:0}; return true; } } // 문을 못 보고 지나왔을 수 있다. 온 길로 조금 돌아가 재 본다
      if (!gate1) { log(`${cueName(q.t)} 앞이지만 문을 지나지 않아 ${q.seek}이 아님`); q.bad.push({x:q.t.x, y:q.t.y}); q.t = null; return true; }
      if (gate1.w) { log(`문 지남 ${gate1.x},${gate1.y} ${gate1.th}° 폭 ${Math.round(gate1.w / 10)}cm`); q.gate = gate1; } await arrived(q); return true;
    }
    const hue = q.t; q.bad.push({x:hue.x, y:hue.y}); q.t = null; q.scans.push({x:p.x, y:p.y}); const o = await scan({ks:cue.ks, hues:[]}, 2, q.bad); if (o) q.t = {...o, seen:1}; return true; // 빛깔만으로는 그 방인지 모른다. 거기서 큰 물건을 찾는다
  }
  if (room && !q.skip) {                                     // 다녀온 적이 있거나 이름을 아는 자리
    log(`아는 ${room.name}${ro(room.name)}`); q.known = (q.known || 0) + 1; if (room.gate && farFrom(room) > 1500 && !await viaGate(room.gate)) log('아는 문으로 못 지남'); const why = farFrom(room) > 300 ? await travel(room, 250) : 'ok';
    if (why !== 'ok') { log(`${room.name} 가는 길이 끊김`); if (q.known > 1) q.skip = true; else await look(); return true; }
    if (room.stand) await step('T', turnTo(room.stand.th - p.th));
    const o = await scan(cue, 1, q.bad) || await scan(cue, 2, q.bad); if (o) { q.t = {...o, seen:1}; q.skip = true; q.inside = !!room.stand; return true; }
    if (room.stand || !cue.ks.length) { if (room.stand) await step('T', turnTo(room.stand.th - p.th)); await arrived(q); return true; }
    q.skip = true; if (room.by === 'eyes') map.rooms = map.rooms.filter(r => r !== room); return true;
  }
  if (!q.scans.some(s => farFrom(s) < 1500)) { q.scans.push({x:p.x, y:p.y}); const o = await scan(cue, 2, q.bad); if (o) { q.t = {...o, seen:1}; return true; } if (!q.gate) q.ways = (await askDoor()).map(th => ({th, x:p.x, y:p.y})).sort((a, b) => lean1(q.seek, {x:a.x + 2000 * Math.cos(a.th * RAD), y:a.y + 2000 * Math.sin(a.th * RAD)}) - lean1(q.seek, {x:b.x + 2000 * Math.cos(b.th * RAD), y:b.y + 2000 * Math.sin(b.th * RAD)})); if (q.ways?.length) return true; }
  if (q.ways?.length) {
    const w = q.ways.shift(); if (farFrom(w) > 500 && await travel(w, 300) !== 'ok') return true;
    if (await toDoor(q, w.th)) { q.scans.push({x:p.x, y:p.y}); const o = await scan(cue, 2, q.bad); if (o) { q.t = {...o, seen:1}; q.ways = []; } else q.gate = null; } return true;
  }
  const s = map.sights.filter(o => cue.ks.includes(o.k) && o.tall && !(o.k === 'bed' && map.sights.some(q => q.k === 'couch' && Math.hypot(q.x - o.x, q.y - o.y) < 1300)) && !q.bad.some(b => Math.hypot(b.x - o.x, b.y - o.y) < 900)).sort((a, b) => b.n - a.n || farFrom(a) - farFrom(b))[0]; // 전에 다니다 본 것
  if (s) { log(`지도에 적힌 ${BIG[s.k][0]} 쪽으로`); const at = standNear(s); if (at && await travel(at, 300) === 'ok') { await step('T', turnTo(Math.atan2(s.y - p.y, s.x - p.x) / RAD - p.th)); const o = await scan(cue, 2, q.bad); q.scans.push({x:p.x, y:p.y}); if (o) { q.t = {...o, seen:1}; return true; } } q.bad.push({x:s.x, y:s.y}); return true; }
  const d = map.doors().filter(d => !q.doors.some(o => Math.hypot(o.x - d.x, o.y - d.y) < 700)).sort((a, b) => farFrom(a) + lean1(q.seek, a) - farFrom(b) - lean1(q.seek, b))[0];
  if (d) {
    q.doors.push({x:d.x, y:d.y}); const side = [1, -1].map(k => ({x:d.x + k * 650 * Math.cos(d.th * RAD), y:d.y + k * 650 * Math.sin(d.th * RAD)})).sort((a, b) => farFrom(b) - farFrom(a))[0];
    log(`문 지나 보기 ${Math.round(d.x / 10)},${Math.round(d.y / 10)}`); if (await travel(side, 200) === 'ok') { q.gate = {x:d.x, y:d.y, th:Math.round(Math.atan2(side.y - d.y, side.x - d.x) / RAD), w:Math.round(d.wide)}; q.scans.push({x:p.x, y:p.y}); const o = await scan(cue, 2, q.bad); if (o) q.t = {...o, seen:1}; else { q.gate = null; } } return true;
  }
  return false;
}
// 가까이에서 가장 트인 자리로 간다. 돌아다니기는 켜지 않는다. 멈추라고 하면 거기서 끝. {ok, why, went}
async function toOpen() {
  const k = kit(), p = k.pos, from = {...p}, done = (ok, why) => { log(`트인 곳으로: ${why} ${Math.round(farFrom(from) / 10)}cm`); return {ok, why, went:Math.round(farFrom(from))}; }; quit = false; const late = setTimeout(() => { quit = true; }, 40000);
  try {
    if (!map) fresh(); if (!placed) {                         // 자리를 모르면 한 바퀴 재어 가장 멀리 트인 쪽으로 1.5m까지
      const beams = [], base = p.th; for (let i = 0; i < 2; i++) { const b = p.th; if ((await turnRead(180, (went, f) => beams.push({a:b + went, f}))).why === 'edge') break; }
      let best = null; for (let a = 0; a < 360; a += 15) { const near = beams.filter(b => Math.abs(turnTo(b.a - base - a)) < 18); if (near.length < 2) continue; const f = Math.min(...near.map(b => b.f)); if (!best || f > best.f) best = {a:base + a, f}; }
      if (!best || best.f < 600) return done(false, 'shut'); await step('T', turnTo(best.a - p.th)); await step('D', clamp(best.f - 350, 200, 1500)); return farFrom(from) > 250 ? done(true, 'ok') : done(false, 'shut');
    }
    const plan = planOf(), L = plan && map.plan && map.plan.made1 === map.made && map.plan.sure ? linkOf() : null, at0 = L?.back(p), room = L ? plan.roomAt(at0.x, at0.y) : '';
    const open = q => { let least = 1500, sum = 0; for (let a = 0; a < 360; a += 30) { const r = map.ray(q.x, q.y, a, 1500), f = r.wall ? r.far : 1500; least = Math.min(least, f); sum += f; } return Math.min(least, 900) + sum / 24; };
    for (let n = 0; n < 2; n++) {
      const way = map.paths(p, 99999), spots = [], c0 = map.at(p.x, p.y), here = open(p);
      for (let j = -75; j <= 75; j += 5) for (let i = -75; i <= 75; i += 5) { const c = c0 + j * N + i; if (c < 0 || c >= N * N || way.cost[c] === Infinity) continue; const q = map.spot(c), d = farFrom(q); if (d < 300 || d > 3000) continue; if (room) { const b = L.back(q); if (!sameRoom(plan.roomAt(b.x, b.y), room)) continue; } spots.push({x:q.x, y:q.y, v:open(q) - d * .12}); }
      const best = spots.sort((a, b) => b.v - a.v)[0]; if (!best || best.v < here + 60) return n || here > 900 ? done(true, n ? 'ok' : 'here') : done(false, 'shut');
      if (await goTo(best, 250) === 'ok') return done(true, 'ok');
    }
    return farFrom(from) > 500 ? done(true, 'part') : done(false, 'blocked');
  } catch (e) { if (e instanceof Stop) return done(false, quit ? 'late' : 'stuck'); throw e; } finally { clearTimeout(late); }
}
// "거실로 나와": 들어올 때 떠난 자리로 나와 탐사를 잇는다
function seaOut() {                                          // 평면도에서 자리를 알면 {plan, room, d: 거실로 나가는 문. 이미 거실이면 없음}
  const plan = planOf(); if (!plan || !map?.plan || unsure || !placed || map.plan.made1 !== map.made || !map.plan.sure || !(map.plan.conf > .6)) return null;
  const at = linkOf().back(kit().pos), room = plan.roomAt(at.x, at.y); if (sameRoom(room, '거실')) return {plan, room, d:null}; const d = room && plan.door(room); return d && sameRoom(d.from, '거실') ? {plan, room, d} : null;
}
async function comeOut() {
  const q = errand, sea = q.noPlan ? null : seaOut();
  if (sea) {                                                 // 평면도에서 어느 방인지 안다. 그 방 문으로 나온다. 거실에 닿으면 끝
    if (sea.d) { log(`평면도로 ${sea.room}에서 나가기`); const o1 = await viaPlan(sea.plan, sea.d, true); if (o1 === 'shut') return shutDoor(q, sea.d); if (!o1 && seaOut()?.d) { if (errand === q && (q.missed = (q.missed || 0) + 1) > 2) q.noPlan = true; return; } if (seaOut()?.d) return; }
    if (errand !== q) return; log('거실에 나옴'); errand = null; been1 = null; tried = []; outing = 1; log('나와서 탐사를 이어 감'); return;
  }
  if (q.gate && !await viaGate(q.gate, true)) log('아는 문으로 못 나옴'); const why = await travel(q.out, 400); log(`나오기: ${why}`);
  if (why !== 'ok' && ++q.tries < 3) { await look(); return; }
  if (why !== 'ok' && farFrom(q.out) > 1500) { setTimeout(() => { const r = move1?.('문밖으로 나가'); if (r && !['sad', 'curious'].includes(r.mood)) outside = Date.now(); else roam(true); }, 600); standBy('길을 못 찾아 카메라로 문을 찾아 나감'); return; }
  if (errand !== q) return; errand = null; been1 = null; tried = []; outing = 1; log('나와서 탐사를 이어 감');
}
let outside = 0;
setInterval(() => { if (outside && Date.now() - outside > 4000 && !kit()?.busy) { outside = 0; if (!want && car()?.on) { log('나와서 탐사를 이어 감'); roam(true); } } }, 700);
const mendRoom = t => t.replace(/(?:레고)?(?:연구실|작업실|실험실|연구소)/, '마스터휴방').replace(/마스터(?:유|류|휴우)(?:님)?(?:방|빵)/, '마스터휴방').replace(/(?:휴|유|류|휴우)(?:님)?(?:빵|방|팡)(?=으로|에|까지|로|가|찾|쪽)/, '휴방');
function roomAsk(t) {                                         // 방으로 가라는 말이면 맞은 것
  t = mendRoom(t); if (t.length > 26 || /(지마|지말|않|못|했|왜|어때|언제|얼마|말해|전해|찾았)/.test(t)) return null;
  const R = '((?:마스터휴(?:님)?|갱구당공공(?:님)?|휴(?:님)?|퀸(?:님)?|안|큰|작은|내|옷|공부)방|거실|주방|부엌|화장실|욕실|침실|서재)', END = '(?:줘|봐|자|라|와|요|해|볼래|줄래|야해|야돼|있어|가|라고)*$';
  const go = t.match(new RegExp(`^(?:이제|그럼|다시|혼자|너|지금|얼른|빨리|거실에서|여기서)*${R}(?:에|으로|로|까지|을|를|안|쪽|좀|한번|가서|찾아서|찾아|들어|들어가서|침대|앞|옆|나가서)*(?:가|와|이동|출발|데려다|데려가|안내|찾아|나와|나가|돌아와|돌아가|나오렴|나와라|나오라)${END}`));
  return go;
}
function questWords(t) {
  if (t.length > 26 || /(지마|지말|않|못|했|왜|어때|언제|얼마|말해|전해|찾았)/.test(t)) return null;
  const go = roomAsk(t);
  const out = /^(?:이제|그럼|다시|얼른|빨리)*(?:나와|밖으로나와|방에서나와|돌아와)(?:줘|봐|라|요)*$/.test(t) && been1 && waiting;
  if (been1 && waiting && /^(?:여기|여기는|여긴|거기)*(?:안방|그방|방|거기)?(?:이|가|은)?(?:아니야|아냐|아닌데|아니에요|틀렸어)$/.test(t)) { const q = been1.q; map.rooms = map.rooms.filter(r => !sameRoom(r.name, q.seek)); const back = {...q, skip:true, bad:[...(q.bad || []), {...been1.at}], scans:[...(q.scans || []), {...been1.at}], t:null}; roam(true); if (want) errand = back; return {reply:'네, 다시 찾아볼게요!', mood:'curious'}; }
  if (!go && !out) return null;
  if (!car()?.on) return {reply:line('noCar'), mood:'sad'};
  const name = go ? roomName(go[1]) : '거실', live = plain(name) === '거실', p = kit().power, near = map && map.rooms.filter(r => r.stand && !sameRoom(r.name, '거실')).sort((a, b) => farFrom(a) - farFrom(b))[0];
  if (live) {
    const to = map && (been1?.q.from || errand?.from || near && farFrom(near) < 3000 && near.from || map.rooms.find(r => sameRoom(r.name, '거실')) || seaOut()?.d && {...kit().pos}); if (!to && !out && !/나와|나가|돌아/.test(t)) return cuesOf(name).ks.length ? start({seek:name, roam:true}) : null;
    if (errand?.seek && !to) { errand = null; return {reply:roam(true), mood:'happy'}; } // 아직 거실을 떠나지 않았다
    if (!to || !map || !north && !placed) { const r = move1?.('문밖으로 나가'); if (r && !['sad', 'curious'].includes(r.mood)) { outside = Date.now(); if (want) standBy('거실로 나가는 중'); } return r || null; } // 지도에서 자리를 모르면 카메라로 문을 찾아 나간다
    return start({out:{x:to.x, y:to.y}, gate:near && farFrom(near) < 3500 ? near.gate : null, tries:0});
  }
  const cue = cuesOf(name); if (!cue.ks.length && !cue.hues.length && !planOf()?.door(name) && !map?.rooms.some(r => sameRoom(r.name, name))) return null;
  return start({seek:name});
  function start(e) { pickUp(true); const s = roam(true); if (!want || p.empty || p.charging || p.low >= 2) return {reply:s, mood:'sad'}; errand = e; quit = true; /* 하던 걸음은 거기까지 하고 새로 시킨 데로 */ if (e.seek) getHouse(true); return {reply:e.out ? '네, 나갈게요!' : `네, ${name}${ro(name)} 갈게요!`, mood:'happy'}; }
}
/* ── 평면도로 찾아가기 ── (12/25 사용자 "배가 별을 보고 위치를 파악해서 찾아가는 것처럼 … 평면도도 활용해야 돼", 목표 3분)
   60도씩 여섯 번 멈춰 찍고, 도는 동안 벽까지 거리를 잰다. 폰이 아는 물건은 폰에서, 나머지 단서는 사진 세 장을 한 장으로 묶어 묻는다(사람이 보이는 장은 뺀다).
   평면도에서 있을 만한 자리가 한곳으로 모이면 두기 지도에 벽과 바닥을 옅게 옮겨 그리고, 그 방 문 앞까지 길을 따라간다 */
let plan1 = null, planTold = '';
const planOf = () => { if (!home.plan || !window.dugiPlan) return null; const k = JSON.stringify(home.plan).length + ':' + home.plan.v; if (planTold !== k) { try { plan1 = new window.dugiPlan.Plan(home.plan); planTold = k; } catch (e) { plan1 = null; } } return plan1; };
const linkOf = () => map?.plan && window.dugiPlan.link(map.plan.me, map.plan.at);
async function starSheet(shots, out) {                       // 사진 한 장(네 칸)에서 단서들을 묻는다. out 에 {id, th}
  const k = kit(); if (k.starsView) { out.push(...await k.starsView(shots)); return; }
  if (!shots.length || typeof askServer !== 'function') return; const w = shots[0].c.width, h = shots[0].c.height, sheet = document.createElement('canvas'); sheet.width = w * 2; sheet.height = h * 2; const g = sheet.getContext('2d'); g.fillRect(0, 0, w * 2, h * 2); shots.forEach((q, i) => g.drawImage(q.c, i % 2 * w, (i >> 1) * h, w, h));
  const r = await askServer({action:'marks', heard:'', image:jpeg(sheet)}); if (!r?.ok) { log('단서 묻기 오류 ' + (r?.error || '')); return; }
  for (const s of r.seen || []) { const q = shots[s.photo - 1]; if (q && s.x >= 0 && s.x <= 1) out.push({id:s.id, th:q.th - Math.atan((s.x - .5) * w / q.lens) / RAD, sure:s.sure}); }
}
/* 양옆이 가깝고 앞뒤로 길게 트였으면 복도 (12/25 14:54 사용자: 복도인 것만 알면 일자로 쭉 가면 된다). 복도 안의 세로 자리는 몰라도 방향과 옆 자리는 알 수 있다. 열린 문으로 한쪽이 커질 수 있어 옆 넷 가운데 셋만 맞으면 된다 */
function hallShape(plan, beams) {
  const h = (plan.o.halls || [])[0]; if (!h || beams.length < 20) return null; const ys = h.poly.map(o => o[1]), wide = Math.max(...ys) - Math.min(...ys); let best = null;
  const at = (a, w) => beams.filter(b => Math.abs(turnTo(b.th - a)) < w).map(b => b.far), mid = l => l.sort((a, b) => a - b)[l.length >> 1];
  for (let a = 0; a < 180; a += 5) {
    const A = at(a, 9), B = at(a + 180, 9), l = Math.min(...at(a + 90, 14)), r1 = Math.min(...at(a - 90, 14)); if (!A.length || !B.length || !isFinite(l + r1)) continue; const fa = mid(A), fb = mid(B), sum = l + r1; if (l < 200 || r1 < 200 || Math.max(fa, fb) < 1700 || Math.min(fa, fb) < 600) continue;
    let fit = 0; for (const [o, d] of [[55, l], [125, l], [-55, r1], [-125, r1]]) { const f = at(a + o, 8), want1 = d / Math.cos(35 * RAD); if (f.length && Math.abs(mid(f) - want1) < want1 * .3) fit++; } const off = Math.abs(sum - wide); if (fit < 3 || off > 260) continue; const v = fit * 200 + Math.min(fa, 2000) + Math.min(fb, 2000) - off * 4; if (!best || v > best.v) best = {v, a, l, r:r1, fa, fb, h};
  }
  return best;
}
async function stars(q, plan) {                              // 한 바퀴 둘러보고 자리를 어림한다
  const k = kit(), p = k.pos, old = q.part, on1 = old && old.made === map.made && farFrom(old) < 120 && Date.now() - old.t < 300e3 ? old : null, w = q.part = on1 || {x:p.x, y:p.y, th:p.th, made:map.made, t:Date.now(), i:0, beams:[], seen:[], asked:[], shots:[], folk:0, way:glanceWay}; // 부름에 섰다 이어 가면 남은 쪽만 더 본다
  const {beams, seen, asked} = w, t0 = Date.now(); log(on1 ? `별 보기 이어서 ${w.i + 1}번째부터` : '별 보기 시작'); await k.headTo(0, carry()); if (on1) await turnRead(turnTo(w.th + 60 * w.way * w.i - p.th), (went, f) => {});
  const add = (th, f) => { beams.push({th, far:f >= 1900 ? 2000 : f + EYE}); map.beam(p, th, f); };
  for (let i = w.i; i < 6; i++) {
    w.i = i; if (quit) throw new Stop(); await k.ready(220); const th = p.th; add(th, now().front); let who = false, man = 0; const c = k.starsView ? null : k.copyOf?.(640), ds = k.detect ? await k.detect() : [];
    if (!aspect && c) aspect = Math.max(c.width, c.height) * k.LENS / c.height;
    for (const d of ds) { if (d.k === 'person') { if (d.score > .3) { who = true; man = d.angle; } continue; } const m = plan.o.marks.find(m => m.k === d.k); if (!m || d.score < .45 || ['bed', 'couch'].includes(d.k) && !tallEnough(d)) continue; seen.push({id:m.id, th:th + d.angle}); }
    if (who && Math.abs(man) > 7 && k.headTo) {              // 사람이 한쪽에 있으면 고개를 반대로 돌려 다시 찍어 본다. 그래도 보이면 뺀다
      await k.headTo(man > 0 ? -16 : 20, carry()); await k.ready(220); const pan = now().pan, c2 = k.starsView ? null : k.copyOf?.(640), ds2 = k.detect ? await k.detect() : []; if (Math.abs(pan) > 8 && !ds2.some(d => d.k === 'person' && d.score > .3)) { who = false; w.shots.push({th:th + pan, c:c2, found:k.lastFound, lens:c2 ? Math.max(c2.width, c2.height) * k.LENS : 0}); } else w.folk++; await k.headTo(0, carry());
    } else if (who) w.folk++; else if (c || k.starsView) w.shots.push({th, c, found:k.lastFound, lens:c ? Math.max(c.width, c.height) * k.LENS : 0});
    if (w.shots.length === 4 || i === 5 && w.shots.length) { const s = w.shots; w.shots = []; let ok = false; const job = starSheet(s, seen).catch(() => {}).then(() => { ok = true; }); asked.push({job, get ok() { return ok; }}); }
    w.i = i + 1; if (i < 5) await turnRead(turnTo(w.th + 60 * w.way * (i + 1) - th), (went, f) => add(th + went, f));
  }
  for (const from = Date.now(); asked.some(a => !a.ok) && Date.now() - from < 7000;) await k.pause(50);
  const hint = map.plan && linkOf().back(p), door1 = plan.door(q.seek), near1 = !!hint && Math.hypot(hint.x - door1.x, hint.y - door1.y) < 1800, nearDoor = q.notIn > 0 || near1 || q.stars > 1 || new Set(seen.map(o => o.id).filter(id => sameRoom(plan.o.marks.find(m => m.id === id)?.room || '', q.seek))).size > 1; if (nearDoor && !q.nearLoc) { q.nearLoc = true; q.loc = null; } // 문 가까이까지 갔거나, 그 방 물건이 두 가지 넘게 보이거나, 한 번 봐서 몰랐으면 이미 그 방 안일 수도 있다
  if (!q.loc || q.locMade !== map.made) { q.loc = new window.dugiPlan.Locator(plan, plan.door(q.seek).from, nearDoor ? q.seek : ''); q.locMade = map.made; } else q.loc.move(q.locAt, p);
  const L = q.loc, folk = w.folk, one = {}; q.part = null; for (const s of seen) (one[s.id] ||= []).push(s); // 같은 단서가 옆 사진에도 보이면 하나로
  const marks = []; for (const id in one) { const g = one[id].map(s => turnTo(s.th - p.th)); while (g.length) { const a = g.shift(), near = [a]; for (let i = g.length; i--;) if (Math.abs(turnTo(g[i] - a)) < 25) near.push(g.splice(i, 1)[0]); marks.push({id, a:a + near.reduce((s, b) => s + turnTo(b - a), 0) / near.length}); } }
  if (map.plan) { const at = linkOf().back(p); for (let i = 0; i < L.all.length * .3; i++) L.all[i] = {x:at.x + (Math.random() - .5) * 1200, y:at.y + (Math.random() - .5) * 1200, th:at.th + (Math.random() - .5) * 40, w:1}; }
  const roomOf = id => plan.o.marks.find(o => o.id === id)?.room || '', kinds = {}; q.saw = (q.saw || []).filter(s => farFrom(s) < 3000); for (const m of marks) if (roomOf(m.id)) q.saw.push({id:m.id, x:p.x, y:p.y}); for (const s of q.saw) (kinds[plain(roomOf(s.id))] ||= new Set()).add(s.id); const two = room => { const all = plan.o.marks.filter(o => o.room && sameRoom(o.room, room)).length; return all < 2 || (kinds[plain(room)]?.size || 0) > 1; };
  for (let i = marks.length; i--;) { const room = roomOf(marks[i].id); if (room && !two(room) && !(nearDoor && sameRoom(room, q.seek))) marks.splice(i, 1); } // 거실의 깔개를 침대로 볼 때가 많다(12/25 실물 여섯 번). 그 방 물건이 두 가지는 보여야 셈에 넣는다
  const hall = q.hall1 = hallShape(plan, beams); if (hall) {
    const xs = hall.h.poly.map(o => o[0]), ys = hall.h.poly.map(o => o[1]), x0 = Math.min(...xs) + 150, x1 = Math.max(...xs) - 250; for (const o of L.all) if (o.x < x0 - 400 || o.x > x1 + 200 || o.y < Math.min(...ys) || o.y > Math.max(...ys)) o.w *= .15;
    for (let i = 0; i < L.all.length * .3; i++) { const d = i % 2 * 180, y = d ? Math.min(...ys) + hall.l : Math.max(...ys) - hall.l; L.all[Math.random() * L.all.length | 0] = {x:x0 + Math.random() * (x1 - x0), y:y + (Math.random() - .5) * 120, th:hall.h.th + d - (hall.a - p.th) + (Math.random() - .5) * 8, w:.6}; }
  }
  L.update(beams.map(b => ({a:turnTo(b.th - p.th), far:b.far})), marks); const b = L.best(), own = new Set(marks.filter(m => sameRoom(plan.o.marks.find(o => o.id === m.id)?.room || '', q.seek)).map(m => m.id)); q.own = [...own]; if (!two(plan.roomAt(b.x, b.y) || '')) b.conf = Math.min(b.conf, .3); /* 그 방 물건이 둘은 보여야 이미 그 방이라고 믿는다 */ q.locAt = {...p};
  if (hall) { let e = 0, w = 0; for (const o of L.all) { const c = Math.cos((o.th - p.th + hall.a - hall.h.th) * RAD); e += o.w * Math.sign(c); w += o.w; } hall.way = w ? e / w : 0; log(`복도 모양: 폭 ${Math.round((hall.l + hall.r) / 10)}cm, 끝 문 쪽 ${Math.round(turnTo((hall.way >= 0 ? hall.a : hall.a + 180) - p.th))}°, 방향 믿음 ${Math.abs(hall.way).toFixed(2)}`); }
  log(`별 보기 ${((Date.now() - t0) / 1000).toFixed(0)}초: 단서 ${marks.map(m => m.id + ' ' + Math.round(m.a) + '°').join(', ') || '없음'}${folk ? `, 사람이 보여 뺀 사진 ${folk}` : ''} → ${plan.roomAt(b.x, b.y)} ${Math.round(b.x / 10)},${Math.round(b.y / 10)} ${Math.round(turnTo(b.th))}° 믿음 ${b.conf.toFixed(2)}`); return b;
}
let unpainted = null;
function paint(plan, b) {                                    // 평면도의 벽과 바닥을 옅게 옮긴다. 직접 잰 칸은 그대로 두고, 문 언저리는 벽을 안 그린다(자리가 조금 어긋나도 문이 막히지 않게)
  const p = kit().pos; if (unpainted?.made === map.made) { for (const [c, was, now1] of unpainted.list) if (map.odds[c] === now1) map.odds[c] = was; for (const c of unpainted.no) map.mark[c] &= ~STUCK; } unpainted = {made:map.made, list:[], no:[]};
  map.tax = new Uint8Array(N * N); legZones(); map.plan = {me:{x:p.x, y:p.y, th:p.th}, at:{x:b.x, y:b.y, th:b.th}}; const L = linkOf(), gates = plan.o.doors;
  for (let c = N * 6; c < N * (N - 6); c++) {
    const s = map.spot(c); if (Math.hypot(s.x - p.x, s.y - p.y) > 14000) continue; const o = L.back(s), e = plan.at(o.x, o.y); if (e < 0) continue; if (plan.avoid(o.x, o.y)) map.tax[c] = 1;
    if (plan.banned(o.x, o.y)) { map.tax[c] = 1; if (!(map.mark[c] & STUCK)) { map.mark[c] |= STUCK; unpainted.no.push(c); } continue; } // 전에 지나간 칸이어도 막는다
    if (!(map.mark[c] & (BEEN | STUCK)) && Math.hypot(s.x - p.x, s.y - p.y) > 200 && plan.nogo(o.x, o.y)) { map.mark[c] |= STUCK; unpainted.no.push(c); continue; } // 거리 센서가 놓치는 낮은 것은 걸린 곳처럼 적어 비켜 간다
    const v = map.odds[c]; if (Math.abs(v) >= .3 || map.mark[c]) continue; const door = gates.some(d => Math.hypot(d.x - o.x, d.y - o.y) < d.w * .5 - 30);
    const to = plan.gap[e] < 40 && !door && !gates.some(d => Math.hypot(d.x - o.x, d.y - o.y) < 480) ? .6 : door || plan.roomAt(o.x, o.y) && plan.gap[e] > 60 ? -.36 : null; if (to === null) continue; map.odds[c] = Math.fround(to); unpainted.list.push([c, v, map.odds[c]]);
  }
}
const gateOf = (d, L) => { const g = L.to(d); return {x:g.x, y:g.y, th:Math.round(turnTo(g.th)), w:d.w, at:d}; };
// 평면도의 문으로 가서 문틀을 재어 자리를 바로잡고 지난다
/* 평면도의 길을 따라 at(지도 자리)까지. 거리 센서는 넓게 퍼져 좁은 길을 막힌 것으로 적으므로, 앞이 트였으면 지도의 벽보다 평면도를 믿고 간다. 막히거나 걸리면 그 자리를 비싸게 치고 다시 길을 고른다 */
/* 다닌 길에서 배우기: 부딪힌 자리와 막힘없이 지나간 길을 평면도 자리로 적어 두었다가 다음 길 고르기에 쓴다. 폰에만 남는다 */
let learned = null;
function lessons() { if (!learned) { try { learned = JSON.parse(read('dugiTrail') || ''); } catch (e) {} if (!learned?.hits) learned = {hits:[], ok:[]}; } const old = Date.now() - 2 * 864e5; learned.hits = learned.hits.filter(h => h.t > old).slice(-40); learned.ok = learned.ok.slice(-80); return learned; }
const keepLessons = () => { try { write('dugiTrail', JSON.stringify(learned)); } catch (e) {} };
function learnHit(x, y) { const L = lessons(), o = linkOf().back({x, y}), old = L.hits.find(h => Math.hypot(h.x - o.x, h.y - o.y) < 250); if (old) { old.t = Date.now(); old.n++; } else L.hits.push({x:Math.round(o.x), y:Math.round(o.y), n:1, t:Date.now()}); keepLessons(); }
function learnWay(a, b) { const L = lessons(), k = linkOf(), p = k.back(a), q = k.back(b), l = Math.hypot(q.x - p.x, q.y - p.y); if (l < 150) return; L.ok.push([p.x, p.y, q.x, q.y].map(Math.round)); L.hits = L.hits.filter(h => { const t = clamp(((h.x - p.x) * (q.x - p.x) + (h.y - p.y) * (q.y - p.y)) / l / l, 0, 1); return Math.hypot(p.x + t * (q.x - p.x) - h.x, p.y + t * (q.y - p.y) - h.y) > 130; }); keepLessons(); }
function recallHits(hit) { if (map.taught) return; map.taught = true; const k = linkOf(); for (const h of lessons().hits) { const s = k.to(h); if (!hit.some(o => Math.hypot(o.x - s.x, o.y - s.y) < 200)) hit.push({x:s.x, y:s.y, r:200}); } if (lessons().hits.length || lessons().ok.length) log(`전에 다닌 길을 떠올림: 막힌 곳 ${learned.hits.length}, 지난 길 ${learned.ok.length}`); }
async function sail(plan, at, close) {
  const p = kit().pos, hit = map.hits ||= []; recallHits(hit); let shut = 0, still = 0, turns = 0, was = {...p};
  for (let i = 0; i < 24; i++) {
    if (farFrom(at) < close) return 'ok'; if (quit) throw new Stop(); roost = null;
    if (legsNear() && tight() && await gapOut()) { shut = still = 0; was = {...p}; continue; } // 방을 찾아가다가도 의자 다리 사이에 끼면 가장 넓은 틈으로 곧게 나온다(12/25 16:05 실물)
    if (farFrom(was) > 250) { was = {...p}; still = 0; shut = Math.max(0, shut - 2); } if (still > 1 && turns < 8) { still = 0; turns++; if (await detour(plan, at, hit)) { shut = Math.max(0, shut - 2); continue; } } // 같은 자리에서 두 번 막히면 제자리에서 셈만 하지 말고 옆으로 비켜 간다
    const L = linkOf(), way = plan.path(L.back(p), L.back(at), hit.map(L.back), lessons().ok); if (!way?.length) return travel(at, close); if (shut > (map.plan.conf > .9 ? 7 : 3)) { log('평면도와 달리 자꾸 막힘. 자리를 잘못 안 것 같음'); return 'lost'; } let to = L.to(way[0]); if (farFrom(to) < 120 && way[1]) to = L.to(way[1]);
    const a = turnTo(Math.atan2(to.y - p.y, to.x - p.x) / RAD - p.th); if (Math.abs(a) > 6) { const base = p.th; await turnRead(a, (went, f) => map.beam(p, base + went, f)); } await settled(); const far = farFrom(to), front = now().front, bump = d => { const x = p.x + d * Math.cos(p.th * RAD), y = p.y + d * Math.sin(p.th * RAD), old = hit.find(h => Math.hypot(h.x - x, h.y - y) < 250); if (old) old.r = Math.min(600, (old.r || 250) + 120); else hit.push({x, y, r:250}); if (hit.length > 90) hit.shift(); shut++; still++; learnHit(x, y); };
    if (front < 330 && far > front) { map.beam(p, p.th, front); if (front > 230 && far < 260) { await step('D', 80); continue; } bump(EYE + front); if (front < 170) await reverse(120); continue; }
    const a0 = {...p}, r = far > 260 && front > 550 ? await step('G', far, sailor(to)) : await step('D', clamp(Math.min(far, front - 220), 50, 400)); draw(); save(); if (!r.freed && ['ok', 'time', 'near'].includes(r.why)) learnWay(a0, p); if (r.freed) { bump(300); const last = hit.last; hit.last = {x:p.x, y:p.y, n:last && farFrom(last) < 300 ? last.n + 1 : 1}; if (hit.last.n > 1) { await reverse(350); bump(500); if (hit.last.n > 2 && await dash(500)) hit.last = null; } } else if (Math.abs(r.went) < 40) { shut++; still++; }
  }
  return farFrom(at) < close * 2 ? 'ok' : 'noway';
}
/* 앞이 막혔을 때(12/25 실물: 문까지 2.2m 를 남기고 제자리에서 일곱 번 막혔다고 세고 그만둠). 좌우를 재어, 정말 트인 쪽 가운데 거기서 문까지 남는 길이 가장 짧은 쪽으로 옮긴다 */
async function detour(plan, at, hit) {
  const p = kit().pos, all = [], mid = p.th, take = base => (went, f) => { all.push({th:base + went, far:f}); map.beam(p, base + went, f); }; if (now().front < 200) await reverse(120); take(p.th)(0, now().front);
  for (const a of [80, -80]) { await turnRead(turnTo(mid + a - p.th), take(p.th)); await settled(); take(p.th)(0, now().front); }
  for (let a = -90, last = null; a <= 90; a += 8) { const near = all.filter(b => Math.abs(turnTo(b.th - mid - a)) < 7); if (!near.length) continue; const far = Math.min(...near.map(b => b.far)) + EYE; if (far > 750) continue; const x = p.x + far * Math.cos((mid + a) * RAD), y = p.y + far * Math.sin((mid + a) * RAD); if (last && Math.hypot(last.x - x, last.y - y) < 130) continue; last = {x, y}; if (!hit.some(h => Math.hypot(h.x - x, h.y - y) < 130)) hit.push({x, y, r:170}); } while (hit.length > 90) hit.shift(); // 막은 것의 모양을 통째로 적어야 돌아서자마자 같은 것에 또 막히지 않는다
  const L = linkOf(), goal = L.back(at), bumps = hit.map(L.back), len = o => { const w = plan.path(o, goal, bumps, lessons().ok); if (!w?.length) return 1e9; let s = 0, q = o; for (const e of w) { s += Math.hypot(e.x - q.x, e.y - q.y); q = e; } return s; }; let best = null;
  for (let a = -100; a <= 100; a += 10) { const near = all.filter(b => Math.abs(turnTo(b.th - mid - a)) < 17); if (near.length < 2) continue; const far = Math.min(...near.map(b => b.far)) - 220; if (far < 220) continue;
    for (const d of [300, 500, 750]) { if (d > far) break; const x = p.x + d * Math.cos((mid + a) * RAD), y = p.y + d * Math.sin((mid + a) * RAD), o = L.back({x, y}); if (stayIn && !sameRoom(plan.roomAt(o.x, o.y), stayIn) || plan.nogo(o.x, o.y) || hit.some(h => Math.hypot(h.x - x, h.y - y) < (h.r || 250) - 60)) continue; const v = len(o) + d * .6 + Math.abs(a) * 1.5; if (v < (best?.v ?? 9e8)) best = {v, a, d}; } }
  if (!best) { log('좌우도 막혀 뒤로 물러남'); await reverse(350); return false; }
  log(`막혀서 ${Math.round(best.a)}° 쪽으로 ${Math.round(best.d / 10)}cm 비켜 감`); await turnRead(turnTo(mid + best.a - p.th), take(p.th)); const r = await step('D', best.d); draw(); save(); return Math.abs(r.went) > 100;
}
// 길게 달리며 to 쪽으로 튼다. drive() 와 같지만 지도에 적힌 벽으로는 서지 않는다(앞 센서와 허브가 세운다)
function sailor(to) {
  const p = kit().pos, from = {...p}, here = {...p}; let at = 0;
  return went => {
    if (quit) return null; const h = compass(); here.th = h !== null && north !== null && sign ? north + sign * h : from.th; here.x = from.x + went * Math.cos(here.th * RAD); here.y = from.y + went * Math.sin(here.th * RAD);
    learnFloor(); if (now().at !== at) { at = now().at; map.beam(here, here.th, now().front); if (went > 40) map.been(from, here); } if (careful(here)) return null;
    const off = turnTo(Math.atan2(to.y - here.y, to.x - here.x) / RAD - here.th); return Math.hypot(to.x - here.x, to.y - here.y) < 250 ? 0 : clamp(off * 1.5, -25, 25);
  };
}
/* 복도 들머리에서 좌우 벽을 한 번 재어 자리를 맞춘다. 그 뒤로는 끝까지 한 번에 곧게 간다 (12/25 14:24 사용자: 복도를 보면 쭉 직진. 거실을 길게 건너는 동안 옆으로 50cm쯤 어긋나 벽에 걸리며 헤맸다) */
async function hallFix(plan, hall) {
  const p = kit().pos, L = linkOf(), here = L.back(p), mid = p.th + turnTo(hall.th - here.th), all = [], take = base => (went, f) => { all.push({th:base + went, far:f >= 1900 ? 2000 : f + EYE}); map.beam(p, base + went, f); };
  const s = turnTo(mid - p.th) > 0 ? -1 : 1; for (const to of [100 * s, 40 * s, -20 * s, -100 * s, 0]) { await turnRead(turnTo(mid + to - p.th), take(p.th)); await settled(); take(p.th)(0, now().front); }
  const fit = window.dugiPlan.refine(plan, here, all.map(b => ({a:turnTo(b.th - p.th), far:b.far})), true), score = fit.v / all.length; log(`복도에서 자리 맞춤 ${Math.round(Math.hypot(fit.x - here.x, fit.y - here.y) / 10)}cm ${Math.round(turnTo(fit.th - here.th))}°, 맞음 ${score.toFixed(2)}`);
  if (score < .05) return false; if (errand) errand.hall = score; { Object.assign(map.plan, {me:{x:p.x, y:p.y, th:p.th}, at:{x:fit.x, y:fit.y, th:fit.th}}); paintAgain(plan); } return true;
}
/* 문이 닫혔는지: 문 자리로 쏜 거리가 모두 문짝까지에서 끝나고, 나머지 둘레는 평면도와 잘 맞을 때만 */
function doorShut(plan, d, all, here) {
  const p = kit().pos, bs = all.map(b => ({a:turnTo(b.th - p.th), far:b.far})), at1 = b => { const g = Math.atan2(d.y - b.y, d.x - b.x) / RAD, far = Math.hypot(d.x - b.x, d.y - b.y), wide = Math.atan2(d.w * .32, far) / RAD; return {far, on:q => Math.abs(turnTo(b.th + q.a - g)) < wide}; };
  const o0 = at1(here), rest = bs.filter(q => !o0.on(q)); if (rest.length < 12) return false; const fit = window.dugiPlan.refine(plan, here, rest), o = at1(fit), mid = bs.filter(o.on); if (mid.length < 4 || o.far > 1500 || fit.v / rest.length < -.25) return false;
  return mid.filter(q => q.far < o.far + 170 && q.far > o.far - 260).length >= mid.length * .85;
}
// 문 앞에서 정면을 찍어 그 문이나 그 방 물건이 보이는지. 사람이 보이면 보내지 않고 모른다고 한다
async function doorSeen(plan, d, back) {
  const k = kit(), p = k.pos, g = gateOf(d, linkOf()), dir = Math.atan2(g.y - p.y, g.x - p.x) / RAD, out = [], a = turnTo(dir - p.th); if (Math.abs(a) > 6) await step('T', a); await k.headTo(0, Math.min(carry(), 10)); await k.ready(250);
  const c = k.starsView ? null : k.copyOf?.(640), ds = k.detect ? await k.detect() : []; if (ds.some(o => o.k === 'person' && o.score > .3) || !c && !k.starsView) return false; let ok = false;
  starSheet([{th:p.th, c, found:k.lastFound, lens:c ? Math.max(c.width, c.height) * k.LENS : 0}], out).catch(() => {}).then(() => { ok = true; }); for (const from = Date.now(); !ok && Date.now() - from < 5000;) await k.pause(50);
  const here = (id, th) => { const m = plan.o.marks.find(o => o.id === id); return m && Math.abs(turnTo(th - dir)) < 30 && (sameRoom(m.room || '', back ? d.from : d.to) || /door/.test(id) && Math.hypot(m.x - d.x, m.y - d.y) < 300); };
  const yes = out.filter(o => here(o.id, o.th)).map(o => o.id); log(`문 앞에서 봄: ${yes.join(', ') || '문이 안 보임'}`); return yes.length > 0;
}
/* 평면도의 문으로 가서, 문 쪽을 보고 좌우로 천천히 재어 자리를 바로잡고 지난다. 문설주를 못 가려내도 가장 그럴듯한 자리로 간다. back: 그 방에서 나오기. 돌려주는 것은 지도에서의 문 {x, y, th: 들어가는 쪽, w} */
async function viaPlan(plan, d, back) {
  const p = kit().pos, h0 = linkOf().back(p), lane = !back && plan.lane(h0.x, h0.y);
  if (lane && Math.hypot(lane.x - h0.x, lane.y - h0.y) > 500) { log(`먼저 벽 쪽으로 ${Math.round(Math.hypot(lane.x - h0.x, lane.y - h0.y) / 10)}cm`); const w = await sail(plan, linkOf().to(lane), 380); if (w === 'lost' && farFrom(linkOf().to(lane)) > 1500) return null; } // 12/25 사용자: 우선 벽 쪽으로 바로 나가고, 거기서부터 벽 쪽 길로
  const h1 = linkOf().back(p), hall = !back && plan.hall(d.to, h1.x, h1.y); if (hall && sameRoom(plan.roomAt(h1.x, h1.y), d.from) && await sail(plan, linkOf().to(hall), 350) === 'ok' && !await hallFix(plan, hall)) return null;
  for (let n = 0; n < 3; n++) {
    let g = gateOf(d, linkOf()), th = g.th + (back ? 180 : 0), c = Math.cos(th * RAD), s = Math.sin(th * RAD); const off = [850, 700, 1000][n], aside = back ? 3 * (d.lean || 0) : 0, at = {x:g.x - off * c - aside * Math.sin(g.th * RAD), y:g.y - off * s + aside * Math.cos(g.th * RAD)}; // 나올 때는 안으로 열린 문짝에서 비켜 선다
    if (farFrom(at) > 220) { const w = await sail(plan, at, 180); if (w !== 'ok') log(`문 앞까지 못 감 ${Math.round(farFrom(at) / 10)}cm 남음`); if (w === 'lost') return null; if (w !== 'ok' && farFrom(at) > 700) return null; }
    const mid = Math.atan2(g.y - p.y, g.x - p.x) / RAD, all = [], take = base => (went, f) => { all.push({th:base + went, far:f >= 1900 ? 2000 : f + EYE}); map.beam(p, base + went, f); }; await turnRead(turnTo(mid + 60 - p.th), take(p.th));
    for (const to of [20, -20, -60, 0]) { await settled(); take(p.th)(0, now().front); await turnRead(turnTo(mid + to - p.th), take(p.th)); }
    const L = linkOf(), here = L.back(p), fit = window.dugiPlan.refine(plan, here, all.map(b => ({a:turnTo(b.th - p.th), far:b.far}))); log(`문 앞에서 자리 맞춤 ${Math.round(Math.hypot(fit.x - here.x, fit.y - here.y) / 10)}cm ${Math.round(turnTo(fit.th - here.th))}°, 맞음 ${(fit.v / all.length).toFixed(2)} (${Math.round(fit.x / 10)},${Math.round(fit.y / 10)})`);
    if (d.shut) { const shut = doorShut(plan, d, all, here); if (shut) { if (errand) errand.shutN = (errand.shutN || 0) + 1; log(`문이 닫혀 보임 ${errand?.shutN || 1}번째`); if ((errand?.shutN || 0) > 1) return 'shut'; await reverse(150); continue; } if (errand) errand.shutN = 0; }
    if (!back && errand) errand.passed = false; if (!back && errand && (errand.hall > .1 && fit.v / all.length > .05 || fit.v / all.length > .3)) errand.passed = true; // 복도와 문 앞이 둘 다 평면도와 맞았으면 다른 방일 수 없다
    const score = fit.v / all.length, off1 = Math.hypot(fit.x - here.x, fit.y - here.y); // 12/25 실물: 바른 문 앞에서 4cm 차이에 -.36, 30cm 차이에 -.24 로 버리고 2분을 헤맸다. 셈한 자리와 가까우면 넉넉히 받고, 아리송하면 눈으로 본다
    if (score < -.2 && !(score > -.4 && (map.plan.conf > .9 || off1 < 350)) && !(score > -.4 && off1 < 150)) { if (score < -.48 || !await doorSeen(plan, d, back)) { log('문 앞이 평면도와 안 맞음'); map.plan.close = score > -.48; return null; } log('문이나 방 안 물건이 보여서 들어감'); }
    Object.assign(map.plan, {me:{x:p.x, y:p.y, th:p.th}, at:{x:fit.x, y:fit.y, th:fit.th}, rough:score < -.3}); paintAgain(plan); g = gateOf(d, linkOf()); th = g.th + (back ? 180 : 0); c = Math.cos(g.th * RAD); s = Math.sin(g.th * RAD);
    const lean = d.lean || 0, to = {x:g.x - s * lean, y:g.y + c * lean, th}; if (await through1(to, th) || await slipIn(to, th)) return {x:Math.round(to.x), y:Math.round(to.y), th:Math.round(turnTo(g.th)), w:d.w}; await reverse(250);
  }
  return null;
}
/* 문 바로 앞에서 막혔을 때(12/25 14:44 실물: 다시 맞출 때마다 자리가 30cm씩 달라 다섯 번 물러났다). 평면도 대신 지금 잰 거리에서 문틀 사이 트인 쪽의 가운데를 골라 바로 들어간다 */
async function slipIn(g, th) {
  const p = kit().pos, c = Math.cos(th * RAD), s = Math.sin(th * RAD), past = () => (p.x - g.x) * c + (p.y - g.y) * s;
  for (let n = 0; n < 2; n++) {
    if (past() > 100) return true; if (past() < -1100 || Math.abs((p.y - g.y) * c - (p.x - g.x) * s) > 700) return false; if (past() > -480) await reverse(clamp(520 + past(), 80, 350));
    const all = [], take = base => (went, f) => { all.push({th:base + went, far:f + EYE}); map.beam(p, base + went, f); }; const s0 = turnTo(th - p.th) > 0 ? -1 : 1; for (const to of [65 * s0, 0, -65 * s0]) { await turnRead(turnTo(th + to - p.th), take(p.th)); await settled(); take(p.th)(0, now().front); }
    const left = -past(), open = a => { const near = all.filter(b => Math.abs(turnTo(b.th - th - a)) < 4); return near.length > 0 && near.every(b => b.far * Math.cos(a * RAD) > left + 260); }; let best = null, from = null;
    for (let a = -60; a <= 63; a += 3) { if (a <= 60 && open(a)) { from ??= a; continue; } if (from !== null) { const v = a - 3 - from; if (!best || v > best.v) best = {v, a:(from + a - 3) / 2}; from = null; } }
    if (!best || best.v < 12 || Math.abs(best.a) > 46) { log('문 앞인데 트인 틈이 안 보임'); return false; }
    const side = left * Math.tan(best.a * RAD); log(`문틈 ${Math.round(best.a)}°, 폭 ${Math.round(best.v)}°. 가운데로 바로 들어감`); const gap = {x:p.x + left * c - side * s, y:p.y + left * s + side * c};
    if (Math.abs(side) > 90) { const at = {x:gap.x - 330 * c, y:gap.y - 330 * s}; await step('T', turnTo(Math.atan2(at.y - p.y, at.x - p.x) / RAD - p.th)); if (Math.abs(now().front) > 200) await step('D', clamp(farFrom(at), 60, 500)); }
    const to = {x:gap.x + 380 * c, y:gap.y + 380 * s}; for (let i = 0; i < 5 && farFrom(to) > 120; i++) { const a = turnTo(Math.atan2(to.y - p.y, to.x - p.x) / RAD - p.th); if (Math.abs(a) > 80) break; if (Math.abs(a) > 5) await step('T', a); const r = await step('D', clamp(farFrom(to), 60, 450)); if (r.freed || r.why !== 'ok') break; }
  }
  return past() > 100;
}
async function byPlan(q, plan) {                             // 한 걸음. 도착까지 갔거나 더 볼 것이 있으면 true, 평면도로는 안 되면 false
  const p = kit().pos, door = plan.door(q.seek); q.stars ||= 0; if (!door) return false;
  if (!q.linked) {
    if (map.plan && map.plan.made1 === map.made && !unsure && map.plan.sure) { q.linked = true; paintAgain(plan); } // 방금 전까지 평면도에서 자리를 알고 다녔다
    else {
      if (q.stars > 9) { log('평면도로 자리를 못 찾아 다른 방법으로'); q.noPlan = true; return false; }
      const b = await stars(q, plan); q.stars++; const ok = b.conf > (q.stars > 3 ? .55 : .65);
      if (!ok && q.hall1) {                                   // 복도 안이면 방향만 정해 목적지 쪽으로 가운데를 따라 길게 가서 다시 본다
        const h = q.hall1, xs = h.h.poly.map(o => o[0]), far1 = h.h.rooms.includes(q.seek), east = h.way >= 0 ? h.a : h.a + 180, a = far1 ? east : east + 180, front = turnTo(a - h.a) ** 2 < 8100 ? h.fa : h.fb, side = turnTo(a - h.a) ** 2 < 8100 ? (h.l - h.r) / 2 : (h.r - h.l) / 2;
        if (front > 700) { log(`복도를 따라 ${far1 ? '끝 문' : '트인'} 쪽으로`); const go = front >= 1900 ? 2200 : front - 450, to = {x:p.x + go * Math.cos(a * RAD) - side * Math.sin(a * RAD), y:p.y + go * Math.sin(a * RAD) + side * Math.cos(a * RAD)}; await step('T', turnTo(Math.atan2(to.y - p.y, to.x - p.x) / RAD - p.th)); await settled(); const r = await step('G', farFrom(to), sailor(to)); if (Math.abs(r.went) > 250) return true; }
      }
      if (!ok) { // 조금 옮겨 다른 자리에서 다시 본다. 어렴풋이 아는 문 쪽이면 더 좋다
        const hint = map.plan && map.plan.conf > .6; const guess = hint ? gateOf(door, linkOf()) : b.conf > .2 ? window.dugiPlan.link(p, b).to({x:door.x, y:door.y, th:0}) : null, want1 = guess ? turnTo(Math.atan2(guess.y - p.y, guess.x - p.x) / RAD - p.th) : 0; let best = null;
        for (let a = 0; a < 360; a += 15) { const far = Math.min(...[-12, 0, 12].map(d => { const r = map.ray(p.x, p.y, p.th + a + d, 1800); return r.wall ? r.far : Math.max(r.far, 1200); })); const v = Math.min(far, 1600) - Math.abs(turnTo(a - want1)) * (guess ? 5 : 1); if (far > 600 && (!best || v > best.v)) best = {a:turnTo(a), v, far}; }
        if (best) { await step('T', best.a); await settled(); if (now().front > 550) { const r = await drive({x:p.x + clamp(best.far - 250, 350, hint ? 500 : 1500) * Math.cos(p.th * RAD), y:p.y + clamp(best.far - 250, 350, hint ? 500 : 1500) * Math.sin(p.th * RAD)}); if (Math.abs(r.went) > 250) return true; } } await dash(hint ? 400 : 600); return true;
      }
      paint(plan, b); Object.assign(map.plan, {made1:map.made, sure:true, conf:b.conf}); q.linked = true; draw(); save(true);
    }
  }
  const L = linkOf(), here = L.back(p), inRoom = plan.roomAt(here.x, here.y), out = inRoom && !sameRoom(inRoom, q.seek) && !sameRoom(inRoom, door.from) && plan.door(inRoom);
  if (sameRoom(inRoom, q.seek) && q.linked && map.plan.conf > .6) { log(`이미 ${q.seek} 안`); q.within = q.guess = true; for (const id of q.own || []) (q.clues ||= []).push({id, how:'stars', x:p.x, y:p.y}); /* 방금 둘러보며 본 그 방 물건도 센다 */ return settleIn(q, plan); }
  if (out && sameRoom(out.from, door.from)) { log(`${inRoom}에서 먼저 나가기`); const o1 = await viaPlan(plan, out, true); if (o1 === 'shut') return shutDoor(q, out); if (!o1) return again(q); }
  const g = gateOf(door, L); log(`평면도 길: ${q.seek} 문 ${Math.round(farFrom(g) / 10)}cm`); const gate = await viaPlan(plan, door, false); if (gate === 'shut') return shutDoor(q); if (!gate) return again(q); q.guess = false; q.gate = gate; const L2 = linkOf(); await kit().ready(900); // 밝은 곳에서 어두운 방으로 들어왔다. 카메라 밝기가 맞을 때까지
  q.within = true; return settleIn(q, plan);
}
/* 문을 지난 뒤: 그 방 안에서만 움직여 멈출 자리까지 간다. 중간에 끊겨도 문으로 돌아가지 않고 여기부터 잇는다(12/25 실물: 들어갔다가 도로 나왔다) */
let stayIn = null;
async function settleIn(q, plan) {
  const p = kit().pos, stand = plan.stand(q.seek), cue = cuesOf(q.seek); q.settles = (q.settles || 0) + 1; let hit = (await cuesNow(cue))[0]; draw(); stayIn = q.seek; let left1 = 0;
  try {
    if (stand && q.settles < 5) {
      if (map.plan.rough) {                                  // 문 앞 맞춤이 어설펐으면 안에서 한 바퀴 재어 자리를 다시 맞춘다. 문턱에서 다 왔다고 하지 않게
        map.plan.rough = false; const all = [], from = p.th; for (let i = 0; i < 3; i++) { const b = p.th; await turnRead(120, (went, f) => { all.push({th:b + went, far:f >= 1900 ? 2000 : f + EYE}); map.beam(p, b + went, f); }); }
        let at = linkOf().back(p); const h = {...at}, bs = all.map(b => ({a:turnTo(b.th - p.th), far:b.far})); for (let i = 0; i < 3; i++) at = window.dugiPlan.refine(plan, at, bs);
        log(`방 안에서 자리 맞춤 ${Math.round(Math.hypot(at.x - h.x, at.y - h.y) / 10)}cm, 맞음 ${(at.v / all.length).toFixed(2)}`); const far1 = Math.hypot(at.x - h.x, at.y - h.y), bad = at.v / all.length < (far1 > 300 ? -.1 : -.25), seen = hit && hit.k !== 'hue';
        if (bad && !seen && !q.redo) { q.redo = true; log('방 안인지 확실하지 않아 다시 별 보기'); q.within = q.linked = false; q.gate = null; q.settles = 0; q.loc = null; q.nearLoc = true; map.plan.sure = false; return true; }
        if (!bad) Object.assign(map.plan, {me:{x:p.x, y:p.y, th:p.th}, at:{x:at.x, y:at.y, th:at.th}});
        const d = plan.door(q.seek); if (at.v / all.length > -.2 && d && !(hit && hit.k !== 'hue' && hit.far < 1200) && (at.x - d.x) * Math.cos(d.th * RAD) + (at.y - d.y) * Math.sin(d.th * RAD) < 60 && (q.short = (q.short || 0) + 1) < 3) { log('아직 문턱. 문 앞에서 다시 들어감'); q.within = false; q.gate = null; q.settles = 0; q.linked = true; return true; }
      }
      let to = linkOf().to(stand); const bed = hit && hit.k !== 'hue' ? hit : null;
      if (bed && Math.hypot(bed.x - to.x, bed.y - to.y) > 1300) { const go = Math.max(0, bed.far - 550); to = {x:p.x + go * Math.cos((p.th + bed.a) * RAD), y:p.y + go * Math.sin((p.th + bed.a) * RAD), th:p.th + bed.a}; log(`${cueName(bed)}가 보이는 쪽으로 ${Math.round(go / 10)}cm`); } // 문을 지난 뒤에는 셈한 자리보다 눈에 보이는 것을 믿는다(12/25 사용자)
      for (let n = 0; n < 4 && farFrom(to) > 160; n++) { const a = turnTo(Math.atan2(to.y - p.y, to.x - p.x) / RAD - p.th); if (Math.abs(a) > 6) await step('T', a); hit = (await cuesNow(cue))[0] || hit; await settled(); const free = await kit().room(), go = Math.min(free - 230, farFrom(to)); if (go >= 60) await step('D', go); else if (farFrom(to) > 350 && !q.round) { q.round = true; await detour(plan, to, map.hits ||= []); } else break; }
      left1 = farFrom(to); log(`침대 앞 자리까지 ${Math.round(farFrom(to) / 10)}cm 남음`); // 12/25 실물: 문을 지나자마자 섰다. 원래 목표는 침대 앞까지
      const a = turnTo(to.th - p.th); if (Math.abs(a) > 10) await step('T', a); for (const pan of [0, 40]) if (!hit) { await kit().headTo(pan, 0); hit = (await cuesNow(cue))[0]; } await kit().headTo(0, Math.min(carry(), 10));
    }
  } finally { stayIn = null; }
  if ((left1 > 800 || left1 > 450 && !sameRoom(plan.roomAt(linkOf().back(p).x, linkOf().back(p).y), q.seek)) && q.settles < 3 && !(hit && hit.k !== 'hue' && hit.far < 1200)) { log('아직 멀어서 더 가 봄'); return true; }
  if (hit) q.t = hit;
  await arrived(q); return true;
}
function paintAgain(plan) { const L = linkOf(), p = kit().pos, sure = map.plan; paint(plan, L.back(p)); Object.assign(map.plan, {made1:sure.made1, sure:true, conf:sure.conf, rough:sure.rough}); }
async function shutDoor(q, d = planOf().door(q.seek)) {                                // 밀거나 맴돌지 않고 문을 보고 서서 알린다. "계속해"라고 하면 다시 해 본다
  const name = d.to, g = gateOf(d, linkOf()), p = kit().pos, a = turnTo(Math.atan2(g.y - p.y, g.x - p.x) / RAD - p.th); if (Math.abs(a) > 6) await step('T', a); q.shutN = 0; q.shut = true; standBy(`${name} 문이 닫혀 있음`); try { robotFace.failed?.(`${name} 문이 닫혀 있어요`); } catch (e) {} return true;
}
/* 도착은 그 방의 서로 다른 단서 두 가지가 맞을 때만 (12/25 14:51 사용자). 여기 서서 고개를 셋으로 돌려 찍고, 모자라면 몸을 돌려 한 바퀴까지 더 찾는다.
   한 바퀴를 봐도 하나뿐이면, 문을 지난 것이 잰 거리로 확인된 때만 까닭을 화면에 적고 도착으로 한다. 돌려주는 것: {ok, why} */
async function sureHere(q) {
  const plan = planOf(), k = kit(), p = k.pos, mine = plan ? plan.o.marks.filter(m => sameRoom(m.room || '', q.seek)) : []; if (mine.length < 2) return {ok:true, why:''};
  q.clues = (q.clues || []).filter(c => farFrom(c) < 2500); const got = () => [...new Set(q.clues.map(c => c.id))], add = (id, how) => { if (mine.some(m => m.id === id)) q.clues.push({id, how, x:p.x, y:p.y}); }, name = id => mine.find(m => m.id === id)?.name || id, all = () => got().map(name).join(', '); let eyes = false, asked = 0;
  const kind = d => d.score >= .45 && (!['bed', 'couch'].includes(d.k) || tallEnough(d)) && mine.find(m => m.k === d.k); if (q.t && q.t.k !== 'hue') { const m = mine.find(m => m.k === q.t.k); if (m) add(m.id, 'phone'); }
  for (let n = 0; n < 3 && got().length < 2; n++) {
    if (n) await step('T', 120 * (spinWay || 1)); const shots = [];
    for (const pan of [0, 40, -40]) {
      if (quit) throw new Stop(); await k.headTo(pan, Math.min(carry(), 10)); await k.ready(200); const ds = k.detect ? await k.detect() : [], c = k.starsView ? null : k.copyOf?.(640); for (const d of ds) { const m = kind(d); if (m) add(m.id, 'phone'); }
      if ((c || k.starsView) && !ds.some(o => o.k === 'person' && o.score > .3)) shots.push({th:p.th + (now().pan || 0), c, found:k.lastFound, lens:c ? Math.max(c.width, c.height) * k.LENS : 0}); if (got().length > 1) break;
    }
    await k.headTo(0, carry()); if (got().length > 1 || !shots.length) continue; const out = []; let ok = false; asked++;
    starSheet(shots, out).catch(() => {}).then(() => { ok = true; }); for (const from = Date.now(); !ok && Date.now() - from < 6000;) await k.pause(50); if (ok) eyes = true; for (const o of out) if (o.sure !== false) add(o.id, 'photo');
  }
  const n = got().length; log(`${q.seek} 단서 ${n}가지${n ? ': ' + all() : ''}${asked ? '' : ' (사진 안 물음)'}`); if (n > 1) return {ok:true, why:`단서 ${all()}`};
  if (q.passed && (n === 1 || !eyes)) return {ok:true, why:n ? `단서는 ${all()} 하나만 보였고, 문을 지난 것은 확인했어요` : '사진을 못 물어봐서 문을 지난 것으로만 알았어요'};
  return {ok:false, why:''};
}
function again(q) { q.linked = false; if (map.plan && map.plan.close) { map.plan.sure = map.plan.close = false; } else { if (!(map.plan?.conf > .9)) q.loc = null; map.plan = null; } /* 문 앞까지 가서 조금 안 맞은 것이면 알던 자리를 다음 둘러보기의 어림으로 쓰고, 자꾸 막혔거나 크게 안 맞으면 잊는다 */ if ((q.missed = (q.missed || 0) + 1) > 5) { q.noPlan = true; log('평면도의 문을 거듭 못 지나 다른 방법으로'); } else log('문을 못 지나 다시 별 보기'); return true; }
async function chunk() {                                     // 한 가지 일: 둘러보기, 새 곳으로 가기, 놀러 가기
  await kit().headTo(0, carry());                            // 다닐 때는 고개를 조금 든다. 걸리는 가구가 있으면 말로 낮춘다(headLow)
  if (!placed) await floorStart();
  if ((!placed || unsure) && errand?.seek && !errand.noPlan && !low && planOf()?.door(errand.seek)) { // 평면도로 찾아갈 때는 옛 지도와 맞춰 보지 않고(실물에서 30초를 썼다) 바로 별을 본다
    if (!placed) { const old = map && map.size() > .5; if (old && map.size() > (map.rooms.length ? 3 : 6)) putShelf(map); fresh(); Object.assign(kit().pos, {x:0, y:0, th:0}); north = null; placed = true; adrift = !!old; askedLost = Date.now(); trap = null; setNorth(); }
    unsure = false; if (map.plan) map.plan.sure = false; errand.linked = false;
  }
  if (!placed || unsure) { if (map?.plan) map.plan.sure = false; if (!placed && task?.go && !(map && map.size() > .5)) { fresh(); Object.assign(kit().pos, {x:0, y:0, th:0}); north = null; placed = true; setNorth(); } else return look(); } // 지도가 없어도 같은 방 심부름은 한다
  if (reach() < range && floorOk() && (map.roamed = (map.roamed || 0) + clamp(Date.now() - (chunkAt || Date.now()), 0, 60000)) > WIDER) { map.roamed = 0; map.grown = reach() + 1000; log(`넓히기 ${map.grown / 1000}m`); }
  chunkAt = Date.now(); const here = kit().pos; if (!roost || Math.hypot(here.x - roost.x, here.y - roost.y) > 700) roost = {x:here.x, y:here.y, at:Date.now()};
  if (placed && map && !task && !low && inBan(60) && !errand?.seek && Date.now() - outBanAt > 20000) { outBanAt = Date.now(); if (legsNear() && await gapOut()) return; await leaveBan(); return; }
  if (placed && map && !task && !errand && !trap && !low && await banFix()) return;
  if (placed && map && !task && !trap && !low && !errand && under()) { await gapOut(); return; }
  if (placed && map && !task && !trap && !errand?.within && !careful(here) && !byDoor() && tight() && await gapOut()) { outing = 1; tried = []; lookedAt = {x:here.x, y:here.y}; return; }
  const nested = placed && !task && !errand?.t && Date.now() - roost.at > 60000; if (nested) { roost.at = Date.now(); if (!nestTold && !hushed()) { nestTold = true; robotFace.say('여기서 맴돌고 있었네요. 다른 쪽으로 가 볼게요!', true); } }
  if (trap && !map) { fresh(); Object.assign(kit().pos, {x:0, y:0}); trap.x = trap.y = 0; adrift = false; placed = true; }
  if (trap) { if (Math.hypot(here.x - trap.x, here.y - trap.y) > 1000) trap = null; else return breakout(); }
  if (nested && !(jam2.length && Date.now() - jam2.at(-1).at < 90000)) { log('한곳에서 맴돎. 걸린 것은 아니라 길게 나가 보기'); spun = 0; tried = []; outing = 2; lookedAt = null; return; }
  if (spun > 1800 || nested) { log(nested ? '한곳에서 맴돎' : '제자리에서만 돌았음'); spun = 0; tried = []; trap = {x:here.x, y:here.y, tries:1, bad:[]}; return; }
  const p = kit().pos;
  if (task?.go && !low) return runTask();
  if (errand?.out && !low) return comeOut();
  if (errand?.seek && !low) { if (await hunt()) { roost = null; return; } }
  else if (errand && !low) return deliver();
  if (outing > 0 && careful(kit().pos)) outing = 0;            // 바닥 끝이 가까우면 살피며 가는 길로
  if (outing > 0 && !low && floorOk()) { outing--; if (await dash(700)) return; outing = 0; }
  if (low) { await goTo(map.home, 200); low = 2; say('hungry'); return; } // 1: 처음 자리로 가는 중, 2: 충전을 기다림
  if (!low && floorOk() && !task && !careful(p) && (long1 = !long1)) { if (await dash(1200)) { if (!lookedAt || farFrom(lookedAt) > (errand ? 1500 : 2500)) await look(); return; } }
  const way = map.paths(p, reach()), goal = map.border(way, tried, p);
  if (!goal && reach() < (floorOk() ? range : RANGES[0]) && map.size() > .6) { map.grown = reach() + 1000; log(`넓히기 ${map.grown / 1000}m`); return; }
  if (goal) {                                                // 안 가 본 곳이 있으면 늘 그쪽부터 간다(12/23 사용자 "이미 지도를 형성한 곳에서 맴돌 필요는 없잖아")
    done = false; log(`새 곳 ${Math.round(goal.x / 10)},${Math.round(goal.y / 10)} 칸 ${goal.size}`);
    const why = await goTo(goal, 200); tried.push({x:goal.x, y:goal.y}); if (tried.length > 200) tried.shift();
    if (!lookedAt || farFrom(lookedAt) > 1500) await look();
    return;
  }
  const wall = !goal && map.unsure(way);
  if (wall) {
    if (await goTo(wall, 90) === 'ok') {
      const w = wall.wall; await step('T', turnTo(Math.atan2(w.y - p.y, w.x - p.x) / RAD - p.th)); await settled(); const free = await kit().room(); map.checked(p, free); map.beam(p, p.th, free);
      const near = Math.hypot(w.x - p.x, w.y - p.y) - EYE; if (free > near + 250) { log(`문 같은 틈 ${Math.round(w.x / 10)},${Math.round(w.y / 10)}`); tried = []; }
    }
    map.stamp(wall.wall.x, wall.wall.y, 250, c => { if (map.wall(c)) map.mark[c] |= LOOKED; }); save(); return;
  }
  if (!goal && !done) { done = true; save(true); const big = map.size(); log(`다 돌아봄, 바닥 ${big.toFixed(1)}m²`); say(big < .6 ? 'small' : 'done'); return; }
  await play(way);
  if (!lookedAt || farFrom(lookedAt) > 2500) await look();                      // 가구가 옮겨졌으면 지도도 고친다
  if (Math.random() < 0.05) { tried = []; for (let c = 0; c < N * N; c++) map.mark[c] &= ~LOOKED; } // 가끔 못 간 곳도 다시 가 보고, 닫혀 있던 문이 열렸는지도 다시 본다
}
let stops = [];                                              // 다 알고 난 뒤 들른 곳. 같은 데서 맴돌지 않게 들른 지 오래된 먼 곳으로 간다
async function play(way) {
  let best = null, top = -Infinity; const p = kit().pos;
  for (let c = 0; c < N * N; c += 7) { if (!(way.cost[c] > 400 && way.cost[c] < 1e9)) continue; const q = map.spot(c); let gap = Math.hypot(q.x - p.x, q.y - p.y); for (const s of stops) gap = Math.min(gap, Math.hypot(q.x - s.x, q.y - s.y)); const v = Math.min(gap, 3000) + (map.mark[c] & BEEN ? 0 : 800) - way.cost[c] * .1 + Math.random() * 200; if (v > top) { top = v; best = q; } }
  if (best) { await goTo(best, 200); stops.push(best); if (stops.length > 12) stops.shift(); }
  if (Math.random() < .9) return;
  const k = kit(), game = Math.floor(Math.random() * 4); log('놀기 ' + game);
  if (game === 0) { for (const pan of [45, -45, 0]) { await k.headTo(pan, 0); await k.pause(700); } }
  else if (game === 1) { for (const a of [35, -70, 35]) await step('T', a); for (const nod of [headLow ? 0 : 18, carry()]) await k.headTo(0, nod); }
  else if (game === 2) { spinWay = -spinWay; for (let i = 0; i < 2; i++) await step('T', 180 * spinWay); }
  else { await k.headTo(-30, headLow ? 0 : 10); await k.pause(700); await k.headTo(30, carry()); await k.pause(700); await k.headTo(0, carry()); }
}
async function life(me) {
  let worked = 0;
  while (want && me === no) {
    await sleep(150); if (!want || me !== no) return;
    if (!car()?.kit) continue;
    watchLift(); state = hold(); whyStill();
    if (state === 'low' || state === 'charge') { dryStop(state); return; }
    if (state !== 'help') helpAt = 0; else {                 // 도와줄 사람이 없으면 8초 뒤부터 몸을 이쪽저쪽 틀어 스스로 빠져나와 본다. 네 번 뒤에는 1분마다
      helpAt ||= Date.now(); if (Date.now() - helpAt > (wiggled < 4 ? 8000 : 60000) && !task) { helpAt = 0; help = false; wiggled++; log(`스스로 빠져나와 보기 ${wiggled}`); await work(async () => { await step('T', wiggled % 2 ? 50 : -50); await step('D', wiggled % 4 > 2 || wiggled % 4 === 0 ? -80 : 80); }); continue; }
    } if (state) { if (state !== 'rest') { worked = 0; roost = null; } askName(); continue; }
    const p = kit().power;
    if (p.low >= 2 && !low) { low = placed && map ? 1 : 2; say(low === 1 ? 'tired' : 'low'); continue; }
    worked ||= Date.now();
    if (Date.now() - worked > 240000) { worked = 0; restUntil = Date.now() + 2500; continue; } // 허브가 2초 쉬어야 배터리를 제대로 잰다
    await work(chunk);
  }
}
async function work(job) {
  let ended = false, begun = false, sent = 0; quit = false;
  const guard = setInterval(() => {                          // 말을 걸면 바로 선다. 고개를 돌리던 중이면 다음 바퀴 움직임부터 안 한다(step)
    const chat1 = chatNow(); if (!want && !task) quit = true; if (chat1 && !task?.go || kit().power.charging || kit().covered() || !task && lostDue()) { if (!quit) log(chat1 ? '말소리에 멈춤' : '창이나 물을 것이 있어 멈춤'); quit = true; if (chat1) talkedAt = Date.now(); }
    if (quit && now().moving && Date.now() - sent > 500) { sent = Date.now(); kit().tell('X', true); }
  }, 100);
  try {
    await kit().act(async () => { begun = true; try { await job(); ended = true; } catch (e) { if (e instanceof Stop) { ended = true; if (quit) unsure = placed && north === null; } else throw e; } })();
    if (begun && !ended) unsure = placed;                    // 갑자기 멈췄으면 얼마나 갔는지 정확하지 않다
  } finally { clearInterval(guard); }
}
/* 궁금한 것 묻기. 새로운 곳과 달라진 곳을 만나면 수첩(map.asks)에 적어 두었다가, 아는 사람을 만나 이야기가 끝났을 때 하나만 묻는다.
   10분에 하나, 같은 것은 두 번까지, 다시 물을 때는 하루 뒤에. 대답은 지도에 이름으로 남는다 */
const ASK_GAP = 10 * 60e3, DAY = 24 * 3600e3;
let asking = null, lastAsk = 0;
function wonder(kind, x, y) {
  const near = (q, far) => Math.hypot(q.x - x, q.y - y) < far;
  if (kind === 'where' ? map.rooms.some(q => near(q, 2500)) : map.things.some(q => near(q, 400))) return;
  if (map.asks.some(q => q.kind === kind && near(q, kind === 'where' ? 2500 : 600)) || map.asks.length > 30) return;
  map.asks.push({kind, x:Math.round(x), y:Math.round(y), times:0, at:0}); log(`궁금한 것 적음: ${kind} ${Math.round(x / 10)},${Math.round(y / 10)}`);
}
const lostDue = () => { if (errand || robotFace.quiet || hushed() || !adrift || !placed || asking || !face() || Date.now() - askedLost < 180000) return false; try { return !(person.who && familyId(person.who) === 'ggdgg'); } catch (e) { return true; } };
function askLost() {                                         // 헤매는 중이면 사람을 만났을 때 어디인지 묻는다
  const t = Date.now(); if (!lostDue() || talking() || !['talk', 'face', 'rest'].includes(state) || t - talkedAt < 3000) return false;
  askedLost = lastAsk = t; const q = asking = {kind:'where', x:kit().pos.x, y:kit().pos.y, times:1, at:t, lost:true, guess:looksLike(beams1?.eyes?.looks)}; waitUntil = t + 25000; if (q.guess) robotFace.say(`여기 ${q.guess} 같은데, 맞아요?`, true); else say('lost'); setTimeout(() => { if (asking === q) asking = null; }, 60000); return true;
}
function askName() {
  if (robotFace.quiet) return;                               // 말하기를 꺼 두면 묻지 않는다. 대답을 기다리느라 서 있지도 않는다
  if (askLost()) return;
  if (news1 && ['talk', 'face'].includes(state) && !talking() && face() && Date.now() - talkedAt > 3000) { const q = news1; try { if (q.by && person.who && person.who !== q.by) return; } catch (e) {} news1 = null; if (Date.now() - q.at < 3600e3) { robotFace.say(q.text, true); return; } }
  if (hushed() || Date.now() - urged < 120000 || !['talk', 'face'].includes(state) || talking() || asking || !placed || !map || !face()) return;
  const t = Date.now(); if (t - lastAsk < ASK_GAP || t - talkedAt < 3000 || state === 'face' && t - faceFrom < 4000) return;
  try { if (!person.who || familyId(person.who) === 'ggdgg') return; } catch (e) { return; }  // 갱구당공공님만 있으면 마이크가 꺼져 있어 대답을 못 듣는다
  const q = map.asks.filter(a => a.times < 2 && t - a.at > DAY).sort((a, b) => farFrom(a) - farFrom(b))[0]; if (!q) return;
  q.times++; q.at = lastAsk = t; asking = q; waitUntil = t + 25000; save(true);
  const here = q.kind === 'where' && farFrom(q) < 700; if (!here) showMap(); say(q.kind === 'what' ? 'what' : here ? 'where' : 'whereMap');
  setTimeout(() => { if (asking === q) asking = null; }, 60000);
}
let urged = 0;                                               // 사람이 다니라고 시킨 때. 10분 동안은 앞에 얼굴이 보여도 멈춰 마주 보지 않는다
function roam(yes, how = 'go') {                             // 할 말을 돌려준다
  if (!yes) { const was = want; want = false; errand = task = null; no++; if (car()?.kit?.busy && was) kit().stopAll(); save(true); show(); return was ? line('off') : ''; }
  if (!car()?.on || !car().kit) return line('noCar');
  if (!kit().canDrive) return line('noWheel');
  if (car().following) robotFace.follow?.(false);            // 따라가는 중이면 그만두고, 탐사차 창이 열려 있으면 닫는다(열려 있으면 안 다닌다)
  document.getElementById('carClose')?.click(); urged = Date.now();
  if (car().finding) { log('찾던 것을 그만두고 돌아다님'); kit().stopAll(); }
  const p = kit().power; meal = false; help = false; restUntil = 0; tried = []; setDry(null);
  waiting = 0; if (!want) { want = true; faceFrom = 0; const me = ++no; const again = e => { log('오류 ' + e.message); if (!want || me !== no) return; kit()?.say1?.('돌아다니다 문제가 생겼어요: ' + e.message); return sleep(3000).then(() => want && me === no ? life(me).catch(again) : null); }; life(me).catch(again); }
  show(); talkedAt = Date.now(); pauseFor = 1500; noiseTill = Date.now() + 60000; hearAt = 0; rolled = false; stillTold = nestTold = false; roost = null; failed = ''; waitUntil = 0;
  return p.charging ? line('eating') : p.empty || p.low >= 2 ? line('low') : line(how);
}
robotFace.roam = yes => roam(yes, 'alone');
let dropped = null; // 멈추라는 말은 바퀴를 세우며 여기부터 지난다. 이어 갈 수 있게 하던 일을 적어 둔다(12/25 실물: 방 찾아가기를 잊고 탐사로 돌아감)
function stopped() { if (want) keep(); if (want) dropped = {at:Date.now(), errand:errand?.done ? null : errand, done:!!errand?.done}; if (want || Date.now() - calledOnly > 3000) calledOnly = 0; errand = task = null; if (!want) return false; /* 관제 화면의 멈춤 단추는 멈추라는 말 바로 뒤에 한 번 더 부른다 */ log('멈추라고 함'); want = false; no++; unsure = placed; save(true); show(); return true; }
if (car()) car().onstop = stopped;
// 허브가 이어지면 스스로 시작(고른 사람만). 켜기를 고르지 않으면 단추나 말로만 시작한다
let wasOn = false, onAt = 0;
/* 새 판 열기(robot.js handOver·rejoin)로 새로 고쳤을 때 두기는 그 자리에 가만히 있었다. 지도 위의 자리를 이어받아 별 보기부터 다시 하지 않게 한다. 자이로는 허브가 0부터 다시 세므로 방향의 기준만 새로 잡는다 */
const keepSpot = () => { if (!map || !placed || lifted) return null; save(true); return {made:map.made, unsure, adrift, sign, sure:!!map.plan?.sure}; };
function takeSpot(q) { wasOn = true; onAt = 0; if (!q || !map || map.made !== q.made) return false; placed = true; unsure = !!q.unsure; adrift = !!q.adrift; sign = q.sign || 0; if (map.plan && q.sure) map.plan.sure = true; setNorth(); draw(); return true; }
setInterval(() => {
  if (car()) car().quiet = !!task?.go;                       // 심부름 동안에는 불을 약하게 켜고 어둡다는 말을 하지 않는다(robot.js). 어떻게 끝나든 풀린다
  const is = !!car()?.on; if (is && !wasOn) { onAt = Date.now(); placed = false; } if (!is && wasOn) { placed = false; gate = 0; north = null; sign = 0; }
  wasOn = is; if (car()?.handled > onAt) onAt = 0; if (is && dry) onAt = 0; if (is && self && onAt && !want && !waiting && Date.now() - onAt > 20000) { onAt = 0; roam(true); }
}, 1000);

/* ── 말로 시키기. robotFace.move 앞에서 먼저 듣는다 ── */
const sideOf = a => Math.abs(a) < 35 ? '앞으로' : Math.abs(a) > 145 ? '뒤로' : a > 0 ? '왼쪽으로' : '오른쪽으로';
function roomName(r) {                                       // 띄어쓰기와 부르는 말을 한 가지로. "내 방"은 말한 사람의 방
  if (/^내방$/.test(r)) { let who = ''; try { who = person.here ? person.who : ''; } catch (e) {} return who ? (whom(who)?.[0] === 'ggdgg' ? '휴' : who.replace(/님$/, '')) + ' 방' : '마스터 휴 방'; }
  const m = r.match(/^(.+?)(님)?방$/), w = m && whom(m[1].replace(/^마스터휴$/, '마스터 휴')); return w ? w[1].replace(/님$/, '') + ' 방' : r;
}
/* 방 물건 가르치기: "소파가 보이면 거실이야", "침대는 안방에만 있어", "주방에는 냉장고랑 싱크대가 있어". 폰에만 남는다 */
function teach(t) {
  const R = '(?:마스터휴(?:님)?|갱구당공공(?:님)?|휴(?:님)?|퀸(?:님)?|안|큰|작은|내|옷|아이|침|공부|놀이|연구)?(?:방|실)|거실|주방|부엌|화장실|욕실|서재|베란다|발코니|현관|연구실|작업실', a = t.match(new RegExp(`^(?:참고로|만약에?|그리고)?(.{1,30}?)(?:이|가|을|를)?(?:보이면|있으면|보면)(?:그방은|거기는|거긴|거기가|그곳은|여기는|무조건|바로)*(${R})(?:이야|야|이에요|예요|이지|이다|인거야)$`)), b = t.match(new RegExp(`^(.{1,30}?)(?:은|는|이|가)(${R})에(?:만)?(?:있어|있지|있는거야|있어요|있는물건이야)$`)), c = t.match(new RegExp(`^(${R})(?:에는|에|엔)(.{2,80}?)(?:이|가|도)?(?:있어|있지|있어요|보여)$`));
  const text = a ? a[1] : b ? b[1] : c ? c[2] : '', room = a ? a[2] : b ? b[2] : c ? c[1] : ''; if (!text || /어디|뭐|누가|누구|몇|무슨/.test(text)) return '';
  const ks = Object.keys(BIG).filter(k => BIG[k][1].test(text)), hues = Object.keys(HUES).filter(h => new RegExp(`(?:${HUES[h][1].source})색?(?:의|인)?.{0,4}?(?:${SOFT1.source})`).test(text)); if (!ks.length && !hues.length) return '';
  const place = roomName(room); for (const h of hues) { home.hues = (home.hues || []).filter(q => q.hue !== h || !sameRoom(q.room, place)); home.hues.push({hue:h, room:place}); } // "안방에는 파란색 쿠션이 바닥에 있어"
  if (!ks.length) { write('dugiHome', JSON.stringify(home)); return `${place}에는 ${HUES[hues[0]][0]}색! 기억할게요.`; }
  for (const k of ks) { if (a || b) home.belong = home.belong.filter(q => q.k !== k); if (!home.belong.some(q => q.k === k && sameRoom(q.room, place))) home.belong.push({k, room:place}); }
  write('dugiHome', JSON.stringify(home)); const names = ks.map(k => BIG[k][0]).join(', ');
  return [`${names}${ga(names)} 보이면 ${place}! 기억할게요.`, `아하, ${place}에는 ${names}${ga(names)} 있군요! 보면 바로 알아볼게요.`][Math.random() * 2 | 0];
}
/* "고개 내려": 그 뒤로는 돌아다니면서 고개를 들지 않는다. "고개 들어"라고 하면 풀린다. 심부름에서 사람 얼굴을 찾을 때만 든다 */
let headLow = read('dugiLow') === 'yes'; if (headLow && read('dugiCarry') !== '10') { headLow = false; write('dugiLow', ''); } write('dugiCarry', '10'); // 12/25: 10도 들고 다니라고 하기 전에 낮춰 둔 것은 한 번 푼다
function headWords(t) {
  const down = /(고개|머리|카메라)(를|을|좀|더|는|만|아래로|밑으로|조금)*(내려|숙여|낮춰|낮게)|(고개|머리)(를|좀)*(들지마|올리지마|들지말|올리지말)/.test(t), up = !down && /(고개|머리|카메라)(를|을|좀|더|만|위로|조금)*(들어|올려|들고)/.test(t);
  if (!down && !up) return null;
  headLow = down; write('dugiLow', down ? 'yes' : ''); if (!down) return null;
  const r = move1?.('고개 내려'); return want ? {reply:['네, 고개 낮추고 다닐게요!', '알겠어요, 고개 안 들게요!'][Math.random() * 2 | 0], mood:'happy'} : r || null;
}
const ROOMS = /(방|거실|부엌|주방|화장실|욕실|침실|서재|베란다|발코니|현관|연구실|작업실|복도|마루|창고|다용도실|교실)$/;
function words(text) {
  const t = (text || '').replace(/[\s,.!?~"'“”‘’]/g, '').replace(/^두기야/, '').replace(/^(아니야|아니에요|아니)(?=여기)/, ''), as = (reply, mood = 'happy') => reply ? {reply, mood} : null;
  if (task && !task.go) {
    if (/^(응|어|네|예|그래|맞아|좋아|가|가줘|부탁해|그렇게해|오케이|출발)+(줘|요|봐)?$/.test(t)) { task.from = Date.now() + 1500; return as(`네, ${task.name}한테 다녀올게요!`); }
    if (/^(아니|아냐|됐어|취소|안가도|가지마|하지마|틀렸)/.test(t)) { const q = task; task = null; if (q.only) { want = false; no++; show(); } return as('네, 안 갈게요. 다시 말해 줘도 돼요!', 'calm'); }
  }
  const job = taskWords(text);
  if (job) {
    if (robotFace.quiet) return as('지금은 목소리를 꺼 두어서 말을 전하러 갈 수 없어요.', 'sad');
    if (!car()?.on || !car().kit) return as('허브가 연결되지 않았어요! 연결해 주면 심부름 갈게요.', 'sad');
    const p = kit().power; if (!kit().canDrive || p.empty || p.charging || p.low >= 2) return as(p.charging ? line('eating') : !kit().canDrive ? line('noWheel') : '배터리가 적어서 심부름은 못 가요. 충전해 줄래요?', 'sad');
    const only = !want; roam(true); let by = ''; try { by = person.here ? person.who : ''; } catch (e) {}
    const call = job.to === 'ggdgg' ? ['휴', '갱구당공공님'][Math.random() * 2 | 0] : job.name;
    task = {...job, by, only, go:false, from:Date.now() + 25000, tries:0, out:`${job.name}! ${job.said}! 들었으면 화면을 톡 눌러 줘요!`};
    return as(`${call}한테 가라고요? "${job.said}"라고 말할게요. 맞아요?`, 'curious');
  }
  if (t.length > 40) { const long = t.length < 90 && teach(t); return long ? as(long) : null; }
  const quest = questWords(t); if (quest) return quest;
  const low1 = headWords(t); if (low1) return low1;
  if (shownMap && /^(응|네)?(알겠어|알았어|됐어|오케이|닫아|꺼|그만|고마워|이제됐어)(줘|요)?(고마워)?$/.test(t)) { hideMap(); return as('네!'); }
  if (want && /^(그만|그만해|멈춰|정지|스톱|가만히있어|움직이지마)(줘|요|봐)?$|(돌아다니|탐험하|탐험)(지마|그만)|그만(돌아다|탐험)/.test(t)) return as(roam(false), 'calm');
  if (/^(지도)?(를)?새(로운)?지도(를)?(그려|만들)|^지도(를)?(새로|처음부터|다시)(그려|만들)|^새로지도/.test(t)) { if (!car()?.on) return as(line('noCar'), 'sad'); fresh(); placed = false; adrift = false; lookedAt = null; map = null; const s = roam(true); return as(want ? line('wipe') : s); }
  if (/^(우리|집|네가|니가|너가|그린|만든|지금|지금까지|방|이제)*지도(를|좀|한번)*(보여|봐|띄워|보자|보고싶|보여줄)/.test(t)) return showMap() ? as(line('show')) : as(line('noMap'), 'curious');
  if (/^(이제|나|지금)?(너)?(를)?충전(할게|하자|할거야|할시간|해줄게|중이야|시킬게)/.test(t) && want) { meal = true; if (kit().busy) kit().stopAll(); return as(line('charge')); }
  if (/^(이제)?충전(이)?(다)?(됐어|했어|끝났어|끝)/.test(t) && (meal || dry)) return as(roam(true));
  const taught = teach(t); if (taught) return as(taught);
  if (map && placed && /^(그럼|이방|여기|방)*문(은|이|을|들)?(어디|어딨|찾았|봤|보여)/.test(t)) {
    const p = kit().pos, d = map.doors().sort((a, b) => farFrom(a) - farFrom(b)); if (!d.length) return as('문은 아직 못 찾았어요. 더 둘러볼게요! 어느 쪽인지 알려 줘도 돼요.', 'curious');
    return as(`${sideOf(turnTo(Math.atan2(d[0].y - p.y, d[0].x - p.x) / RAD - p.th))} ${Math.max(1, Math.round(farFrom(d[0]) / 1000))}미터쯤에 문이 있어요!${d.length > 1 ? ` 문 같은 데를 ${d.length}군데 찾았어요.` : ''}`);
  }
  const side = placed && map && t.match(/^(방)?(문|출구|나가는문|나가는데)(은|이|는)?(저기|네|너의|니|두기)*(앞|뒤|왼|오른)(쪽|편)?(에|으로)?(있어|이야|야|있지|있어요|이에요)?$/);
  if (side) { const a = {앞:0, 뒤:180, 왼:90, 오른:-90}[side[5]], s = roam(true); if (!want) return as(s, 'sad'); errand = {side:kit().pos.th + a}; return as('네, 그쪽을 살펴볼게요!'); }
  const name = t.match(/^(?:여기|이곳|여긴|이방|여기가|여기는)(?:은|는|가|이)?(.{1,12}?)(?:이야|야|이에요|예요|이다|이라고해|라고해|이라고불러|라고불러|이지|이거든)?$/), short = asking && t.match(/^(?:음|어|응|아)*(?:거기|거긴|그건|그거|저건|저기|이건|여기|여긴|물음표)?(?:은|는|가|이)?(.{1,12}?)(이야|야|이에요|예요|이다|이지|지|이라고해|라고해)?$/);
  const plainRoom = m => m && ROOMS.test(m[1]) && !/(어느|무슨|어디|누구|몇|어떤)/.test(m[1]) ? roomName(m[1]) : '';
  if (asking && /^(음|어)*(나도)?(몰라|모르겠|글쎄|나중에|비밀|안알려)/.test(t)) { asking = null; waitUntil = 0; return as(line('later')); }
  if (short && asking.kind === 'what' && short[2] && !/(뭐|무엇|어디|누구|왜|몰라|안녕)/.test(short[1])) {
    const q = asking; asking = null; waitUntil = 0; map.asks = map.asks.filter(a => a !== q); map.things.push({name:short[1], x:q.x, y:q.y, at:Date.now()}); save(true); draw();
    return as(`아하, ${short[1]}! 지도에 적어 둘게요. 알려 줘서 고마워요!`);
  }
  const yes = asking?.guess && /^(응|어|네|예|그래|맞아|딩동댕|정답)+(요|맞아|맞아요)?$/.test(t);
  if (asking?.guess && !yes && /^(아니|아냐|틀렸|땡)(야|요|에요|어|어요)?$/.test(t)) { asking.guess = ''; waitUntil = Date.now() + 25000; return as('어, 아니구나! 그럼 여기가 어디예요?', 'curious'); }
  const room = yes ? asking.guess : plainRoom(name) || plainRoom(short);
  if (room) {
    if (!car()?.on || !placed || !map) return null;          // 지도 밖이면 보통 대화로 넘긴다
    if (adrift) {                                            // 여기가 어디인지 들었다. 옛 지도에 그 방이 있으면 거기서 자리를 찾는다
      const at = {...kit().pos}; asking = null; waitUntil = 0; keepLooks(room, beams1?.eyes?.looks);
      rejoin(room).then(ok => { if (ok) { robotFace.say(`맞다, ${room}! 전에 그린 지도랑 똑같아요.`, true); return; } adrift = false; if (!map.rooms.some(r => sameRoom(r.name, room))) map.rooms.push({name:room, x:at.x, y:at.y}); map.asks = map.asks.filter(a => a.kind !== 'where'); save(true); draw(); });
      return as([`아하, ${room}! 알려 줘서 고마워요.`, `${room}이구나! 그럼 문이 어디 있는지 둘러볼게요.`][Math.random() * 2 | 0]);
    }
    const q = !name && asking?.kind === 'where' ? asking : null, spot = q || {...kit().pos}; asking = null; waitUntil = 0;
    map.asks = map.asks.filter(a => a !== q && (a.kind !== 'where' || Math.hypot(a.x - spot.x, a.y - spot.y) > 2500));
    map.rooms = map.rooms.filter(r => Math.hypot(r.x - spot.x, r.y - spot.y) > 800 && (r.name !== room || q)); if (!map.rooms.some(r => r.name === room)) map.rooms.push({name:room, x:spot.x, y:spot.y}); save(true); draw();
    if (beams1 && Math.hypot(beams1.x - spot.x, beams1.y - spot.y) < 1500) keepLooks(room, beams1.eyes?.looks);
    return as([`아하, ${q ? '거기가' : '여기가'} ${room}! 지도에 적었어요.`, `${room}, 기억할게요! 지도에 써 뒀어요.`][Math.random() * 2 | 0]);
  }
  if (/^(뭐|뭐가|궁금한거|궁금한게|물어볼거|물어볼게)(궁금해|있어|없어|뭐야)+$/.test(t) && map && placed) { const n = map.asks.filter(a => a.times < 2).length; if (n) { lastAsk = 0; talkedAt = Date.now(); map.asks.forEach(a => { if (a.times < 2) a.at = 0; }); return as(`궁금한 게 ${n}개 있어요!`, 'curious'); } }
  if (map?.rooms.length && /^(지금|너|너는|넌|두기|여기|여기는|여기가|여긴)*(지금)?어디(야|에요|예요|있어|있니|에있어|니)*$/.test(t)) {
    if (!placed) return as(line('unsure'), 'curious'); const r = map.roomAt(kit().pos, 6000); return r ? as(r.far < 1500 ? `여기는 ${r.name}이에요!` : `${r.name}에서 ${Math.round(r.far / 1000)}미터쯤 떨어진 데예요!`) : null;
  }
  const dest = map?.rooms.find(r => new RegExp(`^(이제|그럼|다시|혼자|너)*${r.name}(으로|로|에|까지)(좀|가서|한번)*(가|이동|다녀|갔다|출발)(줘|봐|자|라|와|해|요|볼래|줄래|해줘|있어)*$`).test(t));
  if (dest) {
    if (!car()?.on) return as(line('noCar'), 'sad'); if (!placed) return as(line('unsure'), 'curious');
    const s = roam(true); if (!want || kit().power.empty || kit().power.charging || kit().power.low >= 2) return as(s, 'sad'); errand = {room:dest}; return as(`네, ${dest.name}${ro(dest.name)} 갈게요!`);
  }
  if (/(지마|지말|않|못|했|왜|어때|언제|얼마)/.test(t)) return null;
  if (roamWords(t, text)) { if (errand?.seek || errand?.out) errand = null; return as(roam(true)); }
  return null;
}
/* "주변을 맘대로 돌아다녀" 같은 말. 앞에 무슨 말이 붙어도 되지만 물음이나 다른 사람 이야기는 아니어야 한다 */
function roamWords(t, text = '') {
  const end = '(?:도돼|도된다|도좋아|도괜찮아|봐|보자|볼래|볼까|줘|줄래|주라|라|렴|요|자|래|야지|주세요|보세요|세요|시작|시작해|놀아|놀고있어|있어|와|오렴|지도그려|지도(?:를)?(?:그려|만들어)(?:줘|봐)?)*$', free = '(?:여기저기|이리저리|자유롭게|자유로이|맘대로|마음대로|맘껏|마음껏|네멋대로|곳곳을?|구석구석|집안을?|온집안을?)';
  if (/(어디|누가|누구|왜|언제|어때|얼마|몇|어제|아까|내가|나는|나도|우리가|이야기|얘기|노래|영화)/.test(t) || /(님|휴|아빠|엄마|아들|강아지|고양이|사람|친구|아이|청소기)(이|가|은|는|도|랑)/.test(t)) return false;
  if (/\?\s*$/.test(text) && !/(래|까|줄 ?수 ?있어)\S*\?\s*$/.test(text)) return false;
  return new RegExp(`(?:돌아다(?:녀|니면서|니고|니렴|니자|닐래|닐까|니라|니세요|녀라)|싸돌아다녀|(?:탐험|순찰|산책|탐사)(?:을|를|도|좀)?(?:해|하자|하러가|하러가자|가|가자|다녀|하고|하면서|시작|돌아|나가)|지도(?:를|좀|도)?(?:그려|만들어|작성해)|${free}(?:좀)?(?:다녀|다니면서|다니고|다니렴|다니자|움직여|가|놀아|걸어다녀))${end}`).test(t.replace('계속', ''));
}
/* 어디인지, 얼마나인지 또렷하지 않은 말. "네!"만 하고 서 있지 않게 가장 가까운 움직임을 한다(12/24 사용자 "대답만 하고 안움직여") */
function vague(text) {
  const t = (text || '').replace(/[\s,.!?~"'“”‘’]/g, '').replace(/^두기야/, '').replace(/(좀|한번|빨리|얼른|어서|그냥|이제|다시)/g, '');
  if (t.length > 16 || /지마|지말|말고|안가|못가|왜|했어|갔어|거야|었/.test(t)) return null;
  const GO = '(가|가줘|가봐|가자|가라|가라고|가볼래|가줄래|가요|이동해?|이동해줘|이동해봐)$';
  if (new RegExp('^((저|그)(쪽|기|리)(으로|로|에)?)?' + GO).test(t)) return move1?.('앞으로 가') || null;
  if (new RegExp('(방|거실|부엌|주방|침실|서재|연구실|복도|마루)(쪽)?(으로|로|에)?' + GO).test(t) || new RegExp('(다른|딴)(데|곳|쪽|방향)(으로|로)?' + GO).test(t) || /방향(을)?(바꿔|돌려)|한바퀴(만)?(돌고와|돌아와)|(거실|방|집|부엌|주방)(을|를|안|안을)?(한바퀴)?(돌아|돌아봐|둘러봐|구경해|구경하자|살펴봐)|왔다갔다|^(놀아|놀고있어|혼자놀아)(라|봐|요)?$/.test(t)) {
    const s = roam(true); return {reply:s, mood:want && !kit().power.empty ? 'happy' : 'sad'};
  }
  return null;
}
/* 멈추라고 하면 다시 시킬 때까지 그대로 선다. "거기 멈춰 봐", "이제 그만 돌아"처럼 말이 붙어도 알아듣는다
   (12/24 사용자 "멈추라고 했는데 멈췄다가 다시 계속 움직여", "왼쪽으로 90도 돌라고 했는데 … 지가 계속 움직여") */
function stopWord(text) {
  const t = (text || '').replace(/[\s,.!?~"'“”‘’]/g, '').replace(/^(두기야|두기|야)+/, ''); if (!t || t.length > 16 || /지말|지않|왜|안멈|못멈|멈췄|멈추면|때까지|(하|돌|가|오)?다가|말고|그만큼|까/.test(t)) return false;
  return /[멈먼][춰쳐처추]|정지(해|$)|스톱|스탑|그만(해|하|좀|돌|움|가|다|있|$)|가만(히)?(좀)?(있|서)|(움직이|돌아다니|돌|가)지(좀)?마|^(거기|그대로|이제|좀)*(서|서있어|서봐|서줘|서라)$/.test(t);
}
let parked = null;                                            // 부름에 멈추느라 하다 만 방 찾아가기. 이름만 들었거나 "계속해"면 이어서 간다
const standBy = why => { if (!want) return; keep(); want = false; no++; unsure = placed; parked = !errand?.done && (errand?.seek || errand?.out) ? errand : null; errand = task = null; save(true); show(); log(why); waiting = Date.now(); onAt = 0; badge(); };
let kept = null;                                             // 섰을 때 알던 것
const keep = () => { kept = {sure:placed && !unsure && !!map?.plan?.sure, made:map?.made}; };
// 하던 방 찾아가기를 잇는다. 서 있는 동안 들리거나 돌려지지 않았으면 둘러보기부터 다시 하지 않고 알던 자리에서 간다(12/25 사용자 "처음부터 다시 리셋되어 진행하는 느낌")
function pickUp(again1) {
  const h = compass(), turned = h !== null && sign && north !== null && Math.abs(turnTo(north + sign * h - kit().pos.th)) > 20, ok = placed && !lifted && !turned && kept && map?.made === kept.made; if ((parked || again1) && ok) { unsure = false; log(kept.sure ? '알던 자리에서 그대로 이어 감' : '보던 것을 이어 감'); } kept = null;
}
/* 이름이나 "멈춰"에 섰다가 하던 일을 잇기(12/25 사용자). 이름 뒤에는 10초, "멈춰" 뒤에는 15초 조용하면 간다. 사람이 말하는 동안에는 더 기다리지만
   영상 소리나 식구 이야기가 끊이지 않는 방에서도 마지막으로 부른 뒤 25초를 넘기지 않는다. 이름 비슷한 소리가 거듭되면 처음 선 때부터 1분, "멈춰"가 거듭되면 2분이 끝이다
   (12/25 17:19 사용자 "주변 소음 때문에 멈춰온 것 같긴 한데 … 멈춘 상태에서도 계속 멈춰 있어": 129판까지는 말소리마다 처음부터 다시 세었다). 아주 서게 하려면 "그만해" */
let calledOnly = 0, heldFrom = 0, stopAt = 0, spokeAt1 = 0;  // calledOnly: 섰고 이어 갈 일이 있다. heldFrom: 처음 선 때
const lastCall1 = () => Math.max(calledOnly, stopAt, window.robotFace?.calledAt || 0);
function goAgainAt() {                                       // 다시 갈 때
  const from = heldFrom || calledOnly, last = lastCall1(); let due = Math.max(calledOnly + 10000, (window.robotFace?.calledAt || 0) + 10000, stopAt + 15000);
  if (spokeAt1 > last) due = Math.max(due, Math.min(spokeAt1 + 10000, last + 25000));
  return Math.min(due, from + (stopAt > from + 1000 ? 120000 : 60000));
}
setInterval(() => {
  if (!calledOnly) { heldFrom = 0; return; } const t = Date.now(), f = face1(), busy1 = kit()?.busy; if (want || !car()?.on || car().manual || dry) { calledOnly = heldFrom = 0; return; }
  if (!heldFrom) { heldFrom = t; spokeAt1 = 0; }
  if (parked && busy1) { calledOnly = heldFrom = t; return; } // 가던 길에 시킨 작은 동작을 하는 중. 마친 뒤부터 센다
  if (busy1) { let told = true; try { told = turnAt > heldFrom - 1500; } catch (e) {} if (told && t - heldFrom > 3000) calledOnly = 0; return; } // 새로 시킨 일을 하는 중이다
  if (f === 'talk' || f === 'think' || window.robotFace?.hearing) spokeAt1 = t;
  if (t < goAgainAt()) return;
  calledOnly = heldFrom = 0; log('새로 시키는 말이 없어서 하던 ' + (parked ? '방 찾아가기를' : '탐사를') + ' 이어 감'); const back = parked; pickUp(); roam(true); if (want) errand = back; parked = null;
}, 500);
let waiting = 0;                                             // 멈추고 다음 말을 기다리는 중
/* 왜 서 있는지와 다시 가는 때. 얼굴과 관제 화면이 함께 쓴다. left: 다시 가기까지 남은 초, 저절로 가지 않으면 null */
const STANDS = {talk:'말소리를 듣느라', face:'얼굴을 보느라', low:'배터리가 적어서', charge:'충전하느라', help:'걸려서', lift:'들려 있어서', busy:'다른 일을 하느라', rest:'잠깐 쉬느라'}; let stoodAt = 0;
setInterval(() => { if (!want || !state || car()?.moving || kit()?.busy && state !== 'busy') stoodAt = 0; else stoodAt ||= Date.now(); }, 300);
// 남은 배터리 어림(%). 전압으로 잰 것이라 정확하지 않아 5씩 끊는다. 7.2V 아래면 탐사를 쉬고 6.8V 아래면 바퀴를 모두 쉰다
function percent(mv) { return mv > 0 ? Math.max(0, Math.min(100, Math.round((mv - 6800) / 70) * 5)) : null; } // 관제 화면(watch.js pct)과 같은 잣대
/* 배터리로 쉬거나 충전한 뒤에는 저절로 가지 않고 새로 시킬 때까지 기다린다(12/25: 선이 꽂힌 채나 책상 위에서 달리면 안 된다). 허브는 다 차면 선이 꽂혀 있어도 충전 중이 아니라고 알리므로
   충전이 끝난 것만으로는 선을 뺐는지 알 수 없다. 앱을 다시 열거나 허브를 다시 이은 뒤에도 지키게 적어 둔다 */
let dry = null; try { dry = JSON.parse(read('dugiDry') || 'null'); if (dry && !(Date.now() - dry.at < 12 * 3600e3)) dry = null; } catch (e) {}
function setDry(q) { if (!q && !dry) return; dry = q; write('dugiDry', q ? JSON.stringify(q) : ''); }
function dryStop(why) {
  log(why === 'charge' ? '충전하느라 하던 일을 끝냄' : '배터리가 적어서 하던 일을 끝냄'); setDry({at:Date.now(), fed:why === 'charge'});
  if (want) { want = false; no++; unsure = placed; } errand = task = parked = dropped = null; calledOnly = heldFrom = 0; waiting = Date.now(); if (kit()?.busy) kit().stopAll(); save(true); show();
}
setInterval(() => {
  const p = car()?.on && kit()?.power; if (!p) return;
  if (p.charging) { if (!floorOk()) placed = false; if (want || calledOnly || !dry) dryStop('charge'); else if (!dry.fed) setDry({...dry, fed:true}); return; }
  if (!dry) return; if (!dry.fed && p.mv >= 7700) setDry({...dry, fed:true});  // 허브를 끄고 충전했으면 충전하는 것을 못 본다
  if (dry.fed && p.mv >= 7400 && car().moving) setDry(null);  // 새로 시킨 일을 하고 있다
}, 500);
function batteryWhy() {                                      // 배터리 때문에 못 가면 무엇보다 먼저 크게 보인다(12/25 17:20 사용자: 배터리가 적어 쉬는 줄 모르고 "돌아다녀"를 거듭 시킴)
  const p = kit()?.power; if (!p) return null; const n = percent(p.mv), much = n === null ? '' : `약 ${n}%`;
  if (p.charging) return {why:'충전하느라', left:null, battery:true, percent:n, face:`충전 중 · ${much}`};
  if (car().moving || !p.empty && !dry && !(want && low === 2)) return null;
  if (!p.empty && dry?.fed && p.mv >= 7400) return {why:'충전하고 새로 시킬 말을 기다리느라', left:null, percent:n, rest:true, how:'"두기야, 돌아다녀"', face:'충전됐어요. 선을 빼고\n돌아다니라고 하면 다시 갈게요'};
  return {why:`배터리가 ${much || '적어'}${much ? '라' : '서'}`, left:null, battery:true, percent:n, face:`배터리가 ${much ? much + '라' : '적어서'} 쉬어요\n충전해 주세요`};
}
function waitWhy() {
  const t = Date.now(), c = car(); if (!c?.on) return null; const dry = batteryWhy(); if (dry) return dry;
  if (c.manual) return c.moving ? null : {why:'수동 모드라서', left:null, how:'"두기야, 돌아다녀"'};
  if (calledOnly && !want) { const last = lastCall1(), stop = stopAt >= Math.max(calledOnly, window.robotFace?.calledAt || 0); return {why:(stop ? '"멈춰"를 들어서' : '이름을 들어서') + (spokeAt1 > last + 8000 ? ', 말소리가 이어져서' : ''), stop, left:Math.max(0, Math.ceil((goAgainAt() - t) / 1000)), then:parked ? parked.seek ? `${parked.seek} 가기` : '거실로 나가기' : '탐사'}; }
  if (want) return stoodAt && t - stoodAt > 3000 && STANDS[state] ? {why:STANDS[state], left:null, face:`탐사 중 · ${STANDS[state]} 잠깐 섬`} : null;
  return waiting && t - waiting < 600e3 && !kit()?.busy && !c.moving ? {why:'시킨 말을 기다리느라', left:null, how:'"두기야, 돌아다녀"'} : null;
}
function badge(text) {                                           // 고장 난 것이 아니라 기다리는 것임을 8초만 작게 보여 준다
  try { let b = document.getElementById('waitNote'); if (!b) { b = document.createElement('div'); b.id = 'waitNote'; b.style.cssText = 'position:fixed;left:50%;bottom:7%;transform:translateX(-50%);color:#8a7a3a;font:500 17px system-ui;z-index:5;pointer-events:none;transition:opacity .5s'; document.body.append(b); }
  b.textContent = text || '기다리는 중 · "계속 탐사해"라고 하면 다시 다녀요'; b.style.opacity = 1; clearTimeout(badge.off); badge.off = setTimeout(() => { b.style.opacity = 0; }, 8000); } catch (e) {}
}
const goal1 = robotFace.goal; if (goal1) robotFace.goal = text => { const go = roomAsk((text || '').replace(/[\s,.!?~"'“”‘’]/g, '').replace(/^(두기야|두기|야)+/, '')); if (go) { const name = roomName(go[1]), cue = cuesOf(name); if (plain(name) === '거실' || cue.ks.length || cue.hues.length || planOf()?.door(name) || map?.rooms.some(r => sameRoom(r.name, name))) return ''; } return goal1(text); }; // 아는 방 이름이면 물건 찾기가 아니라 방 찾아가기
const move1 = robotFace.move; robotFace.move = text => {
  if ((text || '').replace(/[\s,.!?~]/g, '').replace(/^(두기야|두기|야)+/, '')) {} // 아래에서 동작 말로 알아들었을 때만 이어 가기를 그만둔다. 못 알아들은 옆 사람 말은 셈을 바꾸지 않는다
  // 이름 말고 무슨 말이든 들었으면(못 알아들었어도) 기다린다
  const trip1 = want && !!(errand?.seek || errand?.out), stop1 = stopWord(text); if (trip1 && !stop1 && !/두기야/.test(text || '')) { log('가는 중이라 이름 없는 말은 넘김'); return null; } // 12/25 사용자: 이동을 시키면 이름을 부르거나 멈추라고 할 때만 멈추고, 닿을 때까지 계속 간다
  const fast = car()?.speedWords?.(text); if (fast) return fast;
  if (stopWord(text) && (want || kit()?.busy || car()?.moving || dropped && Date.now() - dropped.at < 3000)) { const end1 = /그만/.test(text), before = want ? {errand:errand?.done ? null : errand, done:!!errand?.done} : dropped && Date.now() - dropped.at < 3000 ? dropped : null, going = !!before && !before.done, held1 = calledOnly, got = move1?.('멈춰'); standBy('멈추라고 함'); dropped = null; if (going) parked = before.errand?.seek || before.errand?.out ? before.errand : null; if (before) { waiting = Date.now(); onAt = 0; } calledOnly = (going || held1) && !end1 ? stopAt = Date.now() : 0; if (end1) parked = null; /* 12/25 사용자: 이름이나 "멈춰"에 섰다가 20초 동안 말이 없으면 하던 일을 잇는다. "그만해"는 아주 그만두기 */ if (kit()?.busy) kit().stopAll(); return got || {reply:line('off'), mood:'calm'}; }
  if (!want && waiting && /^(두기야|두기)?(이제|다시|그럼|하던거|하던일)*계속(하던거|하던일|다시)?(해|가|찾아|찾아가|들어가|다녀|돌아|움직여|놀아|하자|해도돼|다녀도돼)(줘|라|요|봐)?$/.test((text || '').replace(/[\s,.!?~]/g, ''))) { const back = parked; pickUp(); const s = roam(true); if (want) errand = back; parked = null; return {reply:s, mood:want ? 'happy' : 'sad'}; }
  if (calledOnly && stop1) { if (/그만/.test(text)) { calledOnly = 0; parked = null; } else calledOnly = stopAt = Date.now(); return {reply:line('off'), mood:'calm'}; }
  const own = words(text); if (own) { calledOnly = (parked || calledOnly) && !want ? stopAt = Date.now() : 0; heldFrom = 0; return own; }
  const r = move1?.(text); if (!r) return calledOnly ? null : vague(text); calledOnly = 0; const small = parked && !/이리|이쪽|나한테|내게|에게|한테|와$|와줘|따라|찾|나가|계속|들어가|충전/.test(text.replace(/[\s,.!?~]/g, '')); // 돌기나 앞뒤로 가기는 새 목표가 아니다. 하고 나서 20초 조용하면 가던 방으로 간다(12/25 사용자 "목표를 다시 정해주기 전까지는 먼저 받은 목표를 달성할때까지")
  heldFrom = 0; if (small) calledOnly = stopAt = Date.now(); else parked = null;
  if (want && !['sad', 'curious'].includes(r.mood)) standBy('시킨 동작만 하고 서 있기');
  return r;
};

/* ── 지도 보여 주기 ── */
document.head.append(Object.assign(document.createElement('style'), {textContent:`
#dugimap{position:fixed;inset:0;z-index:30;background:#000;display:none;touch-action:manipulation}#dugimap.up{display:block}#dugimap canvas{width:100%;height:100%;display:block}`}));
const view = document.createElement('div'); view.id = 'dugimap'; view.setAttribute('role', 'img'); view.setAttribute('aria-label', '두기가 그린 집 지도'); const cv = document.createElement('canvas'); view.append(cv); document.body.append(view);
let shownMap = 0;
function showMap() { if (!map || map.size() < .2) return false; view.classList.add('up'); clearTimeout(shownMap); shownMap = setTimeout(hideMap, 30000); draw(); return true; }
function hideMap() { clearTimeout(shownMap); shownMap = 0; view.classList.remove('up'); }
// 움직이는 동안의 톡은 멈춤이 먼저다
view.addEventListener('pointerdown', e => { e.preventDefault(); if (car()?.on && (kit().busy || car().moving)) { kit().stopAll(); stopped(); } else setTimeout(hideMap, 50); });
function draw() {
  if (!shownMap || !map) return;
  const w = view.clientWidth, h = view.clientHeight, dpr = Math.min(3, devicePixelRatio || 1); cv.width = w * dpr; cv.height = h * dpr;
  const g = cv.getContext('2d'); g.scale(dpr, dpr);
  let x0 = N, x1 = 0, y0 = N, y1 = 0;
  for (let c = 0; c < N * N; c++) if (map.free(c) || map.wall(c)) { const i = c % N, j = c / N | 0; x0 = Math.min(x0, i); x1 = Math.max(x1, i); y0 = Math.min(y0, j); y1 = Math.max(y1, j); }
  x0 -= 2; x1 += 3; y0 -= 2; y1 += 3; const pad = 26, s = Math.min((w - pad * 2) / (x1 - x0), (h - pad * 2) / (y1 - y0), 12), ox = (w - (x1 - x0) * s) / 2, oy = (h - (y1 - y0) * s) / 2;
  const X = x => ox + (x / CELL + HALF - x0 + .5) * s, Y = y => h - oy - (y / CELL + HALF - y0 + .5) * s;
  for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) {
    const c = j * N + i, fill = map.mark[c] & EDGE ? '#ff5a4f' : map.mark[c] & STUCK ? '#ff9d3b' : map.wall(c) ? '#ffd21f' : map.mark[c] & BEEN ? '#5a5030' : map.free(c) ? '#37321f' : ''; if (!fill) continue;
    g.fillStyle = fill; g.fillRect(ox + (i - x0) * s, h - oy - (j - y0 + 1) * s, s + .6, s + .6);
  }
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  const label = (t, x, y, size) => { g.font = `700 ${size}px system-ui,sans-serif`; const half = g.measureText(t).width / 2; x = clamp(x, half + 8, w - half - 8); g.lineWidth = 5; g.strokeStyle = '#000'; g.strokeText(t, x, y); g.fillStyle = '#fff'; g.fillText(t, x, y); };
  const hx = X(map.home.x), hy = Y(map.home.y); g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.arc(hx, hy, 5, 0, 7); g.stroke();
  for (const r of map.rooms) label(r.name, X(r.x), Y(r.y), 20);
  for (const r of map.sights) if (r.n > 1 || map.sights.length < 12) label((r.tint ? '노란 ' : '') + (BIG[r.k]?.[0] || ''), X(r.x), Y(r.y), 14);
  for (const r of map.things) label(r.name, X(r.x), Y(r.y), 14);
  if (asking) label('?', X(asking.x), Y(asking.y), 38);
  if (placed && car()?.on) {                                 // 두기: 노란 두 눈이 앞을 본다
    const p = kit().pos, r = Math.max(11, BODY / CELL * s); g.save(); g.translate(X(p.x), Y(p.y)); g.rotate(-p.th * RAD); g.fillStyle = '#fff'; g.beginPath(); g.arc(0, 0, r, 0, 7); g.fill();
    g.fillStyle = '#000'; for (const e of [-1, 1]) { g.beginPath(); g.arc(r * .45, e * r * .38, r * .2, 0, 7); g.fill(); } g.restore();
  }
  const m = 1000 / CELL * s; g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.moveTo(16, h - 14); g.lineTo(16 + m, h - 14); g.stroke(); g.textAlign = 'left'; g.font = '600 14px system-ui,sans-serif'; g.fillStyle = '#fff'; g.fillText('1m', 16, h - 26);
}
setInterval(draw, 1000);
setInterval(() => { if (placed && map && car()?.on) { const p = kit().pos; write('dugiLast', JSON.stringify({made:map.made, x:p.x, y:p.y, th:p.th})); } }, 1000); // 달리다 앱이 닫혀도 어디까지 왔는지

/* ── 탐사차 창의 단추 ── */
const setBox = document.getElementById('carC');
const row = document.createElement('div'); row.className = 'g'; row.innerHTML = '<button id="mapGo">돌아다니기</button><button id="mapSee" class="plain">지도 보기</button><button id="mapFar" class="plain"></button><button id="mapSelf" class="plain"></button>';
const el = id => document.getElementById(id), tellBox = t => { try { kit().say1(t); } catch (e) {} };
if (setBox) {
  setBox.prepend(row);
  el('mapGo').onclick = () => { const s = roam(!want); tellBox(s); robotFace.say(s); if (want) el('carClose').click(); };
  el('mapSee').onclick = () => { if (!showMap()) tellBox(line('noMap')); };
  el('mapFar').onclick = () => { range = RANGES[(RANGES.indexOf(range) + 1) % RANGES.length]; write('dugiRange2', range); tried = []; done = false; show(); tellBox(`처음 자리에서 ${range / 1000}m 안에서만 다닐게요.${range > 1000 ? ' 바닥 센서가 안 되면 1m 안에서만 다녀요.' : ''}`); };
  el('mapSelf').onclick = () => { self = !self; write('dugiSelf', self ? 'yes' : 'no'); onAt = 0; show(); tellBox(self ? '다음부터 허브가 이어지면 스스로 돌아다닐게요.' : '돌아다니라고 할 때만 다닐게요.'); };
}
// 쉬는 동안의 톡도 멈춤으로 듣게 robot.js 에 알린다(roaming)
function show() { if (car()) car().roaming = want; if (!setBox) return; el('mapGo').textContent = want ? '그만 다니기' : '돌아다니기'; el('mapGo').classList.toggle('on', want); el('mapFar').textContent = range / 1000 + 'm 안'; el('mapSelf').textContent = self ? '저절로: 켬' : '저절로: 끔'; el('mapSelf').classList.toggle('on', self); }
show();
window.dugiMap = {HomeMap, words, taskWords, get adrift() { return adrift; }, get task() { return task; }, get errand() { return errand; }, get parked() { return parked; }, get carry() { return carry(); }, get arrived() { return arrivedAt; }, trip() { return want && (errand?.seek || errand?.out) ? 'go' : calledOnly ? 'wait' : ''; },  roam, toOpen, keepSpot, takeSpot, banRoom, inBan, get waitWhy() { return waitWhy(); }, showMap, hideMap, get map() { return map; }, get want() { return want; }, get state() { return state; }, get placed() { return placed; }, get gate() { return gate; }, set range(v) { range = v; }};
}
