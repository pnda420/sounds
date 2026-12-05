# Leitfaden für Entwickler und KI-Assistenten

Dieses Dokument soll reichen, um sicher am Projekt weiterzuarbeiten, ohne das System erneut komplett zu untersuchen.
Stand: **1.6.0**, Branch `1.6`. Sicherungsstand davor: Git-Tag `backup/vor-1.6.0` (= 1.5.0).

## 1. Ziel

TomWrks Sound erzeugt live einen Motorsound auf einem **BMW MGU / iDrive 7** (Zielauto: 420i Gran Coupé **G26**, 2021,
**B48** 4-Zylinder 184 PS, ZF 8-Gang-Automatik) und spielt ihn über die Fahrzeuglautsprecher – gesteuert von Drehzahl,
Last, Gang und Tempo. Installation über den MGU Store. Grundsätze (nicht verhandelbar): CarPlay, Android Auto, Radio,
Navigation, Telefon, PDC/Warntöne, Lautstärke und BMW-Systemtöne dürfen nicht beeinträchtigt werden; nur passiv lesen;
keine BMW-Systemdateien, AVB-/Verstärker-Konfiguration oder Fahrzeugnetze verändern; keine Codierung, keine Schreibbefehle.

## 2. Architektur in einem Satz

App (Node 8, `apps/tomwrks_sound`) liest SOME/IP-Fahrzeugsignale → schickt `params` über einen Unix-Socket an den
Root-Dienst (`tools/tomwrks-audiod`) → der synthetisiert (24 kHz) und schreibt über `alsa_play.py` entweder in einen
SmartX-Kanal (Overlay, Audiomanager-Verbindung durch die App) oder mischt in den Ringpuffer von CarPlay/Android Auto
(Media). Details: [ARCHITECTURE.md](ARCHITECTURE.md).

## 3. Wichtige Dateien

| Datei | Wofür man sie anfasst |
|---|---|
| `apps/tomwrks_sound/vehicle_feed.js` | neue Signale, Lastmodell, Schub, Schalteffekt-Logik, Drehzahl-Fortschreibung |
| `apps/tomwrks_sound/car_route.js` | Audio-Modi, Audiomanager, Absenken, Statusanzeige |
| `apps/tomwrks_sound/main.js` | Einstellungen → Dienst-Konfiguration, Wechsel der Wege, Bedienung, `VERSION` |
| `apps/tomwrks_sound/app.json` | Version, Signal-Rechte, Einstellungen (Optionen, `default`, `reset`, `aliases`, `group`) |
| `tools/tomwrks-audiod/synth.js` | Klang, Effekte, Pegelkarte, Begrenzer |
| `tools/tomwrks-audiod/profiles.js` | Profile (danach nach `apps/tomwrks_sound/profiles.js` kopieren!) |
| `tools/tomwrks-audiod/engine.js` | Takt, Vorlauf, Geräte, Musikstrom-Beobachtung |
| `tools/tomwrks-audiod/alsa_play.py` | ALSA/SmartX-Ausgabe, Einmischen, Ringpuffer |
| `tools/tomwrks-audiod/component.json`, `tomwrks-audiod.js` | Tool-Version (muss zur App passen) |
| `kit/tools/test_tomwrks_route.js` | Haupttestdatei (~100 Tests) |
| `kit/tools/tomwrks_replay.js` | Logfahrt durch `vehicle_feed.js` schicken und messen |

## 4. Signale (Kurzfassung, voll: [VEHICLE_SIGNALS.md](VEHICLE_SIGNALS.md))

| Signal | Provider · Feld · Mitglied | Skalierung | Rate |
|---|---|---|---|
| Drehzahl | `de.bmw.infotainment.vehicle.CDS` · `statusEngineSpeed2` · `actualValueRPMEngineCrankshaft` | ×0,25 | 8,8 Hz |
| Achse/Schalt-/Pedal-Flag | `de.bmw.powertrain.Powertrain` · `WheelMomentDrive4` | Achse: `swap16(raw) − 2000` U/min (aus Daten, unbestätigt) | 50 Hz |
| Moment | `de.bmw.infotainment.drivingexcitement.FES` · `statusActualValueTorque2` · `actualValueTorqueCrankshaft` | ×0,5 − 1023,5 Nm | 23 Hz |
| Tempo | `de.bmw.infotainment.vehicle.Vehicle2` · `statusCarSpeed2` · `speedVehicleCentreOfGravity` | ×0,015625 km/h | 43 Hz |
| Gang | `de.bmw.infrastructure.VehicleInformation` · `DataPowerTrain2` · `statusGearSelectionDrive` | `_1`…`_9`, N, R, P | Ereignis |
| Pedal | `de.bmw.powertrain.AcceleratorPedal` · `AngleAcceleratorPedal` | ×0,025 % (unbestätigt), 4089 ungültig | 9,4 Hz |
| nicht verfügbar im G26 | `statusGearboxDrive`, `FES.statusFESVehicleDynamicSwitchHMI` (Fahrmodus) | | |

Keine ECU-Zuordnung bekannt; keine Steuergeräte oder IDs erfinden.

## 5. Audio-Routing (voll: [AUDIO_ROUTING.md](AUDIO_ROUTING.md))

- **Media (Standard)**: `mix:CarPlayMain_CF_48_STEREO` bzw. `mix:AndroidAutoMedia_CF_48_STEREO` – kein Audiomanager, stereo,
  nur hörbar, solange CarPlay/Android Auto Wiedergabe schreibt. Sonst „Media wartet“, **kein** Overlay-Ersatz.
- **Overlay**: Quelle 1048 `OAPGenericOverlay` → Senke 1024 `MediaSink_Front`, Kanal `Media_Overlay_Converter_Source_CF_24_MONO`
  (24 kHz mono, Mitten-Lautsprecher, Auto senkt Musik).
- **Automatisch**: Media bei laufender Wiedergabe, sonst Overlay.
- **activeSound** (experimentell): Quelle `ActiveSoundMedia` – existiert im G26 nicht.
- IDs aus der Logfahrt: CarPlayMedia 266, AndroidAutoMedia 273, OAPGenericMedia 1046 (kein SmartX-Kanal), MainSink 1.

## 6. Sound-Engine

Physikalisch informiert (Impulse je Zündung, Auspuff-Wellenleiter, Körperschall, Innenraum) + Ordnungsschicht +
Pegelkarte + Effekte + Schutz (LR4, Kerbfilter, Lookahead-Begrenzer). Profile: [SOUND_PROFILES.md](SOUND_PROFILES.md).
Synthese-Rate 24 kHz auf dem Auto (Kanal-Rate; Media wird im Player auf 48 kHz gebracht).

## 7. Build und Tests

```bash
node kit/tools/test_quick.js            # Kern, < 30 s
node kit/tools/test_quick.js --full     # dazu Chaos, Ende-zu-Ende, Dienst, Knackser-Suche, Dauertest (~ 8 min)
node kit/tools/test_runtime.js          # Kit
node kit/tools/test_logfahrt.js         # braucht "python3" im PATH (unter Windows nicht vorhanden → dort scheitert der Export-Teil)
python kit/tools/test_logfahrt_inventory.py
node kit/tools/tomwrks_orders.js b58 v8x --rpm 1500,3000,5000 --load 0.05,1   # Klangmessung
node kit/tools/tomwrks_replay.js logfiles/<Logfahrt>                         # echte Fahrt nachspielen (Logs nur lokal)
cmp tools/tomwrks-audiod/profiles.js apps/tomwrks_sound/profiles.js           # müssen gleich sein
node sim/server.js                      # PC-Simulator (Windows: Simulator.cmd)
```

Bauen: auf dem Head Unit durch den MGU Store (`mgu-repo.json` → `kit/tools/build.py <id>` mit dem SDK des Geräts). Es
gibt keinen PC-Build mit SDK; `dist/`, `oap-sdk/`, `*.mgu`, `*.tgz` gehören nicht ins Repository.
CI: `.github/workflows/app-tests.yml` (Ubuntu, Node 22, Python 3.12).

## 8. Technische Grenzen

- Kein Stereo-Medienweg ohne laufende CarPlay-/Android-Auto-Wiedergabe (keine eigene Medienquelle mit SmartX-Kanal).
- Kein Zugriff auf einzelne Lautsprecher/Zonen (Verstärker über AVB).
- Drehzahl nur 8,8 Hz vom Auto; Feinauflösung nur über die Achse und nur bei geschlossenem Antriebsstrang.
- Fahrmodus und `statusGearboxDrive` kommen im G26 nicht an.
- Lautsprecher-Latenz nicht gemessen.
- Store-Apps haben keine Audio-API; alles Akustische läuft über den Root-Dienst.

## 9. Bekannte Probleme

- Media im G26 als Standard noch nicht im Auto bestätigt (Prüfplan: AUDIO_ROUTING.md).
- `test_logfahrt.js` scheitert unter Windows (ruft `python3`; außerdem misst der Export dort keinen Worker-Speicher).
- Die Achs-Dekodierung ist aus Daten abgeleitet; bei anderen Fahrzeugen schaltet die Selbstprüfung (6,6–9,3 U/min je km/h)
  sie ab.

## 10. Entscheidungen

| Entscheidung | Grund |
|---|---|
| Standard **Media** statt Overlay (1.6.0, einmaliger `reset: 160`) | Overlay klingt wie eine Durchsage über den Mitten-Lautsprecher; Media ist stereo, unterbricht nichts |
| Kein automatischer Overlay-Ersatz im Media-Modus | Nutzerwunsch: Overlay nur manuell (oder „Automatisch“) |
| `OAPGenericMedia` nicht verwenden | kein SmartX-Kanal; als Medienquelle würde es CarPlay ablösen |
| `MediaSink_AudioOut_Front_…` nicht beschreiben | vermutlich hinter Lautstärke/Absenkung → Warn-/Umgebungsgeräusche und Knopf nicht mehr garantiert |
| Nie `setVolume` / `setConnectionVolumeStep` | im Auto ließ sich danach die Musik nicht mehr lauter drehen |
| Schalteffekt beim Drehzahlabfall statt bei der Gangmeldung | Gangmeldung ~0,7 s zu früh (Logfahrt) |
| Achs-Fortschreibung statt stärkerer Vorhersage | echte Messwerte (50 Hz) statt Extrapolation; kein Vorauseilen |
| Startaussetzer heben die Vorlauf-Untergrenze nicht | Logfahrt: sonst 200 ms Verzögerung für die ganze Fahrt |
| Synthese 24 kHz | halbe Rechenzeit; Overlay ist 24 kHz, Innenraum dämpft über 6 kHz ohnehin |
| Lookahead-Begrenzer statt Abschneiden, LR4-Boxenschutz | keine Verzerrung, kein Klappern; nicht leichtfertig ändern |
| Profil-IDs unveränderlich | stehen in gespeicherten Einstellungen |

## 11. Was auf keinen Fall verändert werden darf

- Keine Schreibzugriffe auf Fahrzeugnetze/Steuergeräte, keine Codierung, keine AVB-/Verstärker-/BMW-Systemdateien.
- Nie Lautstärken im Audiomanager setzen; nie fremde Verbindungen trennen außer derselben eigenen Quelle.
- `smartx_lock()` in `alsa_play.py` nicht entfernen (sonst bleibt CarPlay nach root-Öffnen stumm).
- Der Mischer schneidet nie ab und senkt die Musik höchstens auf 75 % (`Mixer.DUCK_MIN`).
- Begrenzer-Decke/Notbremse (`LIM_CEIL`, `SAFE`) und Boxenschutz nicht abschwächen ohne Messung.
- `profiles.js` in App und Dienst identisch halten; IDs nicht umbenennen.
- Node-8-Syntax beibehalten (kein `?.`, `??`, Klassenfelder, `Array.prototype.flat`, …).
- Das BMW-SDK (`oap-sdk/`) und Logfahrten (`logfiles/`) nie einchecken.

## 12. Änderungen sicher testen

1. `node kit/tools/test_quick.js` vor und nach jeder Änderung; bei Klang/Dienst zusätzlich `--full`.
2. Klangänderung: `tomwrks_orders.js` vor/nach vergleichen (führende Ordnung, Crest, Spitze ≤ 0,89 am Begrenzer, CPU).
3. Fahrzeugdaten-Änderung: `tomwrks_replay.js` gegen eine echte Logfahrt (Pakete/s, Fehler, Schalteffekt-Wartezeit).
4. Simulator hören (`node sim/server.js`).
5. Version in `app.json` (`version`, `requires`), `main.js`, `component.json`, `tomwrks-audiod.js` und im
   Versionstest (`test_tomwrks_route.js`) gemeinsam erhöhen.
6. Im Auto: zuerst im Stand, Prüfplan in AUDIO_ROUTING.md; danach eine Logfahrt (Einstellungen → Logfahrt).
7. Unterscheiden und dokumentieren: gemessen (Logfahrt) / im Auto gehört / nur Simulator / vermutet.

## 13. Versionshistorie (kurz)

1.0 Fork von Sound Drive · 1.1 Turbo/Pops-Schalter, Boxenschutz · 1.2 DSG, neue Sounds · 1.3 PC-Simulator · 1.4 Active Sound
(Ordnungen, Pegelkarte, Begrenzer, Controller) · 1.5 Logfahrt & Vehicle Diagnostics · **1.6 Logfahrt-basierte Optimierung:
Audio-Modi Media/Overlay/Automatisch, 50-Hz-Antriebsdaten, Schalteffekt-Timing, Startlatenz, Power Four mit Lader,
V8-Brutal-Ordnungen, Dokumentation**.
