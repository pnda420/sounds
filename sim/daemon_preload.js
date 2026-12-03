'use strict';
/*
 * Simulator: wird vor tomwrks-audiod.js geladen (node --require). Ersetzt nur die Soundkarte: Statt "python alsa_play.py"
 * startet der Dienst einen nachgebildeten Player, der den Ton über server.js an den Browser gibt. Synthese, Takt und
 * Pegel kommen unverändert aus tools/tomwrks-audiod.
 */
const cp = require('child_process');
const EventEmitter = require('events');
const { PassThrough, Writable } = require('stream');

const ACK_OLD_MS = 250;   // so lange keine Rückmeldung vom Browser: Takt nach Uhr (wie eine Soundkarte ohne Lautsprecher)
let nextSid = Date.now() % 1e9;   // nach einem Neustart des Dienstes nicht dieselben Nummern
const players = new Map();
const realSpawn = cp.spawn;

cp.spawn = function (cmd, args) {
  if (!Array.isArray(args) || !/alsa_play\.py$/.test(String(args[0]))) return realSpawn.apply(this, arguments);
  return player(args);
};

// Ausgangspegel mit Begrenzer wie alsa_play.py (class Gain)
function makeGain(rate, ch) {
  const PART = 64, TOP = 31000, step = Math.min(1, PART / (rate * 0.005)), back = PART / (rate * 0.4);
  let g = 1, lim = 1, fresh = true;
  const self = {
    want: 1,
    run(a) {
      if (fresh && a.length) { fresh = false; g = self.want; }
      if (g === 1 && self.want === 1 && lim === 1) return;
      for (let i = 0; i < a.length; i += PART * ch) {
        const end = Math.min(a.length, i + PART * ch);
        let peak = 0;
        for (let j = i; j < end; j++) peak = Math.max(peak, Math.abs(a[j]));
        g += (self.want - g) * step;
        if (Math.abs(self.want - g) < 0.0005) g = self.want;
        const need = peak * g > TOP ? TOP / (peak * g) : 1;
        lim = need < lim ? need : Math.min(need, lim + back);
        const k = g * lim;
        for (let j = i; j < end; j++) a[j] = a[j] * k;
      }
    }
  };
  return self;
}

function player(args) {
  const mix = args[1] === 'mix', device = args[2], rate = Number(args[3]), ch = mix ? 2 : Number(args[5]) || 2;
  const sid = nextSid++, gain = makeGain(rate, ch), child = new EventEmitter();
  let sent = 0, played = 0, ackAt = 0, clockAt = Date.now(), ending = false, done = false;
  child.pid = process.pid;
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  const finish = (code, sig) => {
    if (done) return;
    done = true; clearInterval(timer); players.delete(sid);
    setImmediate(() => child.emit('exit', code, sig));
  };
  let odd = Buffer.alloc(0);
  child.stdin = new Writable({
    write(d, enc, cb) {
      const data = Buffer.concat([odd, d]), frames = Math.floor(data.length / (2 * ch)), used = frames * 2 * ch;
      odd = data.slice(used);
      if (frames && !done) {
        const a = new Int16Array(frames * ch);
        for (let i = 0; i < a.length; i++) a[i] = data.readInt16LE(i * 2);
        gain.run(a);
        if (!sent) clockAt = Date.now();
        const head = Buffer.alloc(16);
        head.writeUInt32LE(sid, 0); head.writeUInt32LE(rate, 4); head.writeUInt32LE(ch, 8); head.writeUInt32LE(sent >>> 0, 12);
        sent += frames;
        if (process.connected) process.send({ pcm: Buffer.concat([head, Buffer.from(a.buffer)]) });
      }
      cb();
    },
    final(cb) { ending = true; cb(); }
  });
  let ctl = '';
  const ctlIn = new Writable({
    write(d, enc, cb) {
      const l = (ctl + d).split('\n'); ctl = l.pop();
      l.forEach((x) => { const v = x.slice(0, 2) === 'G ' ? Number(x.slice(2)) : NaN; if (v >= 0 && v <= 16) gain.want = v; });
      cb();
    }
  });
  child.stdio = [child.stdin, child.stdout, child.stderr, ctlIn];
  child.kill = () => { finish(null, 'SIGTERM'); return true; };
  const report = () => { if (!done) child.stdout.write('P ' + Math.floor(played) + '\n'); };
  const timer = setInterval(() => {
    const now = Date.now(), dt = now - clockAt;
    clockAt = now;
    if (now - ackAt > ACK_OLD_MS && sent) { played = Math.min(sent, played + dt / 1000 * rate); report(); }
    if (ending && played >= sent) finish(0, null);
  }, 10);
  players.set(sid, {
    ack(pos, under) {
      ackAt = Date.now();
      if (pos > played) played = Math.min(sent, pos);
      report();
      if (under && !ending && !done) child.stderr.write('underrun!!! (Stille nachgelegt, Simulator)\n');
    }
  });
  setImmediate(() => {
    child.stderr.write('alsa_play: ' + (mix ? 'mischt in ' : 'spielt auf ') + device + ' mit ' + rate + ' Hz, ' + ch + ' Kanal/Kanäle, Puffer 40 ms, Periode 10 ms, Echtzeit Simulator\n');
    report();
  });
  return child;
}

process.on('message', (m) => { if (m && m.ack) { const p = players.get(m.ack.sid); if (p) p.ack(Number(m.ack.pos) || 0, !!m.ack.under); } });
process.on('disconnect', () => process.exit(0));
