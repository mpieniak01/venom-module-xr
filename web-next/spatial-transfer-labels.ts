import type { TransferIssue } from "./spatial-scan-transfer";

const entries = {
 pl: {
  advanced:"Połączenie awaryjne", autoWaiting:"Zatwierdź połączenie w Vision na komputerze.", autoFailed:"Brak połączenia z Vision. Skan możesz zapisać w goglach.", autoRetry:"Ponów połączenie",
  title:"Połączenie z Vision", session:"Identyfikator skanu", token:"Kod połączenia Quest (z Vision)", pair:"Połącz", disconnect:"Rozłącz",
  instructions:"Połącz, aby po zakończeniu skanu wysłać mapę do Vision.",
  receipt:"Kontynuuj na PC", openMap:"Otwórz mapę w Vision", mapId:"Identyfikator mapy", revision:"Rewizja",
  handoffPending:"Vision odebrało mapę. Na komputerze otwórz Mapy w Vision, wybierz tę sesję i zakończ ją. Następnie wybierz mapę i rozpocznij opis obiektów.",
  handoffPublished:"Otwórz Mapy w Vision na komputerze i wybierz poniższą mapę do opisu obiektów.",
  annotationsHandoff:"Przy osobnym imporcie ręcznych punktów w Vision użyj pobranej oryginalnej mapy JSON oraz odpowiadającego jej pliku adnotacji. Identyfikator mapy ze skanu Vision może się różnić.",
  manual:"Zapis w goglach", pairing:"Łączenie…", paired:"Połączono", uploading:"Przesyłanie mapy…", pending:"Mapa odebrana", published:"Mapa dostępna w Vision", retry:"Wyślij mapę ponownie",
  issues:{invalid:"Niepoprawny identyfikator lub token.",denied:"Token wygasł lub brak dostępu. Pobierz token w Vision.",conflict:"Niezgodny transfer. Sprawdź sesję i wybierz właściwy token.",closed:"Sesja Vision jest zamknięta.",network:"Brak odpowiedzi Vision. Możesz ponowić transfer.",failed:"Vision odrzuciło operację."},
 },
 en: {
  advanced:"Recovery connection", autoWaiting:"Approve the connection in Vision on your computer.", autoFailed:"Vision connection unavailable. You can save the scan on the headset.", autoRetry:"Retry connection",
  title:"Connect to Vision", session:"Scan ID", token:"Quest connection code (from Vision)", pair:"Connect", disconnect:"Disconnect",
  instructions:"Connect to send the map to Vision after scanning.",
  receipt:"Continue on PC", openMap:"Open map in Vision", mapId:"Map ID", revision:"Revision",
  handoffPending:"Vision received the map. On your computer, open Maps in Vision, select this session and finish it. Then select the map to describe objects.",
  handoffPublished:"Open Maps in Vision on your computer and select the map below to describe objects.",
  annotationsHandoff:"For separate import of manual points in Vision, use the downloaded original JSON map and its matching annotation file. The Vision scan map ID may differ.",
  manual:"Save on headset", pairing:"Connecting…", paired:"Connected", uploading:"Sending map…", pending:"Map received", published:"Map available in Vision", retry:"Send map again",
  issues:{invalid:"Invalid ID or token.",denied:"Token expired or access denied. Obtain a token in Vision.",conflict:"Transfer mismatch. Check the session and token.",closed:"Vision session is closed.",network:"Vision did not respond. You can retry the transfer.",failed:"Vision rejected the operation."},
 },
 de: {
  advanced:"Notfallverbindung", autoWaiting:"Verbindung in Vision am PC bestätigen.", autoFailed:"Keine Vision-Verbindung. Der Scan kann im Headset gespeichert werden.", autoRetry:"Verbindung erneut herstellen",
  title:"Mit Vision verbinden", session:"Scan-ID", token:"Quest-Verbindungscode (aus Vision)", pair:"Verbinden", disconnect:"Trennen",
  instructions:"Verbinden, um die Karte nach dem Scan an Vision zu senden.",
  receipt:"Am PC fortfahren", openMap:"Karte in Vision öffnen", mapId:"Karten-ID", revision:"Revision",
  handoffPending:"Vision hat die Karte empfangen. Karten in Vision am Computer öffnen, diese Sitzung auswählen und abschließen. Danach die Karte zur Beschreibung von Objekten auswählen.",
  handoffPublished:"Karten in Vision am Computer öffnen und die unten angegebene Karte zur Beschreibung von Objekten auswählen.",
  annotationsHandoff:"Für den separaten Import manueller Punkte in Vision die heruntergeladene Original-JSON-Karte und die zugehörige Annotationsdatei verwenden. Die Karten-ID des Vision-Scans kann abweichen.",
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
