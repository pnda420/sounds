<h1 align="center">TomWrks Sound</h1>

<p align="center">
  <b>Virtueller Motorsound für BMW mit iDrive 7 (MGU) – über die Fahrzeuglautsprecher, gesteuert von
  Drehzahl, Last und Gang.</b><br>
  Installierbar über den MGU Store. Basiert auf <a href="https://github.com/Nico1003/sound-drive">Sound Drive</a>.
</p>

> **Hinweis.** Inoffizielles Hobbyprojekt, nicht von der BMW AG unterstützt oder mit ihr verbunden.
> Änderungen am eigenen Head Unit erfolgen **auf eigenes Risiko**. Lautstärke vernünftig wählen, damit Warn- und
> Umgebungsgeräusche hörbar bleiben.

---

## Was TomWrks Sound macht

TomWrks Sound erzeugt live einen Motorsound und spielt ihn über die Fahrzeuglautsprecher ab – ähnlich wie BMWs
„Active Sound Design“, aber mit wählbarem Charakter. Grundlage sind die echten Fahrzeugdaten: Drehzahl, Motormoment
(Last), Geschwindigkeit, Fahrmodus und **Gang**. Gibst du Gas, wird der Sound voller; beim Gleiten bleibt er dezent, im
Schub blubbert er leise aus.

**Neu in 1.5.0:** Logfahrt & Vehicle Diagnostics (siehe „Logfahrt mit iDrive 7“).

**Neu in 1.4.0** (Details, Grenzen und Testplan: [docs/TECHNIK.md](docs/TECHNIK.md)):

- **Realistischerer Klang:** Zusätzlich zum Impulsmodell spielen die echten Motorordnungen mit, phasenstarr zur
  Kurbelwelle. Beim B58 führt die 3. Ordnung, dazu kommen 6., 4,5. und 1,5. Ordnung. Die Rauigkeit schwillt mit
  jeder Zündung an. Eine **Pegelkarte** (Drehzahl × Last × Schub) ersetzt den Kompressor: Leerlauf leise, Vollgas
  deutlich lauter.
- **Keine Verzerrung mehr:** Ein Lookahead-Begrenzer (−1 dBFS) regelt weich, statt abzuschneiden. Der
  Boxenschutz wirkt jetzt wirklich bei der Zündfrequenz (LR4-Weiche). Die Korrektur des Lautstärkeknopfs nach oben
  liegt vor dem Begrenzer.
- **Klappern am Display:** Die **Resonanz-Suche** (Sinus 40–400 Hz) findet die Frequenz, bei der die Verkleidung
  mitschwingt. Die Einstellung **Klapperfrequenz** nimmt dort gezielt Energie heraus.
- **Großer Ein/Aus-Knopf** mit klarem Zustand (Farbe, Text, Lampe), per Touch und Controller.
- **iDrive-Controller:** Drehen wandert über alle Bedienelemente, Drücken löst aus. Auf der Lautstärke schaltet
  Drücken in den Einstellmodus, dann ändert Drehen die Lautstärke. Der Controller wird nur gehalten, solange die
  Seite sichtbar ist; BACK und MENU bleiben beim Auto.
- **Aufnahme-Bank (optional):** Eigene Aufnahmen (on/off je Drehzahl) lassen sich als nahtlose Schleifen
  einmischen. Werkzeug: `kit/tools/tomwrks_bank.py`. Es werden keine Aufnahmen mitgeliefert (Lizenzen).
- **Voreinstellungen für den 420i** (700/6500 U/min, 300 Nm). Experimenteller Tonweg „Active-Sound-Kanal“.

Was gegenüber dem Original dazugekommen ist:

- **Gang auf der App-Seite:** Der eingelegte Gang steht groß in der Mitte des Drehzahlmessers (R, N, P oder die Ziffer),
  das Tempo darunter.
- **Schalteffekt:** Schaltest du unter Last hoch, fällt der Sound kurz weg (Zündunterbrechung, rund 0,1 s) und kommt
  weich zurück – wie bei einem Sportgetriebe. Einstellung **Schalteffekt**, Standard an.
- **Profil „B58“:** BMW-Reihensechser 3.0 Turbo, Zündfolge 1-5-3-6-2-4. Rauer und mit mehr Bass als das Supra-Profil.
- **Brutal:** Zwei neue Profile ohne Schalldämpfer, **B58 Brutal** und **V8 Brutal**: offen, heiser, mit Fehlzündungen und
  scheppernden Bässen, der B58 dazu mit Turbo-Pfeifen.
- **Backfire:** Im Schub nach Last (und beim Hochschalten) knallt es: ein Schlag mit Tiefen und Knistern, dazu Nachknaller.
  Nur in B58, B58 Brutal und V8 Brutal; die Zusatzklänge liegen hinter dem Begrenzer und gehen darum nicht im dichten Klang unter.
- **Turbo:** Der Ladedruck folgt Last und Drehzahl träge, der Pfeifton steigt mit ihm; bei Gas weg zischt das
  Ablassventil und der Lader fällt flatternd ab.
- **Scheppern:** Der Bass wird hart begrenzt, die Oberwellen (200–1000 Hz) klingen wie ein scheppernder Auspuff und
  eine scheppernde Karosserie.
- **Lautstärke und Bass:** je eine Einstellung mit klaren Stufen; der **Boxenschutz** begrenzt den Tiefbass bei Vollgas.
- **Auto-Lautstärke:** Der Motorsound folgt standardmäßig dem Lautstärkeknopf des Autos (Gruppe „Auto und Musik“).
- **XTREME:** experimentelles Profil: tief, dreht bis 9000, offene Anlage, großer Lader, viele Fehlzündungen.
- **Custom:** Kachel antippen, 13 Regler direkt auf der Seite einstellen.
- **Turbo** und **Pops** lassen sich auf der Seite an- und ausschalten.
- **Weniger Verzögerung:** Der Sound folgt Drehzahl und Last schneller, der Vorlauf im Dienst ist knapper, und die App
  rechnet die Drehzahl um einstellbare 0–200 ms voraus (**Verzögerung ausgleichen**).

Der Rest ist das, was Sound Drive schon konnte:

- **Klingt wie im Innenraum, nicht wie ein Synthesizer:** Jeder Zylinder erzeugt pro Zündung einen Abgas-Druckimpuls
  (echte Zündfolge), der durch eine nachgebildete Auspuffanlage läuft; dazu Körperschall über Motorlager und
  Karosserie.
- **Keine schrillen Töne, keine Knackser:** Prüfwerkzeuge im Repository messen das automatisch.
- **Folgt dem Fahrmodus** (Eco dezent, Sport lauter und offener), wird bei hohem Tempo sanft lauter, spielt einen
  **Startsound** und **startet von selbst** mit dem Auto.

### Die Profile

| Profil | Charakter |
|---|---|
| **Power Four** (Standard) | Kräftiger Vierzylinder, auf das schmale Drehzahlband eines Diesels abgestimmt. |
| **Supra** | Reihensechser: seidig und rauchig, dreht frei hoch. |
| **B58** | BMW-Reihensechser 3.0 Turbo: rau, bassig, pfeift leise, knallt gelegentlich im Schub. |
| **B58 Brutal** | Offene Anlage: heiser, Lader-Pfeifen, Knaller im Schub und beim Schalten, scheppernder Bass. |
| **Flat Four** | Vierzylinder-Boxer mit dem bekannten Grummeln. |
| **Flat Six** | Sechszylinder-Boxer: kehlig und sonor. |
| **Rally Five** | Fünfzylinder: trällernd, rau und kehlig. |
| **Muscle V8** | Cross-Plane-V8 mit ungleichmäßigem Blubbern. |
| **V8 Brutal** | Offene Anlage: donnernd, Fehlzündungen im Schub, scheppernder Bass. |
| **Track V10** | Voller, dichter Zehnzylinder. |
| **Grand V12** | Seidig und mächtig, singt oben heraus. |
| **XTREME** | Experimentell: tief, hochdrehend, Turbo, Flammen. |
| **Custom** | Selbst eingestellt. |
| **Cinema** | Elektro: großes Kino, Blech und Chor schwellen an |
| **Raumschiff** | Elektro: schwebend, singt beim Beschleunigen |
| **Düsenjet** | Rauscht und heult wie eine Turbine |
| **8-Bit** | Spielhalle: die Drehzahl als Tonleiter |
| **Orgel** | Kirchenorgel mit vollem Werk |
| **Furzmobil** | Flattert, knattert, peinlich |
| **Kater** | Schnurrt im Leerlauf, faucht beim Gasgeben |
| **Wankel** | Brap im Leerlauf, sägt oben heraus |
| **Traktor** | Vier große Zylinder, tuckert gemütlich |

**Hörproben** (so, wie sie im Auto ankommen: 24 kHz mono; Leerlauf, Vollgas bis 4800 U/min, Schub, Konstantfahrt,
Teillast): [B58](docs/audio/tomwrks_b58_24k.wav) · [B58 Brutal](docs/audio/tomwrks_b58x_24k.wav) ·
[V8 Brutal](docs/audio/tomwrks_v8x_24k.wav)

### Einstellungen

- **Neu in 1.4.0:** iDrive-Controller bedient die Seite und Klapperfrequenz (Gruppe „Auto und Musik“), Resonanz-Suche
  (Experten), Tonweg „Active-Sound-Kanal (experimentell)“
- **Erste Seite:** Sound aktiv, Profil, Lautstärke, Maximale Lautstärke, Bass, Boxenschutz, Turbo-Sound, Pops and Bangs,
  Unterbrechung beim Hochschalten, Startsound, stumm im Stand, leiser bei Telefon/Ansagen
- **Auto und Musik**, **Motor anpassen**, **Experten:** alles Übrige
- Alle Klang-Einstellungen wirken sofort, auch während der Fahrt (Tests: `test_autostart.js`, `test_tomwrks_route.js`)
- **Keine Ansteuerung einzelner Lautsprecher:** Der Overlay-Weg ist mono, der Weg über die Musik stereo; die Verteilung
  auf vorn und hinten macht der Verstärker.
- **Testsound** (9 s) und **Audio-Diagnose** (Ampel-Karten, technische Details, QR-Log) auf der App-Seite

### So kommt der Ton in die Lautsprecher

Store-Apps haben keine Audio-Schnittstelle. Deshalb erzeugt das Tool **TomWrks Sound Audio** (ein kleiner Root-Dienst
auf dem Head Unit) den Sound und schreibt ihn über ALSA in einen Audiokanal des BMW-Systems (SmartX). Die App liest die
Fahrzeugdaten, schickt sie über einen Unix-Socket an den Dienst und bittet den GENIVI-Audiomanager, den Kanal mit den
Lautsprechern zu verbinden – nur solange Ton gebraucht wird.

Der Overlay-Weg ist mono und klingt hörbar über den Mitten-Lautsprecher im Armaturenbrett. Er bekommt darum
automatisch einen strengeren Tiefton-Schutz. Der Weg über CarPlay- bzw. Android-Auto-Musik ist stereo; Knaller und
Lader liegen dort leicht seitlich. Vorn und hinten getrennt ansteuern kann eine App auf dem MGU nicht: Das macht der
Verstärker über AVB, und das bleibt unangetastet.

Der Gang kommt aus `VehicleInformation.statusGearboxDrive`, ersatzweise aus `DataPowerTrain2.statusGearSelectionDrive`.
Beide sind in der `app.json` als `_optional` eingetragen: Fehlen sie im Auto, läuft die App wie sonst, nur ohne
Ganganzeige und ohne Schalteffekt.

---

## Installation

Voraussetzung ist ein iDrive 7 (MGU) mit Root-Zugang und installiertem
[MGU Store](https://github.com/robertnisipeanu/mgu-store).

1. **MGU Store → Einstellungen → Quelle hinzufügen**
2. `DEIN_GITHUB_NAME/tomwrks-mgu-apps` eintragen, Zweig (Branch) **`main`** wählen
3. **TomWrks Sound** installieren. Das Tool **TomWrks Sound Audio** kommt als Abhängigkeit automatisch mit.
4. App öffnen, **Testsound** drücken – fertig. Updates kommen über den Store.

Die IDs (`tomwrks_sound`, `tomwrks-audiod`), Sockets, Dateien und der Dienstname sind eigene: TomWrks Sound lässt sich neben
Sound Drive installieren, ohne dass sich beide in die Quere kommen. **Aktiv sollte aber nur eine der beiden Apps sein**,
sonst spielen zwei Motorsounds über denselben Audiokanal – die andere in den Einstellungen auf „Sound aktiv: aus“ stellen.

| Komponente | Version |
|---|---|
| TomWrks Sound (App) | 1.5.0 |
| TomWrks Sound Audio (Tool) | 1.5.0 |

Nur für **iDrive 7** (`"mguHmi": ["ID7"]`). Neu und im Auto noch nicht bestätigt sind Gangsignal, Schalteffekt, das
B58-Profil und alles aus 1.4.0 (Testplan in [docs/TECHNIK.md](docs/TECHNIK.md#9-testplan)) – Tonweg und Dienst stammen im Kern aus Sound Drive.

---

## Für Entwickler

| Pfad | Inhalt |
|---|---|
| `apps/tomwrks_sound/` | App: `main.js`, `ui.js`, `car_route.js` (Tonweg), `audio_link.js` (zum Dienst), `vehicle_feed.js` (Fahrzeugdaten, Gang, Schaltererkennung), `diagnose.js` |
| `tools/tomwrks-audiod/` | Audio-Dienst: Klang (`synth.js`, `profiles.js`), Aufnahme-Bank (`bank.js`), Takt (`engine.js`), Ausgabe und Mischen (`alsa_play.py`) |
| `docs/TECHNIK.md` | Technik 1.4.0: Tonwege und Grenzen des MGU, Klappern, Bedienung, Testplan PC/Auto, Änderungsprotokoll |
| `kit/runtime/` | Laufzeit des Kits (Bildschirm, Signale, Einstellungen), wird in jede App gepackt |
| `kit/tools/` | `build.py` (baut die App auf dem Head Unit), Tests und Klang-Werkzeuge |
| `mgu-repo.json` | was der MGU Store aus diesem Repository anbietet (Layout „Repo tree“) |

Alles läuft mit Node (auf dem Head Unit 8.16) und Python 3.12, ohne Auto:

```bash
node kit/tools/test_quick.js          # kurz, unter 15 s
node kit/tools/test_quick.js --full   # alles samt Dauertests (einige Minuten)
node kit/tools/tomwrks_calibrate.js b58 --wav docs/audio --rate 24000   # Hörprobe schreiben
node kit/tools/tomwrks_orders.js b58 --rpm 1500,3000,5000 --load 0.05,1   # Motorordnungen, Pegel, Crest
python3 kit/tools/tomwrks_bank.py <aufnahmen> <ziel> --profile b58         # Aufnahme-Bank bauen
```

### Am PC testen

Unter Windows `Simulator.cmd` doppelklicken (braucht nur Node.js) oder `node sim/server.js` starten. Der Browser zeigt den
Bildschirm der App und spielt den Ton; gefahren wird mit Tastatur, Gamepad, Prüfstand oder Fahrprogramm. Es läuft der echte Code
von App und Dienst; nachgebildet sind Auto, Audiomanager und Soundkarte (`alsa_play.py` läuft nicht). Speichern in
`apps/tomwrks_sound` oder `tools/tomwrks-audiod` startet den betroffenen Teil neu.

`profiles.js` muss in App und Dienst identisch sein (`cmp tools/tomwrks-audiod/profiles.js apps/tomwrks_sound/profiles.js`);
die Tests prüfen das. **Das BMW-SDK (`oap-sdk/`) gehört nicht ins Repository** (steht in der `.gitignore`): Das Head Unit holt es sich selbst
aus einer BMW-App. Der Code der App ist Node-8-kompatibel (kein `?.`, kein `??`, keine Klassenfelder).

---

## Danksagung

- **[Nico1003/sound-drive](https://github.com/Nico1003/sound-drive)** (MIT): die Grundlage dieses Projekts – Klangsynthese,
  Audiomanager-Weg, Dienst, Diagnose und Tests stammen von dort
- **[cauliflowermossgrape/idrive7-apps](https://github.com/cauliflowermossgrape/idrive7-apps)** (MIT): Kit, Laufzeit und
  Build
- **[Robert Nisipeanu / MGU Store](https://github.com/robertnisipeanu/mgu-store)**: Store, Renderer und Veröffentlichungsregeln
- Die Danksagungen von Sound Drive gelten weiter: Moonride (JustAnotherPU),
  [M850i-amn/idrive7-apps](https://github.com/M850i-amn/idrive7-apps),
  [loenne007/idrive-enginesound](https://github.com/loenne007/idrive-enginesound),
  [NamelsMissing/mgu-apps](https://github.com/NamelsMissing/mgu-apps),
  [Vizualyse/idrive-apps](https://github.com/Vizualyse/idrive-apps),
  [pllanaio/bmw-airplay](https://github.com/pllanaio/bmw-airplay) und Intels
  [AVB-AudioModules](https://github.com/intel/AVB-AudioModules) (BSD-3-Clause)

Der Klang folgt dem physikalisch informierten Ansatz von Baldan et al. (2015, „Physically informed car engine sound
synthesis“).

## Lizenz

[MIT](LICENSE). Die Copyright-Zeilen der Originalprojekte bleiben erhalten.

## Logfahrt mit iDrive 7

1. Im Stand **Settings → Logfahrt & Vehicle Diagnostics → Neue Logfahrt starten** wählen. Der Systemscan läuft einmal. Die zehn Minuten Aufnahmezeit beginnen mit der Anzeige **Aufzeichnung**. Die App darf anschließend im Hintergrund weiterlaufen.
2. **Pausieren** unterbricht die Messung. **Fortsetzen** beginnt einen neuen Zeitabschnitt. **Um 5 Minuten verlängern** und **Logfahrt beenden** ändern die laufende Fahrt. Beim automatischen oder manuellen Ende auf **Abgeschlossen** warten.
3. Unter **Abgeschlossene Logfahrten und Export** die Fahrt wählen. Die App zeigt die Inhalte des HTML-Berichts in ihrer nativen Ansicht. **Diagnosebericht exportieren** stellt das geprüfte ZIP unter dem angezeigten Pfad im App-Datenverzeichnis bereit, unter `logfahrten/Export/trip-…/`. Jede Fahrt hat einen eigenen Ordner, auch bei gleicher Startminute. Das ZIP über den bestehenden Dateizugriff auf das MGU kopieren. Der Dateiname verwendet UTC.
4. Das gesamte ZIP an GPT Astra übergeben. Geeigneter Auftrag: „Lies README_AI_ANALYSIS.txt und prüfe die Vollständigkeit. Vergleiche die RPM- und Pedalereignisse, die erste Nutzung eines Werts, die Socket-Übergabe, die Verarbeitung im Audio-Dienst und die Pufferdaten. Belege jede Empfehlung mit Signal, Zeitfenster und Messwert. Kennzeichne technische Vermutungen.“

Die Funktion nutzt Python 3 (auf dem MGU z. B. das bereits für Sound verwendete mgu-python) und dessen Standardbibliothek. Ein eigener Prozess schreibt die Rohdaten fortlaufend und prüft das ZIP. Die App begrenzt die Schreibwarteschlange auf rund 256 KiB zuzüglich einer Zeile und zählt verworfene Zeilen. Bei knapper Speicherkapazität beendet sie die Messung vorzeitig. Vorhandene Fahrten werden aufbewahrt. Abgebrochene Exporte können komprimierte Rohdaten im Sitzungsordner hinterlassen.

**Reichweite der Messung.** Beim Bau auf dem Gerät erweitert der Kit die Abonnements anhand seines BMW-Katalogs um passende Fahrzeug-, Antriebs- und Fahrdynamikfelder mit Notifier auf den im Katalog benannten Instanzen. Ohne Gerätekatalog behält der Build die bisherigen Sound-Freigaben. Zusätzliche dokumentierte Kandidaten bleiben im Inventar und werden nur mit passender installierter Felddefinition abonniert. Bei der Fahrt erfasst die App den lesbaren Katalog, Linux-Dienste und Kommunikationsschnittstellen, SmartX-Endpunkte, ALSA-PCM-Zustände, drei AudioManager-Listen und die bestehenden Sound-Ereignisse. Berechtigungen und tatsächlicher Empfang sind im ZIP getrennt ausgewiesen. Namen dokumentierter Dienste liefern keine physische ECU-Zuordnung. Namensbasierte Parameterkandidaten benötigen eine fachliche Prüfung.

**Zeitbasis.** In vehicle_data.jsonl sind Zeitangaben in Millisekunden relativ zum monotonen App-Anker gespeichert. `seq` verbindet Fahrzeugereignisse mit Motorsamples und Socket-Nachrichten. `traceId` verbindet eine Übergabe mit der optionalen Bestätigung des aktualisierten audiod. Sie misst dessen lokale Parameterverarbeitungsdauer und die vollständige Socket-Rundreise auf der App-Uhr. Ältere Dienste bleiben kompatibel und liefern keine Bestätigung. Pausen zählen nicht zu den Empfangsintervallen. Jitter ist deren Populationsstandardabweichung. Ohne Quelluhr oder Quellsequenz bleiben Quelllatenz und fehlende Quellupdates unbekannt. Die physische Lautsprecherlatenz erfordert eine separate Messung.

Die Diagnose verändert keine Audioverbindungen und startet keine Testtöne. Das bestehende Sound-Routing arbeitet wie bisher. Die bereitgestellten Fahrzeugangaben sind Projektvorgaben. Simulatorfahrten sind im Export gekennzeichnet.
