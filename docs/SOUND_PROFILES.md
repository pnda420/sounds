# Soundprofile

Code: `tools/tomwrks-audiod/profiles.js` (identische Kopie in `apps/tomwrks_sound/profiles.js` – die Tests prüfen das),
Synthese `tools/tomwrks-audiod/synth.js`, optionale Aufnahme-Bank `tools/tomwrks-audiod/bank.js`.
Die **IDs** stehen in den gespeicherten Einstellungen und ändern sich nie (Umbenennungen nur über `name`).

## Wie ein Profil klingt (für alle Verbrenner-Profile gleich)

1. **Kurbelwelle** (720°-Zyklus): Zündung je Zylinder nach `layout` (Zündwinkel, Krümmerbank), Leerlauf-Ungleichförmigkeit.
2. **Abgasimpuls** je Zündung: Breite aus Drehzahl/`blowdown`, Schärfe aus Last, Streuung `variance`, Zylinder-Ungleichheit
   `unev` (erzeugt Halbordnungen = Brummeln/Blubbern), Textur `rasp`.
3. **Auspuff** als Wellenleiter: zwei Krümmerbänke (`headerM`, `headerRatio`, `headerSpread`) → Hauptrohr (`pipeM`, `pipeFb`,
   `pipeLp`) → Schalldämpferkammer (`chamberM`, `chamberFb`) → Dämpfer-Tiefpass (`mufflerHz`, öffnet mit Last).
4. **Körperschall** (`vib`, `vibHz`) über Motorlager und Karosserie.
5. **Innenraum**: Dröhnen (`boomHz`, `boomDb`), Mitten (`midDb`), Kabinen-Tiefpass (`cabinHz`), weiche Sättigung (`drive`),
   Bellen (`bark`, Ableitung des Auspuffs).
6. **Ordnungsschicht** (wie BMW Active Sound Design): Sinus je Motorordnung, phasenstarr zur Kurbelwelle, hinter der
   Sättigung; Pegel je Ordnung `[Ordnung, Pegel, Lastanteil]` (`orders`, sonst aus der Zylinderzahl), Anteil `asd`.
7. **Rauigkeit** `growl`: Rauschen, das mit jeder Zündung anschwillt (nur unter Last).
8. **Pegelkarte** statt Kompressor: Grundpegel −12 dB, + bis 8 dB Last, + bis 10 dB Drehzahl, Schub +1 dB über Grund,
   + Tempo-Anhebung. Seit 1.6.0 folgt sie der Last beim **Gaswegnehmen schneller (~90 ms) als beim Gasgeben (~150 ms)**.
9. **Effekte** (hinter dem Begrenzer, damit sie nicht im dichten Klang untergehen):
   - **Turbo** (`turbo`, `whistleHz`): Ladedruck folgt Last × Drehzahl träge (auf 0,3 s, ab 0,85 s); Pfeifen ∝ Ladedruck²,
     nur unter Last; Gas weg bei Ladedruck > 0,45 → Ablassen (Zischen, flatternder Lader, 0,6 s).
   - **Fehlzündungen** (`backfire`): erster Knall beim Lupfen mit heißem Abgas (Last der letzten ~1,4 s), danach zufällig bis
     7/s × Stärke, solange heiß; am Ende der Zündunterbrechung beim Hochschalten; **seit 1.6.0** ein Knall beim
     Zwischengas im Schub (Ereignis der App). Nur Profile mit `backfire` > 0 und nur mit „Pops and Bangs“.
   - **Scheppern** (`rattle`): hart begrenzter Bass, Oberwellen 170–1000 Hz.
   - **Schalteffekt**: Zündunterbrechung 90 ms, Rückkehr 170 ms, Tiefe 0,88 × Stärke. Seit 1.6.0 ausgelöst, wenn die Drehzahl
     tatsächlich fällt (nicht mehr bei der ~0,7 s früheren Gangmeldung).
   - **Startsound**: 0,25 s Anlasser, dann kurzes Hochdrehen über die echte Drehzahl.
10. **Schutz**: Kerbfilter (Klapperfrequenz), LR4-Boxenschutz, Lookahead-Begrenzer (−1 dBFS), Notbremse 0,985 (gezählt).

**Drehzahlband:** Die echte Drehzahl (Einstellung Leerlauf 700 / Abregeln 6500 für den 420i) wird linear auf
`idleRpm`–`maxRpm` des Profils abgebildet; so klingt ein V8 auch im Vierzylinder wie ein V8.

**Last:** Moment ÷ max. Moment (300 Nm), geglättet; Schub bei Moment < −3 Nm **oder** (seit 1.6.0) sofort, wenn das
Pedal-Flag „losgelassen“ meldet. Zwischengas (Drehzahlanstieg > 900 U/min/s) zählt als Last, nicht als Schub.

**Fahrmodus:** Eco −1 (dezent, dumpf), Comfort 0, Sport +1, Sport+ +1,4 – im G26 kommt das Signal aber nicht an
([VEHICLE_SIGNALS.md](VEHICLE_SIGNALS.md)), der Sound bleibt dort auf Comfort.

## Übersicht

Ordnungen: Hauptordnung zuerst, in Klammern der Pegel relativ zu ihr. Turbo: Stärke / Pfeifton bei vollem Ladedruck.

| ID | Name | Bauart | virtuelle U/min | Ordnungen | Turbo | Backfire | Scheppern | asd / growl |
|---|---|---|---|---|---|---|---|---|
| `xtreme` | XTREME | 8 Zyl., 8.4 l | 700–9000 | 4, 2 (0.55), 8 (0.32), 1 (0.25), 6 (0.16), 0.5 (0.16), 3 (0.12) | 1.6 / 3400 Hz | 1.6 | 1 | 0.3 / 0.55 |
| `turbo4` | Power Four | 4 Zyl., 2.6 l | 800–5600 | 2, 4 (0.5), 1 (0.3), 3 (0.16), 6 (0.12), 0.5 (0.1) | 0.45 / 2900 Hz | — | — | 0.38 / 0.22 |
| `supra` | Supra | 6 Zyl., 3 l | 800–6500 | 3, 6 (0.8), 9 (0.45), 4.5 (0.25), 12 (0.2) | — | — | — | 0.3 / 0.15 |
| `b58` | B58 | 6 Zyl., 3 l | 780–6500 | 3, 6 (0.42), 4.5 (0.28), 1.5 (0.25), 9 (0.17), 7.5 (0.1), 12 (0.06) | 0.7 / 2300 Hz | 0.45 | 0.35 | 0.55 / 0.32 |
| `b58x` | B58 Brutal | 6 Zyl., 3 l | 800–7000 | 3, 6 (0.42), 4.5 (0.28), 1.5 (0.25), 9 (0.17), 7.5 (0.1), 12 (0.06) | 1 / 2600 Hz | 1 | 0.9 | 0.35 / 0.6 |
| `boxer` | Flat Four | 4 Zyl., 2.2 l | 800–6200 | 2, 1 (0.62), 4 (0.36), 0.5 (0.22), 3 (0.14) | — | — | — | 0.4 / 0.2 |
| `boxer6` | Flat Six | 6 Zyl., 3.6 l | 750–6500 | 3, 6 (0.45), 1.5 (0.24), 4.5 (0.24), 9 (0.13) | — | — | — | 0.35 / 0.2 |
| `turbo5` | Rally Five | 5 Zyl., 2.5 l | 800–6500 | 2.5, 5 (0.45), 1.25 (0.24), 3.75 (0.24), 7.5 (0.13) | — | — | — | 0.4 / 0.25 |
| `v8` | Muscle V8 | 8 Zyl., 4.4 l | 650–5800 | 4, 2 (0.55), 8 (0.32), 1 (0.25), 6 (0.16), 0.5 (0.16), 3 (0.12) | — | — | — | 0.4 / 0.2 |
| `v8x` | V8 Brutal | 8 Zyl., 6.2 l | 650–6400 | 4, 2 (0.55), 8 (0.32), 1 (0.25), 6 (0.16), 0.5 (0.16), 3 (0.12) | — | 1 | 0.9 | 0.45 / 0.5 |
| `v10` | Track V10 | 10 Zyl., 5 l | 900–6800 | 5, 10 (0.45), 2.5 (0.24), 7.5 (0.24), 15 (0.13) | — | — | — | 0.35 / 0.15 |
| `v12` | Grand V12 | 12 Zyl., 6 l | 700–6000 | 6, 12 (0.45), 3 (0.24), 9 (0.24), 18 (0.13) | — | — | — | 0.35 / 0.1 |
| `custom` | Custom | 6 Zyl., 3 l | 800–6500 | 3, 6 (0.45), 1.5 (0.24), 4.5 (0.24), 9 (0.13) | 0.5 / 2600 Hz | 0.5 | 0.5 | 0.35 / 0.25 |
| `cinema` | Cinema | künstlich | 800–6000 | — | — | — | — | 0,35 / — |
| `ship` | Raumschiff | künstlich | 800–6000 | — | — | — | — | 0,35 / — |
| `jet` | Düsenjet | künstlich | 800–6000 | — | — | — | — | 0,35 / — |
| `arcade` | 8-Bit | künstlich | 800–6000 | — | — | — | — | 0,35 / — |
| `orgel` | Orgel | künstlich | 800–6000 | — | — | — | — | 0,35 / — |
| `furz` | Furzmobil | künstlich | 800–6000 | — | — | — | — | 0,35 / — |
| `kater` | Kater | künstlich | 800–6000 | — | — | — | — | 0,35 / — |
| `wankel` | Wankel | 4 Zyl., 2.6 l | 1500–9000 | 2, 4 (0.45), 1 (0.24), 3 (0.24), 6 (0.13) | — | — | — | 0.3 / 0.2 |
| `traktor` | Traktor | 4 Zyl., 4.5 l | 900–4000 | 2, 1 (0.62), 4 (0.36), 0.5 (0.22), 3 (0.14) | — | — | — | 0.35 / 0.15 |

## Die Profile im Einzelnen

### `turbo4` – Power Four (Standard)
Reihenvierer, Zündfolge 1-3-4-2 (alle 180°), 4-2-1-Krümmer mit ungleichen Längen (`headerRatio` 1,5) und deutlicher
Zylinder-Ungleichheit (`unev` 0,55): Die 1. und 0,5. Ordnung füllen den Ton unter der Zündfrequenz, damit ein Vierer oben
„satt statt dünn“ klingt. Tonlage bewusst bis virtuell 5600 U/min (tiefer als der echte B48).
**1.6.0:** eigene Ordnungskarte (2. führt, 4. kräftig unter Last, 1. als Grummeln, 3./6. als Rauigkeit bei Volllast) und ein
dezenter Lader (0,45, 2,9 kHz): Pfeifen nur unter Last, Ablassen beim Lupfen. Keine Fehlzündungen (Serienmotor).
Messung (`tomwrks_orders.js`, Vollgas): 1500 U/min −8,8 dB RMS, 3000 −7,0, 5000 −6,8; 2. Ordnung führt überall.

### `supra` – Supra
Reihensechser 1-5-3-6-2-4 (alle 120°), lange, gleich lange Krümmer (`headerSpread` 0,05), schwache Ungleichheit (0,16):
seidig. Ordnungskarte mit schwächerer 3. und kräftiger 6./9. Ordnung → heller, „kreischend“ oben. Kein Lader-Effekt.

### `b58` – B58
BMW-Reihensechser 3.0 Turbo, Zündfolge 1-5-3-6-2-4; Twin-Scroll: Zylinder 1-3-2 / 5-6-4 je ein Strang (Bänke im Wechsel,
`headerRatio` 1,1). Ordnungen 3 (Haupt), 6, 4,5 und 1,5 (Twin-Scroll-Halbordnungen, das typische Grollen unter Last), 9/7,5/12
als Glanz; Ordnungsschicht 0,55 (stärker als bei allen anderen). Lader 0,7 bei 2,3 kHz, dezente Schubknaller (0,45),
leichtes Scheppern (0,35). Messung: 3000 U/min Vollgas: 3. führt, 6. −7,1 dB, 4,5. −13,7, 1,5. −14 dB.

### `b58x` – B58 Brutal
Wie B58, offene Anlage: kürzere Krümmer, kurzes Rohr, hoher Dämpfer-Tiefpass (2,4 kHz), viel Sättigung (2,6) und Rauigkeit
(0,6), Lader 1,0 bei 2,6 kHz, Fehlzündungen 1,0, Scheppern 0,9, dreht virtuell bis 7000. Knallt beim Lupfen, beim
Hochschalten (Ende der Unterbrechung) und seit 1.6.0 beim Zwischengas im Schub.

### `boxer` – Flat Four
Boxer 1-3-2-4 mit ungleichen Krümmern je Seite (`headerRatio` 1,35): starke 1. Ordnung (−4 bis 0 dB unter der 2.) = das
bekannte Grummeln. Eigene Ordnungskarte `ORD_B4`.

### `boxer6` – Flat Six
Sechszylinder-Boxer 1-6-2-4-3-5, Bänke im Wechsel, kurze Anlage (Motor hinten), `headerRatio` 1,3: kehlig, sonor.
Ordnungen aus der Zylinderzahl (3, 6, 1,5, 4,5, 9).

### `turbo5` – Rally Five
Fünfzylinder 1-2-4-5-3 (alle 144°): Zündordnung 2,5 mit 1,25/3,75 – das „Trällern“. Rau (`unev` 0,32, `variance` 0,9).
Trotz der ID kein Lader-Effekt (die ID bleibt aus Kompatibilitätsgründen).

### `v8` – Muscle V8
Cross-Plane-V8 1-8-4-3-6-5-7-2 (Kurbelwinkel 0/90/180/270/360/450/540/630 mit ungleicher Bankfolge): je Bank ungleichmäßige
Abstände → 2. Ordnung und tiefe Halbordnungen (Blubbern), 4. als Haupt. 4,4 l, langes Rohr, gedämpft (1,1 kHz). Keine
Effekte.

### `v8x` – V8 Brutal
Cross-Plane wie oben, 6,2 l, offene Anlage, Fehlzündungen 1,0, Scheppern 0,9. **1.6.0:** Zylinder-Ungleichheit 0,4 → 0,3,
Ordnungsschicht 0,3 → 0,45: Bei 5000 U/min Vollgas führte vorher die 0,5. Ordnung (41 Hz, klang wie Dröhnen), jetzt die 4.;
2. (−3,7…−8,8 dB) und Halbordnungen (−11 dB) bleiben → klar V8.

### `v10` – Track V10
V10 im 72°-Abstand, Bank-Unterschiede (`headerRatio` 1,1) für Fülle; Ordnungen 5, 10, 2,5, 7,5, 15. Begrenztes Band (bis 6800).

### `v12` – Grand V12
Zwei Reihensechser auf einer Welle (alle 60°), deutliche Bank-Unterschiede (`headerRatio` 1,16), damit die 3. Ordnung als
Grundton bleibt; Hauptordnung 6. Seidig, singt oben.

### `xtreme` – XTREME (experimentell)
Absichtlich extrem: Cross-Plane 8,4 l, dreht virtuell bis 9000, große Sättigung (3,2), riesiger Lader (1,6 bei 3,4 kHz),
Fehlzündungen 1,6, Scheppern 1,0. Oben teilen sich 4. und 1,5. Ordnung die Führung (gewollt wild); Begrenzer hält 0,89.

### `custom` – Custom
Zylinder (4/5/6/8/10/12 → Zündfolge der passenden Bauart), Hubraum, Drehzahl, Dröhnen, Sättigung, Rauheit, Bellen,
offen/zu (Rohr, Dämpfer, Kabine), Lader, Pfeifton, Fehlzündungen, Scheppern – 13 Regler auf der Seite (`applyCustom`).

### Künstliche Klänge
`cinema`, `ship`, `jet`, `arcade`, `orgel`, `furz`, `kater` (Art `electric`: Wellenformen, Tonhöhe folgt der Drehzahl,
Pegel der Last) sowie die Verbrenner-Spaßprofile `wankel` (4 Kammerzündungen je Umdrehung, Leerlauf 1500) und `traktor`
(4,5 l, bis 4000). Keine Effekte.

## Prüfen

```bash
node kit/tools/tomwrks_orders.js turbo4 b58 b58x v8x xtreme --rpm 1500,3000,5000 --load 0.05,1   # Ordnungen, Pegel, Crest, Bänder
node kit/tools/tomwrks_calibrate.js b58 --wav docs/sounds --rate 24000                           # Hörprobe (lokal)
node kit/tools/test_tomwrks_route.js                                                             # u. a. Begrenzer, Backfire, Turbo, Schalteffekt
node kit/tools/tomwrks_popscan.js                                                                # Knackser-Suche (Teil von --full)
```

Ob ein Profil „realistisch“ klingt, entscheidet nur das Hören im Auto. Die Messungen sichern ab, dass nichts übersteuert,
knackt oder einseitig von einer falschen Ordnung geführt wird.
