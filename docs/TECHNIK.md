# TomWrks Sound 1.4.0 – Technik, Grenzen, Testplan

> **Stand 1.6.0:** Dieses Dokument beschreibt 1.4.0. Aktuell gelten [AI_DEVELOPER_GUIDE.md](AI_DEVELOPER_GUIDE.md),
> [AUDIO_ROUTING.md](AUDIO_ROUTING.md) (Audio-Modi Media/Overlay/Automatisch; der Wert „media“ heißt jetzt Media-Weg,
> der experimentelle Active-Sound-Kanal `activeSound`), [VEHICLE_SIGNALS.md](VEHICLE_SIGNALS.md) und [LOG_ANALYSIS.md](LOG_ANALYSIS.md).

Dieses Dokument beschreibt die Überarbeitung 1.4.0 für den BMW 420i Gran Coupé (G26, 2021, iDrive 7 / MGU). Es geht um
den Ist-Stand, um das, was auf dem MGU geht und was nicht, um alle Änderungen und darum, wie man sie prüft.
Sicherungsstand vor der Überarbeitung: Git-Tag **`backup/vor-1.4.0`** (Version 1.2.0).

---

## 1. Bestandsaufnahme (Ausgangslage 1.2.0)

| Teil | Wo | Aufgabe |
|---|---|---|
| App | `apps/tomwrks_sound/` | liest Fahrzeugdaten (`vehicle_feed.js`), zeichnet die Seite (`ui.js`), bittet den GENIVI-Audiomanager um den Tonweg (`car_route.js`), schickt alles per Unix-Socket an den Dienst (`audio_link.js`) |
| Dienst (Root-Tool) | `tools/tomwrks-audiod/` | Klangsynthese (`synth.js`, `profiles.js`), Takt und Ausgabe (`engine.js`), Schreiben in die SmartX-Kanäle über ALSA bzw. direkt in Ringpuffer (`alsa_play.py`) |
| Kit | `kit/runtime/` | Bildschirm über den GPU-Renderer `mgu-render`, Touch, iDrive-Controller (Eingabe-Schleuse `mgu-inputgate.so`), Einstellungen, Signale |

Fahrzeugdaten:
- Drehzahl kommt aus CDS (×0,25).
- Tempo kommt aus Vehicle2.
- Motormoment (= Last relativ zum maximalen Moment) und Fahrmodus kommen aus FES.
- Pedal und Gang kommen aus VehicleInformation.

Die App schickt alle 50–100 ms ein Paket an den Dienst. Der Dienst rechnet in Blöcken von 10 ms mit 100–200 ms
Vorlauf.

Befunde vor der Überarbeitung:

- **Klang.** Das physikalische Impulsmodell klingt gut, war aber zu „einfarbig“. Beim B58 zeigte die
  Ordnungsanalyse (`kit/tools/tomwrks_orders.js`) bei 4500 U/min nur die 3. Ordnung; die 6. und die Halbordnungen
  lagen unter −18 dB. Der V8 wurde oben von der 0,5. Ordnung geführt, was unnatürlich ist.
- **Pegel.**
  - Ein Kompressor machte Teillast und Vollgas fast gleich laut.
  - Bei Vollgas lag die Spitze dauerhaft bei 0,95–0,97, der Crest-Faktor bei 2,4–3,3 dB. Das Signal hing also
    ständig im weichen Begrenzer (`softLimit`) und war verzerrt.
  - Eine positive Lautstärke-Korrektur (bis +14 dB, Ausgleich des Lautstärkeknopfs) machte der Player mit
    blockweise konstanter Verstärkung (64 Frames). Das ergab Pegelsprünge und Verzerrung.
- **Boxenschutz.** Die Trennung „Tiefton / Rest“ bestand aus zwei Tiefpässen 1. Ordnung, der Rest wurde
  abgezogen. Bei der Zündfrequenz (~100 Hz) steckte der Bass durch die Phasendrehung zu fast 100 % im „Rest“
  und wurde gar nicht begrenzt. Das hat ein harter Spitzen-Begrenzer überdeckt.
- **Kalibrierung.** Die Voreinstellungen waren für einen 220d (800/4800 U/min, 400 Nm). Der 420i (B48) hat
  ~700 U/min Leerlauf, 6500 U/min Abregeldrehzahl und 300 Nm.
- **Controller.** Der iDrive-Controller war ganz abgeschaltet (`MGU_NO_GRAB`), weil das Kit ihn früher auch
  außerhalb der App festhielt.
- **Ein/Aus.** Es gab nur einen kleinen „Stumm“-Knopf in der unteren Leiste.

---

## 2. Was auf dem MGU geht – und was nicht

**Keine Android-Audio-API.**
- Das MGU ist ein Linux-System mit dem GENIVI-Audiomanager und BMWs SmartX-Audiokanälen.
- Store-Apps haben keine Audio-Schnittstelle. Der Ton entsteht im Root-Dienst und wird in vorhandene
  SmartX-Kanäle geschrieben.
- Der Audiomanager wird nur mit seinen normalen Aufrufen (`connect`/`disconnect`) gebeten, einen Kanal hörbar zu
  machen.

**Tonwege:**

| Weg | Format | Lautsprecher | Status |
|---|---|---|---|
| Overlay-Mix (Quelle 1048 → MediaSink_Front 1024) | 24 kHz, **mono** | im Auto gehört: wie eine Durchsage, deutlich über den **Mitten-Lautsprecher im Armaturenbrett** | bewährt |
| In der CarPlay-/Android-Auto-Musik (direkt in deren Ringpuffer) | 48 kHz, **stereo** | alle wie Musik, Verteilung vorn/hinten über **Fader/Balance des Autos** | bewährt, nur solange dort Musik läuft |
| Active-Sound-Kanal `ActiveSoundMedia` (neu, experimentell) | 48 kHz stereo | vermutlich wie Musik | **nicht bestätigt**. Die Quelle wird nach Namen gesucht; fehlt sie, gibt es eine klare Fehlermeldung und keine weiteren Versuche. Kann als Medienquelle die Musik pausieren. Nur im Stand ausprobieren. |

**Vorn/hinten getrennt ansteuern: nicht möglich.**
- Weder SmartX noch der Audiomanager bieten einer App Zugriff auf einzelne Lautsprecher oder Zonen.
- Die Aufteilung macht der Verstärker. Head Unit und Verstärker sind über AVB verbunden.
- AVB, die Verstärker-Konfiguration und die Fahrzeugnetze werden **nicht** angefasst (Vorgabe: keine riskanten
  Änderungen).

Was stattdessen umgesetzt ist:
- Auf Stereo-Wegen liegen Knaller, Lader-Pfeifen und Ablassen leicht seitlich, bei jedem Knall von einer etwas
  anderen Seite. Der Motor bleibt in der Mitte. Das ist echtes Stereo-Panning, keine Behauptung „hinten“.
- Wer den Sound mehr nach hinten haben will, stellt am Auto den **Fader** nach hinten. Das wirkt aber auf alles,
  was über den Musik-Weg läuft.
- Der Mono-Overlay-Weg bekommt automatisch den Mittenschutz: steiler Hochpass, Tiefton bis 260 Hz früher
  begrenzt.

**iDrive-Controller.**
- Der normale RHMI-Fokus reicht nur für die Knöpfe der unteren Leiste. Für die Kacheln, den Ein/Aus-Knopf und
  den Lautstärkeregler auf der Seite braucht es die Eingabe-Schleuse des Kits (`mgu-inputgate.so` im HMI, über
  `mgu-render`).
- Die Schleuse gibt den Controller nur weiter, solange die App vorn ist und ihn anfordert. BACK, MENU und Touch
  bleiben immer beim HMI.
- Neu in 1.4.0: Das Kit fordert den Controller **nur an, solange die Seite sichtbar und nicht von einem Popup
  verdeckt ist** (`display.js _grab`). Schließt man die App oder geht ein Popup auf, gibt es ihn sofort frei; der
  Renderer selbst gibt nach spätestens 0,7 s frei.
- Abschaltbar ist das in den Einstellungen (Auto und Musik → „iDrive-Controller bedient die Seite“).

---

## 3. Klang: neue Architektur

```
Fahrzeugdaten ─► Drehzahl/Last geglättet ─► Kurbelwellen-Phase
                                              │
   Impulsmodell (Zündfolge, Krümmer, Rohr, Schalldämpfer, Körperschall)   ← wie bisher
   + Rauigkeit: band­begrenztes Rauschen, das mit jeder Zündung anschwillt (profiles: growl)
   + Aufnahme-Bank (optional, eigene Aufnahmen; bank.js)
   ─► Innenraum (Bass-Dröhnen, Kabinen-Tiefpass, weiche Sättigung)
   + Ordnungsschicht (ASD): Sinus je Motorordnung, phasenstarr zur Kurbelwelle, hinter der Sättigung
   ─► Pegelkarte (Drehzahl × Last × Schub × Tempo)   ← ersetzt den Kompressor
   + Effekte (Turbo, Ablassen, Knaller, DSG)
   ─► Kerbfilter (Klapperfrequenz) ─► Boxenschutz (LR4-Weiche, Tiefton-Begrenzer)
   ─► Stereo-Verteilung der Effekte ─► Lookahead-Begrenzer (−1 dBFS) ─► Notbremse (gezählt)
```

**Ordnungsschicht.**
- Je Profil eine Ordnungskarte `[Ordnung, Pegel, Lastanteil]`. Beim B58: 3. (Hauptordnung), 6., 4,5., 1,5.,
  9., 7,5., 12.
- Die Phase ist an die Kurbelwellen-Phase des Impulsmodells gekoppelt. Frei laufend lagen die Ordnungen neben
  den gleich hohen Obertönen der Impulse und löschten sie je nach Lage teilweise aus (Messung: 3. Ordnung bis
  −10 dB).
- Sie kommen erst hinter der Sättigung dazu. Davor entstanden Mischprodukte, also Ordnungen, die der Motor nicht
  hat.
- Der Pegel folgt der Hüllkurve der Impulse, also auch Start, Schalten und Schub.

Ergebnis beim B58 (3000 U/min, Vollgas): 3. Ordnung führt, 6. −7 dB, 1,5./4,5. −14 dB. Bei 4500 U/min liegt die
6. bei −1 dB.

**Pegelkarte statt Kompressor.**
- Wie die Kennfelder eines Active Sound Design: Ziel-Pegel aus Grundpegel, Last (+8 dB), Drehzahl (+10 dB über
  das Band) und Schub. Leerlauf und Rollen sind leise, Vollgas oben laut.
- Normiert wird auf den Effektivwert (200 ms) mit Spitzenwache. Die Verstärkung sinkt sofort und steigt nur
  langsam (200 ms).
- Das Signal wird um eine Steuerperiode (1,3 ms) verzögert verstärkt. So rechnet die Karte mit genau den Samples,
  die sie verstärkt; sonst wäre ein plötzlicher Pegelsprung (Anlassen) kurz zu laut.

**Lookahead-Begrenzer.**
- 3 ms Vorschau, gleitendes Maximum über beide Kanäle, Decke −1 dBFS (Boxenschutz „Stark“: −3,7 dBFS,
  Overlay-Mitte −1,9 bzw. −6 dBFS).
- Er regelt die Lautstärke weich herunter, bevor eine Spitze kommt, und schneidet nichts ab.
- Danach sitzt nur noch eine harte Notbremse bei 0,985. Sie wird gezählt (`clips`) und greift in allen Tests nie.
- Die gewollte Sättigung gibt es nur noch bei „Maximale Lautstärke: Extrem (verzerrt)“.

**Boxenschutz.**
- Linkwitz-Riley-Weiche 4. Ordnung (140 Hz, Overlay 260 Hz). Der Tiefton wird für sich begrenzt (2 ms an, 150 ms
  zurück).
- Ohne Begrenzung ist die Summe ein Allpass, also klanglich neutral. Mit Begrenzung wirkt sie bei der
  Zündfrequenz wirklich: Tiefbass bei Vollgas ~−5 dB (Normal) bzw. ~−8 dB (Stark).

**Lautstärke-Ausgleich des Knopfs.**
- Absenken macht der Player (fester Faktor).
- Anheben (bis +15 dB) macht jetzt die Synthese **vor** ihrem Begrenzer. Positive Verstärkung kann so nicht mehr
  übersteuern.

---

## 4. Verzerrung und Klappern am iDrive-Display

Software-Ursachen, alle beseitigt:
1. Dauerbetrieb im weichen Begrenzer bei Vollgas. Ersetzt durch Pegelkarte und Lookahead-Begrenzer.
2. Positive Lautstärke-Korrektur im Player mit blockweisem Begrenzer. Wandert jetzt vor den Begrenzer der
   Synthese.
3. Boxenschutz ohne Wirkung bei der Zündfrequenz. Ersetzt durch die LR4-Weiche.
4. Gewollte Sättigungseffekte bleiben, aber nur bewusst: „Scheppern“ in den Brutal-Profilen und
   „Extrem (verzerrt)“.

**Mechanische Ursache, wahrscheinlich:**
- Der Overlay-Weg ist mono und spielt hörbar über den kleinen **Mitten-Lautsprecher im Armaturenbrett**, direkt
  unter dem Display.
- Bei 80–250 Hz (Zündfrequenz eines Vierzylinders bei 2400–7500 U/min, Sechszylinder ab 1600 U/min) regt er die
  Verkleidung bzw. das Display-Gehäuse an.
- Gegen Klappern, das bei sauberem Signal bleibt, hilft nur weniger Energie bei genau dieser Frequenz.

**So findest du die Frequenz (Resonanz-Suche):**
1. Im Stand, Motor an, App offen, Tonweg hörbar (Testsound prüfen).
2. Einstellungen → Experten → **Resonanz-Suche** → „Jetzt starten“.
3. Ein Sinus gleitet in 24 s von 40 auf 400 Hz, fest bei −18 dBFS. Die Statuszeile zeigt die aktuelle Frequenz.
4. Wenn es klappert, die Frequenz merken. Am besten zweimal laufen lassen.
5. Einstellungen → Auto und Musik → **Klapperfrequenz** auf den nächsten Wert stellen (63–400 Hz). Ein Kerbfilter
   (−10 dB, Q 3,5) nimmt genau dort Energie heraus.
6. Wenn es weiter klappert: Boxenschutz „Stark“ oder der Musik-Weg (Stereo, alle Lautsprecher, weniger Last am
   Mitten-Lautsprecher).

Klappert es schon bei der Resonanz-Suche, deren Sinus sauber und leise ist, liegt die Ursache **mechanisch**. Dann
hilft auf Dauer nur Filz bzw. Dämmband an der Verkleidung. Klappert es nur mit Motorsound bei Vollgas, war es das
Signal.

---

## 5. Aufnahme-Bank (echte Aufnahmen, optional)

Für noch mehr Realismus kann je Profil eine **Bank aus eigenen Aufnahmen** mitspielen: nahtlose Schleifen je
Drehzahl, unter Last („on“) und im Schub („off“). Sie werden mit gleicher Leistung überblendet, die Tonhöhe folgt
der Drehzahl, die Lautheit der Pegelkarte. Es werden **keine Aufnahmen mitgeliefert**.

1. Aufnehmen: im Innenraum, je Drehzahl einige Sekunden konstant (z. B. 1000, 1500, 2000, 3000, 4000, 5000,
   6000 U/min), einmal unter Last und einmal ohne. Dateien `on_<U/min>.wav` und `off_<U/min>.wav`.
2. Am PC: `python3 kit/tools/tomwrks_bank.py <aufnahmen> <ziel> --profile b58 --mix 0.6 --license "eigene Aufnahme"`.
   Das Werkzeug sucht das ruhigste Stück und schneidet auf ganze Arbeitsspiele (Autokorrelation). Es überblendet
   die Naht und gleicht den Pegel an (−18 dBFS).
3. Den Zielordner auf das Head Unit nach `/var/opt/tomwrks-audiod/banks/<name>/` kopieren. Dieser Ordner bleibt
   bei Updates erhalten.
4. Der Dienst lädt die Bank beim Profilwechsel in einem eigenen Prozess (der Ton läuft weiter) und meldet sie im
   Log.

**Lizenzen.** Motoraufnahmen sind urheberrechtlich geschützt. Geeignet sind:
- **eigene Aufnahmen**;
- Aufnahmen unter **CC0**;
- **CC BY** mit Namensnennung: in `bank.json` unter `license`/`source` eintragen. Bei „NC“-Lizenzen nur privat.

Kommerzielle Sound-Bibliotheken erlauben in der Regel die Nutzung in eigenen Produkten, **nicht aber die
Weitergabe der Rohdateien**. Deshalb gehören sie nicht in ein öffentliches Repository. Das gilt auch für frei
verteilte „GDC“-Pakete; die Bedingungen der jeweiligen Lizenz lesen. Aus fremden Projekten wurde weder Code noch
Klangmaterial übernommen.

---

## 6. Bedienung

**Ein/Aus.** Ein großer Knopf links unter dem Drehzahlmesser (424 × 84 px):
- **An:** BMW-Blau mit weißem Symbol, „SOUND AN“ und grüner Lampe.
- **Aus:** dunkel mit rotem Rand, „SOUND AUS“ und roter Lampe.
- Eine gelbe Lampe mit „stumm im Stand“ zeigt, dass er an, aber gerade stumm ist.
- Er ist in jeder Ansicht da: Hauptseite, Custom und Diagnose.

**Controller:**
- **Drehen** wandert über Ein/Aus, die Kacheln, den Lautstärkeregler und die Leiste.
- **Drücken** löst aus.
- **Schieben** springt zum nächsten Ziel in die Richtung. Links ohne Ziel heißt zurück, also App verlassen.
- Auf dem **Lautstärkeregler** schaltet Drücken in den Einstellmodus. Er ist gefüllt markiert und hat einen
  dickeren Rahmen. Drehen ändert dann die Lautstärke in 5-%-Schritten; sie ist sofort hörbar und wird 0,8 s nach
  dem letzten Dreh gespeichert. Erneutes Drücken oder Schieben beendet den Modus.

**Touch** bleibt unverändert: Kacheln tippen, Regler ziehen.

---

## 7. Leistung

- **Synthese:** 8,3 ms Rechenzeit je Sekunde Ton (24 kHz, PC, Dauertest über 1320 Fahrten), also unter 1 %. Auf
  dem Head Unit ist ein Mehrfaches zu erwarten; bisher lag es dort deutlich unter der Grenze der Tests (40 ms/s).
- **Neu dazu:** bis zu 8 Ordnungen (Tabellen-Sinus), ein Biquad (Rauigkeit), die LR4-Weiche (4 Biquads) und der
  Lookahead-Begrenzer (Ringpuffer und monotone Warteschlange, O(1) je Sample).
- In der Audio-Schleife gibt es keine Speicheranforderungen. Alle Puffer werden beim Start bzw. Profilwechsel
  angelegt.
- **Latenz:** +3 ms (Lookahead) und +1,3 ms (Pegelkarte), sonst unverändert (100–200 ms Vorlauf, adaptiv).
- **Bank laden:** WAV lesen und umrechnen in einem Kindprozess (`bank.js --prepare`). Der Dienst liest danach nur
  fertige Float-Dateien asynchron ein.
- **Status:** Der Dienst meldet die Begrenzer-Statistik je Sekunde (`lim: { grDb, pct, clips }`) sowie
  `outCh` und `bank`.

---

## 8. Sicherheit und Stabilität

- **Nicht angefasst:**
  - keine Systemdateien, BMW-Audiodienste, AVB-Konfiguration, Fahrzeugnetze oder Steuergeräte;
  - es wird nur gelesen (Signale) und der Audiomanager mit seinen normalen Aufrufen gebeten.
- **Stummschalten bei Fehlern:**
  - Ohne Fahrzeugdaten (1,5 s) blendet der Dienst aus.
  - Wird ein Tonweg unhörbar, blendet die App aus (hold).
  - Ein NaN in der Synthese setzt sie zurück, es folgt Stille statt Krach.
  - Mit dem Ein/Aus-Knopf ist alles jederzeit sofort aus.
- **Lautstärkegrenzen:**
  - Begrenzer-Decke −1 dBFS, Notbremse 0,985;
  - Boxenschutz standardmäßig „Normal“;
  - Absenken bei Telefon und Ansagen (−12 dB);
  - Korrektur des Lautstärkeknopfs begrenzt auf −40…+15 dB, positiv nur vor dem Begrenzer;
  - Resonanz-Suche fest bei −18 dBFS.
- **Rückweg:**
  - im Store die Version 1.2.0 installieren oder `git checkout backup/vor-1.4.0`;
  - einzelne Neuerungen per Einstellung abschalten: Controller, Kerbfilter, Tonweg.

---

## 9. Testplan

### Am PC (ohne Auto)

```bash
node kit/tools/test_quick.js            # Kern: Klang, Tonweg, Bank, Autostart, Player
node kit/tools/test_quick.js --full     # dazu Chaos, Ende-zu-Ende, Dienst, Knackser-Suche, Dauertest (~8 min)
node kit/tools/test_runtime.js          # Kit: Bildschirm, Controller (Griff nur sichtbar, Einstellmodus)
node kit/tools/tomwrks_orders.js b58 v8 --rpm 1500,3000,5000 --load 0.05,1   # Ordnungen, Pegel, Crest, Bänder, CPU
```

Zum Hören und Bedienen am PC: `node sim/server.js` (unter Windows `Simulator.cmd`). Der Browser zeigt die Seite der App
und spielt den Ton; App und Dienst laufen mit ihrem echten Code, nachgebildet sind Auto, Audiomanager und Soundkarte. Der
iDrive-Controller wird dort nicht nachgebildet (Bedienung per Maus/Touch).

Was die Tests neu prüfen:
- **Begrenzer:** alle Brutal-Profile mit Bass +14 dB, Extrem und +15 dB Korrektur, die Spitze bleibt ≤ 0,985, die
  Notbremse greift nie.
- **Kerbfilter:** −10 dB an der Frequenz, Rest unverändert.
- **B58-Ordnungen:** Vollgas mindestens 2× lauter als ohne Last.
- **Boxenschutz:** wirkt bei der Zündfrequenz.
- **Resonanz-Suche:** Pegel −18 dBFS; die Verstärkung wird zwischen Player und Synthese aufgeteilt.
- **Tonwege:** Mono-Kanal → Mittenschutz, Stereo → Seitenverteilung; der experimentelle Active-Sound-Kanal wird
  verweigert, wenn es die Quelle nicht gibt.
- **Aufnahme-Bank:** ganze Arbeitsspiele, nahtlose Naht, −18 dBFS, Drehzahlrampe ohne Knackser, Schutz gegen
  `../`-Pfade.
- **Controller:** Griff nur bei sichtbarer Seite, `kitFocus(false)`, Einstellmodus mit Drücken/Drehen/Schieben.
- **Ein/Aus:** groß, erstes Ziel, in jeder Ansicht, Farben und Texte je Zustand.

### Im Auto (im Stand beginnen)

| # | Schritt | Erwartung |
|---|---|---|
| 1 | Installieren (Store), App öffnen | Version 1.4.0 in der Diagnose; Ein/Aus-Knopf sichtbar |
| 2 | Einstellungen → Motor anpassen | 700 / 6500 U/min / 300 Nm (420i) vorbelegt |
| 3 | Ein/Aus antippen, dann mit dem Controller drücken | Zustand wechselt jeweils sofort, Lampe und Text passen |
| 4 | Controller drehen | Rahmen wandert: Ein/Aus → Kacheln → Lautstärke → Leiste |
| 5 | Auf der Lautstärke drücken, drehen, drücken | Lautstärke ändert sich hörbar, danach wandert der Rahmen wieder |
| 6 | BACK und MENU, App schließen, Popup (z. B. Lautstärke) | Funktionieren immer; außerhalb der App bedient der Controller wieder das HMI |
| 7 | Testsound | 9 s Fahrt; keine Verzerrung, kein Pumpen |
| 8 | Resonanz-Suche (siehe Abschnitt 4) | Frequenz in der Statuszeile; Klappern notieren, Kerbfilter setzen, wiederholen |
| 9 | Leerlauf, Gas im Stand, Fahrt: Teillast, Vollgas 2. Gang, Schub | Leerlauf leise, Vollgas deutlich lauter und voller, Schub leiser; B58: kräftiger Sechszylinder-Grundton |
| 10 | Vollgas bei höchster Lautstärke | kein Krachen, kein Klappern (sonst Kerbfilter / Boxenschutz Stark) |
| 11 | Audio-Diagnose → Technische Details | `lim` zeigt Regelung in dB, `clips` bleibt 0 |
| 12 | Optional: Tonweg „Active-Sound-Kanal (experimentell)“, im Stand | entweder hörbar über alle Lautsprecher (bitte melden!) oder klare Meldung „Quelle … gibt es nicht“ – dann zurück auf „Automatisch“ |
| 13 | Optional: Fader nach hinten (Musik-Weg) | Motorsound wandert mit nach hinten |

---

## 10. Änderungsprotokoll 1.4.0

**Klang (`synth.js`, `profiles.js`):**
- Ordnungsschicht: phasenstarr, hinter der Sättigung, Ordnungskarten für B58/V8/Vierzylinder/Supra.
- Rauigkeit (`growl`).
- Hook für die Aufnahme-Bank.
- Pegelkarte statt Kompressor.
- Lookahead-Begrenzer statt Dauerbegrenzung, Notbremse mit Zähler, Statistik `stats()`.
- LR4-Boxenschutz, Kerbfilter.
- Stereo-Verteilung der Effekte.
- Gewollte Sättigung nur noch bei „Extrem“.
- Positive Pegelkorrektur vor dem Begrenzer (`preDb`).

**Aufnahme-Bank (`bank.js`, `kit/tools/tomwrks_bank.py`):** Loader und Spieler, PC-Werkzeug für Schleifen, Tests.

**Dienst (`engine.js`, `tomwrks-audiod.js`):**
- Mittenschutz und Stereo nach Kanalformat.
- Aufteilung der Pegelkorrektur.
- Resonanz-Suche (`op: 'sweep'`).
- Begrenzer-Statistik und Bank im Status.
- Bank wird in einem eigenen Prozess vorbereitet.

**App:**
- Großer Ein/Aus-Knopf, kleinerer Drehzahlmesser.
- Controller-Bedienung mit Einstellmodus für die Lautstärke.
- Einstellungen „iDrive-Controller bedient die Seite“, „Klapperfrequenz“ und „Resonanz-Suche“.
- Experimenteller Tonweg „Active-Sound-Kanal“.
- Voreinstellungen für den 420i.
- Anzeige der Resonanz-Frequenz.

**Kit (`display.js`, `record.js`, `mgu.js`):**
- Controller nur bei sichtbarer Seite.
- `controller.kitFocus(on)`.
- Ziele mit `turn(d)` (Einstellmodus) und eigener Markierung.

**Werkzeuge:** `kit/tools/tomwrks_orders.js` (Ordnungsanalyse).
