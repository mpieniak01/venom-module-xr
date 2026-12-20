# 5H — próba USB z odłożonym Questem 3

Pomiar dotyczy przeglądarki fizycznego Questa, lokalnego WebRTC i nadzoru Venoma. Oba kontrolery i tor są wirtualne. Zdarzenie ukrycia i powrotu sesji generuje scenariusz treningowy. Próba nie zastępuje testu fizycznych Touch ani cyklu rzeczywistego uśpienia z aktywnym WebXR.

## Uruchomienie

Z katalogu modułu na hoście Venoma użyj Node 24. Sprawdź, czy frontend na porcie 3300 używa bieżącego modułu XR. Przeglądarka Questa powinna być już skonfigurowana. Odłóż gogle, pozostaw przewód USB i pozwól urządzeniu przejść do czuwania. Nie uruchamiaj równoległych autotestów.

```bash
export ADB="/mnt/c/Users/<użytkownik>/AppData/Local/Android/Sdk/platform-tools/adb.exe"
"$ADB" devices -l
export ANDROID_SERIAL='<numer_Questa>'
node tests/web/quest-usb.mjs
```

Podstaw lokalną ścieżkę i numer seryjny. Przy natywnym ADB na Linuksie można użyć `export ADB=adb`. Polecenie nie wybiera automatycznie pierwszego urządzenia. Używa `/xr?training=1#autotest=long` w głównym Venomie. Nie uruchamia panelu innego modułu ani serwera pośredniego. Istniejące mapowanie USB 3300 → 3300 pozostaje bez zmian. W razie jego braku skrypt dodaje tymczasowe mapowanie bez nadpisywania zajętego portu i usuwa je na końcu.

## Zarządzanie aktywnością

Mechanizm korzysta z [trybu automatyzacji Meta](https://developers.meta.com/vr/documentation/unity/ts-scriptable-testing/). Wymaga stanu `STANDBY` i wyłączonej symulacji czujnika. Polecenie `prox_close` symuluje założenie gogli. Powłoka na urządzeniu czeka na zakończenie testu, zamknięcie wejścia lub upływ 185 s, po czym wysyła `automation_disable`. Proces na hoście sprawdza powrót do `Virtual proximity state: DISABLED`. Ustawiony czas automatycznego uśpienia pozostaje bez zmian.

Po błędzie USB ponownie sprawdź stan poleceniem `"$ADB" -s "$ANDROID_SERIAL" shell dumpsys vrpowermanager` z ustawionym numerem urządzenia. Jeżeli po upływie limitu nadal działa symulacja uruchomiona przez ten test, przywróć czujnik przez `"$ADB" -s "$ANDROID_SERIAL" shell am broadcast -a com.oculus.vrpowermanager.automation_disable`. Przerwanie łączności może uniemożliwić potwierdzenie stanu i usunięcie tymczasowego mapowania.

## Interpretacja

- Skrypt rozpoznaje nową próbę od pierwszego wpisu startowego. Odrzuca równoległe autotesty po tym zdarzeniu. Podczas testu regularnie sprawdza aktywność gogli.
- Serwer oznacza przeglądarkę Quest w telemetrii także dla wejścia emulowanego. Oznaczenie pochodzi z User-Agent i służy wyłącznie do diagnostyki. Dane nadal trafiają na kartę emulatora i nie zaliczają fizycznych Touch. Starsze próby bez oznaczenia źródła nie zaliczają etapu USB.
- Kod wyjścia 0 wymaga pełnego wyniku 8/8, okna co najmniej 120 s z ruchem, obrazu z oboma drążkami po wznowieniu, odpowiedzi nadzoru i braku wygaśnięć. Skrypt stosuje kryteria części automatycznej raportu 5G. Pełny raport `node tests/web/readiness.mjs <początek-UTC>` nadal wymaga oddzielnej sesji fizycznych Touch.

## Wynik z 20 grudnia 2026

Próba przez USB na fizycznym Queście 3 bez zakładania gogli trwała od 15:19:19 do 15:21:24 UTC. Scenariusz trwał 125,098 s według zegara klienta. Początek zakresu dla raportów to `2026-12-20T15:19:18Z`.

| Wskaźnik | Wynik |
| --- | ---: |
| Kroki autotestu | 8/8 |
| Okno ciągłego ruchu symulowanego | 120,083 s |
| Odpowiedzi nadzoru po wznowieniu | 1455 |
| Najdłuższy czas odpowiedzi nadzoru | 90 ms |
| Wygaśnięcia zgody | 0 |
| Najdłuższa przerwa w renderowaniu | 38 ms |
| Najdłuższa przerwa w lokalnym obrazie | 82 ms |
| Próbki ruchu z obiema osiami drążków i świeżym obrazem po wznowieniu | 2156 |
| Wpisy telemetrii | 453 |
| Braki kolejności, duplikaty, uszkodzone wpisy | 0 |

Wcześniejszy rozruch z dwoma identyfikatorami został odrzucony. Kolejna próba wykazała, że poprzednia karta może nadal zapisywać dane w trakcie otwierania adresu. W pomiarze końcowym od pierwszego wpisu startowego do końca była jedna sesja. Nie było powtórzeń kroku 7 ani zmiany progów nadzoru.

Po teście odczytano `DISABLED`, `AutoSleepTime: 15000 ms`, a następnie `STANDBY` i `Asleep`. Przekierowanie USB pozostało takie jak przed testem. W krótkiej próbie kontrolnej z limitem sześciu sekund przywrócenie czujnika zadziałało także po upływie czasu na samym urządzeniu.

Zaliczone są 5H i pomiar 120 s z 5D.6. Raport 5G potwierdza część automatyczną i zwraca `paired: false` z powodu braku pełnej sesji fizycznych Touch. Wyniki nie dotyczą rzeczywistej kamery ani napędu.

### Walidacja

- `node tests/web/quest-usb.mjs` zakończył się kodem 0. Uruchomienie bez numeru seryjnego zostało odrzucone.
- `node tests/web/resume-report.mjs --since 2026-12-20T15:19:18Z < ~/.local/state/venom-xr/2026-12-20.jsonl` potwierdził ciągłość.
- `node tests/web/readiness.mjs 2026-12-20T15:19:18Z` zakończył się oczekiwanym kodem 1 dla całej oceny sprzętowej.
- `node --experimental-strip-types --test tests/web/*.test.*` zakończył się wynikiem 52/52. `node_modules/.bin/tsc -p tsconfig.json` i `git diff --check` przeszły.
- `make pr-fast` głównego repozytorium przeszedł. Wynik to 6269 zaliczonych, 14 pominiętych i 5 ostrzeżeń. Pokrycie zmienionych linii N/A. Wybrany zakres backendu nie wykrył linii do pomiaru i nie obejmuje osobnego repozytorium XR.
