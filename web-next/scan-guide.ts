import type { CaptureStage } from "./spatial-capture-labels";
import type { ScanButton } from "./touch-shape";

const guides = {
  pl: {
    steps: ["Pomieszczenie", "Oznaczanie przedmiotów", "Zapis mapy"],
    descriptions: ["Sprawdź obrys ścian i podłogi. Spust utrwala mapę pokoju.", "Opcjonalnie wskaż przedmioty i dodaj punkty na ich powierzchni.", "Spust kończy skan i przygotowuje mapę do zapisania."],
    pointBlocked: "Odzyskaj pozycję, aby dodać punkt.",
    room: "Spust · utrwal pokój", point: "Chwyt · dodaj punkt", finish: "Spust · zakończ skan", undo: "B · cofnij punkt", pause: "A · pauza", resume: "A · wznów", labels: "X · etykiety", setup: "Chwyt 2× · skan systemowy", confirm: "Chwyt · potwierdź", points: "Dodane punkty", step: "Krok", tracking: "Spójrz na otoczenie, aby odzyskać pozycję.",
  },
  en: {
    steps: ["Room", "Mark objects", "Save map"],
    descriptions: ["Check the walls and floor. Use the trigger to capture the room map.", "Optionally point at objects and mark points on their surfaces.", "Use the trigger to finish scanning and prepare the map for saving."],
    pointBlocked: "Recover tracking to add a point.",
    room: "Trigger · capture room", point: "Grip · add point", finish: "Trigger · finish scan", undo: "B · undo point", pause: "A · pause", resume: "A · resume", labels: "X · labels", setup: "Grip 2× · system scan", confirm: "Grip · confirm", points: "Added points", step: "Step", tracking: "Look around to recover tracking.",
  },
  de: {
    steps: ["Raum", "Objekte markieren", "Karte speichern"],
    descriptions: ["Wände und Boden prüfen. Trigger drücken, um die Raumkarte zu erfassen.", "Optional auf Objekte zeigen und Punkte auf ihren Oberflächen markieren.", "Trigger drücken, um den Scan zu beenden und die Karte vorzubereiten."],
    pointBlocked: "Tracking wiederherstellen, um einen Punkt zu setzen.",
    room: "Trigger · Raum erfassen", point: "Grip · Punkt setzen", finish: "Trigger · Scan beenden", undo: "B · Punkt löschen", pause: "A · Pause", resume: "A · fortsetzen", labels: "X · Labels", setup: "Grip 2× · Systemscan", confirm: "Grip · bestätigen", points: "Gesetzte Punkte", step: "Schritt", tracking: "Umschauen, um Tracking wiederherzustellen.",
  },
};

export type ScanGuide = typeof guides.pl;
export function scanGuide(lang: string): ScanGuide {
  const key = lang.slice(0, 2);
  return guides[key === "en" || key === "de" ? key : "pl"];
}

export function scanStep(stage: CaptureStage | null, captured: boolean): number {
  if (stage === "finished") return 3;
  return captured || stage === "captured" ? 2 : 1;
}

export function scanActions(guide: ScanGuide, stage: CaptureStage, captured: boolean, points: number, limited: boolean) {
  const left: ScanButton[] = [];
  const right: ScanButton[] = [];
  const actions: string[] = [];
  if (stage === "paused") {
    right.push("A"); actions.push(guide.resume);
  } else if (stage === "empty" || stage === "setup-failed" || stage === "setup-confirm") {
    right.push("grip"); actions.push(stage === "setup-confirm" ? guide.confirm : guide.setup);
  } else if (stage === "ready" || stage === "captured" || stage === "invalid" || stage === "pose") {
    right.push("trigger", "A"); left.push("X");
    if (captured) {
      if (!limited) right.push("grip");
      actions.push(limited ? guide.pointBlocked : guide.point, guide.finish);
      if (points) { right.push("B"); actions.push(guide.undo); }
    } else actions.push(guide.room);
    actions.push(guide.pause, guide.labels);
  }
  return { left, right, actions };
}
