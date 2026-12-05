# Fahrzeugsignale (BMW G26 420i, MGU / iDrive 7)

Quelle aller Raten: Logfahrt **2026-12-04 16:38** (App 1.5.0, 601 s, siehe [LOG_ANALYSIS.md](LOG_ANALYSIS.md)).
Raten sind **Empfangsraten in der App** (SOME/IP-Benachrichtigungen über `ctx.signals.watch`, kein Polling). Ohne
Quellzeitstempel bleiben Quelllatenz und verlorene Quellupdates unbekannt.

**Steuergeräte:** Die Logfahrt kann keine physische ECU zuordnen (`ecu_inventory.json`: 0 Zuordnungen, keine direkte
ECU-Abfrage). Angegeben ist darum nur der **SOME/IP-Provider** (Dienstname im Head Unit), kein Steuergerät. Es werden
keine Steuergeräte, IDs oder CAN-Botschaften erfunden.

**Exakte ID:** SOME/IP-Schnittstelle `de.bmw.<Provider>`, Instanz `1`, Feld (Struktur) und Mitglied. Service-/Event-IDs
stehen im Katalog des Head Units (`reference/`, nicht im Repository) und wurden nicht ausgewertet.

Status: **gemessen** = in der Logfahrt empfangen · **nicht verfügbar** = abonniert, nie ein Wert · **unbestätigt** =
Skalierung/Bedeutung nicht von BMW dokumentiert.

## 1. Von TomWrks Sound genutzte Signale

| Signal | Provider (Instanz 1) | Feld · Mitglied | Einheit / Skalierung | Rate | Verwendung | Status |
|---|---|---|---|---|---|---|
| Motordrehzahl | `de.bmw.infotainment.vehicle.CDS` | `statusEngineSpeed2` · `actualValueRPMEngineCrankshaft` | raw × 0,25 = U/min; 65535 ungültig | 8,8 Hz (Δ 114 ms, 4–543 ms) | Tonhöhe, Basis der Fortschreibung, Schalterkennung | gemessen |
| Hinterachsdrehzahl | `de.bmw.powertrain.Powertrain` | `WheelMomentDrive4` · `actualValueRPMBackAxleRedundant` | **swap16(raw) − 2000 = U/min** (7,78 U/min je km/h) | 50 Hz | seit 1.6.0: Drehzahl zwischen zwei Motormeldungen = Verhältnis × Achse | gemessen, Skalierung **aus Daten abgeleitet, unbestätigt**; Selbstprüfung gegen das Tempo in der App |
| Kraftschluss / Schaltvorgang | `de.bmw.powertrain.Powertrain` | `WheelMomentDrive4` · `statusPositiveEngagementPowerTrain` | `VOLLER_KRAFTSCHLUSS_ANTRIEB_RAD` / `TEILWEISER_KRAFTSCHLUSS_ANTRIEB_RAD__AUTOMATISCHER_SCHALTVORGANG_AKTIV` | 50 Hz | Fortschreibung nur bei vollem Kraftschluss, nie beim Schalten | gemessen |
| Pedal-Flag | `de.bmw.powertrain.Powertrain` | `WheelMomentDrive4` · `statusInterfaceDriverAssistenceSystemTargetLimit` | `FAHRPEDAL_GETRETEN__…`, `FAHRPEDAL_NICHT_GETRETEN__KEINE_FAS_…`, `FAHRPEDAL_NICHT_GETRETEN__FAHRERANFORDERUNG_KLEINER_FAS_…` (Tempomat/ACC) | 50 Hz | losgelassen → sofort Schub (im Mittel 140 ms vor dem Moment); getreten → nie Schub | gemessen |
| Qualifier Achse | `de.bmw.powertrain.Powertrain` | `WheelMomentDrive4` · `qualifierActualValueRPMBackAxleRedundant` | `SIGNALWERT_IST_GUELTIG` | 50 Hz | Achse nur bei gültig | gemessen (immer gültig) |
| Motormoment | `de.bmw.infotainment.drivingexcitement.FES` | `statusActualValueTorque2` · `actualValueTorqueCrankshaft` | raw × 0,5 − 1023,5 = Nm; ≥ 4095 ungültig | 23 Hz (Δ 43 ms) | Last = Moment ÷ max. Moment (300 Nm), Schub < −3 Nm | gemessen (−27…+303 Nm) |
| Tempo | `de.bmw.infotainment.vehicle.Vehicle2` | `statusCarSpeed2` · `speedVehicleCentreOfGravity` | raw × 0,015625 = km/h; 65535 ungültig | 43 Hz (Jitter 130 ms) | Tempo-Lautstärke, stumm im Stand, Plausibilität Achse, Schalteffekt ab 5 km/h | gemessen |
| Gang | `de.bmw.infrastructure.VehicleInformation` | `DataPowerTrain2` · `statusGearSelectionDrive` | `N`, `R`, `P`, `NP`, `_1`…`_9` | Ereignis (Ø 3 Hz) | Ganganzeige, Schalteffekt vormerken, Runterschalten | gemessen (`_1`…`_8`) |
| Gaspedal | `de.bmw.powertrain.AcceleratorPedal` | `AngleAcceleratorPedal` · `actualValueAngleAcceleratorPedal` | raw × 0,025 = %; 4089 ungültig | 9,4 Hz | Last-Ersatz nur ohne Moment (Lastquelle „Gaspedal“) | gemessen, Skalierung **unbestätigt**; 97 × 4089 |
| Gang (Getriebe) | `de.bmw.infrastructure.VehicleInformation` | `statusGearboxDrive` · `statusActualGearDrive`, `statusActualStageDrive` | `G1`…`G10`, `R`, `N_OR_P`; Stufe P/R/N/D | — | hätte Vorrang vor `DataPowerTrain2` | **nicht verfügbar** |
| Fahrmodus | `de.bmw.infotainment.drivingexcitement.FES` | `statusFESVehicleDynamicSwitchHMI` · `actualValueModeDrivingExperience` | Zahl/Text (Eco/Comfort/Sport) | — | „Sound folgt dem Fahrmodus“ | **nicht verfügbar** → Sound wie Comfort |

Code: `apps/tomwrks_sound/vehicle_feed.js`, Rechte: `apps/tomwrks_sound/app.json` → `signals` (alles außer CDS/Vehicle2 als
`_optional`: ein Auto ohne diese Schnittstelle installiert und läuft trotzdem).

## 2. Weitere empfangene Signale (nicht genutzt)

Aus der Logfahrt-Aufnahme (Abos des Logfahrt-Modus). Prüfsummen-, Zähler- und Dummy-Mitglieder (`cRC…`, `alive…`,
`dummy…`) sind weggelassen. Skalierungen dieser Felder sind nicht geprüft.

| Signal (Provider · Struktur) | Felder | Rate (Δ) | Verwendung | Status |
|---|---|---|---|---|
| `infotainment.vehicle.Vehicle2` · `statusCarSpeed2` | `speedVehicleCentreOfGravity` | 42.92 Hz (23.30 ms) | **Tempo** (×0,015625 km/h): Lautstärke mit Tempo, Stumm im Stand, Plausibilität | gemessen |
| `chassis.SpeedAcceleration` · `vehicleSpeed` | `statusSpeedVehicleNearStandstill`, `speedVehicleCentreOfGravity`, `qualifierSpeedVehicleCentreOfGravity` | 10.00 Hz (100.01 ms) | — | gemessen |
| `infotainment.drivingexcitement.FES` · `statusActualValueTorque2` | `actualValueTorqueCrankshaft` | 23.23 Hz (43.05 ms) | **Last** (×0,5−1023,5 Nm ÷ max. Moment), Schub < −3 Nm | gemessen |
| `powertrain.Powertrain` · `WheelMomentDrive4` | `statusInterfaceDriverAssistenceSystemTargetLimit`, `statusDrivingDirectionDriversChoice`, `qualifierActualValueRPMBackAxleRedundant`, `actualValueRPMBackAxleRedundant`, `statusPositiveEngagementPowerTrain`, `statusAvailibilityInterventionPowerTrainDRS` | 50.00 Hz (20.00 ms) | **seit 1.6.0:** Hinterachse (swap16−2000 U/min) → Drehzahl-Feinauflösung; Schalt-Flag; Pedal-Flag → Schub | gemessen |
| `infotainment.vehicle.Vehicle2` · `statusWheeltravelRear` | `mileageWheelRLH`, `mileageWheelRRH`, `signalAgeMileageWheelRearSide` | 10.00 Hz (100.01 ms) | — | gemessen |
| `infotainment.vehicle.CDS2` · `statusLongitudinalAccelerationMassCenter` | `longitudinalAccelerationCentreOfGravity` | 10.00 Hz (100.00 ms) | — | gemessen |
| `infotainment.vehicle.CDS2` · `statusLateralAccelerationMassCenter` | `lateralAccelerationCentreOfGravity` | 10.00 Hz (100.01 ms) | — | gemessen |
| `infotainment.vehicle.Vehicle2` · `statusWheeltravel` | `mileageWheelFLH`, `mileageWheelFRH`, `signalAgeMileageWheelFrontSide` | 10.00 Hz (100.01 ms) | — | gemessen |
| `infrastructure.VehicleCondition` · `VehicleCondition` | `controlBasePartialNetworks`, `controlFunctionalPartialNetworks`, `statusConditionVehicle`, `qualifierStatusConditionVehicle` | 10.03 Hz (99.73 ms) | — | gemessen |
| `powertrain.Powertrain` · `WheelMomentDrive1` | `driverAvailibilityFast` | 25.00 Hz (40.00 ms) | — | gemessen |
| `infrastructure.VehicleInformation` · `DataPowerTrain2` | `statusGearSelectionDrive` | 2.98 Hz (336.10 ms) | **Gang** (Anzeige, Schalteffekt vormerken) | gemessen |
| `infotainment.vehicle.CDS` · `statusEngineTemperature` | `temperatureEngineDrive`, `temperatureEngineOilDrive` | 1.49 Hz (672.58 ms) | — | gemessen |
| `infotainment.vehicle.CDS` · `statusEngineStatus` | `statusEngineRunDrive` | 1.49 Hz (672.58 ms) | — | gemessen |
| `infotainment.vehicle.CDS2` · `statusInjectionVolume` | `injectionVolumeFuelEngine`, `oilTemperature` | 8.47 Hz (118.06 ms) | — | gemessen |
| `chassis.SpeedAcceleration` · `CharacteristicSpeed` | `characteristicSpeed`, `characteristicSpeedErrorAmplitude`, `qualifierCharacteristicSpeed` | 12.50 Hz (79.99 ms) | — | gemessen |
| `chassis.SpeedAcceleration` · `VehicleDynamicDataLongitudinalAndMassVehicle` | `qualifierLongitudinalAccelerationDrivingDirection2`, `longitudinalAccelerationDrivingDirection2`, `vehicleSpeedLongitudinal`, `qualifierVehicleSpeedLongitudinal`, `emptyMassVehicle` | 16.47 Hz (60.70 ms) | — | gemessen |
| `body.Wiper` · `wiperSteeringColumn` | `operationWiperSwitch`, `operationWiperPotentiometer` | 1.00 Hz (999.91 ms) | — | gemessen |
| `chassis.SpeedAcceleration` · `LongitudinalAccelerationCentreOfGravity` | `longitudinalAccelerationCentreOfGravity`, `longitudinalAccelerationCentreOfGravityErrorAmplitude`, `qualifierLongitudinalAccelerationCentreOfGravity` | 17.50 Hz (57.15 ms) | — | gemessen |
| `chassis.SpeedAcceleration` · `LateralAccelerationCenterOfGravity` | `lateralAccelerationCentreOfGravity`, `lateralAccelerationCentreOfGravityErrorAmplitude`, `qualifierLateralAccelerationCentreOfGravity` | 17.42 Hz (57.41 ms) | — | gemessen |
| `chassis.SpeedAcceleration` · `YawSpeedVehicle` | `yawVelocityVehicle`, `yawVelocityVehicleErrorAmplitude`, `qualifierYawVelocityVehicle` | 17.37 Hz (57.56 ms) | — | gemessen |
| `chassis.VehicleModel` · `MassVehicle` | `massVehicle`, `qualifierMassVehicle`, `qualifierFunctionTrailerRecognition` | 10.00 Hz (99.99 ms) | — | gemessen |
| `infotainment.drivingexcitement.FES` · `statusVehicleDynamicEngine` | `displaySportEngineTorque`, `displaySportEnginePower` | 3.63 Hz (275.42 ms) | — | gemessen |
| `infotainment.drivingexcitement.XView` · `statusFrontAxleSteeringAngle` | `steeringAngleFrontAxleEffective` | 6.95 Hz (143.82 ms) | — | gemessen |
| `chassis.SteeringAngle` · `SteeringAngleFrontAxleEffective` | `steeringAngleFrontAxleEffective`, `qualifierSteeringAngleFrontAxleEffective`, `statusConditionSteeringAngle`, `steeringAngleFrontAxleEffectiveErrorAmplitude` | 9.39 Hz (106.47 ms) | — | gemessen |
| `chassis.SteeringAngle` · `ActualSteeringAngleDriver` | `controlHandsOffRecognitionVehicleGuiding`, `actualValueSteeringAngleDriver`, `actualValueSteeringAngleVelocityDriver`, `qualifierActualValueSteeringAngleDriver` | 9.39 Hz (106.54 ms) | — | gemessen |
| `infotainment.vehicle.CDS` · `statusEngineSpeed2` | `actualValueRPMEngineCrankshaft` | 8.79 Hz (113.76 ms) | **Drehzahl** (×0,25 U/min, 65535 ungültig) | gemessen |
| `powertrain.Powertrain` · `StatusCombustionEngine` | `statusValvetrain`, `statusCombustionEngineDrive`, `statusVoltageDrop`, `statusEnergySupply`, `statusMotorDrive`, `statusAnnouncementMSAEngineStop`, `triggerHillholdAssistantMSA`, `controlLEDPushButtonMSA`, `powertrainConfigurationAcceleratorPedalProgression`, `powertrainConfigurationLoadShockDamping`, `powertrainConfigurationDashpot`, `powertrainConfigurationGearbox` | 1.00 Hz (999.85 ms) | — | gemessen |
| `powertrain.AcceleratorPedal` · `AngleAcceleratorPedal` | `actualValueAngleAcceleratorPedal`, `qualifierActualValueAngleAcceleratorPedal`, `actualValueAngleAcceleratorPedalVirtual`, `gradientActualValueAngleAcceleratorPedal` | 9.38 Hz (106.61 ms) | Last-Ersatz, nur wenn kein Moment kommt (×0,025 %, 4089 ungültig, Skalierung unbestätigt) | gemessen · 97 ungültige Rohwerte |
| `chassis.SteeringAngle` · `actualSteeringAngleDriverNoCRC` | `actualValueSteeringAngleDriver`, `qualifierSteeringAngleDriver` | 8.30 Hz (120.47 ms) | — | gemessen |
| `infotainment.drivingexcitement.XView` · `statusSteeringAngleDriver` | `actualValueSteeringAngleDriver`, `qualifierActualValueSteeringAngleDriver` | 3.65 Hz (273.85 ms) | — | gemessen |
| `body.Wiper` · `rainSensorWiperSpeed` | `intensityRain`, `speedWiper`, `statusRainSensor` | 0.49 Hz (2034.42 ms) | — | gemessen |
| `infotainment.climate.Climate2` · `statusTemperatureInside` | `temperatureInside` | 0.08 Hz (11800.64 ms) | — | gemessen |
| `body.DoorsWindowsRoofMirrors` · `CentralLockingAndDoorLock` | `statusContactRearScreenLocal` | 0.20 Hz (5000.02 ms) | — | gemessen |
| `infotainment.vehicle.Vehicle` · `displaycontrolEngineoil3` | `valueCombustionEngineOilDisplay`, `valueCombustionEngineOilLevel`, `valueAddOnInformation`, `valueMessage`, `valueCurrentness`, `valuePrevention`, `valueForecast` | 0.12 Hz (8513.59 ms) | — | gemessen |
| `infotainment.vehicle.TPMS` · `statusTyrePressure` | `actualValuePressureTyreFLH`, `actualValuePressureTyreFRH`, `actualValuePressureTyreRLH`, `actualValuePressureTyreRRH` | 0.01 Hz (70955.00 ms) | — | gemessen |
| `infotainment.vehicle.Vehicle2` · `statusVehicleMass` | `massVehicle` | 0.01 Hz (68323.48 ms) | — | gemessen |
| `body.Light` · `IndicatorSteeringColumn` | `operationColumnStalks` | 0.03 Hz (31250.80 ms) | — | gemessen |
| `body.Light` · `IndicatorSteeringColumnComplete` | `operationColumnStalks`, `statusPushButtonMainBeamAssistant` | 0.03 Hz (31250.70 ms) | — | gemessen |
| `infrastructure.VehicleCondition` · `vehicleConditionNoCrc` | `controlBasePartialNetworks`, `controlFunctionalPartialNetworks`, `statusConditionVehicle`, `qualifierStatusConditionVehicle` | 0.03 Hz (31844.94 ms) | — | gemessen |
| `infotainment.vehicle.TPMS` · `statusTyreTemperature` | `actualValueTemperatureTyreFLH`, `actualValueTemperatureTyreFRH`, `actualValueTemperatureTyreRLH`, `actualValueTemperatureTyreRRH` | 0.07 Hz (15139.26 ms) | — | gemessen |
| `infotainment.vehicle.Vehicle` · `displaycontrolEngineoil4` | `valueRefillVolume`, `valueDestinationAmount`, `valuePresentFillingAmount`, `valueSumpTemperature`, `statusRefillVolume`, `statusTargetAmount`, `statusPresentFillingAmount`, `statusSumpTemperature`, `valueSensorLevel` | einmalig | — | gemessen |
| `infotainment.climate.Climate2` · `statusActualValueTorqueACCompressor` | `actualValueTorqueACCompressor` | 0.25 Hz (4058.63 ms) | — | gemessen |
| `infotainment.vehicle.TPMS` · `statusTargetTyrePressure` | `targetPressureTyreFLH`, `targetPressureTyreFRH`, `targetPressureTyreRLH`, `targetPressureTyreRRH` | einmalig | — | gemessen |

## 3. Abonniert, aber nie ein Wert empfangen (nicht verfügbar im G26)

- `de.bmw.infotainment.vehicle.CDS.statusBattery2`
- `de.bmw.infotainment.vehicle.CDS.statusGearIndicator`
- `de.bmw.infotainment.vehicle.CDS.statusHandBrake`
- `de.bmw.infotainment.vehicle.Vehicle2.highVoltageStorageInfoToExternal`
- `de.bmw.infotainment.vehicle.Vehicle2.statusMaxCapacityHVBattery`
- `de.bmw.infotainment.vehicle.Vehicle2.statusSOCPredictionHVBattery`
- `de.bmw.infotainment.vehicle.Vehicle2.statusTeleServiceBatteryGuardTrigger`
- `de.bmw.infotainment.vehicle.Vehicle2.statusTeleServiceHVBatteryGuardTrigger`
- `de.bmw.infotainment.drivingexcitement.FES.statusFESVehicleDynamicSwitchHMI`
- `de.bmw.infotainment.drivingexcitement.FES.statusVehicleDynamicEngineMaxValue`
- `de.bmw.infotainment.drivingexcitement.FES.statusVehicleDynamicEngineScaling`
- `de.bmw.infrastructure.VehicleInformation.statusGearboxDrive`
- `de.bmw.infrastructure.VehicleInformation.StatusReverseGear`
- `de.bmw.body.ComfortFunction.StatusPressureValueBodyTrainingRearLeft`
- `de.bmw.body.ComfortFunction.StatusPressureValueBodyTrainingRearRight`
- `de.bmw.chassis.LevelControl.conditionLevelChange`
- `de.bmw.chassis.MassProvision.massVeh`
- `de.bmw.chassis.SteeringAngleProvision.steeringAngleCondition`
- `de.bmw.chassis.VehicleModel.MassVehicle2`
- `de.bmw.infotainment.climate.Climate.controlClimateCompressor`
- `de.bmw.infotainment.climate.Climate.statusClimateFond`
- `de.bmw.infotainment.climate.Climate.statusSeatAutoClimateDR`
- `de.bmw.infotainment.climate.Climate.statusSeatAutoClimateDRR`
- `de.bmw.infotainment.climate.Climate.statusSeatAutoClimatePS`
- `de.bmw.infotainment.climate.Climate.statusSeatAutoClimatePSR`
- `de.bmw.infotainment.climate.Climate.statusSeatClimateDR`
- `de.bmw.infotainment.climate.Climate.statusSeatClimateDRR`
- `de.bmw.infotainment.climate.Climate.statusSeatClimatePS`
- `de.bmw.infotainment.climate.Climate.statusSeatClimatePSR`
- `de.bmw.infotainment.climate.Climate2.operationSeatHeatingSeatClimateDR`
- `de.bmw.infotainment.climate.Climate2.operationSeatHeatingSeatClimatePS`
- `de.bmw.infotainment.climate.Climate2.statusAirConditionControlPanelFront`
- `de.bmw.infotainment.climate.Climate2.statusAirConditionDRStatus`
- `de.bmw.infotainment.climate.Climate2.statusAirConditionInternalControl`
- `de.bmw.infotainment.climate.Climate2.statusAirConditionPSStatus`
- `de.bmw.infotainment.climate.Climate2.statusAirConditionParkFunctions`
- `de.bmw.infotainment.climate.Climate2.statusPreconditioningParkAirConditioning`
- `de.bmw.infotainment.climate.climatemaster.ClimateMaster.airConditioningSync`
- `de.bmw.infotainment.climate.climatemaster.ClimateMaster.conditionTemperatureScentGenerator`
- `de.bmw.infotainment.climate.climatemaster.ClimateMaster.statusAvailableAirConditioning`
- `de.bmw.infotainment.climate.climatemaster.ClimateMaster.statusAvailableSeatClimate`
- `de.bmw.infotainment.climate.climatemaster.ClimateMaster.statusAvailableSteeringWheelHeating`
- `de.bmw.infotainment.climate.climatemaster.ClimateMaster.statusAvailableTemperature`
- `de.bmw.infotainment.climate.climatemaster.ClimateMaster.statusClimateEco`
- `de.bmw.infotainment.climate.climatemaster.ClimateMaster.statusClimateFeaturesAvailability`
- `de.bmw.infotainment.climate.climatemaster.ClimateMaster.statusClimateIndicator`
- `de.bmw.infotainment.climate.climatemaster.ClimateMaster.statusClimateIndicatorInfo`
- `de.bmw.infotainment.climate.climatemaster.ClimateMaster.statusClimateSystemOn`
- `de.bmw.infotainment.climate.climatemaster.ClimateMaster.statusClimateUpdateAutomatic`
- `de.bmw.infotainment.climate.climatemaster.ClimateMaster.statusIntelligentPassengerClimate`
- `de.bmw.infotainment.climate.climatemaster.ClimateMaster.statusRearClimateDefault`
- `de.bmw.infotainment.climate.climatemaster.ClimateMaster.statusRearClimateLock`
- `de.bmw.infotainment.climate.climatemaster.ClimateMaster.statusSeatClimateArmSupportHeating`
- `de.bmw.infotainment.climate.climatemaster.ClimateMaster.statusSeatClimateCooling`
- `de.bmw.infotainment.climate.climatemaster.ClimateMaster.statusSeatClimateCoolingStratification`
- `de.bmw.infotainment.climate.climatemaster.ClimateMaster.statusSeatClimateHeating`
- `de.bmw.infotainment.climate.climatemaster.ClimateMaster.statusSeatClimateHeatingStratification`
- `de.bmw.infotainment.climate.climatemaster.ClimateMaster.statusSeatClimateNeckHeating`
- `de.bmw.infotainment.climate.climatemaster.ClimateMaster.statusSteeringWheelHeating`
- `de.bmw.infotainment.climate.climatemaster.ClimateMaster.statusTemperature`
- `de.bmw.infotainment.climate.climatemaster.ClimateMaster.statusTemperatureStratification`
- `de.bmw.infotainment.controlelements.SteeringWheelPushButton.operationSteerWheelFAV`
- `de.bmw.infotainment.controlelements.SteeringWheelPushButton.operationSteerWheelFC`
- `de.bmw.infotainment.controlelements.SteeringWheelPushButton.statusSteerWheelFCLED`
- `de.bmw.infotainment.drivingexcitement.Efficiencytainment.backchannelDrivingmodeDxp`
- `de.bmw.infotainment.drivingexcitement.Efficiencytainment.statusBatteryChargingState`
- `de.bmw.infotainment.drivingexcitement.Efficiencytainment.statusReasonPowerUpCombustionEngine`
- `de.bmw.infotainment.drivingexcitement.Efficiencytainment2.statusBatteryTemperature`
- `de.bmw.infotainment.drivingexcitement.Efficiencytainment2.statusChargeOfBatteryHybrid`
- `de.bmw.infotainment.vehicle.Vehicle.displayDataWaterInjection`
- `de.bmw.infotainment.vehicle.Vehicle.displaycontrolEngineoil1`
- `de.bmw.infotainment.vehicle.Vehicle.displaycontrolEngineoil2`
- `de.bmw.infotainment.vehicle.Vehicle.statusVirtualBattery`
- `de.bmw.powertrain.Powertrain.ActualValueRPMWheel`
- `de.bmw.powertrain.Powertrain.StatusCombustionEngineSecure`
- `de.bmw.powertrain.Powertrain.dataDisplayGearboxSecure`

## 4. Abgeleitete Größen

| Größe | Rechnung | Grundlage |
|---|---|---|
| Gesamtübersetzung je Gang | Motor ÷ Achse bei vollem Kraftschluss: 3. 6,42 · 4. 5,07 · 5. 3,87 · 6. 2,94 · 7. 2,41 · 8. 1,87 | Logfahrt, Median je Gang |
| Zeit Gangmeldung → Übersetzungswechsel | hoch Median 711 ms, runter 439 ms | Logfahrt (34 / 22 Schaltungen) |
| Pedal-Flag → Moment < 5 Nm | Median 140 ms | Logfahrt (30 Lupfer) |
| Versatz Achse ↔ Motordrehzahl | ~20 ms (Achse minimal später) | Kreuzkorrelation der Logfahrt |
