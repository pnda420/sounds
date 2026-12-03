'use strict';
/*
 * Simulator: einfaches Fahrmodell (Motor, 8-Gang-Automatik, Fahrwiderstand). Es soll glaubhafte Signale liefern, kein
 * bestimmtes Auto nachbilden. Leerlauf, Abregeldrehzahl und Drehmoment kommen aus den Einstellungen der App.
 */
const RATIO = [0, 4.71, 3.14, 2.11, 1.67, 1.29, 1.0, 0.84, 0.67];
const WHEEL = 1.98, MASS = 1650, SHIFT_S = 0.22;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

// Fahrprogramme: [Sekunden, Gas, Bremse]
const PROGRAMS = {
  full: { stage: 'D', steps: [[1.5, 0, 0.5], [13, 1, 0], [3.5, 0, 0], [3, 0.3, 0], [4, 0, 0.5], [2, 0, 0.6]] },
  city: { stage: 'D', steps: [[2, 0, 0.5], [6, 0.35, 0], [4, 0.12, 0], [3, 0, 0], [3, 0.5, 0], [5, 0.14, 0], [5, 0, 0.35], [2, 0, 0.6]] },
  revs: { stage: 'P', steps: [[1.5, 0, 0], [0.35, 1, 0], [1.6, 0, 0], [0.35, 1, 0], [1.2, 0, 0], [0.8, 1, 0], [3, 0, 0], [0.2, 0.8, 0], [0.5, 0, 0], [0.2, 0.8, 0], [0.5, 0, 0], [0.2, 0.8, 0], [2, 0, 0]] }
};

class Vehicle {
  constructor() {
    this.idle = 800; this.red = 4800; this.tmax = 400;
    this.on = true; this.stage = 'D'; this.manual = false; this.mode = 'COMFORT';
    this.throttle = 0; this.brake = 0;          // Eingaben
    this.gear = 1; this.rpm = 800; this.v = 0; this.torque = 0; this.pedal = 0;
    this.bench = null;                          // { rpm, load }: Prüfstand
    this.shift = null; this.shiftAt = 0; this.cut = 0; this.t = 0; this.prog = null; this.crank = 0;
  }

  _final() { return 2.8 * this.red / 4800; }
  _wheelRpm(g, v) { return (v / 3.6) / WHEEL * 60 * RATIO[g] * this._final(); }

  start(on) { if (on && !this.on) this.crank = 0.6; this.on = on; this.prog = null; }

  program(id) {
    const p = PROGRAMS[id];
    this.prog = p ? { id, i: 0, left: p.steps[0][0] } : null;
    if (!p) return;
    this.stage = p.stage; this.bench = null; this.manual = false;
    if (!this.on) this.start(true);
    this.prog = { id, i: 0, left: p.steps[0][0] };
  }

  setGear(g) {
    g = clamp(g, 1, 8);
    if (g === this.gear) return;
    if (this.bench) { this.gear = g; return; }
    if (this.shift || this.stage !== 'D') return;
    if (g < this.gear && this._wheelRpm(g, this.v) > this.red) return;
    this.shift = { from: this.gear, to: g, t: 0, rpm0: this.rpm }; this.gear = g; this.shiftAt = this.t;
  }

  _full(rpm) {
    const x = rpm / this.red, up = clamp(0.35 + x / 0.36 * 0.65, 0, 1), down = x > 0.65 ? 1 - (x - 0.65) * 0.9 : 1;
    return this.tmax * up * down;
  }

  step(dt) {
    this.t += dt;
    let gas = this.throttle, brake = this.brake;
    if (this.prog) {
      const steps = PROGRAMS[this.prog.id].steps;
      this.prog.left -= dt;
      if (this.prog.left <= 0) { this.prog.i++; if (this.prog.i < steps.length) this.prog.left = steps[this.prog.i][0]; else this.prog = null; }
      if (this.prog) { gas = steps[this.prog.i][1]; brake = steps[this.prog.i][2]; }
    }
    this.pedal = gas;
    if (this.bench) {
      this.rpm += (this.bench.rpm - this.rpm) * Math.min(1, dt * 12) + (this.bench.rpm > 300 ? (Math.random() - 0.5) * 4 : 0);
      this.rpm = Math.max(0, this.rpm);
      this.torque = (this.bench.load > 0.01 ? this.bench.load * this.tmax : -30) + (Math.random() - 0.5) * 2;
      this.pedal = this.bench.load;
      this.v = this.rpm / this._wheelRpm(this.gear, 1);
      return;
    }
    const drag = (12 + this.rpm * 0.009) * this.tmax / 400;
    let want = 0;
    if (this.on && this.crank <= 0) {
      want = gas * this._full(this.rpm) - (1 - gas) * drag;
      if (this.rpm >= this.red) this.cut = 0.07;                 // Abregeln
      if (this.cut > 0) { this.cut -= dt; want = -drag; }
    }
    // Leerlauf: der Motor hält sich selbst; das Moment rauscht wie im Auto (sonst gälte es als veraltet)
    if (this.on && gas < 0.02 && this.rpm < this.idle + 150) want = 12;
    want += (Math.random() - 0.5) * 12;
    if (this.shift) want *= this.shift.to > this.shift.from ? 0.15 : 0.3;
    this.torque += (want - this.torque) * Math.min(1, dt * (want < this.torque ? 18 : 7));

    let force = 0;
    if (!this.on) { this.rpm = Math.max(0, this.rpm - 1800 * dt); this.torque = 0; }
    else if (this.crank > 0) {
      this.crank -= dt; this.rpm = this.crank > 0 ? 220 + Math.random() * 40 : this.idle * 1.35; this.torque = 0;
    } else if (this.stage !== 'D') this._free(dt, gas, drag);
    else force = this._drive(dt, gas);
    if (this.stage === 'P') brake = 1;
    const roll = this.v > 0.1 ? 200 + 0.42 * Math.pow(this.v / 3.6, 2) : 0;
    this.v = Math.max(0, this.v + (force - roll - brake * 14000) / MASS * dt * 3.6);
    if (this.v <= 0.2 && brake > 0.05) this.v = 0;
    if (this.on && this.crank <= 0) this.rpm += (Math.random() - 0.5) * 6;
    this.rpm = clamp(this.rpm, 0, this.red + 60);
    if (this.on && this.stage === 'D' && !this.shift) this._gearbox(gas);
  }

  /** Motor ohne Kraftschluss (P, N). */
  _free(dt, gas, drag) {
    const t = gas > 0.02 && this.cut <= 0 ? this.torque : -drag * 1.6;
    this.rpm += t / 0.2 * 9.55 * dt * 0.4;
    if (this.rpm < this.idle) this.rpm += (this.idle - this.rpm) * Math.min(1, dt * 15);
  }

  /** Motor am Getriebe: Drehzahl und Antriebskraft (N). */
  _drive(dt, gas) {
    // Wandler: beim Anfahren dreht der Motor über der Raddrehzahl
    const coupled = this._wheelRpm(this.gear, this.v), slip = this.idle + gas * (this.red - this.idle) * 0.32;
    const target = Math.max(coupled, this.gear === 1 ? slip : this.idle);
    if (this.shift) {
      this.shift.t += dt;
      const x = clamp(this.shift.t / SHIFT_S, 0, 1), k = x * x * (3 - 2 * x);
      this.rpm = this.shift.rpm0 + (target - this.shift.rpm0) * k;
      if (x >= 1) this.shift = null;
    } else this.rpm += (Math.max(target, this.idle * 0.95) - this.rpm) * Math.min(1, dt * (coupled < target ? 5 : 14));
    const boost = this.gear === 1 && coupled < slip ? 1.4 : 1;
    let t = this.torque;
    if (coupled < this.idle) t = Math.max(0, t);                 // im Leerlauf keine Motorbremse
    if (this.v < 7 && gas < 0.02) t += 25;                       // Kriechen
    return clamp(t * boost * RATIO[this.gear] * this._final() * 0.9 / (WHEEL / 2 / Math.PI), -9000, 9500);
  }

  _gearbox(gas) {
    const since = this.t - this.shiftAt, g = this.gear, r = this._wheelRpm(g, this.v), span = this.red - this.idle;
    if (this.manual) {
      if (g > 1 && r < this.idle + 50 && since > 0.6) this.setGear(g - 1);
      return;
    }
    const sport = /SPORT/.test(this.mode) ? 0.12 : 0;
    const up = this.idle + span * clamp(0.22 + sport + gas * 0.74, 0, 0.95);
    if (g < 8 && r > up && since > 0.7) this.setGear(g + 1);
    else if (g > 1 && since > 0.9) {
      const dn = this.idle + span * clamp(0.06 + sport * 0.6 + gas * 0.36, 0, 0.5);
      if (r < dn && this._wheelRpm(g - 1, this.v) < up * 0.96) this.setGear(g - 1);
    }
  }
}
module.exports = Vehicle;
