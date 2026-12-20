# Faza 5D.2 — wygaśnięcie zgody po wznowieniu XR

## Wniosek

Podczas ruchu czas dostępny na kolejne potwierdzenie zależy od odstępów między sygnałami. W Venomie zapis telemetrii i odnowienie zgody są akcjami serwera Next.js wysyłanymi kolejno z tej samej karty. Opóźniony zapis może więc wstrzymać wysyłkę odnowienia. Wystarczy też opóźnienie samego nadzoru. Udało się odtworzyć oba przypadki w przeglądarce fizycznego Questa po USB.

[Klient](../web-next/supervisor.ts) przyjmuje podczas ruchu termin równy czasowi wysłania poprzedniego sygnału plus 350 ms. [Odbiornik](../web-next/watchdog.ts) analogicznie liczy termin od wydania poprzedniej zgody. Oba używają lokalnych zegarów monotonicznych. Klient nie wysyła równolegle kolejnych odnowień. Dla regularnych odstępów po 80 ms następne potwierdzenie ma około 190 ms zapasu (350 − 80 − 80). Przy nierównych odstępach zapas może być dużo krótszy. Sprawdza się wiek zgody przy odbiorze i w każdej klatce. Spóźniona odpowiedź nie wznawia ruchu.

[Akcje XR](../web-next/page.tsx) korzystają z jednej kolejki w zainstalowanym Next.js. Sprawdzono lokalny kod w `dist/client/app-call-server.js` i `dist/client/components/app-router-instance.js` oraz kolejność rzeczywistych żądań. Przy opóźnieniu odpowiedzi na zapis o 200 ms pierwsze MOVE docierało do przekaźnika 5–7 ms po zakończeniu opóźnionej odpowiedzi. Samo przetworzenie MOVE za przekaźnikiem trwało 22–27 ms. W chwili blokady wiek zgody wyniósł 357–365 ms, odstęp klatek XR 12–18 ms, a czas od ostatniej zarejestrowanej klatki wideo 0–21 ms.

## Co wiadomo o pierwotnym zdarzeniu 5D.1

Zestawiono znaczniki odbioru z lokalnego JSONL z czasami `handle-request` dla `/xr?training=1` w śladzie Next.js. 20 grudnia 2026 o 13:10:58.689 i 13:11:00.302 UTC odebrano próbki potwierdzające cofnięcia 7 → 6. Od wznowienia do drugiego cofnięcia najdłuższe żądanie zajęło serwerowi około 30 ms. W obu przypadkach próbka telemetrii wypadała między innymi żądaniami XR. Kolejne żądania w tych fragmentach zaczynały się co około 60–105 ms. Nie było pojedynczego zawieszenia obsługi na serwerze przez 350 ms.

Stary zapis nie zawierał chwil wysłania i obsługi odpowiedzi przez klienta ani typów wszystkich akcji. Mechanizm kumulowania opóźnień jest potwierdzony eksperymentalnie. Udział kolejki, transportu USB i planowania zadań w przeglądarce w obu dawnych zdarzeniach pozostaje szacunkiem. Brak podstaw, by przypisać winę samej operacji dyskowej, samemu USB albo urządzeniom wejściowym.

## Próby 20 grudnia 2026

Quest 3, przeglądarka gogli, główny Venom w WSL, IWER, dwa wirtualne Touch, lokalne WebRTC. Ukrycie i powrót XR symulował IWER. Nie korzystano z fizycznych Touch, kamery ani pilota robota. Tymczasowe lokalne przekaźniki przepuszczały stronę XR, jej akcje serwera oraz zasoby Next.js. Dodatkowe opóźnienia wprowadzano tylko w odpowiedziach po wznowieniu. Progi STOP, reguły ważności i sposób wysyłania pozostają bez zmian.

| Warunek po wznowieniu | Próby | Wygaśnięcia w ruchu | Zakończone 8/8 |
|---|---:|---:|---:|
| Bez dodatkowego opóźnienia | 11 | 0 | 11 |
| +200 ms dla pierwszego zapisu kroku 7 | 3 | 3 | 3 |
| +200 ms dla czwartego MOVE | 2 | 2 | 2 |
| +60 ms dla MOVE i próbek kroku 7 | 3 | 3 | 3 |
| +60 ms wyłącznie dla MOVE | 3 | 1 | 3 |

Pierwszy zestaw obejmował sześć prób bazowych, następnie trzy pary z opóźnieniem zapisu i bez niego oraz dwie pary z opóźnieniem MOVE i bez niego. Zakończenia od 13:39:01 do 13:41:48 UTC. W drugiej próbie długa przerwa klatek około 10,5 s wystąpiła poza aktywną jazdą. Licznik dotyczy tylko przerwania ruchu. Drugi zestaw to trzy naprzemienne pary z opóźnieniem 60 ms dla obu rodzajów akcji albo tylko MOVE, do pierwszego STOP. Zakończenia od 13:43:01 do 13:43:50 UTC. Są to małe próby diagnostyczne. Nie służą do szacowania częstości problemu w normalnym użytkowaniu.

We wszystkich dziewięciu przypadkach z wygaśnięciem zapisano 6 → 7 → 6 → 7 → 8. Wymagany był powrót obu drążków i spustów do pozycji neutralnej. W ostatniej serii już 248–261 ms między początkiem ważności a ostatnim wysłaniem i 98–113 ms czekania na odpowiedź wystarczyło do blokady. Wartości zaokrąglono osobno. Po powrocie we wszystkich 22 sesjach potwierdzono ponowny ruch wirtualny z oboma drążkami i świeżym obrazem.

## Powtarzanie i diagnostyka

Na lokalnym adresie pętli zwrotnej przy działającym przekierowaniu USB można otworzyć `http://127.0.0.1:3300/xr?training=1#autotest=3`. Fragment jest konsumowany raz, od 1 do 6 prób. Esc lub niepełny wynik przerywa serię. Przycisk **Autotest offline** działa nadal dla pojedynczej próby. Opóźnień eksperymentalnych nie ma w aplikacji. Po pomiarach przywrócono przekierowanie USB 3300 → 3300, wyłączono oba przekaźniki. Bezpośrednie połączenie Windows z portem 3300 w WSL nadal wymaga osobnego sprawdzenia.

[Pomiar](../web-next/resume.ts) trafia do ostatniego rekordu autotestu w polu `resume`. Nie dodaje żądań w trakcie sesji. Panel diagnostyczny pokazuje maksymalne odstępy klatek XR, zmian licznika wideo oraz wysłania sygnałów, największy czas odpowiedzi bieżących żądań, liczbę odpowiedzi i wygaśnięć. Czasy w ms dotyczą ostatniego wznowienia. `replyMax` pomija odpowiedzi unieważnione przez STOP. W pierwszej serii `gapMax` obejmował tylko sygnały, które otrzymały aktualną odpowiedź. W wersji końcowej obejmuje również wysłania bez takiej odpowiedzi.

Ostatnie trzy wygaśnięcia mają osobny zapis. `at` oznacza czas od wznowienia, `age` wiek zgody, `gap` odstęp od początku ważności do ostatniego wysłania, `wait` czas oczekiwania na niezakończone żądanie (0, gdy nie ma takiego żądania), `render` odstęp renderowania, `video` czas od ostatniej zmiany licznika, a `late` rozpoznanie wygaśnięcia przy odbiorze MOVE. Brak identyfikatorów zgody w diagnostyce.

Testy w katalogu modułu obejmują granicę 349/350 ms i odrzucenie spóźnionej odpowiedzi.

```sh
node_modules/.bin/tsc -p tsconfig.json
node --experimental-strip-types --test tests/web/*.test.*
node tests/web/fault-matrix.mjs
node tests/web/immersive.mjs
node tests/web/quest-loss.mjs
```

## Następne kroki

- **5D.3** Sprawdzić w trybie offline wysyłanie zwykłych próbek poza kolejką odnowień. Zachować zdarzenia STOP, ukrycia, wznowienia i końca, ciągłość historii oraz obecną semantykę zgody.
- **5D.4** Powtórzyć te same zakłócenia oraz dłuższą próbę na USB. Zweryfikować osobno odporność na opóźniony zapis i obowiązkową blokadę przy utracie potwierdzeń.
- **5E** Po osobnym uzgodnieniu sprawdzić natywne WebXR i fizyczne Touch na torze treningowym. Połączenie z robotem pozostaje poza zakresem.
