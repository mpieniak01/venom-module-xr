# 5A. Czy można włączyć jazdę Loony z XR?

**Decyzja po próbie offline — pozostawić napęd odłączony.** Zwykły pilot ma zabezpieczenia dla ręcznych impulsów. W symulacji wykonał jednak polecenie sprzed 35 sekund, a ponowienie po zakończeniu wywołało drugi impuls. Zablokowanie pętli odbioru przesunęło próbę wysłania STOP z 300 do 900 ms. To czasy z podstawionego zegara, bez pomiarów sprzętowych.

Wyniki poniżej opisują stan sprzed zmian. [Faza 5B](safety-5b.md) opisuje zabezpieczenia i aktualne testy regresji.

## Co sprawdziliśmy

[Test 5A](../tests/test_safety_5a.py) korzysta z routera Loony w pamięci, `LoonaProgram.manual_submit` oraz `BatteryPilot` z rzeczywistą pętlą `Pilot.drive_session`. Test podstawia aktywną sesję, zegar, kontrolę zapisu środowiska oraz transport rejestrujący wywołania. Nie uruchamia serwera, wykrywania urządzeń, połączenia, kamery ani wątku pilota. Stan operacji opisuje zachowanie programu.

| Sytuacja | Wynik |
|---|---|
| Ruch bez potwierdzenia gotowości lub z dodatkowym polem `ttl_ms` | HTTP 422. Ręczne API nie przyjmuje terminu ważności polecenia. |
| Aktywny pilot, wolny slot | HTTP 202, `queued`, adres operacji w `Location`. W tym scenariuszu przyjęto ruch bez wskazania właściciela ani generacji rezerwacji XR. |
| Drugi ruch w kolejce lub podczas jazdy | Kolejny ruch jest odrzucany. Dla zajętego slotu router zwraca 409. |
| STOP przed wykonaniem | Zastępuje oczekujący ruch. Powtórzenie oczekującego STOP zwraca ten sam identyfikator. Blokada zapisu środowiska przepuszcza lokalny STOP operatora, obcy Origin dostaje 403. |
| STOP podczas skrętu | Pętla odrzuca kolejne próbki, próbuje wysłać zero i oznacza skręt jako `cancelled`. |
| STOP przy braku sesji | `completed`, zero zapisów do transportu i stan napędu `unknown`. Przy aktywnej sesji `stop_sent` oznacza wysłanie ramki. Żaden wynik nie dowodzi fizycznego zatrzymania. |
| Bez zakłóceń | Planowane zakończenie impulsu przód/tył po 300 ms, profil w prawo po 702 ms, w lewo po 816 ms. Pętla sterowania sama pilnuje terminów. |
| Wygaśnięcie sesji lub złożenie robota podczas ruchu | Pętla próbuje wysłać STOP i anuluje ruch. Po wygaśnięciu odrzuca też oczekujący ruch oraz dalsze odświeżanie tej sesji. |
| Błąd odbioru lub zapisu STOP | W badanych przypadkach jedna próba zapisu zera, bez ponowienia ruchu. Operacja ruchu `failed`, napęd `unknown`. Przy utracie połączenia nie wiadomo, co odebrało urządzenie. |

## Dwa niezależne czasy ważności

W module Loony `LoonaReservation._maintain` odświeża sesję co 5 s niezależnie od obecności operatora. Pilot wykrywa bezczynność po przekroczeniu 30 s. Test odtworzył siedem odświeżeń bez pobrania oczekującego ruchu. Gdy pętla wróciła, ruszył stary impuls. Po jego zakończeniu identyczne żądanie otrzymało nowy identyfikator i uruchomiło kolejną sekwencję. Osobno zasymulowano opóźnienie powrotu z odbioru już w trakcie impulsu. Termin STOP sprawdzany w tej samej pętli nie chroni przed jej zatrzymaniem.

W XR [odbiornik](../web-next/watchdog.ts) po stronie Next.js udziela zgody na 350 ms i rotuje tokeny. [Nadzorca](../web-next/supervisor.ts) po przerwaniu wymaga neutralnego wejścia. Te mechanizmy chronią symulację. [Podgląd żądań](../web-next/loona-fixture.ts) zwraca dane w pamięci. Osobny klient wideo nie daje uprawnień do sterowania. [Reguły testu obrazu](../scripts/policy.mjs) blokują trasy ruchu, pozy, STOP i zarządzania sesją w kontrolowanym teście przeglądarkowym. Nie zapewniają takiej blokady wszystkim klientom głównego API.

## Warunki przed osobną decyzją o ruchu

1. W istniejącym odbiorniku powiązać impuls z aktywnym operatorem i sesją. Odrzucać przeterminowane, powtórzone i spóźnione po STOP polecenia także tuż przed wykonaniem. Po utracie zgody wymagać powrotu do neutralnej pozycji.
2. Przy utracie odpowiedzi nie ponawiać ruchu. Rozróżniać przyjęcie, wysłanie i potwierdzony stan napędu. Przy stanie nieznanym blokować kolejne ruchy.
3. Potwierdzić niezależne od pętli I/O zatrzymanie po stronie wykonawczej, także przy utracie procesu lub łącza. Zachowanie firmware, czas fizycznego hamowania i zachowanie po powrocie autonomii pozostają niezweryfikowane.

## Powtórzenie offline

Moduł Loony `14c6d9fd7b5b928ce895c8bd051a82a9793301d0`. Lokalny SDK `loona_robot/controller.py` miał SHA-256 `fa7fb2c4a839bf80013bd4fcfa1b7b4cbc7346028f3b409f7926a8b541c32cee`. Z katalogu głównego Venoma z zainstalowanymi zależnościami Loony i sąsiednim modułem można powtórzyć oba zestawy.

```sh
.venv/bin/python -m pytest -q modules/venom-module-xr/tests/test_safety_5a.py
cd modules/venom-module-xr
node --experimental-strip-types --test tests/web/policy.test.mjs tests/web/watchdog.test.ts tests/web/loona-fixture.test.ts
```

Wynik lokalny wyniósł 14 zaliczonych przypadków Pythona i 10 Node. Dwa testy `test_gap_*` odtwarzają obecne luki, więc ich zaliczenie potwierdza ryzyko. Po zmianie zachowania pilota trzeba zmienić te oczekiwania. Bez opcjonalnych bibliotek Loony testy Pythona są pomijane.
