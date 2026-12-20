# Faza 5D — Quest 3, obraz Loony i wirtualne sterowanie

20 grudnia 2026 r. · wynik częściowy. Użytkownik potwierdził poprawny odbiór HUD, hamowania i powrotu obrazu. Próby zakończono bez dodatkowego powtórzenia i bez jazdy fizycznej.

## Wynik dwóch sesji WebXR

Obraz 1600 × 1200 pochodził z jednej sesji kamery. Dane z lokalnego pliku `~/.local/state/venom-xr/2026-12-20.jsonl` obejmują 147 rekordów z dwóch sesji fizycznego Questa. W tabeli podano końcowe liczniki z wydarzeń `end`.

| Początek UTC | Czas łącznie z ukryciem | Klatki | Nowa klatka i oba Touch | Nowa klatka, oba drążki i ruch wirtualny |
|---|---:|---:|---:|---:|
| 13:00:37 | 20,676 s | 272 | 271 | 0 |
| 13:01:11 | 152,728 s | 768 | 468 | 0 |

[SessionCheck](../web-next/check.ts) zlicza próbki ze wzrostem licznika wideo. Pojedyncza próbka może obejmować kilka klatek. W obu sesjach `movingWithVideo=false`. Oba drążki wychylały się równocześnie, np. w 6,656 s drugiej sesji przy zwolnionych spustach. W zapisanych próbkach „Gaz aktywny” drążki były wycentrowane. Nie potwierdzono ruchu znacznika z obrazem i oboma drążkami.

## Zdarzenia

- Pierwsza sesja zakończyła się przez X. W drugiej w 4,345 s oba spusty osiągnęły 100% i HUD pokazał „STOP · hamulec”. W 4,623 s po zwolnieniu spustów wrócił stan „Gotowy”.
- W 31,203 s drugiej sesji po aktywnym gazie zarejestrowano „STOP · brak obu Touch”. Po powrocie śledzenia pięć próbek między 38,285 a 42,383 s pokazało „STOP · puść gaz i wycentruj drążki” przy gazie 100%. Blokada utrzymała się. Nie wyizolowano utraty pojedynczego kontrolera ani zwolnienia samego hamulca z utrzymanym gazem.
- Po ukryciu XR w 42,856 s i wybudzeniu przez ADB sesja odzyskała widoczność w 112,880 s. Licznik klatek wzrósł z 568 do 768, a licznik wspólnych próbek pozostał na 468. Potwierdzono powrót wideo. Ponowne uzbrojenie z oboma Touch po uśpieniu pozostaje niezweryfikowane.

## Zakres i zakończenie

[Scena](../web-next/scene.ts) używała lokalnej blokady sterowania w symulacji. Nadzór serwera z [5C](safety-5c.md) działa w ćwiczeniu offline. Próba nie mierzyła opóźnienia fizycznego hamowania ani wygaśnięcia poleceń w robocie.

W dzienniku API od rezerwacji wystąpiły pojedyncze żądania rezerwacji, STOP, otwarcia i zamknięcia kamery, bez żądań jazdy i zmiany pozycji. Otwarcie kamery zwróciło HTTP 202. Nie odnawiano pilota. Po zakończeniu odczyty statusu i rezerwacji potwierdziły brak aktywnej kamery, rezerwację generacji 12, stan `stop_sent` i baterię 46%. Stan oznacza wysłanie STOP.

Na Windows połączenie z `127.0.0.1:3300` było odrzucane. WSL zwracał HTTP 200 dla `/xr`, `/chat2` i `/chat2/pilot`. Do testu wykorzystano tymczasowe lokalne przekierowanie USB. Po próbie przywrócono `adb reverse tcp:3300 tcp:3300`, usunięto testowe przekierowanie diagnostyczne i wyłączono tymczasowy proces. Bezpośrednie połączenie Windows z portem 3300 nadal wymaga diagnostyki.

## Proponowany kolejny krok

Przed etapem sprzętowym warto dodać do HUD krótki test prowadzony. Każdy krok powinien potwierdzać wynik z telemetrii, w tym równoczesny gaz i oba drążki przy nowej klatce, zwolnienie hamulca z utrzymanym gazem oraz powrót do neutralnego położenia po wybudzeniu. Jazda fizyczna pozostaje wyłączona.
