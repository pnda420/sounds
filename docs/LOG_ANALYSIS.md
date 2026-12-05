# Logfahrt-Analyse (Grundlage für 1.6.0)

Ausgewertet: **TomWrks_Logfahrt_2026-12-04_16-38** (App 1.5.0, Logfahrt-Modus, BMW 420i Gran Coupé G26, B48, MGU/iDrive 7).
Rohdaten liegen nur lokal (`logfiles/`, ~200 MB, nicht im Repository). Nachvollziehen:

```bash
node kit/tools/tomwrks_replay.js logfiles/TomWrks_Logfahrt_2026-12-04_16-38      # schickt die Fahrt durch vehicle_feed.js
```

Kennzeichnung in diesem Dokument:
**[gemessen]** in der Logfahrt bestätigt · **[vorhanden]** im System gelistet, nicht ausreichend getestet ·
**[vermutet]** technisch abgeleitet · **[nicht verfügbar]** im Auto nicht vorhanden/nie empfangen.

---

## 1. Rahmendaten [gemessen]

| Größe | Wert |
|---|---|
| Aufzeichnung | 601 s aktiv, 221 960 Fahrzeugereignisse, 174 Messreihen, 0 verworfene Zeilen, 0 Kommunikationsfehler |
| Fahrzeugidentität | nur Projektvorgabe (`vehicle_info.json`: `verified: false`) |
| Steuergeräte | **keine** physische ECU-Zuordnung möglich (`ecu_inventory.json`: 0 Zuordnungen, keine direkte ECU-Abfrage) |
| Beobachtete SOME/IP-Provider | 18 (u. a. `de.bmw.infotainment.vehicle.CDS`, `…Vehicle2`, `…FES`, `de.bmw.powertrain.Powertrain`, `…AcceleratorPedal`, `de.bmw.chassis.SpeedAcceleration`, `de.bmw.infrastructure.VehicleInformation`) |
| App | RSS Spitze 89,6 MiB, CPU 23 % eines Kerns (mit laufender Logfahrt-Aufzeichnung) |
| Sound | ab ~187 s eingeschaltet, Profil B58, Weg **Overlay** (`overlayOnly`), 24 kHz mono |

## 2. Fahrzeugsignale und Raten [gemessen]

Raten = Empfangsrate in der App (Benachrichtigungen, kein Polling). Quelluhr/-sequenz fehlen: Quelllatenz unbekannt.

| Signal | Rate | Befund |
|---|---|---|
| Drehzahl `CDS.statusEngineSpeed2` | **8,8 Hz** (Δ 114 ms, 4–543 ms) | einzige direkte Motordrehzahl; Engpass für die Reaktion |
| Hinterachsdrehzahl `Powertrain.WheelMomentDrive4.actualValueRPMBackAxleRedundant` | **50 Hz** | Rohwert byte-vertauscht: `swap16(raw) − 2000` = U/min. Abgeleitet aus der Fahrt: 7,78 U/min je km/h (p5–p95 7,73–7,83). **[vermutet → per Daten bestätigt]**, nicht von BMW dokumentiert |
| Kraftschluss/Schalten `…WheelMomentDrive4.statusPositiveEngagementPowerTrain` | 50 Hz | `TEILWEISER_KRAFTSCHLUSS_…_AUTOMATISCHER_SCHALTVORGANG_AKTIV` während jeder Schaltung (52 Abschnitte, 0,5–1,9 s) |
| Pedal-Flag `…WheelMomentDrive4.statusInterfaceDriverAssistenceSystemTargetLimit` | 50 Hz | `FAHRPEDAL_GETRETEN…` / `FAHRPEDAL_NICHT_GETRETEN…` (+ Variante mit Tempomat/ACC-Anforderung) |
| Motormoment `FES.statusActualValueTorque2` | 23 Hz | ×0,5 − 1023,5 Nm; gemessen −27…+303 Nm (B48: 300 Nm) |
| Gaspedal `AcceleratorPedal.AngleAcceleratorPedal` | 9,4 Hz | ×0,025 %; **97 Werte 4089 = ungültig** (wurden schon verworfen); Skalierung unbestätigt |
| Gang `VehicleInformation.DataPowerTrain2.statusGearSelectionDrive` | Ereignis (Ø 3 Hz) | `_1`…`_8`; kommt **zeitgleich** mit dem Schalt-Flag |
| Gang `VehicleInformation.statusGearboxDrive` | — | **[nicht verfügbar]** nie empfangen |
| Fahrmodus `FES.statusFESVehicleDynamicSwitchHMI` | — | **[nicht verfügbar]** nie empfangen → Fahrmodus kann nicht folgen |
| Tempo `Vehicle2.statusCarSpeed2` | 43 Hz (Jitter 130 ms) | ×0,015625 km/h |
| Motorstatus `CDS.statusEngineStatus` | 1,5 Hz | `MOTOR_LAEUFT` |

Vollständige Liste: [VEHICLE_SIGNALS.md](VEHICLE_SIGNALS.md).

## 3. Kette Fahrzeug → App → Dienst [gemessen]

| Schritt | Wert |
|---|---|
| Empfang → Motorsample | 0,23 ms Mittel |
| Empfang → Socket-Übergabe | 1,34 ms Mittel |
| Socket-Rundreise inkl. Verarbeitung | Median 4 ms, p90 25,6 ms, max 781 ms |
| Parameterverarbeitung im Dienst | 0,10 ms |
| Pakete an den Dienst | **8,8/s** (an die Drehzahl gekoppelt: Moment/Pedal warteten auf die nächste Drehzahl) |
| Vorlauf (Audio im Puffer) | Start 120 ms → nach den Startaussetzern **200 ms für den Rest der Fahrt** |
| Aussetzer | 25 in 10 min; **12 davon in der ersten Sekunde** nach dem Öffnen des Kanals; längste Takt-Pause 174 ms (Start), 244 ms (später) |
| Öffnen des Overlay-Kanals | 2752 ms |
| Begrenzer | 0 Clips, 0 dB Regelung im letzten Status |

**Ende-zu-Ende-Latenz bis zum Lautsprecher: unbekannt** (keine akustische Messung). Theoretisch: Datenalter (Ø ~57 ms
bei 114-ms-Takt) + Vorlauf (60–200 ms) + SmartX-Puffer (21 ms) + Verstärker/AVB (unbekannt).

## 4. Schaltvorgänge [gemessen]

Verglichen wurden die Gangmeldung und der Zeitpunkt, an dem das Verhältnis Motor/Hinterachse die Mitte zwischen alter
und neuer Übersetzung kreuzt (= tatsächlicher Wechsel):

| | Anzahl | Wechsel nach der Gangmeldung |
|---|---|---|
| Hochschalten | 34 | **Median 711 ms** (554–1213 ms) |
| Runterschalten | 22 | Median 439 ms |

Gemessene Gesamtübersetzungen (Motor/Achse, voller Kraftschluss): 3. 6,42 · 4. 5,07 · 5. 3,87 · 6. 2,94 · 7. 2,41 · 8. 1,87
(passt zu ZF 8HP × ~2,93 Achse **[vermutet]**). 1./2. streuen (Wandler offen).

→ **Befund:** Der Schalteffekt bis 1.5 setzte bei der Gangmeldung ein, also ~0,6–0,7 s **bevor** die Drehzahl fiel.

## 5. Pedal und Last [gemessen]

Pedal-Flag „losgelassen“ → Moment < 5 Nm: Median **140 ms** (p10 12, p90 220 ms, n = 30). Beim Antippen ist das Moment
ebenso noch kurz negativ – bis 1.5 konnte das als „Schub“ gelten (Knall beim Gasgeben in Brutal-Profilen **[vermutet]**).

## 6. Audio [gemessen]

| Befund | Wert |
|---|---|
| `getListMainSources` | 60 Quellen; **`ActiveSoundMedia` fehlt** → der experimentelle Active-Sound-Weg ist in diesem Auto **[nicht verfügbar]** |
| Eigene OAP-Quellen | `OAPGenericMedia` 1046 (Klasse 1, Medien), `OAPGenericInterrupt` 1047, `OAPGenericOverlay` 1048 (Klasse 2) – alle A_AVAILABLE |
| Senken | `MainSink` 1 (vol 25), `FingerPrintSink` 256, `MediaSink_Front` 1024, `VideoBuffer` 1025 |
| Verbindungen beim Scan | 129→387 (delay 37), **266 CarPlayMedia → 1024 CS_CONNECTED** (delay 170) |
| SmartX-Kanäle | 28, u. a. `CarPlayMain_CF_48_STEREO`, `AndroidAutoMedia_CF_48_STEREO`, `Media_Overlay_Converter_Source_CF_24_MONO`, `MediaSink_AudioOut_Front_CF_48_COMBINED_STEREO_MULTICHANNEL`; **kein** Kanal für `OAPGenericMedia` und kein `ActiveSoundMedia_*` |
| ALSA | Karte `apl_mgu`, nur BT-PCMs sichtbar (SmartX läuft über das ALSA-Plugin) |
| Diagnose `rings` | **Zeitüberschreitung nach 8 s** (Python-Schleife über alle Ringpuffer) |

Details und Entscheidungen: [AUDIO_ROUTING.md](AUDIO_ROUTING.md).

## 7. Identifizierte Probleme → Maßnahmen in 1.6.0

| # | Problem (Beleg) | Maßnahme | Prüfung |
|---|---|---|---|
| 1 | Drehzahl nur 8,8 Hz, Moment/Pedal warten auf sie | 50-Hz-Achse abonniert; Drehzahl zwischen Meldungen = Verhältnis × Achse (nur voller Kraftschluss, kein Schalten, stabiles Verhältnis, Selbstprüfung gegen Tempo); Moment, Achse und Pedal-Flag lösen selbst Pakete aus | Replay: **42 Pakete/s** statt 8,8; 61 % über die Achse; Fehler p90 8,3 statt 17,2 U/min (gegen lineare Verbindung der Meldungen) |
| 2 | Schalteffekt ~0,7 s zu früh (§4) | Gangmeldung merkt vor, ausgelöst wird beim echten Drehzahlabfall (≥ 50 U/min bzw. 2 %), verworfen nach 1,6 s | Replay: 24/24 ausgelöst, Wartezeit Median 603 ms |
| 3 | Lupfen 140 ms zu spät erkannt; Antippen konnte als Schub gelten (§5) | Pedal-Flag: losgelassen → sofort Schub (nicht bei Tempomat/ACC, nicht in N/P); getreten → nie Schub | Test „Antrieb 50 Hz“ |
| 4 | Vorlauf blieb nach Startaussetzern 10 min auf 200 ms (§3) | Aussetzer/Pausen in den ersten 3 s nach dem Öffnen heben nur den Vorlauf, nicht die Untergrenze; Synthese wird beim Wählen des Kanals schon in dessen Rate angelegt (kein 170-ms-Umbau beim Start) | Tests „Vorlauf (1.6.0)“, „Synthese wird beim Wählen …“ |
| 5 | ActiveSoundMedia fehlt (§6) | Wert umbenannt in `activeSound` (experimentell, klar gekennzeichnet); neuer Standard **Media** = Stereo im CarPlay-/Android-Auto-Strom | Tests „Audio-Modus Media“ |
| 6 | Statuszeile konnte „verbunden“ zeigen, bevor das Auto CS_CONNECTED meldete | `CarRoute.status()/ok()`: grün nur bei beobachtetem Zustand | Test „Overlay-Status“ |
| 7 | Diagnose `rings` > 8 s | Kopfsuche mit `bytes.find` statt Python-Schleife | `test_alsa_play.py` |
| 8 | Fahrmodus nie empfangen | unverändert: Fahrmodus-Folgen bleibt ohne Wirkung, Sound wie Comfort; dokumentiert | — |
| 9 | Runterschalten ohne Ereignis | Ereignis beim Zwischengas (Drehzahl steigt nach der Gangmeldung); im Schub Knall nur in Profilen mit Fehlzündungen und mit „Pops and Bangs“ | Test „Runterschalten (1.6.0)“ |

## 8. Offen

- **Akustische Ende-zu-Ende-Latenz** im Auto messen (z. B. Handy-Aufnahme: Gasstoß im Stand, Drehzahlanzeige und Ton).
- **Media-Weg im G26 hörbar bestätigen** (siehe [AUDIO_ROUTING.md](AUDIO_ROUTING.md#prüfplan-im-auto)). Die Logfahrt lief mit Overlay.
- Neue Logfahrt mit 1.6.0: Replay-Kennzahlen gegen echte Fahrt, Aussetzer beim Start, Schalteffekt-Zeitpunkt.
- Pedal-Skalierung (×0,025 %) weiterhin unbestätigt; die App nutzt standardmäßig das Moment.
- `statusGearboxDrive` und der Fahrerlebnisschalter liefern in diesem Auto nichts.
