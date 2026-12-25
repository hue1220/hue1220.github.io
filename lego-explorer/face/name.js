/* "두기야" 알아듣기. 소리는 이 폰 안에서만 보고 버린다. 서버로 보내는 것은 없다.
   소리 → 16000Hz → 0.08초마다 소리 그림(mel.onnx) → 숫자 96개(emb.onnx) → 최근 것을 모아 "두기야" 점수(name.json, 0~1)
   달리는 동안에는 바퀴 소리를 잔뜩 섞어 따로 가르친 판별기(roll.json)를 쓴다. 짧은 동작 말은 cmd.json이 알아듣는다. "두기야" 점수와 함께, 바퀴 소리 속에 사람 말소리가 있는지(voice)도 낸다
   mel·emb 는 openWakeWord 가 공개한 구글 음성 모델이고, 점수 내는 작은 부분만 두기에 맞게 가르쳤다 */
'use strict';
window.nameEar = (() => {
  const STEP = 1280, MORE = 480, RATE = 16000, me = {ready:false, on:false, calledAt:0, score:0, top:0, ms:0, onCall:null, onNear:null, moving:null, last:null, voice:0, voiceFor:0, talk:1, human:0, fedAt:-9999, onOrder:null, strict:null, order:null, near:.45};
  let mel, emb, net, wheels, cmd, held = [], ordered = 0, waiting = null, busy = false, raw = [], hold = [], pics = [], feats = [], node = null, from = null, mute = null, made = null, pos = 0, left = new Float32Array(0), over = 0, gone = 0, near = 0, rolled = -9999, humanAt = -9999, faint = -9999, sizes = [];
  const NEAR = .4, QUIET = .3, CLEAR = .012, FAINT = .008, SURE = .85;                             // NEAR: 이만큼 닮으면 적어 둔다, QUIET: 부르기 바로 앞이 이보다 조용해야 부른 것이다(이어지는 이야기 속의 비슷한 말을 거른다)
  me.load = () => waiting ||= (async () => {
    await window.loadOrt();
    [mel, emb, net, wheels, cmd] = await Promise.all([ort.InferenceSession.create('name/mel.onnx', {executionProviders:['wasm']}), ort.InferenceSession.create('name/emb.onnx', {executionProviders:['wasm']}), fetch('name/name.json?v=4').then(r => r.json()), fetch('name/roll.json?v=4').then(r => r.json()), fetch('name/cmd.json?v=3').then(r => r.json())]);
    const bin = s => Float32Array.from(new Int16Array(Uint8Array.from(atob(s), c => c.charCodeAt(0)).buffer), x => x / 32767);
    for (const k of [net, wheels, cmd]) k.layers = k.layers.map(l => ({n:l.n, m:l.m, w:bin(l.w).map(x => x * l.s), b:l.b}));
    me.talk = me.talkLeast = wheels.talk; me.near = wheels.near; fresh(); me.ready = true;
  })().catch(e => { waiting = null; me.fail = e.message; throw e; });
  function fresh() { raw = new Float32Array(MORE); hold = []; pics = []; feats = []; over = near = 0; sizes = []; held = []; me.score = me.voice = me.voiceFor = me.human = 0; me.fedAt = -9999; }
  function heard(moving) {                                   // 이름의 크기와, 0.6~1.4초 앞에서 가장 조용했던 때의 크기 비율
    const n = sizes.length, loud = [...sizes.slice(-12)].sort((a, b) => b - a).slice(0, 3).reduce((a, x) => a + x / 3, 0); let low = Infinity;
    for (let i = Math.max(0, n - 18); i + 1 < n - 7; i++) low = Math.min(low, (sizes[i] + sizes[i + 1]) / 2);
    return {score:me.score, loud, before:loud ? low / loud : 1, moving};
  }
  function judge(net) {                                         // 최근 특징으로 점수를 낸다
    let x = new Float32Array(net.n * 96); feats.slice(-net.n).forEach((f, i) => { for (let j = 0; j < 96; j++) x[i * 96 + j] = (f[j] - net.mean[j]) / net.std[j]; });
    net.layers.forEach((l, k) => {
      const y = new Float32Array(l.m);
      for (let i = 0; i < l.m; i++) { let s = l.b[i]; for (let j = 0, o = i * l.n; j < l.n; j++) s += l.w[o + j] * x[j]; y[i] = k < net.layers.length - 1 && s < 0 ? 0 : s; }
      x = y;
    });
    return Array.from(x, v => 1 / (1 + Math.exp(-v)));
  }
  // 짧은 동작 말(cmd.json): "앞으로 가", "돌아다녀", "멈춰" 따위. 마지막 값은 총소리·엔진·음악 속에서도 사람 말소리인지
  function listenOrder(got, t) {
    const n = cmd.words.length; me.human = got[n] > cmd.human ? me.human + 1 : 0; if (me.human) humanAt = t; me.fedAt = t;
    cmd.words.forEach((word, i) => {
      const trip = me.strict?.(), level = word === 'stop' ? trip !== 'go' && t - gone < 10000 ? .6 : SURE : trip === 'go' && word !== 'back' ? cmd.level : t - gone < 10000 ? .6 : word === 'back' ? cmd.back : cmd.level; // 부른 뒤 10초 동안은 60점부터 시킨 말로 본다(12/25 사용자)
      held[i] = got[i] > level ? (held[i] || 0) + 1 : 0;
      if (word !== 'stop' && t - gone < 1200) held[i] = 0;    // "두기야"의 소리가 아직 남아 있어 "뒤로 가"로 잘못 들을 수 있다. 바로 이어서 한 말은 서버가 받아쓴다
      if (trip === 'go' && word === 'stop' && got[i] > .7 && got[i] <= SURE && t - faint > 2000) { faint = t; me.onFaint?.(got[i]); }
      if (trip === 'go' && held[i] && (t - humanAt > 1000 || heard().loud < CLEAR)) held[i] = 0; // 게임 소리를 "멈춰"로 잘못 들은 적이 있다
      if (word === 'stop' && t - gone >= 10000 && heard().loud < FAINT) held[i] = 0; // 서 있을 때 크기 4짜리 영상 소리가 92점이었다(12/25). 진짜는 3m에서도 16이 넘는다
      if (held[i] === cmd.times && t - ordered > 1500) { ordered = t; me.order = {word, score:got[i], at:Date.now(), loud:heard().loud, human:t - humanAt < 1000, moving:!!me.moving?.()}; me.onOrder?.(me.order); }
    });
  }
  async function eat() {                                     // 쌓인 소리를 0.08초씩 본다
    if (busy || !me.ready) return; busy = true;
    try {
      while (hold.length >= STEP) {
        if (hold.length > STEP * 25) { fresh(); break; }     // 폰이 멈췄다 왔으면 밀린 소리는 버리고 새로 시작한다
        const t0 = performance.now(), x = new Float32Array(MORE + STEP); x.set(raw); for (let i = 0; i < STEP; i++) x[MORE + i] = hold[i];
        { let e = 0; for (let i = 0; i < STEP; i++) e += hold[i] * hold[i]; sizes.push(Math.sqrt(e / STEP) / 32767); if (sizes.length > 30) sizes.shift(); }
        hold = hold.slice(STEP); raw = x.slice(STEP);
        const m = (await mel.run({input:new ort.Tensor('float32', x, [1, x.length])})).output.data;
        for (let i = 0; i + 32 <= m.length; i += 32) pics.push(Float32Array.from(m.subarray(i, i + 32), v => v / 10 + 2));
        if (pics.length < 76) continue; pics = pics.slice(-76);
        const p = new Float32Array(76 * 32); pics.forEach((r, i) => p.set(r, i * 32));
        feats.push(Float32Array.from((await emb.run({input_1:new ort.Tensor('float32', p, [1, 76, 32, 1])})).conv2d_19.data)); if (feats.length < net.n) continue; feats = feats.slice(-cmd.n);
        const moving = !!me.moving?.(), t = performance.now(); if (moving) rolled = t; const loudWheels = t - rolled < 500;
        const got = judge(loudWheels ? wheels : net); me.score = got[0]; me.top = Math.max(me.top, me.score); me.ms += (performance.now() - t0 - me.ms) * .05;
        me.voice = loudWheels ? got[1] : 0; me.voiceFor = me.voice > me.talk ? me.voiceFor + 1 : 0; // 달리는 동안 사람 말소리가 이어진 칸 수(0.08초씩)
        if (feats.length >= cmd.n) listenOrder(judge(cmd), t);
        const strict = me.strict?.() === 'go';              // 이름도 "멈춰"도 85점 이상이어야 듣는다(12/25 사용자). strict: 가는 중
        over = me.score > SURE ? over + 1 : 0; near = me.score > (loudWheels ? me.near : NEAR) ? near + 1 : 0;
        if (t - gone > 1500 && (over >= net.times || near >= net.times)) {
          const c = heard(moving);
          if (strict && c.loud < CLEAR) over = near = 0;          // 실물에서 잘못 부른 것으로 들은 소리는 크기가 5였고, 진짜는 198이었다
          else if (over >= net.times && (loudWheels || c.before < QUIET)) { gone = t; me.last = c; me.calledAt = Date.now(); me.onCall?.(me.score); }
          else if (over !== 1) me.onNear?.(c);               // 한 번 더 들으면 정해지는 때에는 기다린다
        }
      }
    } catch (e) { me.fail = e.message; fresh(); } finally { busy = false; }
  }
  const TAPS = 24; let table = null, tableRate = 0;          // 높은 소리를 걸러 내고 16000Hz로 줄이는 표
  function shrink(rate) {
    const cut = 7200 / rate, k = 64; table = []; tableRate = rate;
    for (let f = 0; f < k; f++) {
      const r = new Float32Array(TAPS * 2); let s = 0;
      for (let i = 0; i < TAPS * 2; i++) { const d = i - TAPS + 1 - f / k, a = Math.PI * d; r[i] = (d ? Math.sin(2 * cut * a) / a : 2 * cut) * (.5 + .5 * Math.cos(Math.PI * Math.max(-1, Math.min(1, d / TAPS)))); s += r[i]; }
      table.push(r.map(x => x / s));
    }
  }
  me.feed = (part, rate) => {
    if (tableRate !== rate) { shrink(rate); left = new Float32Array(TAPS * 2); pos = TAPS; }
    const x = new Float32Array(left.length + part.length); x.set(left); x.set(part, left.length); const step = rate / RATE;
    while (Math.floor(pos) + TAPS < x.length) {
      const i = Math.floor(pos), r = table[Math.min(63, Math.round((pos - i) * 64))]; let s = 0; for (let j = 0; j < TAPS * 2; j++) s += x[i - TAPS + 1 + j] * r[j];
      hold.push(Math.max(-1, Math.min(1, s)) * 32767); pos += step;
    }
    const cut = Math.max(0, Math.floor(pos) - TAPS); left = x.slice(cut); pos -= cut;
    if (hold.length >= STEP) eat();
  };
  me.listen = async (ctx, source) => {                       // 마이크 길(source)에서 소리를 받는다
    if (!me.ready || from === source) return; me.stop(); from = source; me.on = true;
    const get = a => { if (from === source && !me.deaf?.()) me.feed(a, ctx.sampleRate); else if (hold.length) fresh(); };
    mute = ctx.createGain(); mute.gain.value = 0; mute.connect(ctx.destination);
    try {
      if (!ctx.audioWorklet) throw 0;
      made ||= URL.createObjectURL(new Blob([`registerProcessor('tap', class extends AudioWorkletProcessor { constructor() { super(); this.b = new Float32Array(2048); this.n = 0; } process(i) { const x = i[0][0]; if (x) { this.b.set(x, this.n); this.n += x.length; if (this.n + x.length > 2048) { this.port.postMessage(this.b.slice(0, this.n)); this.n = 0; } } return true; } });`], {type:'text/javascript'}));
      if (!ctx.tapped) { ctx.tapped = ctx.audioWorklet.addModule(made); } await ctx.tapped; if (from !== source) return;
      node = new AudioWorkletNode(ctx, 'tap'); node.port.onmessage = e => get(e.data);
    } catch (e) {
      if (from !== source) return;
      node = ctx.createScriptProcessor(2048, 1, 1); node.onaudioprocess = e => get(e.inputBuffer.getChannelData(0).slice());
    }
    source.connect(node); node.connect(mute);
  };
  me.learn = real => { me.talk = real ? Math.max(me.talkLeast, me.talk - .03) : Math.min(.93, me.talk + .03); }; // 달리다 들은 것이 말이 아니었으면 이 집 바퀴 소리에 맞게 조금 까다로워지고, 말이었으면 되돌아온다
  me.missed = wrong => { me.near = wrong ? Math.min(.5, me.near + .02) : wheels.near; }; // 비슷한 소리에 섰는데 부른 것이 아니었으면(wrong) 조금 까다로워지고, 불렀으면 되돌아온다
  me.stop = () => { if (node) { node.disconnect(); if (node.port) node.port.onmessage = null; node.onaudioprocess = null; } mute?.disconnect(); node = mute = from = null; me.on = false; if (me.ready) fresh(); };
  return me;
})();
