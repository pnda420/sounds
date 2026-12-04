'use strict';
/*
 * Simulator: führt apps/tomwrks_sound/main.js aus. Nachgebildet sind das Kit (Bildschirm, Einstellungen), die
 * Fahrzeugsignale und der Audiomanager; alles andere ist der Code, der auch im Auto läuft. Kindprozess von server.js.
 */
const EventEmitter = require('events');
const fs = require('fs');
const path = require('path');
const Module = require('module');

const ROOT = path.resolve(__dirname, '..');
const APP = path.join(ROOT, 'apps/tomwrks_sound');
const DATA = process.env.TOMWRKS_SIM_DATA;
const CONNECT_MS = 500;      // im Auto ~6 s, hier kurz
const say = (m) => { if (process.connected) process.send(m); };

const log = {};
['debug', 'info', 'warn', 'error'].forEach((k) => { log[k] = (...a) => say({ log: { lvl: k, text: a.map((x) => (x && x.stack) || String(x)).join(' ') } }); });
process.on('uncaughtException', (e) => { say({ crash: String((e && e.stack) || e) }); setTimeout(() => process.exit(1), 100); });
process.on('unhandledRejection', (e) => log.error('unhandledRejection', e));
process.on('disconnect', () => process.exit(0));

// Einstellungen: die echte Klasse des Kits (ohne das BMW-SDK zu laden, wie hu-stub.js)
const spec = JSON.parse(fs.readFileSync(path.join(APP, 'app.json'), 'utf8'));
const src = fs.readFileSync(path.join(ROOT, 'kit/runtime/mgu.js'), 'utf8').replace(/\r\n/g, '\n');
const Settings = new Function('fs', 'path', 'DATA_DIR', 'log', src.match(/class Settings[\s\S]*?\n}\n/)[0] + '\nreturn Settings;')(fs, path, DATA, log);
const settings = new Settings(spec.settings);

// Fahrzeug und Audiomanager
const handlers = {}, last = {};
let car = { knob: 25, music: 'none', phone: false };
const am = { conns: [], id: 2 };
const MUSIC = { radio: 1033, carplay: 266 }, PHONE = 500;
const others = () => {
  const l = [];
  if (MUSIC[car.music]) l.push({ mainConnectionID: 900, sourceID: MUSIC[car.music], sinkID: 1024, connectionState: 2 });
  if (car.phone) l.push({ mainConnectionID: 901, sourceID: PHONE, sinkID: 1024, connectionState: 2 });
  return l;
};
const signals = {
  watch: async (iface, inst, h) => {
    (handlers[iface] = handlers[iface] || []).push(h);
    // wie im Auto: ein neues Abo bekommt sofort den letzten Wert
    Object.keys(last[iface] || {}).forEach((f) => { if (h[f]) setImmediate(() => h[f](last[iface][f])); });
    return { shutdown() { handlers[iface] = handlers[iface].filter((x) => x !== h); return Promise.resolve(); } };
  },
  proxy: async (iface) => ({ iface }),
  on: async () => {},
  onAvailable: async () => {},
  call: async (p, m, x) => {
    if (m === 'getListMainConnections') {
      return { listConnections: am.conns.map((c) => ({ mainConnectionID: c.mainConnectionID, sourceID: c.sourceID, sinkID: c.sinkID, connectionState: Date.now() - c.at > CONNECT_MS ? 2 : 1 })).concat(others()) };
    }
    if (m === 'getListMainSinks') return { listMainSinks: [{ sinkID: 1, name: 'MainSink', volume: car.knob }, { sinkID: 1024, name: 'MediaSink_Front', volume: car.knob }] };
    if (m === 'getListMainSources') return { listMainSources: [{ sourceID: 1033, name: 'Radio' }, { sourceID: 266, name: 'CarPlayMain' }, { sourceID: 1048, name: 'OAPGenericOverlay' }, { sourceID: PHONE, name: 'Phone_HFP' }] };
    if (m === 'connect') { am.conns.push({ mainConnectionID: am.id, sourceID: x.sourceID, sinkID: x.sinkID, at: Date.now() }); return { amError: 'E_OK', mainConnectionID: am.id++ }; }
    if (m === 'disconnect') { am.conns = am.conns.filter((c) => c.mainConnectionID !== x.mainConnectionID); return { amError: 'E_OK' }; }
    return {};
  }
};

// Bildschirm: Zeichenbefehle sammeln, der Browser malt sie
const cv = {
  own: true, cmds: [], targets: [], tabInfo: null,
  clear(c) { this.cmds.push(['b', c]); },
  fillRect(x, y, w, h, c) { this.cmds.push(['r', x, y, w, h, c]); },
  roundRect(x, y, w, h, r, c) { this.cmds.push(['q', x, y, w, h, r, c]); },
  line(x0, y0, x1, y1, w, c) { this.cmds.push(['l', x0, y0, x1, y1, w, c]); },
  arc(x, y, r0, r1, a0, a1, c) { this.cmds.push(['a', x, y, r0, r1, a0, a1, c]); },
  text(s, x, y, size, c, o) { this.cmds.push(['t', s, x, y, size, c, (o && o.align) || 'left', (o && o.font) || 'label']); },
  target(x, y, w, h, run, key) { this.targets.push({ x, y, w, h, run, key }); }
};
let targets = [], touchFn = null, tapFn = null, tabFn = null, taken = false, down = null;
const clicks = {}, hidden = [], visFns = [];
const guard = (fn) => Promise.resolve().then(fn).catch((e) => log.error(e));
let tripVisible = false;
const tripRows = {};
const ctx = {
  log, settings, spec, signals, dataDir: DATA, app: Object.assign(new EventEmitter(), { startReason: 'SIMULATOR' }),
  canvas() { cv.cmds = []; cv.targets = []; return cv; },
  ui: {
    open(name) {
      tripVisible = name === 'LOGFAHRT';
      visFns.forEach(fn => fn('LOGFAHRT', tripVisible));
      say({tripMenu:{visible:tripVisible, rows:tripRows}});
    },
    text(name,value) {
      if (/^TRIP_ROW/.test(name)) {
        tripRows[name] = value;
        say({tripMenu:{visible:tripVisible, rows:tripRows}});
      }
    },
    onClick: (n, fn) => { clicks[n] = fn; }, onVisible: (fn) => visFns.push(fn),
    image: (n, c) => { targets = c.targets; say({ frame: c.cmds }); }
  },
  hideButton: (n) => hidden.push(n),
  controller: { grab() {}, onInput() {} },
  onTab: (fn) => { tabFn = fn; }, onTouch: (fn) => { touchFn = fn; }, onTap: (fn) => { tapFn = fn; },
  peekVolume: (ms) => say({ peek: ms }),
  loop: (n, fps, fn) => { setInterval(() => guard(fn), 16); return { stop() {}, kick() {} }; }
};
// Touch wie kit/runtime/display.js: erst ctx.onTouch (ganze Geste), sonst Ziel unter dem Finger, sonst ctx.onTap
function touch(phase, x, y) {
  if (touchFn && (phase === 1 || taken)) {
    if (phase === 1) taken = !!touchFn(1, x, y);
    else { touchFn(phase, x, y); if (phase === 3) taken = false; return; }
    if (taken) return;
  }
  const hit = targets.filter((t) => x >= t.x && x <= t.x + t.w && y >= t.y && y <= t.y + t.h)[0];
  if (phase === 1) down = { key: hit && hit.key, x, y };
  else if (phase === 3 && down) {
    if (hit && hit.key === down.key) guard(() => hit.run());
    else if (!hit && tapFn && Math.abs(x - down.x) < 30 && Math.abs(y - down.y) < 30) guard(() => tapFn(x, y));
    down = null;
  }
}
const sendSettings = () => say({ settings: settings.values });
settings.onChange(sendSettings);

process.on('message', (m) => {
  if (m.sig) {
    const [iface, field, value] = m.sig;
    (last[iface] = last[iface] || {})[field] = value;
    (handlers[iface] || []).forEach((h) => { if (h[field]) { try { h[field](value); } catch (e) { log.error(e); } } });
  } else if (m.car) car = m.car;
  else if (m.touch) touch(m.touch[0], m.touch[1], m.touch[2]);
  else if (m.click) { if (clicks[m.click]) guard(() => clicks[m.click]({})); } else if (m.tab) { if (tabFn) guard(() => tabFn(0)); } else if (m.set) settings.set(m.set[0], m.set[1]);
  else if (m.reset) spec.settings.forEach((s) => settings.set(s.key, s.default));
});

let impl = null;
const load = Module._load;
Module._load = function (r) { return r === './kit/mgu' ? { run(x) { impl = x; } } : load.apply(this, arguments); };
require(path.join(APP, 'main.js'));
(async () => {
  say({ hello: { spec: { title: spec.title, version: spec.version, settings: spec.settings, buttons: spec.screens[0].buttons } } });
  sendSettings();
  await impl.start(ctx);
  say({ hidden });
  visFns.forEach((fn) => fn('MAIN', true));
})().catch((e) => { say({ crash: String((e && e.stack) || e) }); });
// was die App gerade beim Audiomanager hat (der Browser senkt die Musik beim Overlay-Weg ab)
let overlay = null;
setInterval(() => {
  const on = am.conns.some((c) => c.sourceID === 1048 && Date.now() - c.at > CONNECT_MS);
  if (on !== overlay) { overlay = on; say({ am: { overlay } }); }
}, 100);
