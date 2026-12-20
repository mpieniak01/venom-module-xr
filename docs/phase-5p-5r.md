# 5P–5R — kamera, Touch i decyzja o gotowości

## Powtórzenie 20 grudnia 2026 po 17:19 UTC

**Pilot Venoma wykonał [pierwszy fizyczny ruch Loony](phase-6a.md). Operator potwierdził ruch do przodu i postój.** Próbę przeprowadzono z PC na osobną zgodę. Wynik 5R dla sterowania z gogli pozostaje negatywny.

### 5P — pełny czas transmisji, jeden wcześniejszy STOP

O 17:20 UTC kamera ponownie odpowiedziała HTTP 409 `stop-unconfirmed`. Po odnowieniu pilota i próbie 6A uruchomiono `node scripts/test-live.mjs --camera-only --endurance` z wirtualnymi wejściami. Raport lokalny `~/.local/state/venom-xr/tests/2026-12-20T17-22-43.790Z.json`. Kamera odpowiedziała HTTP 202. Rezerwacja generacji 1 pozostała w stanie `reserved` z `stop_sent`. Po pomiarze zamknięto kamerę. Wskazanie baterii 58%, bez osobnego znacznika czasu baterii. Po przeładowaniu API potwierdzono HTTP 200 na pięciu API modułów i trasach /, /chat2, /chat2/pilot, /cooperation-lab, /academy, /smart-life, /rider, /loona oraz /xr.

| Pomiar | Wynik |
| --- | --- |
| Transmisja | 180,150 s, 20,65 kl./s, 800 × 600 |
| Straty | 0 utraconych pakietów, przeglądarka odrzuciła 36 z 3757 klatek |
| Odbiór do przewidywanego wyświetlenia | mediana 63,2 ms, p95 106,4 ms |
| Najdłuższy odstęp między wywołaniami wideo | 156,7 ms, bez zamrożeń WebRTC i przerw od 300 ms |
| Obraz i oba kontrolery | 3194 próbki, 1050 z oboma drążkami wychylonymi |
| Drążki, gaz i hamulec | po 278/278 zmian przy świeżym obrazie |
| Stan w punkcie kontrolnym | ruch 138/139, hamulec 139/139, blokada ponownego startu 139/139 |
| Wymuszone STOP w symulacji | zamrożenie 345 ms, utrata kontrolera 63 ms, łącza 67 ms, pauza obrazu 46 ms |

Wszystkie cztery zakłócenia zakończyły się wymogiem puszczenia gazu i wycentrowania drążków. Podane czasy dotyczą reakcji emulatora. Nie mierzono latencji optycznej ani czasu zatrzymania silników w 5P.

Dziennik sesji potwierdził stan „Ruch wirtualny” z gazem, lewym drążkiem w przód i prawym w bok dla 139 różnych naciśnięć gazu (licznik prawego spustu 3–141). W cyklu 88 (licznik 90) przy 117 989 ms był ruch, przy 118 268 ms obowiązywała już blokada z ostatnim STOP „obraz zatrzymany”, a przy 118 565 ms zapisano hamulec. [SafetyGate](../web-next/controls.ts) używa tego samego opisu dla upływu 300 ms, cofnięcia czasu i spadku licznika dostarczonych klatek. W dzienniku brak pojedynczych wartości z chwili blokady. Nie można ustalić, który warunek zaszedł. Brak wskazania wygaśnięcia zgody serwera w tym cyklu. Kontrola panelu wymaga jednoczesnego ruchu i podglądu polecenia po 550 ms, więc skrypt zwrócił kod 1. Nie zmieniono progów ani wyniku.

### 5Q.1 i 5R — urządzenie i ocena

O 17:19:40 UTC Quest pobrał tor przez USB (HTTP 200). Oba Touch były połączone w trzech odczytach, lewy 70%, prawy 60%, śledzenie `NONE`. O 17:19:47 UTC Guardian ponownie zgłosił `TRACKING_TOO_DARK_CONTINUE`. Nie rozpoczęto natywnej sesji ani kolejnego pomiaru 120 s. Przywrócono przekierowanie USB i czuwanie. `node tests/web/native-report.mjs 2026-12-20T17:19:00Z` nie znalazł sesji fizycznych Touch.

`node tests/web/readiness-5r.mjs 2026-12-20T15:19:18Z 2026-12-20T17:19:00Z` zwrócił 1 i `evidenceComplete: false`. Pozostały niepełny cykl 5P, niekompletna ostatnia próba automatyczna i brak sparowanej sesji Touch. Wcześniejszy pomiar 120,083 s nie zastępuje nowej pary. Zgoda na jedno odnowienie rezerwacji i jeden impuls została wykorzystana.

## Pierwszy przebieg 20 grudnia 2026

### 5P — PC, rzeczywisty obraz i sterowanie wirtualne

Pierwsze otwarcie zwróciło HTTP 409 z powodu braku potwierdzenia zamknięcia poprzedniej transmisji. Po jednorazowym, uzgodnionym odnowieniu pilota i wysłaniu STOP kamera odpowiedziała HTTP 202. Rezerwacja generacji 14 przed próbą oraz po niej miała stan `reserved` i `stop_sent`. W dzienniku od przełączenia jest jedna rezerwacja, jeden STOP i zero poleceń ruchu. Po próbie kamera była zamknięta. API raportowało 84% baterii bez daty pomiaru baterii.

Raport lokalny `~/.local/state/venom-xr/tests/2026-12-20T16-47-34.984Z.json`. Po błędzie skrypt nie przypisał identyfikatora sesji do raportu. Oddzielny odczyt dziennika z tego samego przedziału czasu potwierdza wpisy 1–664 sesji emulatora `7df0ea0a-538f-4891-ba7d-9889fffb05db`. Oryginały pozostały bez zmian. Skrypt 5R odrzuca raport bez powiązania.

| Pomiar | Wynik |
| --- | --- |
| Okno pomiarowe | 180,840 s, 2996 wywołań zwrotnych wideo |
| Cała sesja z kontrolą wstępną i wyjściem | 189,433 s, 3520 klatek 800 × 600 |
| Świeży obraz i oba wejścia | 2892 próbki, w tym 960 z wychyleniem obu drążków |
| Odbiór klatki w przeglądarce do przewidywanego wyświetlenia | mediana 78,8 ms, p95 260,3 ms |
| Zdarzenie do odświeżenia panelu, p95 | lewy drążek 60,4 ms, prawy 55,7 ms, gaz 68,8 ms, hamulec 49,4 ms |
| Wejścia | 280 zmian na każdą z czterech funkcji, po 260 przy świeżym obrazie |
| Stan ruchu / hamulca / blokady restartu w punktach kontrolnych | 127 / 130 / 129 z 140 cykli |
| Ostatnia przerwa w obrazie w obrębie pomiaru | 13,132 s |

Czasy obejmują tylko odcinki mierzone w przeglądarce. Nie zmierzono opóźnienia optycznego ani reakcji silników. Liczniki cykli sprawdzają konkretny komunikat i symulowane polecenie. Inna przyczyna STOP może zastąpić oczekiwany komunikat hamulca.

O 16:50:37,739 UTC widoczny był hamulec. O 16:50:38,003 UTC status przeszedł na „STOP · brak połączenia” i licznik klatek pozostał na 3520 do końca sesji. Podgląd poleceń wskazywał symulowane `/stop`. Test nie odzyskał gotowości, więc nie wykonał czterech zaplanowanych zakłóceń. [Wyniki 5O](phase-5m-5o.md) dotyczą wcześniejszej krótkiej sesji. Brakuje danych pozwalających jednoznacznie przypisać przyczynę zerwania.

Po utracie źródła różnica liczników wideo wyniosła −97. Ujemna wartość FPS w surowym raporcie jest nieważna. Skrypt po poprawce oznacza niespójny pomiar jako `null`, mierzy przerwę końcową i zapisuje zdarzenia WebRTC, ICE, ścieżki wideo, odtwarzacza oraz błędy żądań mediów bez identyfikatorów połączeń. Próbuje również powiązać zapis końcowy po nieudanym scenariuszu. W lokalnym teście Chromium zamknięcie strumienia wywołało `track:ended` i `video:emptied`, a FPS miało wartość `null`. Ponowny test rzeczywistej kamery pozostaje do wykonania.

### 5Q — fizyczne Touch na torze treningowym

Quest 3 przez USB uzyskał HTTP 200 dla trasy treningowej przez tymczasowe przekierowanie. W dzienniku od 16:30 UTC brakuje kliknięcia wejścia do VR, pierwszej klatki WebXR i sesji treningowej z fizycznymi Touch. Samo pobranie strony nie potwierdza działania WebXR. Po próbie przywrócono oryginalne mapowanie USB 3300 → 3300, zamknięto tymczasowy przekaźnik, gogle pozostały w czuwaniu z wyłączoną symulacją czujnika. W Windows `wslrelay` nasłuchiwał na 127.0.0.1:3300, lecz nie zwrócił żadnych danych w 4 s. WSL odpowiedział HTTP 200. Przed kolejnym założeniem gogli potwierdzić dostępność trasy z urządzenia i wpis gotowości przeglądarki w dzienniku. Przy utrzymującym się problemie z przekierowaniem do testu ręcznego można użyć istniejącego [przekaźnika treningowego](../tests/web/usb-relay.mjs). Wcześniejszy autotest [5H](phase-5h.md) osiągnął 120,083 s bez wygaśnięć. Dwa późniejsze autostarty z 15:44 UTC mają po dwa wpisy i nie zawierają pełnego przebiegu.

### 5Q.1 — samodzielna próba USB 20 grudnia, po 16:58 UTC

Operator potwierdził, że wcześniej nie wykonywał próby ręcznej. Brak zapisu w tym oknie nie świadczy o błędzie przycisku w HUD.

Na hoście Venoma ustawić `ADB` oraz `ANDROID_SERIAL` jak w [5H](phase-5h.md). Przy problemie z przekierowaniem WSL można uruchomić `node tests/web/quest-usb.mjs --relay --native` lub osobno `node tests/web/quest-usb.mjs --relay` dla testu 120 s. Pierwsza komenda używa natywnego WebXR i generuje wejścia Touch. Druga korzysta z emulatora w przeglądarce sprzętowego Questa. Żadna z nich nie zalicza fizycznych ruchów drążków.

Opcja `--relay` uruchamia lokalny przekaźnik testowy, zachowuje adres 127.0.0.1:3300 w goglach i sprawdza HTTP z samego urządzenia przed wybudzeniem. Odmawia zastąpienia niestandardowego mapowania. Przy kończeniu próby przywraca uprzednie mapowanie, jeśli nadal jest właścicielem przekierowania. Na czas próby obsługuje tor treningowy, jego zasoby, telemetrię i nadzór. Nie udostępnia API robota. Po próbie sprawdzić `adb reverse --list` oraz `adb shell dumpsys vrpowermanager`.

- Pierwsze uruchomienie autotestu zakończyło się po przekroczeniu czasu oczekiwania na start przeglądarki. Po poprawce test HTTP z gogli potwierdził 200 przed startem próby natywnej.
- Quest 3 był zasilany po USB, poziom baterii 100%. W trzech kolejnych odczytach OVRRemoteService podczas wybudzenia oba Touch jednocześnie raportowały `CONNECTED_ACTIVE` i śledzenie `NONE`. Lewy 70%, prawy 60%. Są to odczyty sprzętowe niezależne od WebXR.
- O 17:02:40 UTC system zgłosił `TRACKING_LOST`, następnie `TRACKING_TOO_DARK_CONTINUE`. Guardian przejął fokus. Skrypt zatrzymał się przed wysłaniem F8. Nie potwierdzono sesji natywnej, fizycznych przycisków ani ruchu drążków. Po teście zweryfikowano `STANDBY`, `DISABLED`, automatyczne uśpienie 15 s i oryginalne mapowanie USB 3300 → 3300.
- PC, oddzielny przebieg offline. W `node tests/web/immersive.mjs` automat i scenariusz prowadzony uzyskały po 8/8. Scenariusz prowadzony zapisał 30 próbek obu drążków, w tym 15 po wznowieniu. `node tests/web/quest-loss.mjs` potwierdził STOP po zamrożeniu w 330 ms, blokadę po utracie każdego kontrolera i wznowienie. `node tests/web/fault-matrix.mjs` przeszedł 13 scenariuszy. Zestaw testów modułu po zmianach USB uzyskał 65/65.

- Po zmianach USB ponowne `make pr-fast` w repozytorium hosta przeszło. Główny zestaw zakończył się wynikiem 6953 zaliczonych, 14 pominiętych i 2 ostrzeżenia. Pokrycie zmienionych linii N/A, ponieważ bramka hosta nie wykryła linii modułu XR do pomiaru.

## Kontrole offline przed 5Q.1

- `node_modules/.bin/tsc -p tsconfig.json`, `node --check scripts/test-live.mjs`, `node --experimental-strip-types --test tests/web/*.test.*` i `git diff --check` przeszły. Testy JS/TS zakończone wynikiem 63/63.
- `node tests/web/command-flow.mjs` sprawdził po pięć cykli dla Loony i Rider-Pi na atrapach. `node tests/web/fault-matrix.mjs` sprawdził 13 scenariuszy.
- Z katalogu Venoma `.venv/bin/python -m pytest -q modules/venom-module-xr/tests/test_safety_5a.py modules/venom-module-xr/tests/test_camera_reopen.py` zakończył się wynikiem 41/41 z jednym ostrzeżeniem.
- `make pr-fast` w repozytorium hosta przeszedł. Pokrycie zmienionych linii N/A, ponieważ moduł XR jest osobnym repozytorium i bramka hosta nie wykryła linii do pomiaru.

## Powtórzenie i ocena

Z katalogu modułu w Ubuntu-Venom, przy działającym głównym Venomie i Node 24.

1. Wyłącznie dla uzgodnionego testu kamery przy zatrzymanym, zarezerwowanym pilocie uruchomić `node scripts/test-live.mjs --camera-only --endurance`. Skrypt nie odnawia pilota. Każdy cykl obejmuje gaz z oboma drążkami, hamulec, zwolnienie samego hamulca i neutralne wejście. Po 180 s sprawdza zamrożenie obrazu, utratę kontrolera, łącza i pauzę wideo oraz blokadę samoczynnego wznowienia.
2. Bez robota powtórzyć [próbę USB](phase-5h.md) i rozłączną sesję `/xr?training=1#touch` w przeglądarce Questa. Wybrać „Wejdź do VR”, wykonać osiem wskazówek HUD, po 5/8 uśpić i wybudzić gogle, po 8/8 wyjść przez X. Sprawdzić `node tests/web/native-report.mjs 2026-12-20T16:30:00Z`.
3. Odtworzyć ocenę poleceniem `node tests/web/readiness-5r.mjs 2026-12-20T15:19:18Z 2026-12-20T16:30:00Z`. Przy nowych próbach podstawić początek danych 5G i początek okna 5P/5Q z tego samego dnia UTC. Opcjonalny trzeci argument wskazuje katalog dzienników z podkatalogiem `tests`. Kod 1 oznacza brak pełnego potwierdzenia, 2 błąd danych lub argumentów. Kod 0 potwierdza komplet zapisów. Sprzęt i rzeczywisty tor STOP wymagają niezależnej weryfikacji.
