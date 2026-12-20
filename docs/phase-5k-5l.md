# 5K i 5L — od kontrolerów do podglądu polecenia

## 5K. Wspólny kontrakt

Panel i HUD korzystają z wyniku `projectCommand(sim)` za pośrednictwem `preview(sim)`.
Z jednej próbki symulatora powstają dane testowe żądania, odpowiedź i opis dla operatora.
Nie ma dodatkowego zegara, kolejki, klienta sieciowego ani mechanizmu odnawiania ruchu w XR.

| Wynik | Znaczenie |
| --- | --- |
| idle | Brak żądania. Tor swobodny zawsze zwraca ten stan. |
| blocked | Dane są niespójne lub profil nie obsługuje funkcji. Brak żądania. |
| stop | Podgląd zatrzymania, także przy braku zgody na jazdę. |
| move | Podgląd jednego kierunku po przejściu zabezpieczeń symulatora. |
| pose | Przykładowa pozycja głowy Loony na postoju. |

[Loona](loona-contract.md) przyjmuje impuls. Odpowiedź 202 queued potwierdza przyjęcie do kolejki.
[Rider-Pi](rider-contract.md) używa hold i opcjonalnego in_place w profilu demonstracyjnym.
Zwolnienie gestu Ridera i globalny STOP pozostają różnymi operacjami.
Próbki mogą powtarzać się w kolejnych klatkach. Nie wolno ich odtwarzać jako strumienia żądań sprzętowych.

## 5L. Weryfikacja offline

`node tests/web/command-flow.mjs` uruchamia symulowane Touch IWER, mapowanie wejść,
SafetyGate, symulator, nadzór z lokalnym odbiornikiem i oba profile odpowiedzi w pamięci.
Test uruchamia się także w CI modułu.

| Wejście | Przerwanie | Loona | Rider-Pi |
| --- | --- | --- | --- |
| Przód | Hamulec | OK | OK |
| Tył | Utrata lewego Touch | OK | OK |
| Lewo | Utrata prawego Touch | OK | OK |
| Prawo | Utrata połączenia ze źródłem obrazu | OK | OK |
| Oba drążki, priorytet jazdy w przód | Zamrożenie obrazu | OK | OK |

Każdy z 10 cykli odrzucił ruch przed zgodą, zatrzymał symulację po awarii
i utrzymał blokadę przez sześć kolejnych klatek z wciśniętym gazem.
Osobna próba głowy dała pose tylko dla Loony.

- `node --experimental-strip-types --test tests/web/*.test.*` — 57/57. Z sąsiednim repozytorium Ridera test używa rzeczywistej klasy HoldController z lokalną funkcją send i wirtualnym czasem. Zwolnienie skrętu wyprzedziło zaległe potwierdzenie hold. Po jego nadejściu gest się nie odnowił. Bez kodu Ridera ten test jest pomijany.
- `node tests/web/immersive.mjs` — Chromium i IWER potwierdziły obie odpowiedzi w panelu oraz możliwość powrotu do toru swobodnego.
- `node tests/web/fault-matrix.mjs` — 13 scenariuszy nadzoru przeszło.
- `node_modules/.bin/tsc -p tsconfig.json` i `git diff --check` przeszły.

## Następne kroki

5M wymaga oddzielnej zgody na kontakt z urządzeniem. Zacząć od odczytu stanu i możliwości przy zablokowanym wysyłaniu poleceń ruchu. Przed jazdą pozostają natywny WebXR na Queście, pełna próba fizycznych Touch i ponowna ocena gotowości 5G. Wyniki offline nie potwierdzają zatrzymania sprzętu.
