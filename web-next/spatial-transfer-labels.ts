import type { TransferIssue } from "./spatial-scan-transfer";

const entries = {
 pl: {
  title:"Sesja Vision", session:"Id sesji", token:"Token Quest (z panelu Vision)", pair:"Połącz", disconnect:"Rozłącz",
  instructions:"Połącz z otwartą sesją Vision, aby po drugim spuście wysłać mapę. Pliki lokalne pozostają dostępne. Token jest przechowywany tylko w pamięci tej strony.",
  manual:"Quest · eksport lokalny", pairing:"Quest · łączenie z Vision", paired:"Quest · Vision połączone", uploading:"Quest · przesyłanie", pending:"Quest · mapa przyjęta (pending)", published:"Quest · mapa opublikowana", retry:"Wyślij / ponów transfer",
  issues:{invalid:"Niepoprawny identyfikator lub token.",denied:"Token wygasł lub brak dostępu. Pobierz token w Vision.",conflict:"Niezgodny transfer. Sprawdź sesję i wybierz właściwy token.",closed:"Sesja Vision jest zamknięta.",network:"Brak odpowiedzi Vision. Możesz ponowić transfer.",failed:"Vision odrzuciło operację."},
 },
 en: {
  title:"Vision session", session:"Session ID", token:"Quest token (from Vision)", pair:"Connect", disconnect:"Disconnect",
  instructions:"Connect to an open Vision session to upload after the second trigger. Local files remain available. The token stays in this page's memory.",
  manual:"Quest · local export", pairing:"Quest · connecting", paired:"Quest · Vision connected", uploading:"Quest · uploading", pending:"Quest · map accepted (pending)", published:"Quest · map published", retry:"Send / retry transfer",
  issues:{invalid:"Invalid ID or token.",denied:"Token expired or access denied. Obtain a token in Vision.",conflict:"Transfer mismatch. Check the session and token.",closed:"Vision session is closed.",network:"Vision did not respond. You can retry the transfer.",failed:"Vision rejected the operation."},
 },
 de: {
  title:"Vision-Sitzung", session:"Sitzungs-ID", token:"Quest-Token (aus Vision)", pair:"Verbinden", disconnect:"Trennen",
  instructions:"Mit einer offenen Vision-Sitzung verbinden, um die Karte nach dem zweiten Trigger zu senden. Lokale Dateien bleiben verfügbar. Das Token bleibt im Seitenspeicher.",
  manual:"Quest · lokaler Export", pairing:"Quest · Verbindung", paired:"Quest · Vision verbunden", uploading:"Quest · Übertragung", pending:"Quest · Karte angenommen (ausstehend)", published:"Quest · Karte veröffentlicht", retry:"Senden / erneut versuchen",
  issues:{invalid:"Ungültige ID oder Token.",denied:"Token abgelaufen oder Zugriff verweigert. Token in Vision abrufen.",conflict:"Übertragung stimmt nicht überein. Sitzung und Token prüfen.",closed:"Vision-Sitzung ist geschlossen.",network:"Keine Antwort von Vision. Übertragung erneut versuchen.",failed:"Vision hat den Vorgang abgelehnt."},
 },
};
export type ConnectionState = "manual" | "pairing" | "paired" | "uploading" | "pending" | "published" | TransferIssue;
export function transferLabels(lang: string) {
  const key = lang.slice(0,2);
  return entries[key === "en" || key === "de" ? key : "pl"];
}
export function connectionLabel(labels: ReturnType<typeof transferLabels>, state: ConnectionState) {
  return state in labels.issues ? labels.issues[state as TransferIssue] : labels[state as Exclude<ConnectionState, TransferIssue>];
}
