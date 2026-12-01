/*
 * TomWrks Sound – Sound-Profile (für synth.js Version 2)
 *
 * Gemeinsame Datei für App und Audio-Dienst (Node 8): hier für die Synthese, in der App für Namen und Auswahl. Nur ES2017-Syntax.
 *
 * Felder eines Profils:
 *   layout       Zündereignisse [Kurbelwinkel im 720°-Zyklus, Bank 0/1] in Zündfolge
 *   displacement Hubraum in Litern (Impulsgröße, Klangfülle)
 *   idleRpm / maxRpm  virtueller Drehzahlbereich; echte Leerlauf- bis Abregeldrehzahl wird darauf
 *                abgebildet. Bewusst nur leicht gestreckt: zu hohe virtuelle Drehzahl = zu hoher Ton.
 *   blowdown     Vorauslass-Fenster in Grad (Benziner ~62): bestimmt die Impulsbreite
 *   flowExp      wie stark der Impuls mit der Drehzahl lauter wird (0.4 sanft … 1 physikalisch)
 *   headerM / headerRatio / headerSpread  Krümmerlänge (m), Verhältnis Bank 2, Streuung je Zylinder (m)
 *   pipeM / pipeFb / pipeLp   Hauptrohr: Länge (m), Reflexion am offenen Ende, Dämpfung (Hz)
 *   chamberM / chamberFb      Schalldämpferkammer
 *   mufflerHz / mufflerQ      Tiefpass des Schalldämpfers (öffnet mit Last etwas, wie eine Klappe)
 *   rasp        Rauschanteil im Impuls unter Last (nur ein Hauch Textur, sonst klingt es nach Rauschen)
 *   unev        Zylinder-Ungleichheit unter Last (Halbordnungen, "Brummen")
 *   variance    Zyklus-Streuung (Leerlauf-Lebendigkeit)
 *   cabinHz / boomHz / boomDb / midDb  Innenraum: Tiefpass, Dröhn-Anhebung, Mitten
 *   drive       leichte Sättigung des Auspuffs (1 = kaum, 2 = kernig)
 *   sharp / steep   Härte der Impulse (1 weich, 0,3 hart) und Aufsteilung der Druckwelle im Rohr unter Last (Sägen)
 *   bankMix     Pegel der zweiten Zylinderbank: 1 = beide gleich (glatt, singt), kleiner = Halbordnungen (rau; Cross-Plane-V8: Blubbern)
 *   open        Anteil am Schalldämpfer vorbei
 *   induct      Ansaugton [Stärke, Resonanz Hz, Resonanz Hz] (Sauger)
 *   forms       Formanten [[Hz, Güte, dB], ...], höchstens drei
 *   room        Anteil Nachhall
 *   lope / gurgle   Wackeln im Leerlauf (scharfe Nockenwelle) / unregelmäßiges Gurgeln im Schub
 *   exhaust / bark / vib / vibHz  Innenraum-Mischung: Auspuffanteil, dessen "Bellen" (Ableitung),
 *               Körperschall (tiefpassgefilterte Zündimpulse über Motorlager und Karosserie) und dessen Grenzfrequenz
 *   turbo / whistleHz  Lader: Stärke des Pfeifens und Ablassens (0 = keiner), Pfeifton bei vollem Ladedruck in Hz
 *   backfire    Stärke der Fehlzündungen im Schub und beim Schalten (0 = keine)
 *   rattle      Scheppern: hart begrenzter Bass erzeugt Oberwellen (0 = nichts)
 *   topDb       so viel kräftiger wird der Ton (200–600 Hz) zur Höchstdrehzahl hin (Standard 3 dB)
 *   gain        Pegelabgleich: macht Vollgas in der Mitte des Drehzahlbands bei allen Profilen gleich laut (kit/tools/tomwrks_calibrate.js --gain)
 *   Die Kennungen (id) bleiben bei Umbenennungen gleich: Sie stehen in den gespeicherten Einstellungen.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TomwrksProfiles = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Zündfolgen (Kurbelwinkel im 720°-Zyklus, Bank für die Krümmergruppe)
  var I6 = [[0, 0], [120, 1], [240, 0], [360, 1], [480, 0], [600, 1]];            // 1-5-3-6-2-4, Krümmer 1-3 / 4-6
  var I4 = [[0, 0], [180, 1], [360, 0], [540, 1]];                                // 1-3-4-2, 4-2-1-Krümmer
  var V8X = [[0, 0], [90, 1], [180, 1], [270, 0], [360, 1], [450, 0], [540, 0], [630, 1]]; // Cross-Plane 1-8-4-3-6-5-7-2
  var V10 = [[0, 0], [72, 1], [144, 0], [216, 1], [288, 0], [360, 1], [432, 0], [504, 1], [576, 0], [648, 1]];

  var I5 = [[0, 0], [144, 1], [288, 0], [432, 1], [576, 0]];                    // 1-2-4-5-3, 144° Abstand
  var F6 = [[0, 0], [120, 1], [240, 0], [360, 1], [480, 0], [600, 1]];            // Boxer 1-6-2-4-3-5, Bänke im Wechsel
  var V12 = [0, 60, 120, 180, 240, 300, 360, 420, 480, 540, 600, 660].map(function (w, i) { return [w, i % 2]; }); // 1-12-5-8-3-10-6-7-2-11-4-9
  var B58 = [[0, 0], [120, 1], [240, 0], [360, 1], [480, 0], [600, 1]];           // Zündfolge 1-5-3-6-2-4; Twin-Scroll: Zylinder 1-3-2 / 5-6-4 je ein Abgasstrang
  var B4 = [[0, 0], [180, 1], [360, 1], [540, 0]];                                // Boxer 1-3-2-4, ungleiche Krümmer je Seite

  // Abgeglichen mit Aufnahmen (Ordnungsspektren, siehe README): V12 fast nur 6/12/18, V10 5/10/15, Cross-Plane-V8 4/8 mit
  // 1,5/2,5/5,5/6,5. Wie stark die halben Ordnungen sind, bestimmen bankMix, headerRatio (Bänke) und unev, headerSpread (Zylinder).
  var LIST = [
    {
      // EXPERIMENTAL: 8,4 l Cross-Plane mit Kompressor, dreht bis 9000, offene Anlage, Dauerfeuer im Schub
      id: 'xtreme', name: 'XTREME', desc: 'Experimentell: ultratief, dreht irre hoch, pfeift, Flammen',
      layout: V8X, displacement: 8.4, idleRpm: 700, maxRpm: 9000, blowdown: 70, flowExp: 0.5,
      headerM: 0.6, headerRatio: 1.45, headerSpread: 0.06, bankMix: 0.5,
      pipeM: 1.9, pipeLp: 4200, chamberM: 0.26, mufflerHz: 2400, mufflerQ: 0.9, open: 0.6,
      sharp: 0.36, steep: 1.2, unev: 0.12, variance: 1.2, idleRip: 1.4, lope: 0.5, gurgle: 0.5,
      forms: [[95, 1.0, 4], [480, 1.1, 3], [1500, 1.2, 3]],
      boomHz: 55, boomDb: 7, drive: 1.8, rasp: 0.05, pipeFb: 0.36, chamberFb: 0.2, cabinHz: 3800, exhaust: 1.0, bark: 1.3, vib: 0.5, vibHz: 90, topDb: 4, room: 0.2, gain: 4.06,
      turbo: 1.3, whistleHz: 3400, backfire: 1.6, rattle: 0.4
    },
    {
      // Moderner Zweiliter-Turbo: Ordnungen 2/4/6, kernig statt brummig
      id: 'turbo4', name: 'Power Four', desc: 'Kräftiger Vierzylinder, kernig und straff',
      layout: I4, displacement: 2.2, idleRpm: 800, maxRpm: 6200, blowdown: 62, flowExp: 0.7,
      headerM: 0.5, headerRatio: 1.12, headerSpread: 0.08, bankMix: 0.8,
      pipeM: 2.7, pipeLp: 3000, chamberM: 0.34, mufflerHz: 1500, mufflerQ: 0.9, open: 0.22,
      sharp: 0.46, steep: 0.8, unev: 0.28, variance: 0.8, idleRip: 0.7, gurgle: 0.3,
      forms: [[170, 1.2, 3], [560, 1.2, 4], [1300, 1.4, 2]],
      boomHz: 85, boomDb: 4, drive: 1.3, rasp: 0.02, pipeFb: 0.36, chamberFb: 0.24, cabinHz: 2600, exhaust: 0.95, bark: 0.95, vib: 0.4, vibHz: 130, topDb: 3, room: 0.15, gain: 5.92
    },
    {
      // Reihensechser 2JZ mit großem Einzellader: 3/6/9 sauber, rauchig, dreht frei hoch
      id: 'supra', name: 'Supra', desc: 'Reihensechser: seidig, rauchig, dreht frei hoch',
      layout: I6, displacement: 3.0, idleRpm: 800, maxRpm: 6500, blowdown: 64, flowExp: 0.6,
      headerM: 0.75, headerRatio: 1.03, headerSpread: 0.02, bankMix: 0.94,
      pipeM: 2.3, pipeLp: 3600, chamberM: 0.28, mufflerHz: 2000, mufflerQ: 0.9, open: 0.4,
      sharp: 0.4, steep: 1.0, unev: 0.1, variance: 0.8, gurgle: 0.3,
      forms: [[400, 0.9, 5], [900, 1.2, 5], [1700, 1.4, 3]],
      boomHz: 85, boomDb: 2, drive: 1.2, rasp: 0.018, pipeFb: 0.38, chamberFb: 0.18, cabinHz: 3200, exhaust: 0.95, bark: 1.4, vib: 0.2, vibHz: 140, topDb: 3, room: 0.18, gain: 4.24,
      turbo: 0.8, whistleHz: 2700, backfire: 0.4
    },
    {
      // BMW-Reihensechser 3.0 Turbo (B58): rauer als der Supra und mit mehr Bass – Twin-Scroll-Stränge verschieden lang
      // (Halbordnungen = Brummen), mehr Körperschall und Tiefton, kräftiges Bellen unter Last
      id: 'b58', name: 'B58', desc: 'BMW-Reihensechser 3.0: rau, bassig, bellt unter Last',
      layout: B58, displacement: 3.0, idleRpm: 780, maxRpm: 6500, blowdown: 64, flowExp: 0.6,
      headerM: 0.6, headerRatio: 1.1, headerSpread: 0.07, bankMix: 0.86,
      pipeM: 3.1, pipeLp: 2600, chamberM: 0.4, mufflerHz: 1450, mufflerQ: 0.9, open: 0.16,
      sharp: 0.6, steep: 0.7, unev: 0.22, variance: 0.8, gurgle: 0.35,
      forms: [[150, 1.1, 2], [420, 1.0, 4], [1000, 1.2, 3]],
      boomHz: 72, boomDb: 6, drive: 1.4, rasp: 0.024, pipeFb: 0.32, chamberFb: 0.24, cabinHz: 2300, exhaust: 0.9, bark: 1.1, vib: 0.7, vibHz: 120, topDb: 4, room: 0.15, gain: 9.15,
      turbo: 0.7, whistleHz: 2300, backfire: 0.45, rattle: 0.15
    },
    {
      // B58 ohne Schalldämpfer: offen, hart, heiser, mit Lader-Pfeifen und Fehlzündungen
      id: 'b58x', name: 'B58 Brutal', desc: 'Offene Anlage: heiser, pfeift, knallt, scheppert',
      layout: B58, displacement: 3.0, idleRpm: 800, maxRpm: 7000, blowdown: 66, flowExp: 0.7,
      headerM: 0.5, headerRatio: 1.16, headerSpread: 0.09, bankMix: 0.78,
      pipeM: 2.2, pipeLp: 4000, chamberM: 0.3, mufflerHz: 2400, mufflerQ: 0.9, open: 0.6,
      sharp: 0.38, steep: 1.2, unev: 0.26, variance: 1.0, idleRip: 1.2, gurgle: 0.5,
      forms: [[120, 1.0, 3], [520, 1.1, 4], [1500, 1.2, 4]],
      boomHz: 66, boomDb: 6, drive: 1.9, rasp: 0.045, pipeFb: 0.36, chamberFb: 0.2, cabinHz: 3600, exhaust: 1.0, bark: 1.2, vib: 0.6, vibHz: 110, topDb: 4, room: 0.2, gain: 4.09,
      turbo: 1.0, whistleHz: 2600, backfire: 1.0, rattle: 0.45
    },
    {
      // Vierzylinder-Boxer mit ungleich langen Krümmern: die Impulse einer Bank kommen deutlich später an = das Grummeln
      id: 'boxer', name: 'Flat Four', desc: 'Grummelnd, ungleiche Krümmer',
      layout: B4, displacement: 2.5, idleRpm: 780, maxRpm: 6400, blowdown: 62, flowExp: 0.55,
      headerM: 0.55, headerRatio: 1.8, headerSpread: 0.08, bankMix: 0.72,
      pipeM: 2.9, pipeLp: 2400, chamberM: 0.38, mufflerHz: 1250, mufflerQ: 0.95, open: 0.2,
      sharp: 1.0, steep: 0.3, unev: 0.2, variance: 0.6, gurgle: 0.4,
      forms: [[110, 1.2, 3], [300, 1.2, 4]],
      boomHz: 75, boomDb: 5, drive: 1.3, rasp: 0.02, pipeFb: 0.34, chamberFb: 0.26, cabinHz: 1750, exhaust: 0.9, bark: 0.75, vib: 0.5, vibHz: 120, topDb: 3, room: 0.15, gain: 11.5,
      turbo: 0.5, whistleHz: 2000, backfire: 0.35
    },
    {
      // Sechszylinder-Boxer, Sauger: Bänke wechseln sich ab (1,5/4,5 neben 3/6), kurze Anlage, heiser-metallisch, Ansaugröhren
      id: 'boxer6', name: 'Flat Six', desc: 'Sechszylinder-Boxer: kehlig, metallisch, schreit oben heraus',
      layout: F6, displacement: 4.0, idleRpm: 800, maxRpm: 8600, blowdown: 60, flowExp: 0.5,
      headerM: 0.5, headerRatio: 1.14, headerSpread: 0.04, bankMix: 0.74,
      pipeM: 1.5, pipeLp: 4500, chamberM: 0.2, mufflerHz: 2600, mufflerQ: 1.0, open: 0.42,
      sharp: 0.34, steep: 1.0, unev: 0.12, variance: 0.7, gurgle: 0.4,
      induct: [0.55, 430, 980], forms: [[330, 1.4, 3], [950, 1.6, 5], [2100, 1.5, 3]],
      boomHz: 80, boomDb: 1, drive: 1.3, rasp: 0.03, pipeFb: 0.42, chamberFb: 0.2, cabinHz: 3200, exhaust: 0.95, bark: 1.2, vib: 0.2, vibHz: 130, topDb: 2, room: 0.18, gain: 3.62
    },
    {
      // Fünfzylinder-Turbo: 2,5/5/7,5, ungleiche Zylinder (1-2-4-5-3) geben das Trällern; Anti-Lag-Knaller
      id: 'turbo5', name: 'Rally Five', desc: 'Fünfzylinder: trällernd, rau und kehlig',
      layout: I5, displacement: 2.5, idleRpm: 800, maxRpm: 7200, blowdown: 64, flowExp: 0.6,
      headerM: 0.62, headerRatio: 1.2, headerSpread: 0.1, bankMix: 0.8,
      pipeM: 2.4, pipeLp: 3400, chamberM: 0.3, mufflerHz: 1900, mufflerQ: 1.0, open: 0.38,
      sharp: 0.4, steep: 1.0, unev: 0.3, variance: 0.8, gurgle: 0.45,
      forms: [[210, 1.3, 2], [640, 1.6, 5], [1450, 1.4, 3]],
      boomHz: 85, boomDb: 2, drive: 1.5, rasp: 0.03, pipeFb: 0.38, chamberFb: 0.2, cabinHz: 3000, exhaust: 0.95, bark: 1.1, vib: 0.25, vibHz: 135, topDb: 3, room: 0.17, gain: 6.17,
      turbo: 0.9, whistleHz: 2400, backfire: 0.6
    },
    {
      // Cross-Plane-V8 mit getrennten Auspuffsträngen: eine Seite ist näher, also lauter – erst dadurch blubbert es
      id: 'v8', name: 'Muscle V8', desc: 'Tiefes Blubbern, wackelt im Leerlauf, brüllt unter Last',
      layout: V8X, displacement: 5.7, idleRpm: 620, maxRpm: 6200, blowdown: 64, flowExp: 0.5,
      headerM: 0.85, headerRatio: 1.35, headerSpread: 0.03, bankMix: 0.56,
      pipeM: 2.4, pipeLp: 2800, chamberM: 0.4, mufflerHz: 1300, mufflerQ: 0.95, open: 0.22,
      sharp: 0.5, steep: 0.6, unev: 0.08, variance: 1.1, idleRip: 1.2, lope: 0.4, gurgle: 0.5,
      forms: [[95, 1.1, 3], [230, 1.2, 3], [620, 1.2, 2]],
      boomHz: 65, boomDb: 4, drive: 1.3, rasp: 0.02, pipeFb: 0.36, chamberFb: 0.26, cabinHz: 1900, exhaust: 1.0, bark: 0.9, vib: 0.35, vibHz: 105, topDb: 2, room: 0.16, gain: 8.25
    },
    {
      // Großer Cross-Plane-V8 mit offenen Sidepipes: hart, donnernd, scharfe Nockenwelle, Fehlzündungen
      id: 'v8x', name: 'V8 Brutal', desc: 'Offene Anlage: donnernd, knallt, scheppert',
      layout: V8X, displacement: 7.0, idleRpm: 700, maxRpm: 6800, blowdown: 70, flowExp: 0.55,
      headerM: 0.95, headerRatio: 1.22, headerSpread: 0.05, bankMix: 0.45,
      pipeM: 1.3, pipeLp: 4200, chamberM: 0.22, mufflerHz: 2400, mufflerQ: 0.8, open: 0.75,
      sharp: 0.36, steep: 1.0, unev: 0.1, variance: 0.9, idleRip: 1.6, lope: 0.7, gurgle: 0.6,
      forms: [[80, 1.0, 4], [420, 1.1, 3], [1250, 1.1, 4]],
      boomHz: 60, boomDb: 5, drive: 1.9, rasp: 0.05, pipeFb: 0.4, chamberFb: 0.15, cabinHz: 3200, exhaust: 1.0, bark: 1.1, vib: 0.4, vibHz: 100, topDb: 2, room: 0.22, gain: 4.32,
      backfire: 1.0, rattle: 0.4
    },
    {
      // V10-Sauger: 5/10/15, etwas Bankunterschied (2,5/7,5) macht ihn rau statt glatt, hohe Drehzahl, Ansaugröhren
      id: 'v10', name: 'Track V10', desc: 'Rennsound: heiser, dreht hoch, schreit',
      layout: V10, displacement: 5.2, idleRpm: 900, maxRpm: 8600, blowdown: 60, flowExp: 0.5,
      headerM: 0.5, headerRatio: 1.05, headerSpread: 0.02, bankMix: 0.8,
      pipeM: 1.7, pipeLp: 4500, chamberM: 0.22, mufflerHz: 2800, mufflerQ: 0.9, open: 0.5,
      sharp: 0.3, steep: 1.2, unev: 0.1, variance: 0.9, gurgle: 0.45,
      induct: [0.4, 380, 900], forms: [[300, 1.2, 2], [760, 1.4, 4], [1800, 1.4, 2]],
      boomHz: 80, boomDb: 0, drive: 1.5, rasp: 0.034, pipeFb: 0.4, chamberFb: 0.16, cabinHz: 2900, exhaust: 1.0, bark: 1.2, vib: 0.12, vibHz: 150, topDb: 1, room: 0.2, gain: 5.23
    },
    {
      // V12-Sauger: zwei völlig gleiche Reihensechser, alle 60° eine Zündung. Fast nur 6/12/18 – der singende Ton. Wenig Bass.
      id: 'v12', name: 'Grand V12', desc: 'Singt: seidig im Keller, Opernstimme oben heraus',
      layout: V12, displacement: 6.3, idleRpm: 800, maxRpm: 8400, blowdown: 58, flowExp: 0.45,
      headerM: 0.62, headerRatio: 1.0, headerSpread: 0.006, bankMix: 0.97,
      pipeM: 1.55, pipeLp: 5000, chamberM: 0.2, mufflerHz: 2400, mufflerQ: 0.9, open: 0.35,
      sharp: 0.36, steep: 0.7, unev: 0.04, variance: 0.6, idleRip: 0.6, gurgle: 0.25,
      induct: [0.45, 520, 1150], forms: [[390, 1.3, 3], [980, 1.5, 4], [1800, 1.5, 2]],
      boomHz: 80, boomDb: 0, drive: 1.1, rasp: 0.026, pipeFb: 0.42, chamberFb: 0.16, cabinHz: 2700, exhaust: 1.0, bark: 1.0, vib: 0.06, vibHz: 150, topDb: 1, room: 0.22, gain: 10.2
    }
  ];

  // Eigener Sound: die Einstellungen (cfg.custom) ersetzen die Werte dieses Profils (siehe synth.js, applyCustom)
  var CUSTOM_LAYOUTS = { 4: I4, 5: I5, 6: I6, 8: V8X, 10: V10, 12: V12 };
  LIST.push({
    id: 'custom', name: 'Custom', desc: 'Dein Sound: Kachel antippen und einstellen',
    layout: I6, displacement: 3.0, idleRpm: 800, maxRpm: 6500, blowdown: 66, flowExp: 0.6,
    headerM: 0.5, headerRatio: 1.06, headerSpread: 0.04, bankMix: 0.88,
    pipeM: 2.1, pipeLp: 4000, chamberM: 0.28, mufflerHz: 2400, mufflerQ: 0.9, open: 0.5,
    sharp: 0.7, steep: 0.8, unev: 0.12, variance: 0.5, idleRip: 1.0, lope: 0.2, gurgle: 0.4,
    forms: [[480, 1.1, 3], [1300, 1.2, 3]],
    boomHz: 66, boomDb: 6, drive: 1.5, rasp: 0.03, pipeFb: 0.36, chamberFb: 0.2, cabinHz: 3400, exhaust: 1.0, bark: 1.1, vib: 0.4, vibHz: 110, topDb: 3, room: 0.18, gain: 8.11,
    turbo: 0.5, whistleHz: 2600, backfire: 0.5, rattle: 0.2
  });

  // Künstliche Klänge (kind 'electric'): voice = { lo, hi: Grundton in Hz bei Leerlauf / Höchstdrehzahl, step: Stufen je Oktave (Tonleiter),
  //   parts: [[Verhältnis, Pegel, Welle, mit Last]], trem: [Hz unten, Hz oben, Tiefe], noise, noiseHz, swell: Anstieg in s }
  var E1 = [[0, 0], [360, 1]];
  LIST.push(
    { id: 'cinema', name: 'Cinema', desc: 'Elektro: großes Kino, Blech und Chor schwellen an', kind: 'electric', layout: E1, displacement: 3, idleRpm: 800, maxRpm: 6000, boomHz: 70, boomDb: 4, cabinHz: 1700, drive: 1.6, gain: 3.13,
      voice: { lo: 41, hi: 110, swell: 0.35, parts: [[1, 0.5, 'brass', 1], [1.004, 0.4, 'brass', 1], [1.5, 0.2, 'brass', 1.5], [2, 0.3, 'saw'], [4, 0.12, 'sin', 1], [6, 0.07, 'sin', 1.5]], trem: [1, 5, 0.15] } },
    { id: 'ship', name: 'Raumschiff', desc: 'Elektro: schwebend, singt beim Beschleunigen', kind: 'electric', layout: E1, displacement: 3, idleRpm: 800, maxRpm: 6000, boomHz: 70, boomDb: 4, cabinHz: 1700, drive: 1.6, gain: 3.61,
      voice: { lo: 65, hi: 330, swell: 0.15, parts: [[1, 0.5, 'sin'], [1.012, 0.5, 'sin'], [0.5, 0.5, 'saw'], [1.5, 0.25, 'sin', 1.5], [2.01, 0.15, 'sin', 2]], trem: [3, 11, 0.35] } },
    { id: 'jet', name: 'Düsenjet', desc: 'Rauscht und heult wie eine Turbine', kind: 'electric', layout: E1, displacement: 3, idleRpm: 800, maxRpm: 6000, boomHz: 70, boomDb: 4, cabinHz: 1700, drive: 1.6, gain: 5.45,
      voice: { lo: 90, hi: 420, swell: 0.4, parts: [[1, 0.3, 'sin'], [2.03, 0.15, 'sin', 1], [0.25, 0.4, 'saw']], noise: 0.9, noiseHz: 600 } },
    { id: 'arcade', name: '8-Bit', desc: 'Spielhalle: die Drehzahl als Tonleiter', kind: 'electric', layout: E1, displacement: 3, idleRpm: 800, maxRpm: 6000, boomHz: 70, boomDb: 4, cabinHz: 1700, drive: 1.6, gain: 4.62,
      voice: { lo: 65, hi: 392, step: 12, parts: [[1, 0.6, 'sq'], [0.5, 0.35, 'sq'], [2, 0.15, 'sq', 1]], trem: [8, 16, 0.4] } },
    { id: 'orgel', name: 'Orgel', desc: 'Kirchenorgel mit vollem Werk', kind: 'electric', layout: E1, displacement: 3, idleRpm: 800, maxRpm: 6000, boomHz: 70, boomDb: 4, cabinHz: 1700, drive: 1.6, gain: 4.23,
      voice: { lo: 55, hi: 220, step: 12, swell: 0.12, parts: [[1, 0.5, 'organ'], [0.5, 0.4, 'sin'], [1.4983, 0.25, 'organ', 1], [2, 0.25, 'organ', 1], [1.2599, 0.18, 'organ', 1]], trem: [5, 6, 0.1] } },
    { id: 'furz', name: 'Furzmobil', desc: 'Flattert, knattert, peinlich', kind: 'electric', layout: E1, displacement: 3, idleRpm: 800, maxRpm: 6000, boomHz: 70, boomDb: 4, cabinHz: 1700, drive: 1.6, gain: 8.7,
      voice: { lo: 48, hi: 130, parts: [[1, 0.7, 'brass'], [1.07, 0.4, 'brass'], [0.5, 0.3, 'sq']], trem: [13, 34, 0.65], noise: 0.35, noiseHz: 350 } },
    { id: 'kater', name: 'Kater', desc: 'Schnurrt im Leerlauf, faucht beim Gasgeben', kind: 'electric', layout: E1, displacement: 3, idleRpm: 800, maxRpm: 6000, boomHz: 70, boomDb: 4, cabinHz: 1700, drive: 1.6, gain: 7.97,
      voice: { lo: 26, hi: 75, swell: 0.08, parts: [[2, 0.5, 'brass'], [3.02, 0.25, 'saw', 1.5]], trem: [22, 38, 0.8], noise: 0.8, noiseHz: 500 } },
    { // Wankel: schnelle, gleichmäßige Zündungen, im Leerlauf ungleich (Brap)
      id: 'wankel', name: 'Wankel', desc: 'Brap im Leerlauf, sägt oben heraus',
      layout: [[0, 0], [180, 1], [360, 0], [540, 1]], displacement: 2.6, idleRpm: 1100, maxRpm: 9000, blowdown: 110, flowExp: 0.6,
      headerM: 0.4, headerRatio: 1.12, headerSpread: 0.02, bankMix: 0.86, pipeM: 1.6, pipeLp: 4500, chamberM: 0.22, mufflerHz: 2300, mufflerQ: 1.0, open: 0.65,
      sharp: 0.26, steep: 1.6, unev: 0.1, variance: 0.7, idleRip: 1.2, lope: 0.7, gurgle: 0.7, forms: [[280, 1.2, 2], [720, 1.6, 5], [1800, 1.5, 3]],
      boomHz: 85, boomDb: 1, drive: 2.0, rasp: 0.04, pipeFb: 0.44, chamberFb: 0.2, cabinHz: 3000, exhaust: 1, bark: 1.1, vib: 0.15, vibHz: 130, topDb: 2, room: 0.18, gain: 3.13 },
    { // Traktor: vier große Zylinder, sehr langsam, hartes Dieselnageln
      id: 'traktor', name: 'Traktor', desc: 'Vier große Zylinder, tuckert gemütlich',
      layout: [[0, 0], [180, 1], [360, 1], [540, 0]], displacement: 6.5, idleRpm: 700, maxRpm: 2600, blowdown: 60, flowExp: 0.4,
      headerM: 0.5, headerRatio: 1.2, headerSpread: 0.1, bankMix: 0.85, pipeM: 1.4, pipeLp: 2600, chamberM: 0.5, mufflerHz: 1000, mufflerQ: 1.1, open: 0.3, sharp: 1.6, steep: 0.2, unev: 0.1, variance: 0.3, idleRip: 1.4, gurgle: 0.3,
      forms: [[95, 1.3, 4], [330, 1.4, 4]],
      boomHz: 60, boomDb: 3, drive: 1.4, rasp: 0.03, pipeFb: 0.45, chamberFb: 0.35, cabinHz: 1300, exhaust: 1.0, bark: 0.9, vib: 0.5, vibHz: 110, topDb: 1, room: 0.12, gain: 5.9 }
  );

  var BY_ID = {};
  LIST.forEach(function (p, i) { p.index = i; BY_ID[p.id] = p; });

  return {
    // c: { cyl, disp, maxRpm, boomHz, boomDb, drive, rasp, bark, open (0..100), turbo, backfire, rattle, whistle }
    applyCustom: function (c) {
      var p = BY_ID.custom;
      if (!c) return p;
      function n(v, d, lo, hi) { v = +v; if (!isFinite(v)) v = d; return Math.max(lo, Math.min(hi, v)); }
      var cyl = n(c.cyl, 6, 4, 12);
      p._prep = null;      // Zylinder und Hubraum neu berechnen (synth.js, prepare)
      p.layout = CUSTOM_LAYOUTS[cyl] || I6;
      p.displacement = n(c.disp, 3, 0.8, 9);
      p.maxRpm = n(c.maxRpm, 6500, 3500, 10000);
      p.idleRpm = Math.min(900, p.maxRpm * 0.2);
      p.boomHz = n(c.boomHz, 66, 35, 120);
      p.boomDb = n(c.boomDb, 8, 0, 16);
      p.drive = 0.6 + n(c.drive, 2, 1, 4) * 0.55;
      p.rasp = n(c.rasp, 30, 0, 100) / 1000;
      p.bark = n(c.bark, 100, 0, 160) / 100;
      var open = n(c.open, 70, 0, 100) / 100;      // 0 = Schalldämpfer, 100 = offene Anlage
      p.pipeLp = 2300 + 2200 * open; p.mufflerHz = 1300 + 1500 * open; p.cabinHz = 2000 + 1900 * open; p.exhaust = 0.8 + 0.2 * open; p.open = 0.1 + 0.6 * open;
      p.sharp = 0.6 - 0.3 * open; p.steep = 0.4 + 0.9 * open;
      // V8 blubbert (Bänke verschieden laut), V10 und V12 singen (Bänke gleich)
      p.bankMix = cyl === 8 ? 0.42 : cyl >= 10 ? 0.92 : 0.8; p.headerRatio = cyl === 8 ? 1.35 : cyl >= 10 ? 1.02 : 1.16; p.unev = cyl >= 10 ? 0.03 : 0.15; p.headerSpread = cyl >= 10 ? 0.01 : 0.06;
      p.turbo = n(c.turbo, 50, 0, 160) / 100;
      p.whistleHz = n(c.whistle, 2600, 1200, 4000);
      p.backfire = n(c.backfire, 50, 0, 160) / 100;
      p.rattle = n(c.rattle, 50, 0, 150) / 200;
      return p;
    },
    DEFAULT: 'turbo4',
    list: LIST,
    ids: LIST.map(function (p) { return p.id; }),
    get: function (id) { return BY_ID[id] || BY_ID.turbo4; },
    next: function (id, step) {
      var i = (BY_ID[id] ? BY_ID[id].index : 0) + (step || 1);
      i = ((i % LIST.length) + LIST.length) % LIST.length;
      return LIST[i].id;
    }
  };
});
