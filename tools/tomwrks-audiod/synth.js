/*
 * TomWrks Sound – Motor-/Elektro-Sound-Synthese, Version 3 (physikalisch informiert, an Aufnahmen abgeglichen)
 *
 * Läuft im Audio-Dienst auf dem Head Unit (Node 8). Nur ES2017-Syntax.
 *
 *   var s = new TomwrksSynth(48000);
 *   s.configure({ profile: 'six', volume: 0.7 });
 *   s.setParams({ rpm: 2500, load: 0.6, speed: 80, overrun: false });
 *   s.render(float32InterleavedStereo, frames);   // -> Spitzenwert
 *
 * Aufbau Verbrenner (Ideen: Baldan et al. 2015; Doerfler/Wyse 2026 "Pulse-Train-Resonator"; engine-sim; paddock-sim – kein Code):
 *
 *   Kurbelwelle (720°-Zyklus, Zündwinkel je Zylinder laut Zündfolge, Leerlauf-Ungleichförmigkeit)
 *     -> je Zündung ein Abgas-Druckimpuls: Anstieg je Profil hart oder weich (sharp), Rauschen nur IM Impuls
 *     -> zwei Krümmerbänke (Rohr-Waveguides). bankMix/headerRatio machen sie verschieden laut und lang. Das entscheidet über den
 *        Charakter: Beim Cross-Plane-V8 entstehen so die Ordnungen 1,5/2,5/5,5/6,5 (Blubbern); sind beide Bänke gleich, bleiben
 *        nur die ganzen Vielfachen der Zündordnung (V10: 5/10/15, V12: 6/12/18 – der singende Ton)
 *     -> Hauptrohr, dessen Laufzeit vom Druck abhängt (steep): laute Wellen steilen sich auf – das Sägen unter Last
 *     -> Schalldämpfer (Kammer, Tiefpass) und daran vorbei der offene Anteil (open) -> Abstrahlung -> leichte, unsymmetrische Sättigung
 *   + Ansaugung (induct): dieselben Impulse als Ableitung durch zwei Resonanzen, nur unter Last (Saugmotoren)
 *   + Körperschall: tiefpassgefilterte Zündimpulse
 *   -> Innenraum: Bassanhebung, Formanten des Profils (forms), Tiefpass, kurzer Nachhall in Stereo (room)
 *   -> Regelung nach Effektivwert, danach ein vorausschauender Begrenzer: Der Pegel wird sanft zurückgenommen, BEVOR die Spitze
 *      kommt. Nirgends im Weg wird abgeschnitten (früher lag der Ton bei 1–4 dB Scheitelfaktor, also fast am Rechteck).
 *
 * Kosten: pro Sample ein paar aktive Impulse, 8 Verzögerungsleitungen, ~14 Biquads – Steuergrößen nur alle
 * CR = 32 Samples. Keine Allokationen in den Audio-Schleifen.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./profiles'));
  else root.TomwrksSynth = factory(root.TomwrksProfiles);
})(typeof self !== 'undefined' ? self : this, function (Profiles) {
  'use strict';

  var TWO_PI = Math.PI * 2;
  // Wellenformen der künstlichen Klänge (kind 'electric'), je 2048 Werte, obertonarm (kein Aliasing, nichts Schrilles)
  var WAVES = (function () {
    function make(h) { var t = new Float32Array(2048), i, k, m = 0; for (i = 0; i < 2048; i++) { for (k = 0; k < h.length; k++) t[i] += h[k] * Math.sin(2 * Math.PI * (k + 1) * i / 2048); m = Math.max(m, Math.abs(t[i])); } for (i = 0; i < 2048; i++) t[i] /= m; return t; }
    return { sin: make([1]), saw: make([1, 0.5, 0.33, 0.25, 0.2, 0.17]), brass: make([1, 0.9, 0.75, 0.55, 0.4, 0.28, 0.18, 0.1]), sq: make([1, 0, 0.33, 0, 0.2, 0, 0.14]), organ: make([1, 0.6, 0.35, 0.4, 0, 0.2, 0, 0.18]) };
  })();
  var CR = 32;               // Control-Rate
  var INV32 = 1 / 4294967296;
  var C_EXH = 520;           // Schallgeschwindigkeit im heißen Abgas (m/s)
  var MAXP = 24;             // gleichzeitige Impulse
  // Regelung nach Effektivwert: Bezug 1 = Vollgas in der Mitte des Drehzahlbands (Profil-gain). Leiser wird mit LEV_EXP
  // zusammengerückt (Leerlauf -20 dB -> rund -6 dB; gemessen wird gehörrichtig: Tiefton zählt weniger), bis hinunter zu LEV_MIN. LEV_OUT: Effektivwert am Ausgang bei Bezug und 100 %.
  var LEV_EXP = 0.3, LEV_MIN = 0.012, LEV_OUT = 0.27;
  // oben im Drehzahlband lauter (wie ein echter Motor im Innenraum): bis +RPM_LIFT bei Höchstdrehzahl, nach dem Kompressor
  var RPM_LIFT = 0.45;
  // ... und kräftiger: Die Spitzen sind dort schon am Anschlag, lauter wirkt es nur mit mehr Ton im Bereich 200–600 Hz (hört das
  // Ohr viel besser als den Bass). Anhebung vor der Sättigung (macht dichter, nicht spitzer), ab halber Höchstdrehzahl, bis topDb des Profils.
  var TOP_HZ = 330, TOP_Q = 0.55, TOP_DB = 3, TOP_FROM = 0.45, TOP_FULL = 0.85;
  // Fahrmodus (Fahrerlebnisschalter): wie aggressiv der Sound ist. -1 = Eco (dezent, dumpf), 0 = Comfort,
  // 1 = Sport (lauter, offener, bellender), 1,4 = Sport+. Übergang weich über ~1 s.
  var MODE_AGG = { eco: -1, comfort: 0, sport: 1, sportplus: 1.4 };
  // Lautstärke steigt mit dem Tempo (Wind- und Abrollgeräusche): ab 50 km/h, volle Anhebung (cfg.speedVol dB) ab 130 km/h
  var SPD_FROM = 50, SPD_FULL = 130;
  // Startsound beim Motorstart: Anlassen (Starter dreht den Motor), Anspringen mit Hochdrehen, Absinken auf Leerlauf
  // Kurz und an der echten Drehzahl: 0,25 s Anlasser, danach folgt der Sound sofort dem Motor, nur mit einem
  // kleinen, abklingenden Hochdrehen (sonst wirkt der Start verzögert, weil eine feste Kurve die echte überdeckt)
  var START_CRANK = 0.25, START_END = 1.1;
  // Fortschreiben der Drehzahl zwischen zwei Meldungen: höchstens RPM_AHEAD, keine Steigung über RPM_GLITCH (U/min je s)
  var RPM_AHEAD = 280, RPM_GLITCH = 9000, RPM_RATE_MAX = 3500;   // schnellere Wechsel (Schalten) nur gebremst fortschreiben: sonst schwingt der Ton über
  // Schalteffekt (Hochschalten unter Last): kurze Zündunterbrechung, dann weich zurück
  var SHIFT_CUT = 0.09, SHIFT_BACK = 0.17, SHIFT_DEPTH = 0.88;   // Dauer Unterbrechung / Rückkehr in s, größte Absenkung
  // Backfire (Fehlzündungen im Schub / beim Schalten), Turbo (Pfeifen + Ablassen), Scheppern (Bass-Verzerrung)
  var BF_RATE = 7;             // Knaller je Sekunde im Schub bei voller Stärke
  var BF_HOT_S = 1.4;          // so lange nach Lastende gibt es noch Fehlzündungen (Abgas ist heiß)
  var SPOOL_UP = 0.30, SPOOL_DN = 0.85;   // Lader-Trägheit in s
  var WHISTLE_LEVEL = 0.075;
  // Boxenschutz (0 aus, 1 normal, 2 stark): Ganz am Ende wird der Tiefton (unter PROT_HZ) auf PROT_LOW begrenzt und alles unter
  // 35 Hz entfernt – das hebt die Membranen weit aus, ohne dass man viel hört. PROT_TOP: Pegel insgesamt.
  var PROT_HZ = 140, PROT_LOW = [1, 0.42, 0.26], PROT_TOP = [1, 0.92, 0.65];
  // center: Overlay-Weg. Er ist mono und spielt (so klang es im Auto) über den kleinen Lautsprecher in der Mitte des
  // Armaturenbretts; der kann keinen Bass. Dort steiler Hochpass, tiefer Anteil bis 260 Hz früher begrenzt, etwas Luft nach oben.
  var CEN_HP = [35, 95, 140], CEN_HZ = 260, CEN_LOW = [1, 0.34, 0.2], CEN_TOP = [1, 0.8, 0.5];
  var DUCK_GAIN = 0.25;      // abgesenkt (Telefon, Ansage): ~-12 dB
  // Begrenzer am Ausgang: Vorausschau und Rücklauf in s, Decke ohne Boxenschutz
  var LIM_LOOK = 0.0025, LIM_REL = 0.14, LIM_TOP = 0.95;

  function clamp(x, a, b) { return x < a ? a : (x > b ? b : x); }
  function finite(x, d) { return (typeof x === 'number' && isFinite(x)) ? x : d; }
  function val(v, d) { return v == null ? d : v; }
  function smooth(x) { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); }

  // ---------------------------------------------------------------------------
  // Bausteine
  // ---------------------------------------------------------------------------
  /** Biquad (RBJ-Kochbuch), transponierte Direktform II. */
  function Biquad() { this.b0 = 1; this.b1 = 0; this.b2 = 0; this.a1 = 0; this.a2 = 0; this.z1 = 0; this.z2 = 0; }
  Biquad.prototype.set = function (type, f, q, sr, db) {
    f = clamp(f, 10, sr * 0.45);
    var w = TWO_PI * f / sr, cs = Math.cos(w), sn = Math.sin(w), al = sn / (2 * q);
    var A = Math.pow(10, (db || 0) / 40), b0, b1, b2, a0, a1, a2, sq;
    if (type === 'lp') { b0 = (1 - cs) / 2; b1 = 1 - cs; b2 = b0; a0 = 1 + al; a1 = -2 * cs; a2 = 1 - al; }
    else if (type === 'hp') { b0 = (1 + cs) / 2; b1 = -(1 + cs); b2 = b0; a0 = 1 + al; a1 = -2 * cs; a2 = 1 - al; }
    else if (type === 'bp') { b0 = al; b1 = 0; b2 = -al; a0 = 1 + al; a1 = -2 * cs; a2 = 1 - al; }
    else if (type === 'peak') { b0 = 1 + al * A; b1 = -2 * cs; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * cs; a2 = 1 - al / A; }
    else { // lowshelf
      sq = 2 * Math.sqrt(A) * al;
      b0 = A * ((A + 1) - (A - 1) * cs + sq); b1 = 2 * A * ((A - 1) - (A + 1) * cs); b2 = A * ((A + 1) - (A - 1) * cs - sq);
      a0 = (A + 1) + (A - 1) * cs + sq; a1 = -2 * ((A - 1) + (A + 1) * cs); a2 = (A + 1) + (A - 1) * cs - sq;
    }
    this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = a1 / a0; this.a2 = a2 / a0;
    return this;
  };
  Biquad.prototype.run = function (x) {
    var y = this.b0 * x + this.z1;
    this.z1 = this.b1 * x - this.a1 * y + this.z2;
    this.z2 = this.b2 * x - this.a2 * y;
    return y;
  };
  Biquad.prototype.reset = function () { this.z1 = 0; this.z2 = 0; };

  /** Verzögerungsleitung (Zweierpotenz, lineare Interpolation). read(d) = Wert von vor d Samples. */
  function Delay(maxSamples) {
    var n = 1; while (n < maxSamples + 4) n <<= 1;
    this.buf = new Float32Array(n); this.mask = n - 1; this.size = n; this.w = 0;
  }
  Delay.prototype.read = function (d) {
    var p = this.w - d + this.size, i = p | 0, f = p - i, m = this.mask, b = this.buf;
    return b[i & m] + (b[(i + 1) & m] - b[i & m]) * f;
  };
  Delay.prototype.write = function (x) { this.buf[this.w] = x; this.w = (this.w + 1) & this.mask; };
  Delay.prototype.reset = function () { this.buf.fill(0); };

  /** Vorausschauender Begrenzer: verzögert den Ton um LIM_LOOK und nimmt den Pegel vorher weich zurück. Schneidet nie ab. */
  function Limiter(sr) {
    var n = Math.max(8, Math.round(sr * LIM_LOOK));
    this.n = n; this.l = new Float32Array(n); this.r = new Float32Array(n); this.box = new Float64Array(n);
    this.dq = new Float64Array(n + 2); this.dt = new Int32Array(n + 2);
    this.kRel = 1 - Math.exp(-1 / (sr * LIM_REL));
    this.reset();
  }
  Limiter.prototype.reset = function () {
    this.l.fill(0); this.r.fill(0); this.box.fill(1);
    this.p = 0; this.sum = this.n; this.env = 1; this.t = 0; this.head = 0; this.cnt = 0; this.outL = 0; this.outR = 0; this.gain = 1;
  };
  Limiter.prototype.run = function (l, r, top) {
    var n = this.n, cap = n + 2, p = this.p, dq = this.dq, dt = this.dt;
    var a = l < 0 ? -l : l, b = r < 0 ? -r : r; if (b > a) a = b;
    var g = a > top ? top / a : 1, tail;
    // kleinster nötiger Pegel der letzten n Werte (monotone Schlange), dann Rücklauf, dann Mittel über n: erreicht genau rechtzeitig
    while (this.cnt > 0) { tail = this.head + this.cnt - 1; if (tail >= cap) tail -= cap; if (dq[tail] < g) break; this.cnt--; }
    tail = this.head + this.cnt; if (tail >= cap) tail -= cap;
    dq[tail] = g; dt[tail] = this.t; this.cnt++;
    if (this.t - dt[this.head] >= n) { this.head++; if (this.head >= cap) this.head = 0; this.cnt--; }
    this.t = (this.t + 1) & 0x3fffffff; if (this.t === 0) { this.head = 0; this.cnt = 1; dq[0] = g; dt[0] = 0; this.t = 1; }
    var m = dq[this.head], e = this.env;
    e = m < e ? m : e + (m - e) * this.kRel;
    this.env = e;
    this.sum += e - this.box[p]; this.box[p] = e;
    var k = this.sum / n;
    // die Verzögerung ist n - 1: der älteste Wert der Leitung nach dem Schreiben
    this.l[p] = l; this.r[p] = r;
    p++; if (p >= n) { p = 0; this.sum = 0; for (var i = 0; i < n; i++) this.sum += this.box[i]; }   // gegen Rundungsdrift
    this.p = p; this.gain = k;
    this.outL = this.l[p] * k; this.outR = this.r[p] * k;
  };

  /** Kurzer Nachhall (vier gekoppelte Verzögerungen, gedämpft), Ausgang mono-verträglich: L = s + w, R = s - w. */
  function Room(sr) {
    this.d = [0.0073, 0.0113, 0.0167, 0.0231].map(function (t) { return Math.max(4, Math.round(t * sr)); });
    this.b = this.d.map(function (n) { return new Float32Array(n); });
    this.i = new Int32Array(4); this.lp = new Float64Array(4);
    this.g = new Float64Array(4); this.k = onePole(2600, sr); this.mono = 0; this.side = 0; this.sr = sr; this.setTime(0.16);
  }
  Room.prototype.setTime = function (rt) { for (var j = 0; j < 4; j++) this.g[j] = Math.pow(10, -3 * this.d[j] / this.sr / rt); };
  Room.prototype.reset = function () { for (var j = 0; j < 4; j++) { this.b[j].fill(0); this.lp[j] = 0; } this.mono = 0; this.side = 0; };
  Room.prototype.run = function (x) {
    var b = this.b, i = this.i, lp = this.lp, g = this.g, k = this.k;
    lp[0] += (b[0][i[0]] - lp[0]) * k; lp[1] += (b[1][i[1]] - lp[1]) * k; lp[2] += (b[2][i[2]] - lp[2]) * k; lp[3] += (b[3][i[3]] - lp[3]) * k;
    var a0 = lp[0] * g[0], a1 = lp[1] * g[1], a2 = lp[2] * g[2], a3 = lp[3] * g[3];
    var s = (a0 + a1 + a2 + a3) * 0.5;
    // Householder-Matrix: verlustfrei, mischt alle vier
    b[0][i[0]] = x + a0 - s; b[1][i[1]] = x * 0.9 + a1 - s; b[2][i[2]] = -x * 0.85 + a2 - s; b[3][i[3]] = x * 0.8 + a3 - s;
    if (++i[0] >= b[0].length) i[0] = 0; if (++i[1] >= b[1].length) i[1] = 0; if (++i[2] >= b[2].length) i[2] = 0; if (++i[3] >= b[3].length) i[3] = 0;
    this.mono = a0 - a2 + 0.7 * a3; this.side = a1 - a3 + 0.5 * a2;
  };

  function onePole(f, sr) { return 1 - Math.exp(-TWO_PI * f / sr); }

  // deterministische Zahl in [-1, 1] je Zylinder (fester "Charakter")
  function hash(i, salt) {
    var x = Math.sin((i + 1) * 12.9898 + salt * 78.233) * 43758.5453;
    return (x - Math.floor(x)) * 2 - 1;
  }

  // ---------------------------------------------------------------------------
  // Profil vorbereiten (einmal je Profil)
  // ---------------------------------------------------------------------------
  function prepare(p) {
    if (p._prep) return p._prep;
    var r = { n: 0 };
    // Zündereignisse: Winkel (Anteil am 720°-Zyklus) aufsteigend, Bank, fester Charakter je Zylinder
    var ev = p.layout.map(function (e, k) { return { a: (e[0] % 720) / 720, bank: e[1] ? 1 : 0, k: k }; })
      .sort(function (x, y) { return x.a - y.a; });
    var N = ev.length;
    r.n = N;
    r.ang = new Float64Array(N); r.bank = new Int8Array(N);
    r.trim = new Float64Array(N); r.uAmp = new Float64Array(N); r.uTime = new Float64Array(N); r.hdr = new Float64Array(N);
    var mean = 0, k2;
    for (k2 = 0; k2 < N; k2++) {
      r.ang[k2] = ev[k2].a; r.bank[k2] = ev[k2].bank;
      r.trim[k2] = 1 + hash(k2, 1) * 0.03;            // ±3 % fest
      r.uAmp[k2] = hash(k2, 2); r.uTime[k2] = hash(k2, 3);
      r.hdr[k2] = hash(k2, 4) * (p.headerSpread || 0); // ungleiche Krümmerlängen (m)
      mean += r.uAmp[k2];
    }
    mean /= N;
    for (k2 = 0; k2 < N; k2++) r.uAmp[k2] -= mean;   // ohne Gleichanteil: verschiebt nur die Balance
    r.cylVol = (p.displacement || 3) / N;
    p._prep = r;
    return r;
  }

  // ---------------------------------------------------------------------------
  function Synth(sampleRate) {
    this.sr = sampleRate || 48000;
    this.cfg = {
      enabled: true, profile: Profiles.DEFAULT,
      volume: 0.6, intensity: 0.7, sport: false, duck: false, mode: null, hold: false,
      speedVol: 4, startSound: true, bassDb: 0, barkPct: 1, shiftEffect: true,
      custom: null, protect: 0, center: false, dsg: false, loudDb: 0, subDb: 0, react: 1, rattlePct: 1, turboPct: 1, backfirePct: 1,
      carIdle: 800, carRedline: 4800
    };
    this.target = { rpm: 800, load: 0, speed: 0, overrun: false };
    this.stale = false;
    this.pending = null;
    this.hotLoad = 0; this.spool = 0; this.wPhase = 0; this.bovT = -1; this.bovAmt = 0; this.bfPrevOver = false; this.fullAmp = 0.1;
    this.ratEnv = 0; this.ratLp = 0; this.ratMix = 0; this.wAmp = 0; this.wInc = 0; this.wFlut = 0;
    this.bgEnv = 0; this.bgPh = 0; this.bgF = 60; this.bgDec = 0.04; this.bgQ = []; this.fxVol = 0; this.bovLev = 0;
    this.dsgT = -1; this.dsgAmt = 0; this.dsgPh = 0; this.dsgLp = 0; this.dsgLev = 0; this.dsgInc = 0;
    this.vBuf = new Float32Array(CR); this.dBuf = new Float32Array(CR);
    this.ePh = new Float64Array(8); this.eInc = new Float64Array(8); this.eLev = new Float64Array(8); this.eAmp = 0; this.eStep = 0; this.eNz = 0; this.eLp = 0; this.eLp2 = 0; this.eTr = 0; this.eTrInc = 0; this.eSw = 0;
    this.shiftT = -1; this.shiftAmt = 0; this.shiftG = 1;   // Schalteffekt: Zeit seit Beginn (-1 = aus), Stärke, aktuelle Pegelabsenkung
    this.rpm = 800; this.load = 0; this.speed = 0;
    this.gain = 0; this.vol = 0; this.amp = 0; this.ampStep = 0;
    this.seed = 0x2545F491;
    this.cnt = 0;

    var sr = this.sr;
    function k(sec) { return 1 - Math.exp(-CR / (sr * sec)); }
    // Pegelmessung (Quadrat, nach oben schnell, nach unten langsam)
    this.preSq = 0; this.preN = 0; this.lev = 0; this.kLevUp = k(0.05); this.kLevDn = k(0.25); this.comp = 1; this.kCompUp = k(0.2); this.kCompDn = k(0.03);
    this.lim = new Limiter(sr); this.room = new Room(sr);
    // Drehzahl zwischen den Meldungen des Autos (nur 10–20 je Sekunde): Tonzeit, Zeit der letzten Meldung, Steigung, Abstand
    this.now = 0; this.rpmAt = -1; this.rpmRate = 0; this.rpmGap = 0;
    this.offTime = -1; this.startT = -1; this.runG = 0; this.kRun = k(0.08);      // Startsound: Motor-aus-Dauer (-1 = läuft/unbekannt), Zeit im Ablauf
    this.agg = 0; this.aggCab = 0; this.kAgg = k(1.0); this.barkMul = 1;
    this.kR = k(0.014); this.kL = k(0.024); this.reactSet = 1; this.kS = k(0.2); this.kG = k(0.2); this.kGd = k(0.07); this.kV = k(0.1);
    this.kShDn = k(0.012); this.kShUp = k(0.03);   // Schalteffekt: Flanken der Absenkung

    // Impuls-Pool
    this.pR = new Float64Array(MAXP); this.pE1 = new Float64Array(MAXP); this.pE2 = new Float64Array(MAXP);
    this.pKr = new Float64Array(MAXP); this.pK1 = new Float64Array(MAXP); this.pK2 = new Float64Array(MAXP);
    this.pAmp = new Float64Array(MAXP); this.pTail = new Float64Array(MAXP); this.pNz = new Float64Array(MAXP);
    this.pWait = new Int32Array(MAXP); this.pBank = new Int8Array(MAXP); this.pOn = new Uint8Array(MAXP);
    this.pHigh = 0;

    // Rohre (max. 60 ms)
    var maxD = Math.ceil(sr * 0.06);
    this.hdr0 = new Delay(maxD); this.hdr1 = new Delay(maxD); this.pipe = new Delay(maxD); this.cham = new Delay(maxD);

    // Filter
    this.fMuff = new Biquad(); this.fCabin = new Biquad(); this.fCabin2 = new Biquad(); this.fBoom = new Biquad();
    this.fGuard = new Biquad(); this.fDc = new Biquad(); this.fRat = new Biquad(); this.fRat2 = new Biquad();
    this.fForm = [new Biquad(), new Biquad(), new Biquad()]; this.fInd1 = new Biquad(); this.fInd2 = new Biquad();
    this.fPop1 = new Biquad(); this.fPop2 = new Biquad(); this.fWh = new Biquad(); this.fCabinB = new Biquad();
    this.fPop1.set('bp', 170, 0.8, sr); this.fPop2.set('bp', 750, 0.6, sr);
    this.fSub = new Biquad(); this.fBass = new Biquad(); this.fTop = new Biquad(); this.topDb = 0; this.barkDb = 0; this.hard = 0;
    this.fGuard.set('lp', 7500, 0.71, sr);
    this.fDc.set('hp', 24, 0.7, sr);
    this.fProt = new Biquad(); this.fProt2 = new Biquad(); this.protSet = ''; this._setProt();
    this.prL1 = 0; this.prL2 = 0; this.prEnv = 0; this.prG = 1; this.prTop = LIM_TOP;
    this.fRat.set('hp', 170, 0.7, sr); this.fRat2.set('lp', 1000, 0.7, sr); this.kRatLp = 1 - Math.exp(-2 * Math.PI * 240 / sr);

    this._setProfile(this.cfg.profile);
    this._reset();
  }

  Synth.prototype._setProfile = function (id) {
    var p = Profiles.get(id), sr = this.sr;
    this.profile = p; this.customDirty = false;
    this.cfg.profile = p.id;
    this.prep = prepare(p);
    // Sättigung des Auspuffs: auf den mittleren Pegel bezogen (satIn folgt ihm), darum bei jeder Lautstärke gleich
    this.drive = p.drive || 1.2;
    this.forms = p.forms || [];
    for (var q = 0; q < 3; q++) { var fm = this.forms[q]; if (fm) this.fForm[q].set('peak', fm[0], fm[1], sr, fm[2]); }
    var ind = p.induct;      // [Stärke, Hz1, Hz2]
    this.indAmt = ind ? ind[0] : 0;
    if (ind) { this.fInd1.set('bp', ind[1], 2.2, sr); this.fInd2.set('bp', ind[2], 1.6, sr); }
    this.roomMix = val(p.room, 0.16); this.openMix = val(p.open, 0.15); this.bank1 = val(p.bankMix, 0.9);
    this.room.setTime(val(p.roomS, 0.16));
    // feste Filter des Profils
    this._setBoom();
    this.fCabin.set('lp', p.cabinHz || 2600, 0.6, sr); this.aggCab = 0; // Fahrmodus-Anpassung setzt die Regelung neu
    var P = this.prep;
    this.dH0 = Math.max(2, 2 * (p.headerM || 0.75) * sr / C_EXH);
    this.dH1 = Math.max(2, 2 * (p.headerM || 0.75) * (p.headerRatio || 1.07) * sr / C_EXH);
    this.dPipe = 2 * (p.pipeM || 3) * sr / C_EXH; this.dPipe0 = this.dPipe;
    this.dCham = 2 * (p.chamberM || 0.38) * sr / C_EXH;
    this.kHdrLp = onePole(3200, sr); this.kPipeLp = onePole(p.pipeLp || 2200, sr); this.kChamLp = onePole(3500, sr);
    this.kRadLp = onePole(p.radHz || 3200, sr); this.kNz = onePole(2000, sr);
    this.kVib = onePole(p.vibHz || 120, sr);
    this.bark = p.bark != null ? p.bark : 0.8; this.exMix = p.exhaust != null ? p.exhaust : 0.6; this.vibMix = p.vib != null ? p.vib : 1.5;
    // Krümmerverzögerung je Zylinder in Samples (ungleiche Längen)
    this.hdrWait = new Int32Array(P.n);
    var w0 = 1e9, i;
    for (i = 0; i < P.n; i++) w0 = Math.min(w0, P.hdr[i]);
    for (i = 0; i < P.n; i++) this.hdrWait[i] = Math.round((P.hdr[i] - w0) / C_EXH * sr);
  };

  Synth.prototype._setProt = function () {
    var c = this.cfg, key = c.protect + '|' + !!c.center;
    if (key === this.protSet) return;
    this.protSet = key;
    var f = c.center ? CEN_HP[c.protect] : 35;
    this.fProt.set('hp', f, 0.7, this.sr); this.fProt2.set('hp', f, 0.7, this.sr);
    this.kPr = onePole(c.center ? CEN_HZ : PROT_HZ, this.sr);
  };

  Synth.prototype._k = function (sec) { return 1 - Math.exp(-CR / (this.sr * sec)); };

  /** Dröhn-Anhebung des Profils und Einstellung "Bass" (dB). */
  Synth.prototype._setBoom = function () {
    var p = this.profile;
    this.bassSet = this.cfg.bassDb;
    this.fBoom.set('lowshelf', p.boomHz || 80, 0.7, this.sr, p.boomDb || 4);
    // Einstellung "Bass": eigener Filter HINTER der Sättigung (davor würde die Sättigung die Anhebung plattdrücken)
    this.useBass = this.cfg.bassDb !== 0;
    if (this.useBass) this.fBass.set('lowshelf', 110, 0.7, this.sr, this.cfg.bassDb);
    // Tiefbass: schmale Anhebung um 50 Hz (Sub), ebenfalls hinter der Sättigung
    this.subSet = this.cfg.subDb;
    this.useSub = this.cfg.subDb > 0;
    if (this.useSub) this.fSub.set('peak', 52, 0.9, this.sr, this.cfg.subDb);
  };

  Synth.prototype._reset = function () {
    this.phase = 0; this.dist = this.prep && this.prep.ang ? this.prep.ang[0] + 1e-6 : 0; this.next = 0;
    this.pOn.fill(0); this.pHigh = 0;
    this.hdr0.reset(); this.hdr1.reset(); this.pipe.reset(); this.cham.reset();
    this.hLp0 = 0; this.hLp1 = 0; this.pLp = 0; this.pLp2 = 0; this.cLp = 0; this.radLp = 0; this.yPrev = 0;
    this.nz1 = 0; this.nz2 = 0;
    this.cycVar = 0; this.bump = 0; this.lopeG = 1; this.inPrev = 0; this.lev = 0; this.satEnv = 0; this.flow = 0; this.gasT = 0; this.popB = 0; this.wJit = 0;
    this.lim.reset(); this.room.reset(); this.fPop1.reset(); this.fPop2.reset(); this.fWh.reset(); this.fInd1.reset(); this.fInd2.reset(); this.fCabinB.reset();
    for (var f3 = 0; f3 < 3; f3++) this.fForm[f3].reset();
    this.vib1 = 0; this.vib2 = 0; this.combS = 0.2;
    this.fBass.reset(); this.fSub.reset(); this.fTop.reset(); this.fRat.reset(); this.fRat2.reset(); this.ratLp = 0; this.ratEnv = 0; this.bovT = -1; this.bgEnv = 0; this.bgQ = [];
    this.fProt.reset(); this.fProt2.reset(); this.prL1 = 0; this.prL2 = 0; this.prEnv = 0; this.prG = 1; this.prTop = Math.min(LIM_TOP, (this.cfg.center ? CEN_TOP : PROT_TOP)[this.cfg.protect]);
    var fl = [this.fMuff, this.fCabin, this.fCabin2, this.fBoom, this.fGuard, this.fDc];
    for (var i = 0; i < fl.length; i++) fl[i].reset();
  };

  Synth.prototype.rand = function () {
    var x = this.seed;
    x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
    this.seed = x | 0;
    return (x >>> 0) * INV32 * 2 - 1;
  };
  Synth.prototype.gauss = function () { return (this.rand() + this.rand() + this.rand()) * 0.577; };

  Synth.prototype.configure = function (c) {
    if (!c) return;
    for (var k in c) {
      if (!Object.prototype.hasOwnProperty.call(c, k) || k === 'profile') continue;
      if (Object.prototype.hasOwnProperty.call(this.cfg, k)) this.cfg[k] = c[k];
    }
    this.cfg.volume = clamp(finite(+this.cfg.volume, 0.8), 0, 1);
    this.cfg.intensity = clamp(finite(+this.cfg.intensity, 0.7), 0, 1);
    this.cfg.carIdle = clamp(finite(+this.cfg.carIdle, 800), 300, 2000);
    this.cfg.carRedline = clamp(finite(+this.cfg.carRedline, 4800), this.cfg.carIdle + 500, 12000);
    this.cfg.speedVol = clamp(finite(+this.cfg.speedVol, 4), 0, 8);
    this.cfg.bassDb = clamp(finite(+this.cfg.bassDb, 0), -8, 18);
    this.cfg.subDb = clamp(finite(+this.cfg.subDb, 0), 0, 12);
    this.cfg.protect = Math.round(clamp(finite(+this.cfg.protect, 0), 0, 2));
    this._setProt();
    if (!this.cfg.dsg) this.dsgT = -1;
    // Fehlzündungen ausgeschaltet: auch schon geplante Nachknaller nicht mehr spielen
    if (this.cfg.backfirePct === 0 || this.cfg.backfirePct === '0') this.bgQ = [];
    this.cfg.react = clamp(finite(+this.cfg.react, 1), 0.4, 2);
    this.cfg.loudDb = clamp(finite(+this.cfg.loudDb, 0), 0, 18);
    this.cfg.rattlePct = clamp(finite(+this.cfg.rattlePct, 1), 0, 2);
    this.cfg.turboPct = clamp(finite(+this.cfg.turboPct, 1), 0, 2);
    this.cfg.backfirePct = clamp(finite(+this.cfg.backfirePct, 1), 0, 2);
    this.cfg.barkPct = clamp(finite(+this.cfg.barkPct, 1), 0.3, 1.6);
    if ((this.cfg.bassDb !== this.bassSet || this.cfg.subDb !== this.subSet) && this.profile) this._setBoom();
    if (this.cfg.react !== this.reactSet) { this.reactSet = this.cfg.react; this.kR = this._k(0.014 * this.cfg.react); this.kL = this._k(0.024 * this.cfg.react); }
    if (c.profile) {
      var want = Profiles.get(c.profile).id;
      // zurück zum laufenden Profil, bevor der Wechsel ausgeblendet war: Wechsel verwerfen (sonst käme das andere)
      if (want === this.cfg.profile && !this.customDirty) this.pending = null;
      else if (want !== this.pending) this.pending = want;
    }
    if (this.cfg.custom) {
      var cj = JSON.stringify(this.cfg.custom);
      if (cj !== this.customSet) {
        this.customSet = cj; Profiles.applyCustom(this.cfg.custom);
        if (this.profile && this.profile.id === 'custom') this.pending = 'custom'; this.customDirty = true;   // laufender eigener Sound: ausblenden, neu aufbauen, einblenden
      }
    }
  };

  Synth.prototype.setParams = function (p) {
    if (!p) return;
    var r = finite(+p.rpm, -1);
    // Motorstart: Motor stand mindestens 0,3 s (unter 150 U/min), jetzt dreht er -> Startsound
    if (r >= 300 && this.offTime >= 0.3 && this.cfg.startSound) this.startT = 0;
    if (r >= 0 && r < 150) { if (this.offTime < 0) this.offTime = 0; } else if (r >= 150) this.offTime = -1;
    var nr = clamp(finite(+p.rpm, this.target.rpm), 0, 12000);
    if (nr !== this.target.rpm) {
      // Steigung aus zwei Meldungen; schnellere Sprünge (Schaltvorgang, Aussetzer der Daten) nicht fortschreiben
      var dt = this.rpmAt >= 0 ? this.now - this.rpmAt : 0, rate = 0;
      if (dt > 0.015 && dt < 0.3 && nr > 300 && this.target.rpm > 300) {
        rate = (nr - this.target.rpm) / dt;
        if (Math.abs(rate) > RPM_GLITCH) rate = 0;
        else if (rate * this.rpmRate > 0) rate = 0.7 * rate + 0.3 * this.rpmRate;
        this.rpmGap = this.rpmGap > 0 ? this.rpmGap * 0.85 + dt * 0.15 : dt;
      }
      this.rpmRate = rate; this.rpmAt = this.now; this.target.rpm = nr;
    }
    this.target.load = clamp(finite(+p.load, this.target.load), 0, 1);
    this.target.speed = clamp(finite(+p.speed, this.target.speed), 0, 400);
    this.target.overrun = !!p.overrun;
    // Hochschalten unter Last (App meldet shift = Stärke 0..1 genau einmal je Schaltvorgang): Schalteffekt starten
    var sh = finite(+p.shift, 0);
    if (sh > 0.05 && this.cfg.dsg && this.startT < 0 && this.gain > 0.5) { this.dsgT = 0; this.dsgAmt = 0.6 + 0.4 * clamp(sh, 0, 1); }
    if (sh > 0.05 && this.cfg.shiftEffect && this.startT < 0 && this.gain > 0.5) { this.shiftT = 0; this.shiftAmt = clamp(sh, 0, 1); }
  };

  // Drehzahl jetzt: zwischen zwei Meldungen die Steigung fortschreiben (höchstens bis zur nächsten erwarteten), danach
  // zurück zum letzten Wert. Sonst klettert der Ton beim Beschleunigen in Stufen – das klingt rau.
  Synth.prototype._rpmNow = function () {
    var r = this.target.rpm;
    if (this.rpmRate === 0 || this.rpmAt < 0) return r;
    var age = this.now - this.rpmAt, win = Math.min(this.rpmGap, 0.1);
    var d = clamp(this.rpmRate, -RPM_RATE_MAX, RPM_RATE_MAX) * Math.min(age, win) * 0.9;
    if (age > win) { d *= 1 - (age - win) / 0.12; if (age > win + 0.12) { d = 0; this.rpmRate = 0; } }
    return Math.max(0, r + clamp(d, -RPM_AHEAD, RPM_AHEAD));
  };

  // echte Drehzahl -> virtuelle Drehzahl des Profils
  Synth.prototype._virtualRpm = function (real) {
    var p = this.profile, c = this.cfg;
    if (real < 100) return 0;
    var x = (real - c.carIdle) / (c.carRedline - c.carIdle);
    return clamp(p.idleRpm + x * (p.maxRpm - p.idleRpm), p.idleRpm * 0.6, p.maxRpm * 1.03);
  };

  // ---------------------------------------------------------------------------
  // Control-Rate
  // ---------------------------------------------------------------------------
  Synth.prototype._control = function () {
    var c = this.cfg, sr = this.sr;
    this.now += CR / sr;
    if (this.pending && this.gain < 0.01) {
      this._setProfile(this.pending);
      this.pending = null;
      this._reset();
    }
    var p = this.profile;
    // hold: Tonweg gerade nicht hörbar (verbindet, weg, Lautstärkeknopf gedreht) -> weich aus, danach weich ein
    var tgtGain = (c.enabled && !c.hold && !this.stale && !this.pending) ? 1 : 0;
    // Lautstärkekurve v^1,5 (vorher v²): 60 % klingen jetzt wie früher ~70 %
    var vc = Math.pow(c.volume, 1.5);
    var aggT = MODE_AGG[c.mode] || 0;
    this.agg += (aggT - this.agg) * this.kAgg;
    var tgtVol = vc * Math.pow(10, c.loudDb / 28) * (c.sport ? 1.3 : 1) * (c.duck ? DUCK_GAIN : 1) * (1 + (this.agg < 0 ? 0.35 : 0.22) * this.agg);
    // Effektivwert vor der Lautstärke -> Regelfaktor
    if (this.preN > 0) { var ms = this.preSq / this.preN; this.lev += (ms - this.lev) * (ms > this.lev ? this.kLevUp : this.kLevDn); this.preSq = 0; this.preN = 0; }
    var lev = Math.max(LEV_MIN, Math.sqrt(this.lev) * (p.gain || 1));
    var cg = Math.pow(lev, LEV_EXP - 1);
    if (this.runG < 0.3 || this.gain < 0.3) cg = Math.min(cg, 2);   // aus der Stille nicht mit voller Verstärkung beginnen (sonst knallt der erste Impuls)
    this.comp += (cg - this.comp) * (cg < this.comp ? this.kCompDn : this.kCompUp);
    if (this.offTime >= 0) this.offTime += CR / sr;
    var rpmT = this._virtualRpm(this._rpmNow()), loadT = this.target.load;
    if (this.startT >= 0) {
      var st = this.startT, idle = p.idleRpm;
      if (st < START_CRANK) { rpmT = 230 + 50 * Math.sin(st * 40); loadT = 0.12; }            // Starter dreht
      else { var d = (st - START_CRANK) / (START_END - START_CRANK), fl = Math.exp(-3.5 * d);       // springt an
        rpmT = Math.max(rpmT, idle * (1 + 0.45 * fl)); loadT = Math.max(loadT, 0.55 * fl); }
      this.startT += CR / sr;
      if (this.startT >= START_END || this.target.rpm < 100) this.startT = -1;
    }
    this.rpm += (rpmT - this.rpm) * this.kR;
    this.load += (loadT - this.load) * this.kL;
    this.speed += (this.target.speed - this.speed) * this.kS;
    this.gain += (tgtGain - this.gain) * (tgtGain < this.gain ? this.kGd : this.kG); // ausblenden schneller als einblenden
    this.vol += (tgtVol - this.vol) * this.kV;
    var xr = clamp(this.rpm / p.maxRpm, 0, 1);
    var spd = clamp((this.speed - SPD_FROM) / (SPD_FULL - SPD_FROM), 0, 1), spdG = Math.pow(10, c.speedVol / 20) - 1;
    // Motor springt an (Drehzahl aus Stille): ~80 ms einblenden – der Kompressor steht nach Stille auf voller
    // Verstärkung und misst den Pegel währenddessen schon mit, sonst käme der erste Zündimpuls als Knall durch
    this.runG += ((this.rpm > 30 ? 1 : 0) - this.runG) * this.kRun;
    var newAmp = this.gain * this.vol * LEV_OUT * (p.gain || 1) * this.comp * this.runG * (1 + RPM_LIFT * xr * Math.sqrt(xr)) * (1 + spdG * smooth(spd));
    if (newAmp < 1e-5 && tgtGain === 0) newAmp = 0;
    // (der Schalteffekt senkt zusätzlich den Ausgang ab: bei stark gesättigten Profilen reicht die Pulsabsenkung allein nicht)
    newAmp *= 0.5 + 0.5 * this.shiftG;
    this.ampStep = (newAmp - this.amp) / CR;
    // Schalteffekt: Zündunterbrechung (schnell runter), dann in SHIFT_BACK s zurück; die Flanken sind weich (kein Knackser)
    var shT = 1;
    if (this.shiftT >= 0) {
      var depth = SHIFT_DEPTH * (0.4 + 0.6 * this.shiftAmt);
      shT = this.shiftT < SHIFT_CUT ? 1 - depth : 1 - depth * (1 - smooth((this.shiftT - SHIFT_CUT) / SHIFT_BACK));
      this.shiftT += CR / sr;
      if (this.shiftT >= SHIFT_CUT + SHIFT_BACK) this.shiftT = -1;
    }
    this.shiftG += (shT - this.shiftG) * (shT < this.shiftG ? this.kShDn : this.kShUp);
    this._controlFx(shT < 1 && this.shiftT >= SHIFT_CUT - 0.002 && this.shiftT < SHIFT_CUT + CR / sr * 1.5);
    this._controlComb();
    // DSG: kurzes "Furz"-Geräusch direkt nach der Unterbrechung, fallender Ton
    this.dsgLev = 0;
    if (this.dsgT >= 0) {
      var dt = this.dsgT - 0.05;
      if (dt >= 0) { this.dsgLev = this.fxVol * this.dsgAmt * 0.5 * Math.min(1, dt / 0.012) * smooth((0.24 - dt) / 0.16); this.dsgInc = (115 - 190 * Math.min(dt, 0.24)) / sr; }
      this.dsgT += CR / sr; if (dt > 0.24) this.dsgT = -1;
    }
    if (p.kind === 'electric') this._controlElec();
  };

  /** Künstliche Klänge: Tonlage folgt der Drehzahl, Pegel der Last; Profilfeld voice (siehe profiles.js). */
  Synth.prototype._controlElec = function () {
    var p = this.profile, v = p.voice, sr = this.sr, x = clamp((this.rpm - p.idleRpm) / (p.maxRpm - p.idleRpm), 0, 1), i;
    var f = v.lo * Math.pow(v.hi / v.lo, x);
    if (v.step) f = v.lo * Math.pow(2, Math.round(Math.log(f / v.lo) / Math.LN2 * v.step) / v.step);
    this.eSw += (this.load - this.eSw) * this._k(v.swell || 0.05);
    for (i = 0; i < v.parts.length; i++) {
      this.eInc[i] = f * v.parts[i][0] / sr;
      this.eLev[i] = v.parts[i][1] * (1 + (v.parts[i][3] || 0) * this.eSw);      // [3]: wächst mit der Last
    }
    this.eTrInc = v.trem ? (v.trem[0] + (v.trem[1] - v.trem[0]) * x) / sr : 0;
    this.eNz = (v.noise || 0) * (0.25 + 0.75 * this.eSw) * (0.4 + 0.6 * x);
    var t = (0.3 + 0.2 * x + 0.5 * this.eSw) * (this.target.overrun ? 0.75 : 1) * clamp(this.rpm / 300, 0, 1) * this.shiftG * 0.4;
    this.eStep = (t - this.eAmp) * this._k(0.02) / CR;
  };

  // Turbo (Lader-Trägheit, Pfeifton, Ablassen), Fehlzündungen (Schub, Schalten) und Scheppern – alles je Profil und je Einstellung
  Synth.prototype._controlFx = function (shiftCutEnd) {
    var p = this.profile, c = this.cfg, sr = this.sr, dt = CR / sr, over = !!this.target.overrun;
    var x = clamp(this.rpm / p.maxRpm, 0, 1.1), load = this.load;
    // Lautstärke der Zusatzklänge (Knall, Pfeifen, Ablassen): folgen Lautstärke, Ausblenden und Absenken, aber nicht der
    // Profil-Verstärkung; sie liegen hinter dem Begrenzer und gehen darum auch in einem dichten Klang nicht unter
    this.fxVol = clamp(this.vol, 0, 1.6) * 0.62 * Math.min(1, this.gain);
    // geplante Nachknaller
    for (var qi = this.bgQ.length - 1; qi >= 0; qi--) {
      this.bgQ[qi][0] -= dt;
      if (this.bgQ[qi][0] <= 0) { this._bangNow(this.bgQ[qi][1]); this.bgQ.splice(qi, 1); }
    }
    // heißes Abgas: Last der letzten Sekunden (steigt schnell, fällt in BF_HOT_S ab)
    this.hotLoad += (load - this.hotLoad) * (load > this.hotLoad ? 0.05 : dt / BF_HOT_S);
    // Turbo: Ladedruck folgt Last und Drehzahl träge
    var tb = (p.turbo || 0) * c.turboPct;
    var spT = tb > 0 && !over ? clamp(load * (0.35 + 0.65 * smooth((x - 0.22) / 0.5)), 0, 1) : 0;
    var prev = this.spool;
    this.spool += (spT - this.spool) * (1 - Math.exp(-dt / (spT > this.spool ? SPOOL_UP : SPOOL_DN)));
    // Gas weg bei hohem Ladedruck: Ablassventil zischt, der Lader fällt flatternd ab
    if (tb > 0 && prev > 0.45 && this.spool < prev && spT < 0.15 && this.bovT < 0) { this.bovT = 0; this.bovAmt = clamp(prev, 0, 1); }
    if (this.bovT >= 0) { this.bovT += dt; if (this.bovT > 0.6) this.bovT = -1; }
    var sp = this.spool;
    var f = (p.whistleHz || 1500) * (0.42 + 0.58 * sp) * (1 + 0.1 * x);
    this.wInc = TWO_PI * f / sr;
    if (tb > 0) this.fWh.set('bp', f, 3.5, sr);
    this.wFlut = this.bovT >= 0 ? 0.5 + 0.5 * Math.cos(this.bovT * TWO_PI * 13) : 1;
    // Pfeifen ab etwas Ladedruck, Pegel mit Ladedruck im Quadrat; nicht über den Innenraum-Filtern, darum nur sparsam
    this.wAmp = tb > 0 ? this.fxVol * WHISTLE_LEVEL * tb * sp * sp * (this.bovT >= 0 ? this.wFlut : 1) * (0.5 + 0.5 * Math.min(1, x * 1.5)) : 0;
    this.bovLev = this.bovT >= 0 ? this.fxVol * tb * this.bovAmt * 0.16 * Math.exp(-this.bovT / 0.16) : 0;
    // Fehlzündungen
    var bf = (p.backfire || 0) * c.backfirePct;
    if (bf > 0 && !this.pending) {
      var hot = this.hotLoad > 0.2 && x > 0.3;
      if (over && !this.bfPrevOver && hot && this.rand() > -0.4) this._bang(bf, 1);                     // Gas weg: erster Knall
      else if (over && hot) {
        // Schub: viele kleine, wenige große (Größe aus einer schiefen Verteilung) – gleich laute klängen nach Maschinengewehr
        var lam = BF_RATE * bf * clamp(this.hotLoad * 2.5, 0, 1) * (0.4 + 0.6 * smooth((x - 0.3) / 0.5)), u = this.rand() * 0.5 + 0.5;
        if ((this.rand() * 0.5 + 0.5) < lam * dt) this._bang(bf, 0.4 + 0.6 * u * u);
      }
      if (shiftCutEnd && this.shiftAmt > 0.5 && x > 0.4 && (bf >= 0.9 || this.rand() > -0.3)) this._bang(bf, 0.75);     // Schalten: Knall am Ende der Unterbrechung
    }
    this.bfPrevOver = over;
    // Scheppern: Anteil der Bassverzerrung (mit Last stärker)
    var ratT = (p.rattle || 0) * c.rattlePct * (0.35 + 0.65 * Math.min(1, load * 1.3)) * (over ? 0.7 : 1) * this.shiftG;
    this.ratMix += (ratT - this.ratMix) * (1 - Math.exp(-dt / 0.12));   // etwas träge: sonst knackt es bei Lastsprüngen
  };

  // Ein Knall (strength 0..1): Hauptknall sofort, dazu 0-3 kleinere Nachknaller wenige hundertstel Sekunden später
  Synth.prototype._bang = function (bf, strength) {
    var n = 1 + (strength > 0.7 ? Math.floor((this.rand() * 0.5 + 0.5) * 3.2) : 0), d = 0;
    this._bangNow(clamp(strength * (0.6 + 0.4 * Math.min(bf, 1.5)), 0, 1.2), true);
    for (var b = 1; b < n; b++) { d += 0.03 + 0.05 * (this.rand() * 0.5 + 0.5); this.bgQ.push([d, 0.55 * strength / b]); }
  };

  // Der Knall selbst: Druckstoß im Auspuff (Impuls im Rohr, bekommt Krümmer, Schalldämpfer und Innenraum ab) und dazu ein kurzer
  // Rauschstoß in zwei Bändern mit tiefem Schlag, der in den Nachhall geht (ein Knall ohne Raum klingt nach Trommelcomputer)
  Synth.prototype._bangNow = function (st, main) {
    var sr = this.sr, i, slot = -1;
    this.bgEnv = Math.min(1.2, Math.max(this.bgEnv, 0.15) * 0.4 + st);
    this.bgF = 58 + 26 * (this.rand() * 0.5 + 0.5);
    // Knallfarbe und Länge: kleine kurz und hell, große länger und dumpfer
    this.bgDec = 0.016 + 0.03 * clamp(st, 0, 1.2) + 0.012 * this.rand();
    this.fPop2.set('bp', 900 - 380 * clamp(st, 0, 1) + 160 * this.rand(), 0.6, sr);
    for (i = 0; i < MAXP; i++) if (!this.pOn[i]) { slot = i; break; }
    if (slot < 0) return;
    this.pOn[slot] = 1; this.pR[slot] = 1; this.pE1[slot] = 1; this.pE2[slot] = 1;
    this.pKr[slot] = Math.exp(-1 / (sr * 0.0006));
    this.pK1[slot] = Math.exp(-1 / (sr * (0.005 + 0.004 * st)));
    this.pK2[slot] = Math.exp(-1 / (sr * 0.035));
    this.pAmp[slot] = this.fullAmp * (1.2 + 1.5 * st) * (main ? 1 : 0.6); this.pTail[slot] = 0.7; this.pNz[slot] = 1.6;
    this.pWait[slot] = 0; this.pBank[slot] = this.rand() > 0 ? 1 : 0;
    if (slot >= this.pHigh) this.pHigh = slot + 1;
  };

  Synth.prototype._controlComb = function () {
    var p = this.profile, P = this.prep, c = this.cfg, sr = this.sr;
    // Sport wirkt vor allem unter Last (im Leerlauf und beim Ausrollen würden schärfere Impulse knacken), Eco immer
    var rpm = this.rpm, load = this.load;
    // heißes Abgas: Schall schneller, Rohre klingen höher (träge, ~1,5 s)
    this.gasT += (load - this.gasT) * (1 - Math.exp(-CR / (sr * 1.5)));
    this.dPipe = this.dPipe0 * (1.06 - 0.12 * this.gasT);
    var xh = clamp(rpm / p.maxRpm, 0, 1), el = this.target.overrun ? 0 : load;
    // 0 = Leerlauf und ohne Last (weich, dumpf), 1 = unter Last: einzeln hörbare harte Schläge klingen im Innenraum wie Knackser
    this.hard += (smooth((xh - 0.1) / 0.3) * (0.45 + 0.55 * smooth(el / 0.5)) - this.hard) * (1 - Math.exp(-CR / (sr * 0.08)));
    this.openMix = val(p.open, 0.15) * (0.25 + 0.75 * this.hard);
    var agg = this.agg > 0 ? this.agg * clamp(0.2 + 0.8 * (this.target.overrun ? 0 : load), 0, 1) : this.agg;
    var inten = clamp(c.intensity * (1 + 0.35 * agg), 0.1, 1.3);
    this.barkMul = clamp(1 + 0.5 * agg, 0.5, 1.7) * c.barkPct;
    // Innenraum-Tiefpass mit dem Fahrmodus: Eco dumpfer, Sport offener (nur neu setzen, wenn er sich merklich ändert)
    // "Auspuff-Bellen" (barkPct): wie weit Schalldämpfer und Innenraumfilter öffnen und wie viel Auspuff im Klang ist
    var bk = c.barkPct, open = Math.pow(bk, 0.8);
    var cabF = (p.cabinHz || 2600) * (1 + 0.2 * agg) * Math.pow(bk, 0.6) * (0.62 + 0.38 * this.hard);
    if (Math.abs(cabF - this.aggCab) > 15) { this.aggCab += clamp(cabF - this.aggCab, this.aggCab > 0 ? -60 : -1e9, this.aggCab > 0 ? 60 : 1e9); this.fCabin.set('lp', this.aggCab, 0.6, sr); }
    // Bellen (Einstellung und Fahrmodus): Mitten um 480 Hz, in kleinen Schritten
    var bd = clamp(8 * Math.log(Math.max(0.3, this.barkMul)) / Math.LN2, -9, 7);
    if (Math.abs(bd - this.barkDb) > 0.1) { this.barkDb += clamp(bd - this.barkDb, -0.15, 0.15); this.fCabin2.set('peak', 480, 0.5, sr, this.barkDb); }
    this.exMixEff = this.exMix * (0.55 + 0.45 * bk);
    var x = clamp(rpm / p.maxRpm, 0, 1.1);
    // oben kräftiger, unter Last mehr als beim Rollen (in kleinen Schritten neu setzen; 0 dB = der Filter lässt alles durch)
    var td = val(p.topDb, TOP_DB) * smooth((x - TOP_FROM) / (TOP_FULL - TOP_FROM)) * (this.target.overrun ? 0.3 : 0.5 + 0.5 * Math.min(1, load * 1.5));
    if (Math.abs(td - this.topDb) > 0.1) { this.topDb += clamp(td - this.topDb, -0.15, 0.15); this.fTop.set('peak', TOP_HZ, TOP_Q, sr, this.topDb); }
    // Kurbelwinkel je Sample (Anteil am 720°-Zyklus), Leerlauf-Ungleichförmigkeit
    this.dph = rpm > 30 ? rpm / 120 / sr : 0;
    this.rip = 0.05 * clamp(Math.pow(p.idleRpm / Math.max(rpm, 1), 2), 0, 1) * (p.idleRip || 1);
    // Impulsform: Vorauslass-Fenster in Grad -> Zeitkonstanten
    var trev = 60 / Math.max(rpm, 200);
    var tb = (p.blowdown || 62) / 360 * trev;
    var d1 = clamp(tb / 2.2, 0.00035, 0.009);
    var d2 = clamp(150 / 360 * trev * 0.5, 0.0012, 0.03);
    var d1Red = clamp((p.blowdown || 62) / 360 * (60 / p.maxRpm) / 2.2, 0.00035, 0.009);
    var effLoad = this.target.overrun ? 0 : load;
    // unter Last härter (schnellerer Anstieg) -> heller; im Schub/Teillast weich und dunkel
    var soft = 1 + 5 * Math.pow(1 - Math.min(1, effLoad * (0.4 + 0.6 * inten)), 2);
    // im Innenraum keine scharfen Einzelschläge: Anstieg mindestens 0,7 ms, bei niedriger Drehzahl länger
    // (sharp je Profil: 1 = weich wie früher, 0,3 = harte Impulse offener Anlagen)
    var sharp = 1.5 + (val(p.sharp, 0.6) - 1.5) * this.hard;
    var rise = Math.max((0.00012 + 0.00022 * Math.sqrt(P.cylVol / 0.5)) * soft * sharp, (0.0008 + 0.0016 * clamp(1 - x * 1.6, 0, 1)) * sharp, 0.00018);
    this.kr = Math.exp(-1 / (sr * rise)); this.k1 = Math.exp(-1 / (sr * d1)); this.k2 = Math.exp(-1 / (sr * d2));
    // Pegel: feste Ladung in kürzerem Impuls = höherer Spitzenfluss (gedämpft, damit es oben nicht schreit)
    var flow = Math.pow(d1Red / d1, p.flowExp || 0.55);
    // Schub: kein Verbrennen, nur Pump-/Strömungsimpulse – leiser und dumpf, aber hörbar (Schubblubbern)
    // Grundpegel ohne Last steigt mit der Drehzahl (Strömung, Mechanik) – sonst ist es oben ohne Gas fast still
    var base = 0.18 + 0.32 * Math.pow(clamp((x - 0.2) / 0.6, 0, 1), 1.2);
    var comb = this.target.overrun ? Math.max(val(p.pump, 0.26) * (0.75 + 0.5 * Math.min(x, 1)), base * 0.55) : base + (1 - base) * Math.pow(load, 0.85 * (1 - 0.3 * agg));
    // Lastsprünge (Schalten, Gas weg, Schub) glätten – sonst knackt der Übergang; Gas geben schneller als Gas weg
    this.combS += (comb - this.combS) * (1 - Math.exp(-CR / (sr * (comb > this.combS ? 0.03 : 0.055))));
    comb = this.combS;
    var cylF = Math.pow(P.cylVol / 0.5, 0.35) / Math.sqrt(Math.max(1, P.n) / 4) * clamp((rpm - 60) / 600, 0, 1);
    // ohne Last sind die Impulse weich (dunkel) und verlieren Pegel – oben im Drehzahlband ausgleichen
    var noLoadLift = 1 + 1.8 * clamp(1 - effLoad * 6, 0, 1) * clamp((x - 0.25) / 0.6, 0, 1);
    // oben im Drehzahlband verlieren die kurzen Impulse hörbare Energie (gemessen: bei 90 % der Höchstdrehzahl ~1/3
    // des Pegels von 30 %) – vor dem Kompressor ausgleichen, damit es oben lauter statt leiser wird
    var rpmComp = 1 + 2.4 * Math.pow(clamp((x - 0.3) / 0.6, 0, 1), 1.2);
    this.pulseAmp = comb * flow * cylF * noLoadLift * rpmComp * this.shiftG;
    this.fullAmp = flow * cylF * rpmComp;
    // Aufsteilung im Hauptrohr (Samples bei voller Druckwelle), nur unter Last
    this.steep = val(p.steep, 0.5) * 0.00028 * sr * effLoad * (0.4 + 0.6 * Math.min(1, x)) * c.barkPct / Math.max(this.fullAmp, 1e-3);
    this.indG = this.indAmt * Math.pow(effLoad, 0.9) * (0.25 + 0.75 * Math.min(1, x)) * (1 + 0.25 * agg) * this.shiftG;
    // Strömungsrauschen im Schub (Motor pumpt Luft), sehr leise
    this.airG = val(p.rasp, 0.02) * (this.target.overrun ? 0.05 * Math.min(1, x * 1.5) : 0) * this.fullAmp;
    this.noiseAmt = val(p.rasp, 0.05) * (0.01 + 0.99 * effLoad * effLoad) * (0.3 + 0.7 * Math.min(x, 1)) * this.shiftG;
    // Zylinder-Ungleichheit unter Last (bringt Halbordnungen = Brummen)
    this.unevW = (p.unev || 0) * Math.min(load, 1) * (0.3 + 0.7 * Math.pow(Math.min(x, 1), 2)) * (0.5 + inten);
    this.idleW = clamp(Math.pow(1 - (x - 0.06) / 0.35, 2), 0, 1) * (x < 0.41 ? 1 : 0);
    // Rohre: Schalldämpfer öffnet etwas mit Last (Klappe)
    this.pipeFb = val(p.pipeFb, 0.3); this.hdrFb = val(p.hdrFb, 0.25); this.chamFb = val(p.chamberFb, 0.3);
    this.fMuff.set('lp', (p.mufflerHz || 1200) * (1 + 0.3 * agg) * open * (0.75 + 0.5 * effLoad * inten + 0.15 * Math.min(x, 1) * (1 - effLoad)) * (0.85 + 0.3 * Math.min(x, 1)), p.mufflerQ || 0.7, sr);
  };

  // ---------------------------------------------------------------------------
  // Zündung: einen Impuls in den Pool legen
  // ---------------------------------------------------------------------------
  Synth.prototype._fire = function (k) {
    var P = this.prep, p = this.profile, i, slot = -1;
    for (i = 0; i < MAXP; i++) if (!this.pOn[i]) { slot = i; break; }
    // Zyklus-Streuung: langsame Drift + schnelles Zittern, im Leerlauf stärker
    var vScale = (p.variance || 1) * (0.25 + 0.75 * this.idleW);
    this.cycVar = 0.9 * this.cycVar + 0.436 * this.gauss() * 0.16 * vScale;
    var v = 1 + this.cycVar + 0.05 * vScale * this.gauss();
    var a = this.pulseAmp * P.trim[k] * (1 + 0.7 * this.unevW * P.uAmp[k]) * clamp(v, 0.7, 1.3);
    // scharfe Nockenwelle (lope): im Leerlauf zündet jeder Zyklus anders stark – das Wackeln eines großen V8
    if (k === 0) { var lp = val(p.lope, 0) * this.idleW; this.lopeG += (1 + lp * this.gauss() - this.lopeG) * 0.65; this.lopeG = clamp(this.lopeG, 0.45, 1.5); if (lp > 0) this.bump = clamp(this.bump + (this.lopeG - 1) * 0.1 * lp, -0.12, 0.12); }
    a *= 1 + (this.lopeG - 1) * this.idleW;
    // Schub: Restgemisch verbrennt unregelmäßig – das Gurgeln
    if (this.target.overrun) a *= 1 + val(p.gurgle, 0.25) * this.gauss() * (0.4 + 0.6 * clamp(this.hotLoad * 2, 0, 1));
    // Kurbel-Stoß im Leerlauf (Drehzahl schwankt mit jeder Verbrennung)
    this.bump = clamp(this.bump + (v - 1) * 0.035 * (0.06 + 1.2 * this.idleW), -0.12, 0.12);
    if (slot >= 0) {
      this.pOn[slot] = 1; this.pR[slot] = 1; this.pE1[slot] = 1; this.pE2[slot] = 1;
      this.pKr[slot] = this.kr; this.pK1[slot] = this.k1; this.pK2[slot] = this.k2;
      this.pAmp[slot] = a; this.pTail[slot] = 0.25; this.pNz[slot] = this.noiseAmt;
      this.pWait[slot] = this.hdrWait[k]; this.pBank[slot] = P.bank[k];
      if (slot >= this.pHigh) this.pHigh = slot + 1;
    }
  };

  // Eigene kleine Schleifen für die künstlichen Klänge und das DSG-Geräusch (höchstens CR Werte): In der großen Schleife unten
  // kosteten sie auch die Motoren Rechenzeit
  Synth.prototype._voiceBlock = function (n) {
    var v = this.profile.voice, N = v.parts.length, b = this.vBuf, k, i, w, ph, inc, lev;
    for (k = 0; k < n; k++) b[k] = 0;
    for (i = 0; i < N; i++) {
      w = WAVES[v.parts[i][2] || 'sin']; ph = this.ePh[i]; inc = this.eInc[i]; lev = this.eLev[i];
      for (k = 0; k < n; k++) { ph += inc; if (ph >= 1) ph -= 1; b[k] += lev * w[(ph * 2048) | 0]; }
      this.ePh[i] = ph;
    }
    if (v.noise) {
      var kN = onePole(v.noiseHz || 900, this.sr), l1 = this.eLp, l2 = this.eLp2, nz = this.eNz * 4;
      for (k = 0; k < n; k++) { l1 += (this.rand() - l1) * kN; l2 += (l1 - l2) * kN; b[k] += nz * l2; }
      this.eLp = l1; this.eLp2 = l2;
    }
    if (v.trem) {
      var t = this.eTr, ti = this.eTrInc, d = v.trem[2];
      for (k = 0; k < n; k++) { t += ti; if (t >= 1) t -= 1; b[k] *= 1 - d * (0.5 + 0.5 * Math.cos(TWO_PI * t)); }
      this.eTr = t;
    }
    var a = this.eAmp, st = this.eStep;
    for (k = 0; k < n; k++) { a += st; b[k] *= a; }
    this.eAmp = a;
  };
  Synth.prototype._dsgBlock = function (n) {
    var b = this.dBuf, ph = this.dsgPh, lp = this.dsgLp, kD = onePole(700, this.sr), k;
    for (k = 0; k < n; k++) {
      ph += this.dsgInc * (1 + 0.3 * this.rand()); if (ph >= 1) ph -= 1;
      lp += ((ph < 0.35 ? 1.3 : -0.7) * (1 + 0.4 * this.rand()) - lp) * kD;
      b[k] = this.dsgLev * lp;
    }
    this.dsgPh = ph; this.dsgLp = lp;
  };

  // ---------------------------------------------------------------------------
  // Audio-Schleife Verbrenner
  // ---------------------------------------------------------------------------
  Synth.prototype._blockComb = function (out, off, n) {
    var P = this.prep, N = P.n, ang = P.ang;
    var pOn = this.pOn, pR = this.pR, pE1 = this.pE1, pE2 = this.pE2, pKr = this.pKr, pK1 = this.pK1, pK2 = this.pK2;
    var pAmp = this.pAmp, pTail = this.pTail, pNz = this.pNz, pWait = this.pWait, pBank = this.pBank;
    var hdr0 = this.hdr0, hdr1 = this.hdr1, pipe = this.pipe, cham = this.cham;
    var dH0 = this.dH0, dH1 = this.dH1, dPipe = this.dPipe, dCham = this.dCham;
    var kH = this.kHdrLp, kP = this.kPipeLp, kC = this.kChamLp, kRad = this.kRadLp, kNz = this.kNz;
    var hdrFb = this.hdrFb, pipeFb = this.pipeFb, chamFb = this.chamFb;
    var fMuff = this.fMuff, fBoom = this.fBoom, fCab = this.fCabin, fCab2 = this.fCabin2, fG = this.fGuard, fDc = this.fDc;
    var useMid = this.barkDb > 0.05 || this.barkDb < -0.05, useBass = this.useBass, useSub = this.useSub, fSub = this.fSub, fBass = this.fBass, useTop = this.topDb > 0.05, fTop = this.fTop;
    var F = this.fForm, nF = this.forms.length, fI1 = this.fInd1, fI2 = this.fInd2, indG = this.indG || 0, inPrev = this.inPrev, steep = this.steep || 0, bank1 = this.bank1, openMix = this.openMix;
    var room = this.room, roomMix = this.roomMix, lim = this.lim, airG = this.airG || 0, satEnv = this.satEnv, kSat = 1 - Math.exp(-1 / (this.sr * 0.12)), sideOn = this.cfg.center ? 0 : 1, sq = 0;
    var fPop1 = this.fPop1, fPop2 = this.fPop2, fWh = this.fWh, fxV = this.fxVol, wJit = this.wJit, yLast = this.yLast || 0, levLp = this.levLp || 0, radG = this.sr / 24000 * 2, kLev = onePole(200, this.sr), l, fx, send;
    var dph = this.dph, rip = this.rip, phase = this.phase, dist = this.dist, next = this.next;
    var unevT = this.unevW * 0.22 / Math.max(N, 1), uTime = P.uTime;
    var amp = this.amp, ampStep = this.ampStep, drive = this.drive;
    var ratOn = this.ratMix > 0.002, ratMix = this.ratMix, ratLp = this.ratLp, ratEnv = this.ratEnv, kRatLp = this.kRatLp, fRat = this.fRat, fRat2 = this.fRat2;
    var wAmp = this.wAmp, wInc = this.wInc, wPhase = this.wPhase, bovLev = this.bovLev || 0;
    var bgEnv = this.bgEnv, bgPh = this.bgPh, bgF = this.bgF, bgK = Math.exp(-1 / (this.sr * this.bgDec));
    var prot = this.cfg.protect, prOn = prot > 0, cen = !!this.cfg.center, prLow = (cen ? CEN_LOW : PROT_LOW)[prot], prTopT = Math.min(LIM_TOP, (cen ? CEN_TOP : PROT_TOP)[prot]), fProt2 = this.fProt2, prTop = this.prTop, fProt = this.fProt;
    var kPr = this.kPr, prL1 = this.prL1, prL2 = this.prL2, prEnv = this.prEnv, prG = this.prG;
    // Tiefton-Regler: Hüllkurve hält über mehrere Schwingungen (0,15 s) und regelt nur langsam (6 ms / 0,25 s) – sonst verzerrt er den Bass selbst
    var prA = 1 - Math.exp(-1 / (this.sr * 0.006)), prR = 1 - Math.exp(-1 / (this.sr * 0.25)), prS = 1 - Math.exp(-1 / (this.sr * 0.05));
    var voice = this.profile.kind === 'electric', dsgOn = this.dsgLev > 0, dsgLev = this.dsgLev, vBuf = this.vBuf, dBuf = this.dBuf;
    if (voice) this._voiceBlock(n);
    if (dsgOn) this._dsgBlock(n);
    if (voice) dph = 0;      // keine Zündungen rechnen
    var seed = this.seed | 0, peak = 0, bad = false;
    var k, j, r, white, nz1 = this.nz1, nz2 = this.nz2, in0, in1, y, s, a, o = off * 2, e, d, step, hi;
    var bump = this.bump, bumpK = 1 - 1 / (this.sr * 0.08);
    var vib1 = this.vib1, vib2 = this.vib2, kVib = this.kVib, bark = this.bark * this.barkMul, exMix = this.exMixEff || this.exMix, vibMix = this.vibMix;
    var hLp0 = this.hLp0, hLp1 = this.hLp1, pLp = this.pLp, pLp2 = this.pLp2, cLp = this.cLp, radLp = this.radLp, yPrev = this.yPrev;

    for (k = 0; k < n; k++) {
      seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
      white = (seed >>> 0) * INV32 * 2 - 1;
      nz1 += (white - nz1) * kNz; nz2 += (nz1 - nz2) * kNz;   // Rauschen bis ~2 kHz
      r = nz2 * 3.2;

      // Kurbelwelle und Zündungen
      if (dph > 0) {
        step = dph * (1 + rip * Math.sin(TWO_PI * phase * N) + bump);
        phase += step; if (phase >= 1) phase -= 1;
        dist -= step;
        while (dist <= 0) {
          this.nz1 = nz1; this.seed = seed; this.bump = bump;
          this._fire(next);
          seed = this.seed | 0; bump = this.bump;
          var nx = next + 1 < N ? next + 1 : 0;
          var gap = ang[nx] - ang[next]; if (gap <= 0) gap += 1;
          gap += unevT * (uTime[nx] - uTime[next]);
          dist += gap > 0.001 ? gap : 0.001;
          next = nx;
        }
        bump *= bumpK;
      }

      // Impulse summieren (je Bank)
      in0 = 0; in1 = 0; hi = this.pHigh;
      for (j = 0; j < hi; j++) {
        if (!pOn[j]) continue;
        if (pWait[j] > 0) { pWait[j]--; continue; }
        pR[j] *= pKr[j]; pE1[j] *= pK1[j]; pE2[j] *= pK2[j];
        e = 1 - pR[j];
        d = pAmp[j] * e * e * (pE1[j] * (1 + pNz[j] * r) + pTail[j] * pE2[j]);
        if (pBank[j]) in1 += d; else in0 += d;
        if (pE1[j] < 1e-4 && pE2[j] < 1e-4) { pOn[j] = 0; if (j === hi - 1) this.pHigh = hi = j; }
      }

      // Körperschall: die Zündimpulse selbst, stark tiefpassgefiltert (Motorlager, Karosserie)
      vib1 += (in0 + in1 - vib1) * kVib; vib2 += (vib1 - vib2) * kVib;
      // Ansaugung: Ableitung der Impulssumme (Unterdruckstoß) durch Luftfilterkasten und Saugrohr
      y = 0;
      if (indG > 0) { a = in0 + in1; y = a - inPrev; inPrev = a; y = (fI1.run(y) * 1.2 + fI2.run(y)) * indG * 14; }
      e = y;
      // Krümmer (je Bank ein Rohr, invertierte Reflexion, Tiefpass in der Schleife); die zweite Bank hört man anders laut
      y = hdr0.read(dH0); hLp0 += (y - hLp0) * kH; hdr0.write(in0 - hdrFb * hLp0); in0 = y;
      y = hdr1.read(dH1); hLp1 += (y - hLp1) * kH; hdr1.write(in1 - hdrFb * hLp1); in1 = y;
      // Hauptrohr: hoher Druck läuft schneller (Laufzeit hängt vom letzten Wert ab) -> die Wellenfront steilt sich auf
      a = steep * yLast; if (a > 9) a = 9; else if (a < -4) a = -4;
      y = pipe.read(dPipe - a); yLast = y; pLp += (y - pLp) * kP; pLp2 += (pLp - pLp2) * kP;
      pipe.write((in0 + in1 * bank1) * 0.8 + airG * (white - nz1) - pipeFb * pLp2);
      // Schalldämpferkammer, daran vorbei der offene Anteil
      a = cham.read(dCham); cLp += (a - cLp) * kC; cham.write(y + chamFb * cLp);
      y = fMuff.run(y + chamFb * cLp) + openMix * y;
      // Abstrahlung am Endrohr: Fluss + Ableitung (oberhalb radHz gebremst)
      radLp += ((y - yPrev) * radG - radLp) * kRad; yPrev = y;
      s = (0.55 * y + bark * radLp) * exMix;
      // leichte, unsymmetrische Sättigung (Druckwellen sind oben spitzer als unten), auf den mittleren Pegel bezogen
      a = s < 0 ? -s : s; satEnv += (a - satEnv) * kSat;
      a = s * 0.3 * drive / (satEnv + 1e-5);
      a += 0.1 * a * a; a = a / (1 + 0.35 * (a < 0 ? -a : a));
      s = a * (satEnv + 1e-5) / (0.3 * drive) + e + vib2 * vibMix;

      if (voice) s = vBuf[k];
      // Innenraum: Gleichanteil weg, Bass-Dröhnen, Formanten, Höhen gedämpft – alles linear
      s = fDc.run(s);
      s = fBoom.run(s);
      if (ratOn) {
        // Scheppern: Bassanteil weich begrenzt (ergibt Oberwellen, wie ein scheppernder Auspuff / Karosserie), auf die Hüllkurve
        // normiert, damit es bei jeder Lautstärke gleich rau klingt; nur die Oberwellen (> 170 Hz) kommen dazu
        ratLp += (s - ratLp) * kRatLp;
        a = ratLp < 0 ? -ratLp : ratLp; ratEnv += (a - ratEnv) * (a > ratEnv ? 0.01 : 0.0004);
        e = ratLp / (ratEnv + 1e-4) * 1.8; e = e / (1 + 0.6 * (e < 0 ? -e : e));
        s += fRat2.run(fRat.run(e * (ratEnv + 1e-4))) * ratMix * 1.6;
      }
      if (nF > 0) { s = F[0].run(s); if (nF > 1) { s = F[1].run(s); if (nF > 2) s = F[2].run(s); } }
      s = fCab.run(s); if (useMid) s = fCab2.run(s);
      if (useTop) s = fTop.run(s);
      s = fG.run(s);
      levLp += (s - levLp) * kLev; a = s - levLp; sq += a * a + 0.08 * s * s;
      if (useBass) s = fBass.run(s);
      if (useSub) s = fSub.run(s);
      amp += ampStep;
      s *= amp;
      if (s !== s) { s = 0; bad = true; }
      fx = 0; send = s;
      if (wAmp > 0 || bovLev > 0 || bgEnv > 0.002 || dsgOn) {
        // Zusatzklänge. Turbo: Pfeifton mit Unruhe und Strömungsrauschen im selben Band; Ablassen = hochpassgefiltertes Rauschen
        wJit += (white - wJit) * 0.004;
        wPhase += wInc * (1 + 0.35 * wJit); if (wPhase > TWO_PI) wPhase -= TWO_PI;
        if (wAmp > 0) fx = wAmp * (Math.sin(wPhase) + 1.1 * fWh.run(white));
        fx += bovLev * (white - nz1);
        if (dsgOn) { fx += dBuf[k]; s *= 1 - 0.5 * (dsgLev > 0.5 ? 1 : dsgLev * 2); }
        if (bgEnv > 0.002) {
          // Knall: Rauschstoß in zwei Bändern und tiefer Schlag; der Rest wird dafür kurz zurückgenommen
          bgPh += TWO_PI * (bgF * (0.75 + 0.4 * bgEnv)) / this.sr; if (bgPh > TWO_PI) bgPh -= TWO_PI;
          a = bgEnv > 1 ? 1 : bgEnv;
          e = white * a; e = fPop1.run(e) * 2.6 + fPop2.run(e) * 1.5 + 0.07 * e * a;
          a = fxV * (e * 0.8 + 0.42 * a * Math.sin(bgPh));
          fx += a; send += a * 1.5;
          s *= 1 - 0.4 * (bgEnv > 1 ? 1 : bgEnv);
          bgEnv *= bgK;
        }
      }
      room.run(send);
      s += fx + room.mono * roomMix; l = room.side * roomMix * sideOn;
      if (prOn) {
        s = fProt.run(s); if (cen) s = fProt2.run(s);
        prL1 += (s - prL1) * kPr; prL2 += (prL1 - prL2) * kPr;
        a = prL2 < 0 ? -prL2 : prL2; prEnv += (a - prEnv) * (a > prEnv ? prA : prR);
        e = prEnv > prLow ? prLow / prEnv : 1; prG += (e - prG) * (e < prG ? prA : prR);
        s -= prL2 * (1 - prG);
      }
      prTop += (prTopT - prTop) * prS;
      lim.run(s + l, s - l, prTop);
      a = lim.outL; out[o++] = a; if (a < 0) a = -a; if (a > peak) peak = a;
      a = lim.outR; out[o++] = a; if (a < 0) a = -a; if (a > peak) peak = a;
    }
    this.preSq += sq; this.preN += n; this.satEnv = satEnv; this.inPrev = inPrev; this.yLast = yLast; this.wJit = wJit; this.levLp = levLp;
    this.prL1 = prL1; this.prL2 = prL2; this.prEnv = prEnv; this.prG = prG; this.prTop = prTop;
    this.ratLp = ratLp; this.ratEnv = ratEnv; this.wPhase = wPhase; this.bgEnv = bgEnv; this.bgPh = bgPh;
    this.phase = phase; this.dist = dist; this.next = next; this.bump = bump;
    this.nz1 = nz1; this.nz2 = nz2;
    this.vib1 = vib1; this.vib2 = vib2;
    this.hLp0 = hLp0; this.hLp1 = hLp1; this.pLp = pLp; this.pLp2 = pLp2; this.cLp = cLp; this.radLp = radLp; this.yPrev = yPrev;
    this.amp = amp; this.seed = seed;
    if (bad || pLp !== pLp || cLp !== cLp) this._reset();
    return peak;
  };

  // ---------------------------------------------------------------------------
  // Audio-Schleife Elektro (PolyBLEP-Sägezähne + Sub-Sinus, danach dieselbe Innenraum-Kette)
  // ---------------------------------------------------------------------------
  /** Füllt `out` (Float32Array, Stereo interleaved) mit Samples in [-1, 1]; gibt den Spitzenwert zurück. */
  Synth.prototype.render = function (out, frames) {
    var peak = 0, i = 0, n, pk;
    while (i < frames) {
      if (this.cnt <= 0) { this._control(); this.cnt = CR; }
      n = frames - i < this.cnt ? frames - i : this.cnt;
      if (this.amp === 0 && this.ampStep === 0) {
        for (var z = i * 2, end = (i + n) * 2; z < end; z++) out[z] = 0;
      } else {
        pk = this._blockComb(out, i, n);
        if (pk > peak) peak = pk;
      }
      i += n; this.cnt -= n;
    }
    return peak;
  };

  Synth.Biquad = Biquad;
  return Synth;
});
