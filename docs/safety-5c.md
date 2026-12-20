# Faza 5C — awarie na drodze od Questa do pilota

Próba offline z 20.12.2026 objęła 11 sekwencji od obu kontrolerów do atrapy transportu, 4 warianty dostarczenia żądań do pilota i 2 dodatkowe próby nadzoru XR. Wszystkie przeszły. Nie uruchamialiśmy urządzeń, kamery ani rezerwacji pilota.

## Jak odtworzyć próbę

W głównym katalogu Venoma z lokalnym SDK i modułem Loony w wersji [5B](safety-5b.md), Node 24, IWER 2.9.2 i esbuild dostępnymi dla modułu XR uruchom poniższe polecenie.

```bash
PYTHONPATH="$PWD/modules/venom-module-loona" .venv/bin/python -m pytest -q \
  modules/venom-module-xr/tests/test_safety_5a.py -k test_xr_ -rs
```

Oczekiwany wynik to 15 zaliczonych przypadków. Brak SDK lub modułu powoduje pominięcie integracji. Samą część XR uruchamia również CI modułu przez `node tests/web/fault-matrix.mjs` z katalogu XR. Opcja `--json` wypisuje ślady w pamięci, z czasem `at` w milisekundach zegara testowego.

## Co obejmuje test

1. [Emulator](../tests/web/fault-matrix.mjs) tworzy kontrolery Quest 3 z IWER. Co 50 ms przekazuje osie, spusty i przyciski przez `hands`, `SafetyGate`, profil Loony w `Simulator` oraz wspólną ze sceną funkcję `superviseFrame`. Podstawia licznik klatek i stan śledzenia.
2. Przy zmianach stanu ruchu test zapisuje przykładowe żądania z `loonaExchange`. Oczekuje kolejno jazdy w przód, STOP, świadomie wybranego skrętu w prawo i STOP. Po awarii sprawdza blokadę przy wciśniętym gazie oraz po puszczeniu gazu z wychylonym drążkiem. Ponowny start wymaga powrotu do neutralnej pozycji i nowego naciśnięcia gazu.
3. [Test integracyjny](../tests/test_safety_5a.py) odtwarza ślad zgodnie z czasem zdarzeń przy kolejnych odczytach pilota. Używa FastAPI TestClient w pamięci, prawdziwego routera, BatteryPilot i pętli SDK. Zastępuje przykładowy token zgodą z lokalnego `/status` tylko dla nowej intencji. Powtórki zachowują oryginalny token. Odczyt konfiguracji i otwarcie połączenia z urządzeniem są zablokowane.
4. Atrapa zapisuje każdą próbkę sterowania. Sprawdzamy zakończenie impulsu jazdy najpóźniej po 300 ms czasu symulacji, brak kolejnych próbek ruchu po STOP do nowej intencji oraz przerwanie sekwencji skrętu. Długi zanik może skończyć się samoczynnym wygaśnięciem pierwszego impulsu przed nadejściem STOP.

To odtworzenie zdarzeń w teście. Aplikacja XR nie dostała połączenia do napędu. Próba nie obejmuje opóźnień sieci do robota, awarii całego procesu SDK ani rzeczywistej drogi hamowania.

| Grupa | Przypadki | Wynik |
|---|---|---|
| Obsługa | Lewy hamulec, B, puszczenie gazu | 3/3 |
| Śledzenie | Utrata lewego lub prawego Touch | 2/2 |
| Obraz i sesja | Brak łącza wideo, zamrożenie klatek, przerwa XR 500 ms | 3/3 |
| Odpowiedzi nadzoru | Utrata odpowiedzi, odpowiedź po ponownym uzbrojeniu, hamulec w trakcie oczekiwania na odpowiedź | 3/3 |
| Dostarczenie do pilota | STOP przed ruchem, utrata HTTP 202 i powtórka, wygaśnięcie tokenu, anulowanie w kolejce | 4/4 |
| Cykl życia nadzoru | Zamknięcie z oczekującym potwierdzeniem, zawieszona wymiana w stanie neutralnym i spóźniony błąd | 2/2 |

## Poprawki i pomiary

Odbiornik sprawdza termin ważności również przy odczycie stanu ruchu. Wcześniej test odczytu dokładnie po wygaśnięciu zgody wykazał aktywny stan do czasu wykonania funkcji timera. Nadzór daje pierwszeństwo STOP przed niezakończonym żądaniem i po 350 ms przestaje czekać na brakującą odpowiedź. Ignoruje spóźnione błędy, a spóźnioną zgodę wygasza przez STOP z jej własnym tokenem. Zamknięta sesja pozostaje zablokowana.

Niezależne testy w Chromium z IWER i syntetycznym obrazem uruchomiono poleceniami `node tests/web/immersive.mjs` i `node tests/web/quest-loss.mjs` w module XR. W czterech próbach sprawdzono stan odbiornika Node co około 5 ms.

| Awaria | Od awarii do wyłączenia wirtualnego ruchu | Od ostatniej zgody na ruch |
|---|---:|---:|
| Wstrzymanie JavaScriptu | 203 i 251 ms | 320 i 269 ms |
| Zerwanie łączności | 203 i 227 ms | 280 i 303 ms |

W osobnej [próbie zaniku obrazu](quest-loss.md) HUD pokazał STOP po 365 ms od zamrożenia wideo i ukrył ostatnią klatkę po 1564 ms. To czasy obserwacji interfejsu. Po powrocie obrazu, kontrolerów i widoczności sesji utrzymany gaz nie wznowił ruchu.

## Dalej

**5D** przewiduje próbę na fizycznym Queście z rzeczywistym obrazem po uzgodnieniu dostępu do kamery. Sprawdzamy oba Touch, przyczyny STOP na HUD i ponowne uzbrojenie w symulacji. Ruch sprzętowy wymaga odrębnej decyzji.
