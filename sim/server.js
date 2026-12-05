'use strict';
/*
 * TomWrks Sound – PC-Simulator.   node sim/server.js [--no-open] [--port 8173]
 *
 * Startet den echten Audio-Dienst und die echte App als Kindprozesse und zeigt beides im Browser: Bildschirm, Fahrt, Ton.
 * Änderungen an apps/tomwrks_sound oder tools/tomwrks-audiod starten den betroffenen Teil von selbst neu. Ohne npm-Pakete.
 */
const cp = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const Vehicle = require('./vehicle');

const ROOT = path.resolve(__dirname, '..');
const DATA = path.join(__dirname, '.data');
const PUB = path.join(__dirname, 'public');
const portArg = process.argv.indexOf('--port');
const PORT = portArg >= 0 ? Number(process.argv[portArg + 1]) : 8173;
const APP_DIR = path.join(ROOT, 'apps/tomwrks_sound'), TOOL_DIR = path.join(ROOT, 'tools/tomwrks-audiod');
const ENV = Object.assign({}, process.env, {
  TOMWRKS_AUDIOD_SOCKET: process.platform === 'win32' ? '\\\\.\\pipe\\tomwrks-sim-' + process.pid : path.join(os.tmpdir(), 'tomwrks-sim-' + process.pid + '.sock'),
  TOMWRKS_STATUS_FILE: path.join(DATA, 'audiod.json'), TOMWRKS_SHM_DIR: DATA, TOMWRKS_SIM_DATA: DATA, TOMWRKS_PYTHON: 'tomwrks-sim'
});

// ---- Browser (WebSocket) ------------------------------------------------------------------------------------------
const clients = new Set();
let master = null;                       // der zuletzt geöffnete Tab spielt den Ton
const cache = {};                        // letzter Stand je Nachricht, für neu geöffnete Tabs
const logs = [];
const BUSY = 1 << 20;                    // so viel noch nicht gesendet: Bilder und Ton auslassen
function wsFrame(op, data) {
  const n = data.length;
  let h;
  if (n < 126) h = Buffer.from([128 | op, n]);
  else if (n < 65536) h = Buffer.from([128 | op, 126, n >> 8, n & 255]);
  else { h = Buffer.alloc(10); h[0] = 128 | op; h[1] = 127; h.writeUInt32BE(n, 6); }
  return Buffer.concat([h, data]);
}
const textFrame = (m) => wsFrame(1, Buffer.from(JSON.stringify(m)));
function broadcast(m, keep) {
  if (keep) cache[keep] = m;
  if (!clients.size) return;
  const f = textFrame(m);
  clients.forEach((c) => { if (!m.frame || c.writableLength < BUSY) c.write(f); });
}
function note(lvl, text, from) {
  const x = { lvl, text, from, t: new Date().toTimeString().slice(0, 8) };
  logs.push(x); if (logs.length > 300) logs.shift();
  broadcast({ log: x });
  if (lvl === 'error') console.log('[' + from + '] ' + text);
}
function onSocket(req, s) {
  const o = req.headers.origin, key = req.headers['sec-websocket-key'];
  if (!key || (o && o !== 'http://localhost:' + PORT && o !== 'http://127.0.0.1:' + PORT)) { s.destroy(); return; }
  const accept = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  s.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n');
  s.setNoDelay(true);
  clients.add(s); master = s;
  Object.keys(cache).forEach((k) => s.write(textFrame(cache[k])));
  s.write(textFrame({ logs }));
  let buf = Buffer.alloc(0);
  s.on('data', (d) => {
    buf = Buffer.concat([buf, d]);
    while (buf.length >= 2) {
      const op = buf[0] & 15;
      let n = buf[1] & 127, i = 2;
      if (n === 127) { s.destroy(); return; }
      if (n === 126) { if (buf.length < 4) return; n = buf.readUInt16BE(2); i = 4; }
      if (buf.length < i + 4 + n) return;
      const mask = buf.slice(i, i + 4), p = Buffer.from(buf.slice(i + 4, i + 4 + n));
      buf = buf.slice(i + 4 + n);
      for (let k = 0; k < n; k++) p[k] ^= mask[k & 3];
      if (op === 8) { s.end(); return; }
      if (op === 9) s.write(wsFrame(10, p));
      if (op === 1) { let m = null; try { m = JSON.parse(p.toString()); } catch (e) { /* kaputt: auslassen */ } if (m && typeof m === 'object') onMessage(m, s); }
    }
  });
  const gone = () => {
    if (!clients.delete(s)) return;
    if (master === s) master = Array.from(clients).pop() || null;
    if (!clients.size) { veh.throttle = 0; veh.brake = 0.4; }    // niemand da: nicht weiter Gas geben
  };
  s.on('close', gone);
  s.on('error', gone);
}

// ---- Kindprozesse -------------------------------------------------------------------------------------------------
const procs = {};
function launch(name) {
  const isApp = name === 'app', label = isApp ? 'App' : 'Dienst', stdio = ['ignore', 'pipe', 'pipe', 'ipc'];
  const p = isApp ? cp.fork(path.join(__dirname, 'app_host.js'), [], { env: ENV, stdio })
    : cp.fork(path.join(TOOL_DIR, 'tomwrks-audiod.js'), [], { env: ENV, stdio, serialization: 'advanced', execArgv: ['--require', path.join(__dirname, 'daemon_preload.js')] });
  procs[name] = p;
  // weniger Aussetzer, wenn der PC beschäftigt ist (nur ein Versuch)
  try { os.setPriority(p.pid, -7); } catch (e) { /* egal */ }
  let err = '';
  p.stdout.on('data', (d) => String(d).trim().split('\n').forEach((l) => note('info', l.replace(/^\S+Z tomwrks-audiod: /, ''), label)));
  p.stderr.on('data', (d) => { err = (err + d).slice(-4000); note('error', String(d).trim(), label); });
  p.on('message', isApp ? onApp : onDaemon);
  p.on('error', (e) => note('error', String(e), label));
  p.on('exit', (code) => {
    if (procs[name] !== p) return;       // absichtlich ersetzt
    procs[name] = null;
    note('error', label + ' beendet (Code ' + code + '). Datei speichern startet neu.', label);
    broadcast({ crash: { name: label, text: err || (cache['crash' + name] && cache['crash' + name].crash.text) || 'Code ' + code } }, 'crash' + name);
  });
  delete cache['crash' + name];
  broadcast({ ok: label });
  if (isApp) { sentSig = {}; sendCar(); }
}
function restart(name) {
  const old = procs[name], go = () => launch(name);
  procs[name] = null;
  note('info', 'Änderung erkannt – starte neu', name === 'app' ? 'App' : 'Dienst');
  if (old && old.exitCode === null && old.signalCode === null) { old.once('exit', go); old.kill(); } else go();
}
const toApp = (m) => { if (procs.app && procs.app.connected) procs.app.send(m); };
function onApp(m) {
  if (m.log) note(m.log.lvl, m.log.text, 'App');
  else if (m.settings) {
    const s = m.settings;
    veh.idle = Number(s.carIdle) || 800; veh.red = Number(s.carRedline) || 4800; veh.tmax = Number(s.maxTorque) || 400;
    broadcast(m, 'settings');
  } else if (m.crash) { note('error', m.crash, 'App'); broadcast({ crash: { name: 'App', text: m.crash } }, 'crashapp'); }
  else if (m.peek) broadcast(m);
  else broadcast(m, Object.keys(m)[0]);          // frame, hello, hidden, am
}
function onDaemon(m) { if (m.pcm && master && master.writableLength < BUSY) master.write(wsFrame(2, Buffer.from(m.pcm))); }

// ---- Fahrzeug -----------------------------------------------------------------------------------------------------
const veh = new Vehicle();
// Standard-Audio-Modus seit 1.6.0 ist Media (Motorsound in der CarPlay-Musik): der Simulator startet darum mit CarPlay
const car = { knob: 25, music: 'carplay', phone: false };
let rateMs = 50, sentSig = {}, lastT = Date.now(), lastSig = 0, lastState = 0;
const CDS = 'de.bmw.infotainment.vehicle.CDS', V2 = 'de.bmw.infotainment.vehicle.Vehicle2', FES = 'de.bmw.infotainment.drivingexcitement.FES',
  PEDAL = 'de.bmw.powertrain.AcceleratorPedal', VI = 'de.bmw.infrastructure.VehicleInformation';
// wie im Auto: gemeldet wird nur, was sich ändert, in Rohwerten
function sig(iface, field, value) {
  const k = iface + field, j = JSON.stringify(value);
  if (sentSig[k] === j) return;
  sentSig[k] = j;
  toApp({ sig: [iface, field, value] });
}
function sendSignals() {
  const stage = veh.bench ? 'D' : veh.stage;
  sig(V2, 'statusCarSpeed2', { speedVehicleCentreOfGravity: Math.round(veh.v / 0.015625) });
  sig(FES, 'statusActualValueTorque2', { actualValueTorqueCrankshaft: Math.round((veh.torque + 1023.5) / 0.5) });
  sig(FES, 'statusFESVehicleDynamicSwitchHMI', { actualValueModeDrivingExperience: veh.mode });
  sig(PEDAL, 'AngleAcceleratorPedal', { actualValueAngleAcceleratorPedal: Math.round(veh.pedal * 100 / 0.025) });
  sig(VI, 'statusGearboxDrive', { statusActualGearDrive: stage === 'D' ? 'G' + veh.gear : 'N_OR_P', statusActualStageDrive: stage });
  sig(CDS, 'statusEngineSpeed2', { actualValueRPMEngineCrankshaft: Math.round(veh.rpm / 0.25) });
}
function sendCar() { toApp({ car }); broadcast({ car, rateMs }, 'car'); }
setInterval(() => {
  const now = Date.now();
  let dt = Math.min(0.25, (now - lastT) / 1000);
  lastT = now;
  while (dt > 0) { const h = Math.min(0.01, dt); veh.step(h); dt -= h; }
  if (now - lastSig >= rateMs - 4) { lastSig = now; sendSignals(); }
  if (now - lastState >= 50) {
    lastState = now;
    broadcast({ veh: { rpm: Math.round(veh.rpm), v: Math.round(veh.v * 10) / 10, gear: veh.gear, stage: veh.stage, torque: Math.round(veh.torque), on: veh.on, manual: veh.manual, mode: veh.mode, bench: !!veh.bench, prog: veh.prog && veh.prog.id, red: veh.red } });
  }
}, 10);

// CarPlay-Musikstrom: nachgebildeter Kopf des Ringpuffers, dessen Schreibposition wandert, solange CarPlay spielt
fs.mkdirSync(DATA, { recursive: true });
const RING = path.join(DATA, 'smartx_CarPlayMain_CF_48_STEREO_p_ringbuffer');
const ring = Buffer.alloc(8192);
ring.write('_ringBufferReal', 0);
[256, 4, 2, 0, 0, 0, 2, 2, 0].forEach((v, i) => ring.writeUInt32LE(v, 64 + i * 4));
ring[64 + 36] = 1; ring[64 + 37] = 1; ring.writeUInt32LE(152, 64 + 40);
let ringFd = null, ringPos = 0;
function tickRing() {
  if (car.music !== 'carplay' || car.phone) return;
  ringPos = (ringPos + 256) % 1024;
  const b = Buffer.alloc(4);
  b.writeUInt32LE(ringPos, 0);
  fs.writeSync(ringFd, b, 0, 4, 64 + 20);
}

const num = (v, a, b) => { const x = Number(v); return isFinite(x) ? Math.max(a, Math.min(b, x)) : a; };
function onMessage(m, from) {
  if (m.ack) { if (from === master && procs.daemon && procs.daemon.connected) procs.daemon.send({ ack: m.ack }); }
  else if (m.pedals) { veh.throttle = num(m.pedals[0], 0, 1); veh.brake = num(m.pedals[1], 0, 1); if (m.pedals[2]) veh.prog = null; }
  else if (m.shift) { veh.manual = true; veh.setGear(veh.gear + (m.shift > 0 ? 1 : -1)); }
  else if (m.engine !== undefined) veh.start(!!m.engine);
  else if (m.stage) { if (/^[PND]$/.test(m.stage)) { if (m.stage === 'D' && veh.v < 5) veh.gear = 1; veh.stage = m.stage; veh.prog = null; } }
  else if (m.manual !== undefined) veh.manual = !!m.manual;
  else if (m.mode) { if (/^(ECO|COMFORT|SPORT|SPORT_PLUS)$/.test(m.mode)) veh.mode = m.mode; }
  else if (m.bench !== undefined) {
    veh.prog = null;
    if (m.bench) veh.on = true; else { veh.v = 0; veh.gear = 1; veh.rpm = veh.idle; }
    veh.bench = m.bench ? { rpm: num(m.bench.rpm, 0, 9000), load: num(m.bench.load, 0, 1) } : null;
  } else if (m.program !== undefined) veh.program(m.program);
  else if (m.rate) { rateMs = num(m.rate, 10, 500); sendCar(); }
  else if (m.car) {
    if (m.car.knob !== undefined) car.knob = Math.round(num(m.car.knob, 0, 50));
    if (/^(none|radio|carplay)$/.test(m.car.music)) car.music = m.car.music;
    if (m.car.phone !== undefined) car.phone = !!m.car.phone;
    sendCar();
  } else if (m.touch || m.click || m.tab || m.set || m.reset) toApp(m);
}

// ---- Dateien beobachten -------------------------------------------------------------------------------------------
function checkProfiles() {
  let same = true;
  try { same = fs.readFileSync(path.join(TOOL_DIR, 'profiles.js')).equals(fs.readFileSync(path.join(APP_DIR, 'profiles.js'))); } catch (e) { /* egal */ }
  broadcast({ profilesDiffer: !same }, 'profiles');
}
function watch(dir, name) {
  let t = null;
  fs.watch(dir, (ev, f) => {
    if (f && !/\.(js|json)$/.test(f)) return;
    clearTimeout(t);
    t = setTimeout(() => { checkProfiles(); restart(name); }, 250);
  });
}

// ---- Webserver ----------------------------------------------------------------------------------------------------
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
const server = http.createServer((req, res) => {
  const file = path.join(PUB, path.basename(req.url.split('?')[0]) || 'index.html');
  fs.readFile(file, (e, d) => {
    if (e) { res.writeHead(404); res.end('nicht gefunden'); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(d);
  });
});
server.on('upgrade', onSocket);
const url = 'http://localhost:' + PORT + '/';
function openBrowser() { if (process.argv.indexOf('--no-open') < 0 && process.platform === 'win32') cp.exec('start "" "' + url + '"'); }
server.on('error', (e) => {
  if (e.code !== 'EADDRINUSE') throw e;
  console.log('Port ' + PORT + ' ist belegt - vermutlich laeuft der Simulator schon. Oeffne ' + url);
  openBrowser();
  setTimeout(() => process.exit(0), 1500);
});
// ohne Adresse: "localhost" kann unter Windows ::1 oder 127.0.0.1 sein; gebunden wird nur an den eigenen Rechner
server.listen(PORT, 'localhost', () => {
  fs.writeFileSync(RING, ring);
  ringFd = fs.openSync(RING, 'r+');
  setInterval(tickRing, 20);
  launch('daemon'); launch('app');
  watch(APP_DIR, 'app'); watch(TOOL_DIR, 'daemon');
  checkProfiles();
  console.log('TomWrks Sound - PC-Simulator: ' + url + '\nBeenden: dieses Fenster schliessen oder Strg+C');
  openBrowser();
});
process.on('SIGINT', () => process.exit(0));
