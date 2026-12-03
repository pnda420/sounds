// Spielt die PCM-Blöcke des Dienstes ab (24 oder 48 kHz, mono oder stereo) und meldet, wie weit er ist: Der Browser gibt
// damit den Takt vor, wie im Auto die Soundkarte.
class Player extends AudioWorkletProcessor {
  constructor() {
    super();
    this.q = []; this.off = 0; this.sid = 0; this.pos = 0; this.rate = 48000;
    this.hist = [[0, 0, 0, 0], [0, 0, 0, 0]]; this.frac = 1; this.env = 0; this.last = [0, 0];
    this.n = 0; this.under = false; this.dry = true;
    this.port.onmessage = (e) => {
      const h = new Uint32Array(e.data, 0, 4);
      this.q.push({ sid: h[0], rate: h[1], ch: h[2], pos: h[3], a: new Int16Array(e.data, 16) });
      // Stau (Ton war angehalten): verwerfen statt dauerhaft zu spät zu sein
      let len = this.q.reduce((s, p) => s + p.a.length / p.ch / p.rate, 0);
      while (len > 0.5 && this.q.length > 1) { const p = this.q.shift(); len -= p.a.length / p.ch / p.rate; this.off = 0; }
    };
  }
  pull() {
    const p = this.q[0];
    if (!p) return false;
    this.sid = p.sid; this.rate = p.rate;
    for (let c = 0; c < 2; c++) {
      const h = this.hist[c];
      h[0] = h[1]; h[1] = h[2]; h[2] = h[3]; h[3] = p.a[this.off * p.ch + (p.ch > 1 ? c : 0)] / 32768;
    }
    this.pos = p.pos + ++this.off;
    if (this.off * p.ch >= p.a.length) { this.q.shift(); this.off = 0; }
    return true;
  }
  process(inputs, outputs) {
    const o = outputs[0], N = o[0].length;
    for (let i = 0; i < N; i++) {
      const step = this.rate / sampleRate;
      let ok = true;
      this.frac += step;
      while (this.frac >= 1) {
        if (!this.pull()) { ok = false; this.frac -= step; break; }
        this.frac -= 1;
      }
      if (ok) { this.env = Math.min(1, this.env + 1 / 240); this.dry = false; } else {
        // nichts da: den letzten Wert weich ausblenden; als Aussetzer zählt es nur, wenn gerade etwas zu hören war
        if (!this.dry && this.env > 0.9 && Math.max(...this.hist[0].map(Math.abs)) > 0.003) this.under = true;
        this.dry = true; this.env = Math.max(0, this.env - 1 / 240);
      }
      for (let c = 0; c < o.length; c++) {
        if (ok) {
          const h = this.hist[c], t = this.frac, a = h[0], b = h[1], d = h[2], e = h[3];
          this.last[c] = b + 0.5 * t * (d - a + t * (2 * a - 5 * b + 4 * d - e + t * (3 * (b - d) + e - a)));
        }
        o[c][i] = this.last[c] * this.env;
      }
    }
    if (++this.n % 3 === 0 && this.sid) {
      let q = this.q.reduce((s, p) => s + p.a.length / p.ch / p.rate, 0);
      if (this.q[0]) q -= this.off / this.q[0].rate;
      this.port.postMessage({ sid: this.sid, pos: this.pos, under: this.under, q });
      this.under = false;
    }
    return true;
  }
}
registerProcessor('tomwrks-player', Player);
