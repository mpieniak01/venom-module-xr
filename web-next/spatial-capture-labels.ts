export type CaptureStage = "starting" | "ready" | "captured" | "empty" | "tracking" |
  "invalid" | "pose" | "limit" | "unavailable" | "cancelled" | "error" | "finished" | "permission";

const labels = {
  pl: {
    title: "Venom XR · Mapa przestrzenna",
    setup: "Uzupełnij Space Setup w ustawieniach Questa. Następnie zaakceptuj dostęp do danych przestrzennych w Quest Browser.",
    instructions: "W goglach naciśnij spust raz, aby pobrać aktualnie wykryte powierzchnie lub siatkę oraz pozycję headsetu. Ponowne naciśnięcie po udanym odczycie kończy sesję i udostępnia pliki.",
    exitHelp: "Wyjście systemowym menu przed zakończeniem anuluje zapis. Mapa zachowuje lokalny układ WebXR w metrach, a pozycja headsetu pozostaje osobnym plikiem.",
    capability: {
      checking: "Sprawdzam obsługę WebXR AR…",
      possible: "WebXR AR dostępne. Dostęp do sceny zostanie sprawdzony przy wejściu.",
      unavailable: "Pozyskiwanie sceny niedostępne. Otwórz tę stronę w Quest Browser przez HTTPS.",
    },
    start: "Rozpocznij pozyskiwanie",
    cancel: "Anuluj",
    back: "Powrót do XR",
    exportTitle: "Eksport lokalny",
    exportInfo: (count: number, tracked: boolean) => count + " warstw · pozycja headsetu " + (tracked ? "śledzona" : "ograniczona") + " · kwalifikacja pending.",
    downloadMap: "Pobierz mapę JSON",
    downloadPose: "Pobierz pozycję headsetu",
    importHelp: "W panelu Vision wybierz sesję pozyskania i zaimportuj plik mapy ze źródłem Quest. Plik pozycji zachowaj do przyszłej kalibracji.",
    hudTitle: "Venom · Mapa przestrzenna",
    hudCancel: "Wyjdź systemowym menu, aby anulować",
    captured: (count?: number) => "Zapisano warstwy: " + count + ". Spust: zakończ i przygotuj pliki.",
    stages: {
      starting: "Uruchamianie sesji AR i uprawnień…",
      ready: "Naciśnij spust, aby pobrać scenę",
      empty: "Brak geometrii. Uzupełnij Space Setup Questa i spróbuj ponownie.",
      tracking: "Brak śledzenia pozycji sceny. Rozejrzyj się i ponów spust.",
      invalid: "Nieprawidłowa geometria. Ponów spust.",
      pose: "Nieprawidłowa pozycja lub orientacja sceny albo headsetu. Ponów spust.",
      limit: "Scena przekracza limit eksportu. Zakończ sesję.",
      unavailable: "WebXR nie udostępnia geometrii sceny lub wymaganej funkcji.",
      cancelled: "Sesja przerwana. Brak plików do eksportu.",
      error: "Nie udało się uruchomić pozyskiwania sceny.",
      permission: "Brak zgody lub dostępu do danych przestrzennych WebXR.",
      finished: "Scena gotowa do zapisania na urządzeniu.",
    },
  },
  en: {
    title: "Venom XR · Spatial map",
    setup: "Complete Space Setup in Quest settings. Then allow access to spatial data in Quest Browser.",
    instructions: "In the headset, press the trigger once to capture detected surfaces or meshes and the headset pose. Press again after a successful capture to end the session and prepare the files.",
    exitHelp: "Exiting through the system menu before finishing cancels the recording. The map uses the local WebXR coordinate system in meters, and the headset pose is stored separately.",
    capability: {
      checking: "Checking WebXR AR support…",
      possible: "WebXR AR is available. Scene access will be checked when entering.",
      unavailable: "Scene capture unavailable. Open this page in Quest Browser over HTTPS.",
    },
    start: "Start capture",
    cancel: "Cancel",
    back: "Back to XR",
    exportTitle: "Local export",
    exportInfo: (count: number, tracked: boolean) => count + " layers · headset pose " + (tracked ? "tracked" : "limited") + " · qualification pending.",
    downloadMap: "Download JSON map",
    downloadPose: "Download headset pose",
    importHelp: "In Vision, select a scan session and import the map as a Quest source. Keep the pose file for future calibration.",
    hudTitle: "Venom · Spatial map",
    hudCancel: "Exit through the system menu to cancel",
    captured: (count?: number) => "Layers captured: " + count + ". Trigger: finish and prepare files.",
    stages: {
      starting: "Starting AR session and permissions…",
      ready: "Press the trigger to capture the scene",
      empty: "No geometry. Complete Quest Space Setup and try again.",
      tracking: "Scene position tracking unavailable. Look around and press the trigger again.",
      invalid: "Invalid geometry. Press the trigger again.",
      pose: "Invalid scene or headset pose. Press the trigger again.",
      limit: "The scene exceeds the export limit. End the session.",
      unavailable: "WebXR does not expose scene geometry or a required feature.",
      cancelled: "Session cancelled. No files to export.",
      error: "Could not start scene capture.",
      permission: "Permission or access to WebXR spatial data denied.",
      finished: "Scene ready to save on the device.",
    },
  },
  de: {
    title: "Venom XR · Raumkarte",
    setup: "Space Setup in den Quest-Einstellungen abschließen. Dann den Zugriff auf Raumdaten im Quest Browser erlauben.",
    instructions: "Im Headset den Trigger einmal drücken, um erkannte Flächen oder Netze und die Headset-Pose zu erfassen. Nach erfolgreicher Erfassung erneut drücken, um die Sitzung zu beenden und die Dateien bereitzustellen.",
    exitHelp: "Das Verlassen über das Systemmenü vor dem Abschluss bricht die Aufzeichnung ab. Die Karte verwendet das lokale WebXR-Koordinatensystem in Metern. Die Headset-Pose wird separat gespeichert.",
    capability: {
      checking: "WebXR-AR-Unterstützung wird geprüft…",
      possible: "WebXR AR ist verfügbar. Der Szenenzugriff wird beim Start geprüft.",
      unavailable: "Szenenerfassung nicht verfügbar. Diese Seite im Quest Browser über HTTPS öffnen.",
    },
    start: "Erfassung starten",
    cancel: "Abbrechen",
    back: "Zurück zu XR",
    exportTitle: "Lokaler Export",
    exportInfo: (count: number, tracked: boolean) => count + " Ebenen · Headset-Pose " + (tracked ? "verfolgt" : "eingeschränkt") + " · Qualifikation ausstehend.",
    downloadMap: "JSON-Karte herunterladen",
    downloadPose: "Headset-Pose herunterladen",
    importHelp: "In Vision eine Scan-Sitzung auswählen und die Karte als Quest-Quelle importieren. Die Pose-Datei für die spätere Kalibrierung aufbewahren.",
    hudTitle: "Venom · Raumkarte",
    hudCancel: "Zum Abbrechen das Systemmenü verwenden",
    captured: (count?: number) => "Erfasste Ebenen: " + count + ". Trigger: beenden und Dateien vorbereiten.",
    stages: {
      starting: "AR-Sitzung und Berechtigungen werden gestartet…",
      ready: "Trigger drücken, um die Szene zu erfassen",
      empty: "Keine Geometrie. Quest Space Setup abschließen und erneut versuchen.",
      tracking: "Szenenpositionsverfolgung nicht verfügbar. Umschauen und erneut den Trigger drücken.",
      invalid: "Ungültige Geometrie. Trigger erneut drücken.",
      pose: "Ungültige Szenen- oder Headset-Pose. Trigger erneut drücken.",
      limit: "Die Szene überschreitet das Exportlimit. Sitzung beenden.",
      unavailable: "WebXR stellt keine Szenengeometrie oder erforderliche Funktion bereit.",
      cancelled: "Sitzung abgebrochen. Keine Dateien zum Exportieren.",
      error: "Szenenerfassung konnte nicht gestartet werden.",
      permission: "Berechtigung oder Zugriff auf WebXR-Raumdaten verweigert.",
      finished: "Szene kann auf dem Gerät gespeichert werden.",
    },
  },
};

export type SpatialCaptureLabels = typeof labels.pl;

export function spatialCaptureLabels(lang: string): SpatialCaptureLabels {
  const key = lang.slice(0, 2);
  return labels[key === "de" || key === "en" ? key : "pl"];
}

export function captureMessage(labels: SpatialCaptureLabels, stage: CaptureStage, detail?: number) {
  return stage === "captured" ? labels.captured(detail) : labels.stages[stage];
}
