# Architektur

TomWrks Sound 1.6.0 für BMW MGU / iDrive 7 (Ziel: 420i Gran Coupé G26, B48). Zwei Pakete aus diesem Repository, beide über
den MGU Store installiert:

| Paket | Pfad | Läuft als | Laufzeit |
|---|---|---|---|
| **TomWrks Sound** (App, ID `tomwrks_sound`) | `apps/tomwrks_sound/` | Store-App (Benutzer des HMI), Autostart im Hintergrund | Node 8.16 (MGU), Kit `kit/runtime` |
| **TomWrks Sound Audio** (Tool, ID `tomwrks-audiod`) | `tools/tomwrks-audiod/` | systemd-Dienst `tomwrks-audiod.service` als root | Node 8.16 + Python 3.12 (mgu-python) |

## Datenfluss

```
 Fahrzeug (Steuergeräte, unbekannt)
   │  SOME/IP-Benachrichtigungen (kein Polling)
   ▼
 vehicle_feed.js ─────────────────────────────────────────────────────────────────────────────┐
   CDS.statusEngineSpeed2        8,8 Hz  Drehzahl ──┐                                         │
   Powertrain.WheelMomentDrive4   50 Hz  Achse, Schalt-Flag, Pedal-Flag ─► Fortschreibung      │
   FES.statusActualValueTorque2   23 Hz  Moment ──► Last, Schub                                 │
   Vehicle2.statusCarSpeed2       43 Hz  Tempo                                                  │
   VehicleInformation.DataPowerTrain2    Gang ──► Schalteffekt vormerken / Zwischengas          │
   └─► 'sample' {rpm, load, speed, overrun, gear} bis ~50/s · 'shift' · 'downshift'            │
   ▼                                                                                          │
 main.js (Kern, auch ohne sichtbare Seite)                                                     │
   Einstellungen → cfg  ·  Fahrmodus  ·  Stumm im Stand  ·  Testsound  ·  Diagnose              │
   ▼                                   ▼                                                      │
 audio_link.js                       car_route.js ── SOME/IP ──► GENIVI Audiomanager           │
   Unix-Socket, JSON-Zeilen            Audio-Modus Media/Overlay/Automatisch                    │
   /run/tomwrks-audiod/audiod.sock     connect/disconnect (Overlay), Absenken, Lautstärkeknopf  │
   ▼                                                                                          │
 tomwrks-audiod.js (Dienst) ──► engine.js ──► synth.js (+ profiles.js, bank.js)                │
                                   Takt 10 ms, Vorlauf 60–200 ms adaptiv                       │
                                   ▼                                                          │
                                alsa_play.py (Kindprozess, Echtzeit-Priorität)                 │
                                   play: ALSA plug:smartx:Media_Overlay_Converter_Source_CF_24_MONO (Overlay)
                                   mix:  /dev/shm/smartx_CarPlayMain_CF_48_STEREO_p_ringbuffer (Media)
                                   ▼
                                SmartX → Verstärker (AVB) → Lautsprecher
 ui.js ◄── main.js (Zeichnen über kit/runtime/display.js, GPU-Renderer mgu-render, Touch, iDrive-Controller)
```

## App (`apps/tomwrks_sound/`)

| Datei | Aufgabe |
|---|---|
| `main.js` | Einstieg (`mgu.run`): `background()` (Autostart) und `start()` (Seite) teilen einen Kern (`startCore`). Liest Einstellungen nur bei Änderung, baut die Dienst-Konfiguration (`synthCfgCache`), verknüpft Feed → Link, steuert Tonweg-Wechsel (erst ausblenden, dann umschalten), Testsound, Diagnose, Bedienung (Touch, Controller, Lautstärke-Regler). `VERSION`. |
| `vehicle_feed.js` | Abos und Dekodierung der Fahrzeugsignale, Lastberechnung, Schub, Zwischengas-Erkennung, Drehzahl-Fortschreibung über die Hinterachse, Schalteffekt (vormerken → beim Drehzahlabfall auslösen), Runterschalt-Ereignis, Wiederholung fehlgeschlagener Abos. |
| `audio_link.js` | Verbindung zum Dienst über Unix-Socket (zwei Pfade), Pakete `config`, `params`, `test`, `sweep`, `diag`; Keepalive 500 ms; Status/Diagnose zurück. |
| `car_route.js` | Audio-Modi und Tonwege (`ROUTES`), Audiomanager-Verbindung, Statusmodell (`status()/ok()/short()`), Absenken bei Telefon/PDC, Lautstärkeknopf-Logik und -Ausgleich, Aufräumen eigener Verbindungen. |
| `profiles.js` | Kopie von `tools/tomwrks-audiod/profiles.js` (Namen/Auswahl). |
| `ui.js` | Zeichnet die Seite (Drehzahlmesser, Gang, Kacheln, Ein/Aus, Lautstärke, Custom, Diagnose); auch im PC-Simulator. |
| `diagnose.js` | Ampel-Karten der Audio-Diagnose. |
| `logfahrt.js`, `logfahrt_ui.js`, `logfahrt_worker.py` | Passive Logfahrt (10 min Aufzeichnung, Systemscan, ZIP-Export mit KI-Bericht). |
| `clock.js` | Monotone Uhr (unabhängig von Uhrzeit-Sprüngen). |
| `app.json` | Manifest: Version, Signale (Rechte, `_optional`), Bildschirm, Einstellungen (inkl. `reset`/`aliases` für Umstellungen). |

## Dienst (`tools/tomwrks-audiod/`)

| Datei | Aufgabe |
|---|---|
| `tomwrks-audiod.js` | Socket-Server, Protokoll, Statusdatei, Diagnose-Prozess (`--diag-json`). `VERSION`. |
| `engine.js` | Taktgeber (10 ms aktiv / 200 ms ruhig), Vorlauf-Regelkreis mit Rückmeldung des Players, Gerätewahl (`smartx:…` / `mix:…`), Musikstrom-Beobachtung (`MixProbe`), Testsound, Resonanz-Suche, Aufnahme-Bank laden, Begrenzer-Statistik. |
| `synth.js` | Klangsynthese (siehe [SOUND_PROFILES.md](SOUND_PROFILES.md)); keine Allokationen in der Audio-Schleife; Steuergrößen alle 32 Samples. |
| `profiles.js` | Profile und Ordnungskarten (gemeinsam mit der App). |
| `bank.js` | Optionale Aufnahme-Bank (eigene WAV-Schleifen), Vorbereitung in einem Kindprozess. |
| `alsa_play.py` | Player ohne aplay (ctypes → libasound): `play` (SmartX über ALSA, Stille-Schutz, Überblenden bei Stocken, Pegel über fd 3), `mix` (Einmischen in einen Ringpuffer, 24 → 48 kHz), `rings` (Diagnose). |
| `tomwrks-audiod.sh`, `.service`, `component.json` | Start, systemd-Einheit, Store-Komponente. |

## Kit (`kit/`)

`kit/runtime/` wird in jede App gepackt: `mgu.js` (Einstieg, Einstellungen mit `aliases`/`reset`, Hintergrund), `signals.js`
(SOME/IP über das BMW-SDK), `display.js`/`renderd.js` (GPU-Renderer, Touch, Controller-Schleuse), `record.js`/`canvas.js`
(Zeichnen). `kit/tools/build.py` baut die App **auf dem Head Unit** mit dessen SDK (`oap-sdk/`, nie im Repository).

## Abhängigkeiten

- Head Unit: Node 8.16 (App und Dienst), mgu-python 3.12 mit `ctypes`/`audioop`, `libasound.so.2`, SmartX, GENIVI
  Audiomanager (`org.genivi.am.commandinterface.CommandControl`, Instanz 1), MGU Store.
- Keine npm-Pakete. Node-8-kompatible Syntax (kein `?.`, `??`, keine Klassenfelder).
- PC: Node ≥ 8 (Tests nutzen moderne Node-Versionen), Python 3.12 für die Python-Tests.

## Protokoll App ↔ Dienst (JSON-Zeilen)

| Richtung | `op` | Inhalt |
|---|---|---|
| App → Dienst | `config` | `cfg`: enabled, profile, volume, device, mixProbe, duck, hold, outDb, Profil-/Klangoptionen, custom … |
| App → Dienst | `params` | `rpm`, `load`, `speed`, `overrun`, einmalig `shift` (0..1) bzw. `down` (1 = Zwischengas im Schub, 0,5 mit Gas) |
| App → Dienst | `test`, `sweep`, `diag` | Testsound 9 s, Resonanz-Suche, technische Diagnose |
| Dienst → App | `status` | playing, opening, error, device, mix (Zustand der Musikströme), underruns, late, gapMs, leadMs, outRate/outCh, lim … |

## Threads/Prozesse und Prioritäten

- App: ein Node-Prozess; Fahrzeugereignisse und Socket asynchron; Zeichnen höchstens 30 Bilder/s, sonst 1/s.
- Dienst: Node (Echtzeit-Priorität RR 2 nur während der Wiedergabe, gesetzt vom Player) + Python-Player (RR 5).
- Audio hat Vorrang: Diagnose läuft in einem eigenen Prozess, Bank-Vorbereitung ebenso.

## Wichtige Entscheidungen

Siehe [AI_DEVELOPER_GUIDE.md](AI_DEVELOPER_GUIDE.md#entscheidungen).
