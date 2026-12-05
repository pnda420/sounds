'use strict';
const $ = (id) => document.getElementById(id);
let ws = null, hello = null, values = {}, hidden = [], veh = null, car = { knob: 25, music: 'carplay', phone: false }, overlay = false;
const send = (m) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)); };

// ---- Verbindung ---------------------------------------------------------------------------------------------------
const alerts = {};
function setAlert(k, text) {
  alerts[k] = text;
  const t = Object.keys(alerts).map((x) => alerts[x]).filter(Boolean);
  $('alert').hidden = !t.length; $('alert').textContent = t.join('\n');
}
function connect() {
  ws = new WebSocket('ws://' + location.host + '/');
  ws.binaryType = 'arraybuffer';
  ws.onopen = () => { ['conn', 'App', 'Dienst'].forEach((k) => setAlert(k, '')); lastPedals = ''; pedals(); };
  ws.onmessage = (e) => { if (typeof e.data === 'string') onMessage(JSON.parse(e.data)); else onPcm(e.data); };
  ws.onclose = () => { setAlert('conn', 'Simulator läuft nicht mehr. Simulator.cmd neu starten, die Seite verbindet sich von selbst.'); setTimeout(connect, 1000); };
}
let peekT = 0;
function onMessage(m) {
  if (m.frame) frame = m.frame;
  if (m.veh) { veh = m.veh; showVeh(); }
  if (m.hello) { hello = m.hello.spec; $('title').textContent = hello.title + ' ' + hello.version; buildSettings(); buildBar(); }
  if (m.hidden) { hidden = m.hidden; buildBar(); }
  if (m.tripMenu) showTrip(m.tripMenu);
  if (m.settings) { values = m.settings; showSettings(); }
  if (m.car) { car = m.car; $('rate').value = String(m.rateMs); showCar(); }
  if (m.am) { overlay = m.am.overlay; levels(); }
  if (m.log) addLog(m.log);
  if (m.logs) { $('log').textContent = ''; m.logs.forEach(addLog); $('log').scrollTop = 1e6; }
  if (m.peek) { $('peek').hidden = false; $('peek').textContent = 'Auto-Lautstärke ' + car.knob; clearTimeout(peekT); peekT = setTimeout(() => { $('peek').hidden = true; }, m.peek); }
  if (m.crash) setAlert(m.crash.name, m.crash.name + ' abgestürzt:\n' + m.crash.text);
  if (m.ok) setAlert(m.ok, '');
  if ('profilesDiffer' in m) setAlert('prof', m.profilesDiffer ? 'profiles.js ist in App und Dienst verschieden. Beide Dateien müssen gleich sein.' : '');
}
function addLog(l) {
  if (l.lvl === 'debug') return;
  const box = $('log'), end = box.scrollHeight - box.scrollTop - box.clientHeight < 30, d = document.createElement('div');
  d.className = l.lvl; d.textContent = l.t + ' ' + l.from + ': ' + l.text;
  box.append(d);
  while (box.childElementCount > 300) box.firstChild.remove();
  if (end) box.scrollTop = box.scrollHeight;
}

// ---- Bildschirm der App -------------------------------------------------------------------------------------------
let frame = null, drawn = null;
const g = $('screen').getContext('2d');
const FONT = { label: '400', bold: '700', light: '300', gear: '600' };
function paint() {
  requestAnimationFrame(paint);
  drawSpec();
  if (!frame || frame === drawn) return;
  drawn = frame;
  g.setTransform(1, 0, 0, 1, -12, -38);       // Ausschnitt wie im Auto (kit/runtime/display.js: src)
  for (const c of frame) {
    if (c[0] === 'b') { g.fillStyle = c[1]; g.fillRect(0, 0, 1600, 520); }
    else if (c[0] === 'r') { g.fillStyle = c[5]; g.fillRect(c[1], c[2], c[3], c[4]); }
    else if (c[0] === 'q') { if (c[3] > 0 && c[4] > 0) { g.fillStyle = c[6]; g.beginPath(); g.roundRect(c[1], c[2], c[3], c[4], Math.min(c[5], c[3] / 2, c[4] / 2)); g.fill(); } }
    else if (c[0] === 'l') { g.strokeStyle = c[6]; g.lineWidth = c[5]; g.beginPath(); g.moveTo(c[1], c[2]); g.lineTo(c[3], c[4]); g.stroke(); }
    else if (c[0] === 'a') { const d = Math.PI / 180; g.strokeStyle = c[7]; g.lineWidth = c[4] - c[3]; g.beginPath(); g.arc(c[1], c[2], (c[3] + c[4]) / 2, (c[5] - 90) * d, (c[6] - 90) * d); g.stroke(); }
    else if (c[0] === 't') { g.fillStyle = c[5]; g.textAlign = c[6]; g.font = FONT[c[7]] + ' ' + c[4] + 'px "Segoe UI", sans-serif'; g.fillText(c[1], c[2], c[3]); }
  }
}
let touching = false;
const at = (e) => { const r = $('screen').getBoundingClientRect(); return [(e.clientX - r.left) / r.width * 1576 + 12, (e.clientY - r.top) / r.height * 482 + 38]; };
$('screen').addEventListener('pointerdown', (e) => { touching = true; $('screen').setPointerCapture(e.pointerId); send({ touch: [1].concat(at(e)) }); });
$('screen').addEventListener('pointermove', (e) => { if (touching) send({ touch: [2].concat(at(e)) }); });
['pointerup', 'pointercancel'].forEach((n) => $('screen').addEventListener(n, (e) => { if (touching) { touching = false; send({ touch: [3].concat(at(e)) }); } }));
function buildBar() {
  if (!hello) return;
  $('bar').textContent = '';
  hello.buttons.forEach(([id, text]) => {
    if (hidden.includes(id) || id === 'BTN_SETTINGS') return;   // Einstellungen: eigene Spalte
    const b = document.createElement('button');
    b.textContent = text; b.onclick = () => send({ click: id });
    $('bar').append(b);
  });
}
$('tab').onclick = () => send({ tab: 1 });

// ---- Einstellungen (aus app.json) ---------------------------------------------------------------------------------
$('openTrip').onclick = () => send({click:'OPEN_LOGFAHRT'});
function showTrip(menu) {
  const panel = $('tripMenu');
  panel.hidden = !menu.visible;
  if (!menu.visible) return;
  panel.textContent = '';
  Object.entries(menu.rows).concat([['TRIP_PREV','Vorherige Seite'],['TRIP_NEXT','Nächste Seite'],['TRIP_BACK','Zurück']])
    .filter(pair => pair[1].trim()).forEach(([id,label]) => {
      const button = document.createElement('button');
      button.textContent = label;
      button.onclick = () => send({click:id});
      panel.append(button);
    });
}
const inputs = {};
function buildSettings() {
  const box = $('settings'), groups = {};
  const open = new Set(Array.from(box.querySelectorAll('details[open]')).map((d) => d.dataset.g));
  box.textContent = '';
  Object.keys(inputs).forEach((k) => delete inputs[k]);
  hello.settings.forEach((s) => {
    const name = s.hidden ? 'Custom-Sound' : s.group;
    let host = box;
    if (name) {
      if (!groups[name]) {
        const d = document.createElement('details'), h = document.createElement('summary');
        d.dataset.g = name; d.open = open.has(name); h.textContent = name; d.append(h); box.append(d); groups[name] = d;
      }
      host = groups[name];
    }
    const l = document.createElement('label'), t = document.createElement('span');
    t.textContent = s.label;
    let el;
    if (s.type === 'bool') { el = document.createElement('input'); el.type = 'checkbox'; el.onchange = () => send({ set: [s.key, el.checked] }); }
    else {
      el = document.createElement('select');
      s.options.forEach(([, text], i) => { const o = document.createElement('option'); o.value = i; o.textContent = text; el.append(o); });
      el.onchange = () => { send({ set: [s.key, s.options[el.value][0]] }); el.blur(); };
    }
    inputs[s.key] = { el, s };
    l.append(t, el); host.append(l);
  });
  showSettings();
}
function showSettings() {
  Object.keys(inputs).forEach((k) => {
    const { el, s } = inputs[k], v = k in values ? values[k] : s.default;
    if (s.type === 'bool') el.checked = v === true; else el.value = s.options.findIndex((o) => o[0] === v);
  });
}
$('reset').onclick = () => send({ reset: 1 });

// ---- Fahren -------------------------------------------------------------------------------------------------------
const keys = new Set();
let pad = [0, 0], padBtn = [false, false], lastPedals = '';
function pedals() {
  let k = 0;
  keys.forEach((x) => { const m = /^Digit([1-9])$/.exec(x); k = Math.max(k, x === 'KeyW' || x === 'ArrowUp' ? 1 : m ? Number(m[1]) / 10 : 0); });
  const gas = Math.max($('gas').value / 100, k, pad[0]), br = Math.max($('brake').value / 100, keys.has('KeyS') || keys.has('ArrowDown') ? 0.7 : 0, pad[1]);
  $('gasOut').value = Math.round(gas * 100) + ' %'; $('brakeOut').value = Math.round(br * 100) + ' %';
  const t = gas.toFixed(2) + '|' + br.toFixed(2);
  if (t !== lastPedals) { lastPedals = t; send({ pedals: [gas, br, gas > 0 || br > 0] }); }
}
const typing = (e) => e.ctrlKey || e.altKey || e.metaKey || e.target.tagName === 'SELECT' || (e.target.type === 'range' && /^Arrow/.test(e.code));
addEventListener('keydown', (e) => {
  if (typing(e)) return;
  if (/^(Key[WS]|Arrow(Up|Down)|Digit[1-9])$/.test(e.code)) { e.preventDefault(); keys.add(e.code); pedals(); }
  else if (!e.repeat && e.code === 'KeyE') send({ shift: 1 });
  else if (!e.repeat && e.code === 'KeyQ') send({ shift: -1 });
});
addEventListener('keyup', (e) => { if (keys.delete(e.code)) pedals(); });
addEventListener('blur', () => { keys.clear(); pedals(); });
$('gas').oninput = $('brake').oninput = pedals;
setInterval(() => {
  const p = Array.from(navigator.getGamepads ? navigator.getGamepads() : []).find((x) => x && x.mapping === 'standard');
  if (!p) { if (pad[0] || pad[1]) { pad = [0, 0]; pedals(); } return; }
  pad = [p.buttons[7].value, p.buttons[6].value].map((v) => (v < 0.03 ? 0 : v));
  const b = [p.buttons[4].pressed, p.buttons[5].pressed];
  if (b[0] && !padBtn[0]) send({ shift: -1 });
  if (b[1] && !padBtn[1]) send({ shift: 1 });
  padBtn = b; pedals();
}, 20);
$('engine').onclick = () => send({ engine: !(veh && veh.on) });
$('up').onclick = () => send({ shift: 1 });
$('down').onclick = () => send({ shift: -1 });
$('auto').onclick = () => send({ manual: !(veh && veh.manual) });
function seg(id, fn) { $(id).addEventListener('click', (e) => { if (e.target.dataset.v) fn(e.target.dataset.v, e.target.classList.contains('on')); }); }
function mark(id, v) { $(id).querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === v)); }
seg('stage', (v) => send({ stage: v }));
seg('mode', (v) => send({ mode: v }));
seg('prog', (v, on) => { $('gas').value = $('brake').value = 0; pedals(); send({ program: on ? '' : v }); });
seg('music', (v) => send({ car: { music: v } }));
function bench() {
  $('bRpmOut').value = $('bRpm').value; $('bLoadOut').value = $('bLoad').value + ' %';
  if ($('benchOn').checked) send({ bench: { rpm: +$('bRpm').value, load: $('bLoad').value / 100 } });
}
$('bRpm').oninput = $('bLoad').oninput = bench;
$('benchOn').onchange = () => { if ($('benchOn').checked) bench(); else send({ bench: null }); };
function showVeh() {
  $('rpm').textContent = veh.rpm; $('speed').textContent = Math.round(veh.v); $('torque').textContent = veh.torque;
  $('gear').textContent = veh.stage === 'D' || veh.bench ? (veh.manual ? 'M' : 'D') + veh.gear : veh.stage;
  $('engine').textContent = veh.on ? 'Motor aus' : 'Motor starten';
  $('auto').classList.toggle('on', !veh.manual);
  $('benchOn').checked = veh.bench;
  if (+$('bRpm').max !== veh.red + 100) { $('bRpm').max = veh.red + 100; $('bRpmOut').value = $('bRpm').value; }
  mark('stage', veh.stage); mark('mode', veh.mode); mark('prog', veh.prog);
}
$('rate').onchange = () => { send({ rate: +$('rate').value }); $('rate').blur(); };
$('knob').oninput = () => send({ car: { knob: +$('knob').value } });
$('phone').onclick = () => send({ car: { phone: !car.phone } });
function showCar() {
  $('knob').value = car.knob; $('knobOut').value = car.knob; mark('music', car.music);
  $('phone').textContent = car.phone ? 'läuft' : 'aus'; $('phone').classList.toggle('on', car.phone);
  levels();
}

// ---- Ton ----------------------------------------------------------------------------------------------------------
let ac = null, node = null, out = null, musicGain = null, an = null, bins = null, wave = null, music = null;
let info = { q: 0 }, unders = 0, clips = 0, rec = null, fmt = null;
async function startAudio() {
  if (ac) { await ac.resume(); return; }
  const c = new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' });
  await c.audioWorklet.addModule('worklet.js');
  node = new AudioWorkletNode(c, 'tomwrks-player', { numberOfInputs: 0, outputChannelCount: [2] });
  out = c.createGain(); musicGain = c.createGain(); an = c.createAnalyser();
  an.fftSize = 4096; an.smoothingTimeConstant = 0.6; bins = new Float32Array(an.frequencyBinCount); wave = new Float32Array(1024);
  node.connect(an); node.connect(out); out.connect(c.destination); musicGain.connect(c.destination);
  node.port.onmessage = (e) => { info = e.data; if (info.under) unders++; send({ ack: { sid: info.sid, pos: info.pos, under: info.under } }); };
  ac = c;
  await c.resume();
  levels();
}
$('start').querySelector('button').onclick = () => startAudio().then(() => $('start').remove(), (e) => setAlert('audio', 'Ton startet nicht: ' + e.message));
function onPcm(b) {
  const h = new Uint32Array(b, 0, 4), a = new Int16Array(b, 16);
  fmt = { rate: h[1], ch: h[2], at: performance.now() };
  for (let i = 0; i < a.length; i++) if (a[i] >= 32767 || a[i] <= -32767) clips++;
  if (rec) { if (!rec.rate) { rec.rate = h[1]; rec.ch = h[2]; } if (rec.rate === h[1] && rec.ch === h[2]) rec.parts.push(a.slice()); }
  if (node) node.port.postMessage(b, [b]);
}
// Auto-Lautstärke: angenommen rund 1 dB je Stufe, 25 = unverändert (lauter als unverändert geht am PC nicht)
function levels() {
  if (!ac) return;
  const db = car.knob <= 0 ? -120 : Math.min(0, car.knob - 25), t = ac.currentTime;
  out.gain.setTargetAtTime(Math.pow(10, db / 20), t, 0.02);
  const m = car.music === 'none' || car.phone ? 0 : 0.5 * Math.pow(10, (db - (overlay ? 9 : 0)) / 20);
  musicGain.gain.setTargetAtTime(m, t, 0.1);
}
$('file').onchange = async () => {
  const f = $('file').files[0];
  if (!f) return;
  await startAudio();
  if (music) { music.pause(); URL.revokeObjectURL(music.src); }
  music = new Audio(URL.createObjectURL(f)); music.loop = true;
  ac.createMediaElementSource(music).connect(musicGain);
  music.play().catch((e) => setAlert('audio', 'Musikdatei lässt sich nicht abspielen: ' + e.message));
  if (car.music === 'none') send({ car: { music: 'carplay' } });
};
$('clip').onclick = () => { clips = 0; unders = 0; };
$('rec').onclick = () => {
  if (!rec) { rec = { parts: [], rate: 0, ch: 0 }; $('rec').textContent = 'Aufnahme beenden'; $('rec').classList.add('on'); return; }
  const r = rec, n = r.parts.reduce((s, p) => s + p.length, 0);
  rec = null;
  $('rec').textContent = 'Aufnehmen (WAV)'; $('rec').classList.remove('on');
  if (!n) return;
  const buf = new ArrayBuffer(44 + n * 2), d = new DataView(buf), str = (o, s) => { for (let i = 0; i < s.length; i++) d.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); d.setUint32(4, 36 + n * 2, true); str(8, 'WAVEfmt '); d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, r.ch, true);
  d.setUint32(24, r.rate, true); d.setUint32(28, r.rate * r.ch * 2, true); d.setUint16(32, r.ch * 2, true); d.setUint16(34, 16, true); str(36, 'data'); d.setUint32(40, n * 2, true);
  const a = new Int16Array(buf, 44);
  let o = 0;
  r.parts.forEach((p) => { a.set(p, o); o += p.length; });
  const l = document.createElement('a');
  l.href = URL.createObjectURL(new Blob([buf], { type: 'audio/wav' })); l.download = 'tomwrks_' + (values.profile || 'sound') + '.wav'; l.click();
  setTimeout(() => URL.revokeObjectURL(l.href), 10000);
};
const sg = $('spec').getContext('2d');
let infoAt = 0;
function drawSpec() {
  if (!ac) return;
  const W = 560, H = 150, lo = Math.log(20), hi = Math.log(12000);
  an.getFloatFrequencyData(bins); an.getFloatTimeDomainData(wave);
  sg.clearRect(0, 0, W, H);
  sg.fillStyle = '#95a2b4'; sg.strokeStyle = '#1b2430'; sg.lineWidth = 1; sg.font = '11px "Segoe UI"'; sg.beginPath();
  [50, 100, 200, 500, 1000, 2000, 5000].forEach((f) => { const x = (Math.log(f) - lo) / (hi - lo) * W; sg.moveTo(x, 0); sg.lineTo(x, H - 16); sg.fillText(f < 1000 ? f : f / 1000 + 'k', x - 8, H - 3); });
  sg.stroke();
  sg.strokeStyle = '#5fa3ff'; sg.lineWidth = 1.5; sg.beginPath();
  for (let x = 0; x <= W; x += 2) {
    const i = Math.min(bins.length - 1, Math.round(Math.exp(lo + x / W * (hi - lo)) / (ac.sampleRate / an.fftSize)));
    sg.lineTo(x, (H - 16) * Math.min(1, Math.max(0, -(Math.max(-110, bins[i]) + 10) / 95)));
  }
  sg.stroke();
  let pk = 0;
  for (const v of wave) pk = Math.max(pk, Math.abs(v));
  const db = pk > 0 ? 20 * Math.log10(pk) : -100;
  $('lvl').style.width = Math.max(0, Math.min(100, 100 + db * 100 / 60)) + '%';
  $('lvl').style.background = db > -0.3 ? 'var(--crit)' : db > -3 ? 'var(--warn)' : 'var(--ok)';
  if (performance.now() - infoAt > 250) {
    infoAt = performance.now();
    const live = fmt && infoAt - fmt.at < 1000;
    $('audioInfo').textContent = (live ? fmt.rate / 1000 + ' kHz ' + (fmt.ch === 1 ? 'mono (Overlay)' : 'stereo (in der Musik)') : 'kein Ton vom Dienst') + ' · Spitze ' + (db > -99 ? db.toFixed(1) + ' dB' : 'still') +
      ' · Puffer ' + Math.round(Math.max(0, info.q) * 1000) + ' ms · PC-Ausgabe ' + Math.round(((ac.outputLatency || 0) + ac.baseLatency) * 1000) + ' ms · Aussetzer ' + unders;
    $('clip').textContent = 'Übersteuerung: ' + clips;
  }
}
connect();
paint();
