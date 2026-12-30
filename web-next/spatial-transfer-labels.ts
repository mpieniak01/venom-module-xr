import type { TransferIssue } from "./spatial-scan-transfer";

const entries = {
 pl: {
  title:"Połączenie z Vision", session:"Identyfikator skanu", token:"Kod połączenia Quest (z Vision)", pair:"Połącz", disconnect:"Rozłącz",
  instructions:"Połącz, aby po zakończeniu skanu wysłać mapę do Vision.",
  manual:"Zapis w goglach", pairing:"Łączenie…", paired:"Połączono", uploading:"Przesyłanie mapy…", pending:"Mapa odebrana", published:"Mapa dostępna w Vision", retry:"Wyślij mapę ponownie",
  issues:{invalid:"Niepoprawny identyfikator lub token.",denied:"Token wygasł lub brak dostępu. Pobierz token w Vision.",conflict:"Niezgodny transfer. Sprawdź sesję i wybierz właściwy token.",closed:"Sesja Vision jest zamknięta.",network:"Brak odpowiedzi Vision. Możesz ponowić transfer.",failed:"Vision odrzuciło operację."},
 },
 en: {
  title:"Connect to Vision", session:"Scan ID", token:"Quest connection code (from Vision)", pair:"Connect", disconnect:"Disconnect",
  instructions:"Connect to send the map to Vision after scanning.",
  manual:"Save on headset", pairing:"Connecting…", paired:"Connected", uploading:"Sending map…", pending:"Map received", published:"Map available in Vision", retry:"Send map again",
  issues:{invalid:"Invalid ID or token.",denied:"Token expired or access denied. Obtain a token in Vision.",conflict:"Transfer mismatch. Check the session and token.",closed:"Vision session is closed.",network:"Vision did not respond. You can retry the transfer.",failed:"Vision rejected the operation."},
 },
 de: {
  title:"Mit Vision verbinden", session:"Scan-ID", token:"Quest-Verbindungscode (aus Vision)", pair:"Verbinden", disconnect:"Trennen",
  instructions:"Verbinden, um die Karte nach dem Scan an Vision zu senden.",
  manual:"Im Headset speichern", pairing:"Verbindung…", paired:"Verbunden", uploading:"Karte wird übertragen…", pending:"Karte empfangen", published:"Karte in Vision verfügbar", retry:"Karte erneut senden",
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
