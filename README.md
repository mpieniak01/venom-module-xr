# Venom XR 0.2.0

Opcjonalny moduł Venoma dla Meta Quest 3. Faza 2 łączy podgląd WebRTC z Loony z symulacją w WebXR. Kontrolery zmieniają wyłącznie lokalny stan sceny. Rezerwację i fizyczny STOP obsługuje osobny panel Loony.

## Podgląd przez USB

W katalogu `modules` Venoma umieść obok siebie repozytoria `venom-module-xr` i `venom-module-loona`. Potrzebny jest działający Venom na porcie 3300 i zależności frontendu hosta. Z katalogu XR w WSL uruchom

```sh
test -e node_modules || ln -s ../../web-next/node_modules node_modules
node scripts/preview.mjs
```

Na komputerze z ADB wykonaj `adb -s SERIAL reverse tcp:3318 tcp:3318` dla swoich gogli. Otwórz http://localhost:3318/xr w przeglądarce Questa. Po odłączeniu kabla ponów przekierowanie. Serwer nasłuchuje lokalnie i ogranicza dostęp do API według `scripts/policy.mjs`.

1. Zarezerwuj Loonę w Venomie i zamknij inne podglądy jej kamery.
2. Wybierz **Włącz kamerę Loony**, zaczekaj na obraz i wybierz **Wejdź do VR**. Symulacja działa też bez kamery.
3. Po wyjściu z VR wybierz **Zamknij podgląd**. Jeśli po uśpieniu obraz nie wraca, zamknij i ponownie otwórz podgląd. Sprawdź rezerwację po restarcie backendu.

| Touch | Funkcja |
| --- | --- |
| Lewy drążek | Ruch znacznika na mapie. Puść drążek, by stanąć |
| Prawy drążek | Wysokość i odległość ekranu |
| A | Reset ustawień |
| B | Zatrzymanie symulacji. Nie zatrzymuje fizycznego robota |
| X | Wyjście z VR |

Po wyjściu z VR strona pokazuje wynik ostatniej sesji. ✓ oznacza wykrycie, a — brak potwierdzenia. Test jednoczesny wymaga przyrostu liczby klatek przy obu śledzonych kontrolerach. Po 1,5 s bez nowych klatek scena ukrywa obraz. Ostatni wynik pozostaje w localStorage dla danego adresu. W podglądzie USB serwer dodatkowo zapisuje historię w `~/.local/state/venom-xr/RRRR-MM-DD.jsonl` według UTC. Pliki pozostają do ręcznego usunięcia. Zapis obejmuje start, zmiany wykrycia, próbki co 5 sekund, widoczność i zakończenie. Nie zapisuje obrazu, dźwięku ani pozycji. Po przerwaniu połączenia USB w pliku może brakować końcówki sesji.

Grupuj rekordy po `id` i wybieraj najwyższy `seq`. Flagi są narastające. `combined` wymaga nowej klatki z oboma śledzonymi kontrolerami, `jointSamples` liczy takie próbki, a `movingWithVideo` dodatkowo wymaga ruchu w symulacji. `frames` liczy przyrosty między próbkami oddalonymi o najwyżej 250 ms. Zakończenie potwierdza wyłącznie zdarzenie `end`.

W oknie przeglądarki drążki mogą przewijać stronę. Wskaż **Wejdź do VR** i zatwierdź przednim spustem. Dopiero w widocznej sesji WebXR aplikacja odbiera dane Touch. Podnieś kontrolery przed siebie, aby zobaczyć schematy. Turkus oznacza drążek lub dotyk, żółty wciśnięcie. Spusty i boczne chwyty nie są potrzebne w symulacji. Po utracie śledzenia lub zatrzymaniu wycentruj lewy drążek. Obraz z kamery jest płaski, wyświetlany na ekranie w przestrzeni VR. Klient multimediów Loony może przekazywać klatki do lokalnego backendu.

## Integracja

GET `/api/xr/v1/status` opisuje moduł bez wykrywania sprzętu. Aby zarejestrować moduł przy planowanym wdrożeniu, dopisz `manifest:/pełna/ścieżka/modules/venom-module-xr/module.json` do istniejącej listy `API_OPTIONAL_MODULES`, ustaw `NEXT_PUBLIC_FEATURE_XR=true` i odśwież nawigację zgodnie z instrukcją hosta. WebXR wymaga zaufanego HTTPS lub localhost.

## Testy bez sprzętu

W katalogu XR z Node 24, Chromium dla Playwright i środowiskiem Pythona Venoma wykonaj

```sh
npm install --prefix build/qa --ignore-scripts --no-save iwer@2.9.2
node --experimental-strip-types --test tests/web/*.test.*
node tests/web/immersive.mjs
../../.venv/bin/python -m pytest -q tests
cd ../..
.venv/bin/python scripts/check_optional_modules_contracts.py --manifest modules/venom-module-xr/module.json
```

Odczyt ostatniej sesji na komputerze bez dostępu do gogli wykonaj w katalogu modułu poleceniem `node scripts/last-session.mjs`.

## Diagnostyka wejścia do VR

Podgląd zapisuje próby wejścia niezależnie od sesji w plikach `~/.local/state/venom-xr/RRRR-MM-DD.entry.jsonl` (UTC). W przeglądarce ostatnie 60 zdarzeń znajduje się w `venom.xr.entry.v1` w localStorage. Dla tej samej próby porządkuj wpisy po `seq` w obrębie `id`. Pełny komunikat błędu jest wyświetlany na stronie, a zapis zawiera nazwę błędu.

- `ready` oznacza obsługę immersive-vr. `outside` i `camera` oznaczają kliknięcie poza przyciskiem wejścia.
- `pointer` oznacza naciśnięcie na przycisku, `cancel` anulowanie. Dla `click` sprawdź `trusted` i `activation`. Programowe click() nie zapewnia aktywacji użytkownika.
- `request` poprzedza wywołanie WebXR. Po 8 sekundach bez odpowiedzi pojawia się `waiting`. Żądanie pozostaje aktywne. Odpowiedź to `rejected` lub `granted`.
- Po przyznaniu sesji sprawdź `import`, `renderer`, `binding` i `bound`. `failed` oznacza błąd inicjalizacji. `frame` oznacza wyrenderowanie widocznej klatki z pozycją głowy. Obraz Loony i oba kontrolery potwierdza osobny raport sesji.
