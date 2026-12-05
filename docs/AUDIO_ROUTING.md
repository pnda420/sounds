# Audio-Routing (MGU / iDrive 7, BMW G26)

Wie der Motorsound in die Fahrzeuglautsprecher kommt, was im Auto vorhanden ist, was getestet ist – und was nicht.
Grundlage: Code (`apps/tomwrks_sound/car_route.js`, `tools/tomwrks-audiod/engine.js`, `alsa_play.py`) und die
Logfahrt vom 04.12.2026 ([LOG_ANALYSIS.md](LOG_ANALYSIS.md)).

Kennzeichnung: **[gemessen]** in der Logfahrt · **[im Auto gehört]** frühere Rückmeldung aus dem Auto (Repository-Historie,
TECHNIK.md) · **[vorhanden]** gelistet, nicht getestet · **[nicht verfügbar]** · **[vermutet]**.

---

## 1. Grundprinzip

```
App (Store-App, ohne Audio-API)                     Dienst tomwrks-audiod (root)
 car_route.js ── SOME/IP ──► GENIVI Audiomanager      engine.js + synth.js ──► alsa_play.py
   connect/disconnect (nur Overlay)                    ├─ play: ALSA "plug:smartx:<Kanal>" (Overlay)
                                                       └─ mix:  in den Ringpuffer /dev/shm/smartx_<Kanal>_p_ringbuffer
                                                                (Media: CarPlay/Android Auto)
                           SmartX (Intel IAS SmartXbar) ──► Verstärker (AVB) ──► Lautsprecher
```

- Store-Apps haben keine Audio-Schnittstelle; der Ton entsteht im Root-Dienst.
- Hörbar wird ein eigener SmartX-Kanal nur, wenn der Audiomanager seine **Quelle** mit einer **Senke** verbindet.
- Die App verändert **keine** BMW-Systemdateien, AVB-, Verstärker- oder Fahrzeugnetz-Konfiguration und setzt nie
  Lautstärken (`setVolume` wird nicht benutzt – sonst ließ sich im Auto die Musik nicht mehr lauter drehen).

## 2. Gefundene Audioquellen [gemessen]

`getListMainSources` (60 Einträge). Klasse 1 = Medien, 2 = Overlay/Hinweis, 3 = Unterbrechung (Telefon, Sprache), 9 = Video.

| ID | Name | Klasse | Verfügbar | Bedeutung für TomWrks |
|---|---|---|---|---|
| 1 | FmDABCombined | 1 | ja | Radio |
| 2 | FmDABAnnouncement | 3 | ja | Verkehrsfunk |
| 256/257 | HFPSource_1/2 | 3 | ja | Telefon → Absenken |
| 258–260 | TelRing_Inband_1/2, TelRing_Outband | 3 | ja | Klingeln → Absenken |
| 261–264 | ServiceCall, ManualECall, ManualECallExternal, ServiceCallRing | 3 | ja | Notruf/Service → Absenken |
| 265 | CarPlayAlert | 3 | ja | → Absenken |
| **266** | **CarPlayMedia** | 1 | ja | **CarPlay-Musik; Media-Weg mischt in deren Strom** |
| 267/268/270 | CarPlayMediaTelephony, CarPlaySpeech, CarPlayDefault | 3 | ja | |
| 271/273/274 | AndroidAutoGuidance/Media/Voice | 2/1/3 | nein (kein Handy) | 273 = Android-Auto-Musik |
| 275 | Navigation | 2 | ja | Navi-Ansage (bewusst kein Absenken) |
| 276–279 | Ispeech, BT_Voice_Recognition_1/2, TTS | 3 | ja | |
| 280 | Feedback_Touch_ZBE | 2 | ja | |
| 285 | CarplayNavigation | 2 | ja | |
| 287–289 | CarLifeMedia/Navigation/Speech | – | nein | (CarLife-Quellen pausierten in Tests die Musik) |
| 290–297 | MuteIERearTHM, eSimCallSource, HAD_Speech, Tencent… | – | teils | |
| 1024 | OnlineEntertainment | 1 | ja | |
| 1026–1045 | IBA, POI, Miracast A–C, ExternalDeviceBt/Usb…, iCAMProxy, NiViProxy, VoiceNotes, VideoWidget… | – | teils | |
| **1046** | **OAPGenericMedia** | 1 | ja | Medienquelle für Apps – **kein SmartX-Kanal gefunden**, würde CarPlay als Musikquelle ablösen → nicht verwendet |
| 1047 | OAPGenericInterrupt | 3 | ja | nicht verwendet (würde Musik unterbrechen) |
| **1048** | **OAPGenericOverlay** | 2 | ja | **Overlay-Weg** (Kanal `Media_Overlay_Converter_Source_CF_24_MONO`) |
| 1049–1051 | DynamicMedia/Interrupt/Overlay | – | nein | |
| — | **ActiveSoundMedia** | — | **fehlt** | experimenteller Weg bis 1.5 → im G26 **[nicht verfügbar]** |

## 3. Senken [gemessen]

| ID | Name | Klasse | Bemerkung |
|---|---|---|---|
| 1 | MainSink | 6 | trägt die Lautstärke des Knopfs (25 beim Scan); Verbindungen dorthin lehnte das Auto ab (E_UNKNOWN) [im Auto gehört] |
| 256 | FingerPrintSink | 3 | |
| **1024** | **MediaSink_Front** | 2 | Ziel des Overlay-Wegs; CarPlayMedia 266 war beim Scan dorthin verbunden (delay 170) |
| 1025 | VideoBuffer | 3 | |

Verbindungen beim Scan: `129 → 387` (CS_CONNECTED, delay 37) und `266 → 1024` (CS_CONNECTED, delay 170).

## 4. SmartX-Kanäle [gemessen]

Format steht im Namen: `_CF_24_` = 24 kHz, `_48_` = 48 kHz, `MONO`/`STEREO`. Alle S16 bzw. laut Ringkopf; der Kopf wird nur
genommen, wenn genau eine Stelle alle Prüfungen besteht (`alsa_play.py Ring`).

| Kanal | Rate / Kanäle | Verwendung |
|---|---|---|
| `Media_Overlay_Converter_Source_CF_24_MONO` | 24 kHz mono | **Overlay** (Quelle 1048) |
| `CarPlayMain_CF_48_STEREO` | 48 kHz stereo | **Media** (Einmischen in die CarPlay-Musik) |
| `AndroidAutoMedia_CF_48_STEREO` | 48 kHz stereo | **Media** (Einmischen in die Android-Auto-Musik) |
| `MediaSink_AudioOut_Front_CF_48_COMBINED_STEREO_MULTICHANNEL` | 48 kHz, mehrkanalig | **nicht verwendet**: Ausgang hinter der Mischung [vermutet]; dort eingemischt gäbe es vermutlich weder Lautstärkeknopf noch Absenken für PDC/Gong – nicht vertretbar |
| CarPlayMain_Mono, CarPlayAlternate, AndroidAutoGuidance/Voice, CarLife*, BT_Voice_Recognition_1/2, ECNR_*, HAD_Speech, Ispeech, Nuance_*, ServiceCallRing, TelRing_Outband, Tencent*, Voip, eSimCallSource | 24 kHz mono | nicht verwendet (Sprache, Telefon, Navigation) |

Kein Kanal `ActiveSoundMedia_*`, kein Kanal für `OAPGenericMedia`.

ALSA: Karte `apl_mgu`; `/proc/asound/pcm` zeigt nur BT-PCMs – SmartX läuft über das ALSA-Plugin `smartx`.

## 5. Audio-Modi (Einstellung „Audio-Modus“, seit 1.6.0)

| Modus | Weg | Format | Lautsprecher | Audiomanager | Status |
|---|---|---|---|---|---|
| **Media** (Standard) | Einmischen in den CarPlay- bzw. Android-Auto-Musikstrom | **48 kHz Stereo** (Synthese 24 kHz Stereo, im Player auf 48 kHz) | wie Musik, alle Lautsprecher, Fader/Balance wirken | **keine** Verbindung | Weg [im Auto gehört] (bis 1.5 als „In der CarPlay-Musik“, Teil von „Automatisch“); Kanal und laufende CarPlay-Verbindung [gemessen]; als Standard im G26 **noch nicht im Auto bestätigt** |
| **Overlay** | Quelle 1048 → Senke 1024 | 24 kHz mono | wie eine Durchsage, deutlich über den **Mitten-Lautsprecher** | `connect`, gehalten solange gebraucht | [im Auto gehört], [gemessen] (Logfahrt: CS_CONNECTED, ID 3) |
| **Automatisch** | Media, solange CarPlay/Android Auto spielt, sonst Overlay | wie jeweils | wie jeweils | nur im Overlay-Teil | [im Auto gehört] (bis 1.5 Standard) |
| Active-Sound-Kanal (experimentell) | eigene Quelle `ActiveSoundMedia` → 1024 | 48 kHz stereo | — | `connect` | **[nicht verfügbar]** im G26: Quelle fehlt → klare Meldung, kein weiterer Versuch |

### Warum Media nur bei laufender CarPlay-/Android-Auto-Wiedergabe klingt

Der Media-Weg öffnet keinen Kanal und meldet keine Quelle an. `alsa_play.py mix` addiert den Motorsound in die Samples,
die CarPlay gerade in seinen Ringpuffer geschrieben hat, bevor SmartX sie liest. Steht die Musik, schreibt CarPlay nichts
– dann gibt es nichts, wo hinein gemischt werden kann; der Dienst verwirft seinen Ton in Echtzeit und die Statuszeile zeigt
**„Media wartet: keine CarPlay-/Android-Auto-Wiedergabe“**. Einen eigenen, immer verfügbaren Stereo-Medienweg gibt es im
G26 nach der Logfahrt nicht:
- `ActiveSoundMedia` fehlt;
- `OAPGenericMedia` (1046) hat keinen SmartX-Kanal, und als Medienquelle (Klasse 1) würde ihr `connect` CarPlay als
  Musikquelle ablösen bzw. pausieren – das widerspricht der Grundanforderung;
- der Ausgangskanal `MediaSink_AudioOut_Front_…` liegt hinter Lautstärke und Absenkung [vermutet].

Wer Motorsound auch ohne Musik möchte, wählt **Automatisch** (Media bei Musik, sonst Overlay) oder **Overlay**.

### CarPlay/Android Auto und BMW-Funktionen

| Funktion | Media | Overlay |
|---|---|---|
| CarPlay/Android-Auto-Musik | läuft weiter, wird nicht abgesenkt; der Motorsound ist Teil des Stroms. Reicht der Platz nach oben nicht, gibt die Musik höchstens auf 75 % nach, dann wird die Summe weich geregelt (nie abgeschnitten) | Auto senkt die Musik ab, solange die Overlay-Verbindung steht |
| Lautstärkeknopf | regelt Musik + Motorsound gemeinsam | regelt den Motorsound (Durchsage); Einstellung „Lautstärkeknopf regelt die Musik“: beim Drehen macht der Motorsound 2,2 s Platz |
| Telefon | CarPlay pausiert die Musik → Motorsound stumm | eigene Absenkung (−12 dB) per Quellname (HFP, Tel, Call …) |
| Navigation / Sprachansagen | BMW senkt den Musikstrom samt Motorsound ab | Navigation bewusst ohne Absenken; Sprachassistent mit |
| PDC, Gong, Warntöne | Systemabsenkung des Musikstroms wirkt mit | Absenkung per Quellname (pdc, park, chime, gong, warn, alert) |
| Radio, USB, Bluetooth-Audio | kein Motorsound (nur CarPlay/Android Auto haben einen beschreibbaren Strom) | Overlay über allem |
| SmartX-Sperrdatei | wird nicht angefasst (Kanal nicht geöffnet) | wird vorab mit Besitzer `ent_alsaroutingadapters` angelegt – sonst blieb CarPlay nach dem Öffnen durch root stumm [im Auto gehört] |

## 6. Umschalten und Fehlerverhalten

- **Erst ausblenden, dann umschalten:** Wechselt der gewählte Weg, setzt die App `hold` (Synthese blendet weich aus),
  wartet 200 ms und schaltet dann den Dienst auf das neue Gerät (`main.js`). Der Dienst beendet den alten Player
  (`stdin.end`, nach 300 ms SIGTERM) und startet den neuen; die Synthese wird dabei sofort in der Rate des neuen Kanals
  angelegt (1.6.0).
- **Hörbar erst, wenn bestätigt:** Overlay gilt als hörbar ab `CS_CONNECTED` (im Auto ~6 s nach `connect`), bei Autos ohne
  Zustandsmeldung nach 8 s. `connect() == E_OK` allein zeigt nie „verbunden“ (`CarRoute.status()`).
  Media gilt als aktiv, wenn der Dienst Wiedergabe im Ringpuffer beobachtet (`MixProbe`: Schreibposition wandert,
  höchstens 400 ms alt) und keinen Fehler meldet.
- **Keine doppelten Verbindungen:** Vor `connect` wird eine bestehende Verbindung derselben Quelle übernommen bzw.
  getrennt; die eigene Verbindung wird mit Boot-ID in `tomwrks_route.json` gemerkt und nach einem App-Neustart zuerst
  getrennt. Misslingt `disconnect`, wird es nachgeholt (`orphans`).
- **Keine Schleifen:** nach Fehlern 1,5 s Pause; eine Verbindung, die immer gleich wieder verschwindet, bekommt wachsende
  Pausen bis 20 s; im Automatik-Modus sperrt ein Mischfehler den Media-Teil für 60 s.
- **Beenden:** `shutdown` der Plattform → `route.stop()` trennt die eigene Verbindung (bis zu drei Versuche).
- **Fehler im Dienst:** Kanal lässt sich nicht öffnen → erneuter Versuch alle 3 s; ohne Fahrzeugdaten (1,5 s) blendet
  die Synthese aus; nach 30 s Stille wird der Kanal freigegeben.

## 7. Statusanzeige (Statuszeile der App)

| Anzeige | Bedeutung |
|---|---|
| `Media (CarPlay-Musik): aktiv, Stereo 48 kHz · spielt` | Wiedergabe beobachtet, Dienst spielt |
| `Media wartet: keine CarPlay-/Android-Auto-Wiedergabe` | Media gewählt, nichts zum Einmischen |
| `Media (…): Fehler – …` | Ringpuffer unbekannt/geändert oder Player-Fehler |
| `Overlay: verbunden` | CS_CONNECTED |
| `Overlay: verbunden (Auto meldet keinen Zustand)` | verbunden seit > 8 s ohne Zustand |
| `Overlay: verbindet (CS_CONNECTING)` | angefragt, noch nicht bestätigt |
| `Overlay: Verbindung fehlgeschlagen – …` | Audiomanager lehnt ab (z. B. E_NOT_POSSIBLE während einer CarPlay-Ansage) |
| `Active-Sound-Kanal (experimentell): Audioquelle nicht verfügbar – …` | Quelle fehlt im Auto |
| `Automatisch · …` | Präfix im Automatik-Modus |

Grün ist die Zeile nur bei bestätigtem Weg (oder bewusst aus/Pause).

## 8. Formate, Puffer, Latenz

| Größe | Overlay | Media |
|---|---|---|
| Synthese | 24 kHz (Stereo intern, Mono am Ausgang = Mittelwert) | 24 kHz Stereo |
| Ausgabe | 24 kHz S16 mono über ALSA | 48 kHz S16 in den Ring (audioop.ratecv) |
| Kanal-Puffer | 40 ms angefragt, im Auto **21 ms** gewährt [gemessen] | Ring des Kanals (Periode vom Besitzer) |
| Vorlauf des Dienstes | 60–200 ms, adaptiv (Start 120 ms) | 60–200 ms; Rückmeldung abzüglich ≤ 20 ms Ringinhalt |
| Schutz | LR4-Boxenschutz bei 260 Hz + steiler Hochpass (Mitten-Lautsprecher), Lookahead-Begrenzer −1,9/−6 dBFS | LR4 bei 140 Hz, Begrenzer −1 dBFS, Effekte leicht seitlich (echtes Stereo) |

Ende-zu-Ende-Latenz bis zum Ohr ist **nicht gemessen** (siehe LOG_ANALYSIS §3).

## 9. Bekannte Probleme

- Media ist ohne CarPlay-/Android-Auto-Wiedergabe stumm (Prinzip, siehe §5).
- Overlay klingt wie eine Durchsage über den Mitten-Lautsprecher; das Auto senkt die Musik ab.
- Bei Radio/USB/Bluetooth-Audio gibt es nur den Overlay-Weg (Automatisch/Overlay).
- Die Diagnose `rings` überschritt im Auto 8 s (in 1.6.0 beschleunigt, im Auto noch nicht erneut gemessen).
- Vorn/hinten getrennt ansteuern ist nicht möglich (Verstärker über AVB, unangetastet).

## Prüfplan im Auto

Nur im Stand beginnen, Motor an, Lautstärke moderat.

| # | Schritt | Erwartung | Ergebnis eintragen |
|---|---|---|---|
| 1 | App 1.6.0 installieren, öffnen | Einstellungen → Audio-Modus = **Media** | |
| 2 | CarPlay verbinden, Musik starten | Statuszeile `Media (CarPlay-Musik): aktiv, Stereo 48 kHz · spielt`; Musik läuft unverändert weiter | |
| 3 | Testsound | Motorsound über alle Lautsprecher, nicht nur Mitte; Musik nicht pausiert/abgesenkt | |
| 4 | Musik pausieren | `Media wartet …`, Motorsound weg, kein Knacken | |
| 5 | Lautstärkeknopf drehen | Musik und Motorsound gemeinsam | |
| 6 | Navi-Ansage, Siri, Anruf | Ansage/Telefon normal hörbar, Musik + Motor abgesenkt/pausiert | |
| 7 | Rückwärtsgang (PDC) | Piepser klar hörbar | |
| 8 | Audio-Modus → Overlay | weicher Wechsel, `Overlay: verbindet` → `verbunden` nach ~6 s, Ton aus der Mitte | |
| 9 | Audio-Modus → Automatisch, Musik aus/an | Overlay ↔ Media im Wechsel, nie doppelt | |
| 10 | App schließen/Neustart | keine hängende Overlay-Verbindung (Musik nicht dauerhaft abgesenkt) | |
