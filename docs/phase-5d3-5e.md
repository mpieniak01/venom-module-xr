# XR 5D.3–5E — telemetria, test USB i fizyczne Touch

## 5D.3 — dwa niezależne żądania

Nadzór pozostaje w `superviseAction`. Panel wysyła wszystkie rekordy sesji i wejścia WebXR przez `fetch` na `POST /xr/telemetry` z opcją `keepalive`. Zapis nadal używa `appendRecord`, walidacji schematu oraz plików JSONL z wymuszeniem zapisu na dysk. Odpowiedź 204 oznacza zakończony zapis. Przy błędzie transportu klient nie ponawia wysyłki. Kolejność odbioru może różnić się od kolejności zdarzeń. Do odtwarzania sesji służy para `id`, `seq`. Wspólne są nadal łącze i proces serwera.

Host Venoma rejestruje procedurę POST tylko dla włączonego modułu z przygotowaną stroną i plikiem `web-next/telemetry-route.mjs` obecnym w źródle oraz kopii aplikacji. Host i moduł trzeba wdrażać razem. XR sprawdza flagę, pochodzenie, typ JSON i limit 4096 bajtów przed walidacją rekordu. Dane nie mają ścieżki do napędu. Nadzór i STOP nie czekają na zapis. Bez zmian pozostają próg 350 ms, okres 75 ms, liczenie od poprzedniego sygnału, odrzucanie spóźnionych odpowiedzi i obowiązek powrotu do neutralnej pozycji.

## 5D.4 — pomiary z 20 grudnia 2026

Quest 3 po USB, przeglądarka gogli, IWER, dwa wirtualne Touch, tor z lokalnym WebRTC i nadzór Venoma. Przekaźnik testowy dopuszczał stronę XR, jej akcje serwera, zapis XR i zasoby Next.js. Dodawał zwłokę na odpowiedzi po wznowieniu. Żadna z prób nie korzystała z robota. Zakres krótkiej serii 13:55:13–13:59:54 UTC. Porównanie z [5D.2](phase-5d2.md) dotyczy liczby wygaśnięć zgody w ruchu.

| Warunek | Próby | Przed | Po |
|---|---:|---:|---:|
| Bez dodatkowego opóźnienia | 11 | 0 | 0 |
| Pierwszy zapis kroku 7 +200 ms | 3 | 3 | 0 |
| Czwarte MOVE +200 ms | 2 | 2 | 2 |
| MOVE i próbki kroku 7 +60 ms | 3 | 3 | 0 |
| Tylko MOVE +60 ms | 3 | 1 | 0 |

Wszystkie 22 próby osiągnęły 8/8. Zapisano 580 rekordów bez luk i duplikatów, 586 aktualnych odpowiedzi nadzoru po wznowieniu i 370 wspólnych próbek obu drążków po powrocie. Mediana maksymalnego czasu aktualnych odpowiedzi w sesji spadła ze 139,5 do 100 ms. Maksimum wyniosło 167 ms. Ten licznik pomija odpowiedzi unieważnione przez STOP.

W próbach 7 i 11 MOVE dotarło do przekaźnika odpowiednio 48 i 96 ms po próbce, gdy jej odpowiedź wciąż czekała. W próbie 9 przerwa XR przypadła przed MOVE. Sześć cofnięć 7 → 6 obejmowało cztery przerwy XR oraz dwa wygaśnięcia przy wymuszonym opóźnieniu MOVE (wiek zgody 360 i 361 ms). Mała liczba prób nie wyklucza przyszłych wygaśnięć. Celowe opóźnienie odpowiedzi nie mierzy czasu pracy samego dysku.

### Powtarzanie

- Na adresie lokalnym Venoma `/xr?training=1#autotest=6` wykonuje do sześciu prób. `#autotest=long` wymaga 120 s ciągłego wirtualnego ruchu w ostatnim kroku. Po 150 s autotest kończy próbę również przy wyniku niepełnym. Dodatkowe opóźnienia wymagają osobnego środowiska pomiarowego. Adresy same nie wprowadzają usterek.
- W katalogu modułu `node tests/web/resume-report.mjs 2026-12-20T13:55:10Z < plik.jsonl` liczy sesje od podanego czasu UTC. Aby odtworzyć samą krótką serię, ogranicz dane wejściowe do rekordów sprzed 14:00 UTC. Weryfikuj też brakujące końce sesji, duplikaty oraz raporty wznowienia.

### Długi test USB

Próba 14:01:57–14:04:27 UTC trwała 150,144 s i zakończyła się **6/8**. 448 kolejnych rekordów, 2351 klatek treningowych, 1943 wspólne próbki drążków po powrocie, 1358 aktualnych odpowiedzi. Osiem cofnięć 7 → 6 miało opis „STOP · przerwa XR”. Log systemowy Questa pokazał usypianie około 15 s po wybudzeniu odłożonego urządzenia, mimo okresowego wybudzania przez USB. Maksymalna przerwa renderowania wyniosła 3240 ms. Wcześniejsza próba symulacji założenia urządzenia wyświetliła systemowy dialog Guardiana, więc wyłączono symulację czujnika przed tym pomiarem.

Osobno po 109,834 s od wznowienia wystąpiło jedno wygaśnięcie zgody w ruchu. Wiek 364 ms, odstęp 171 ms, oczekiwanie 193 ms, odstęp renderowania 17 ms. W oknie 14:03:53–14:03:57 UTC ślad Next.js dla strony treningowej pokazuje maksymalnie 37,729 ms obsługi żądania. Nie rozstrzyga to miejsca powstania całej zwłoki. W czasie tego zdarzenia trwała też próba PC na tym samym serwerze.

### Próba kontrolna na PC

`node tests/web/transport.mjs` uruchamia Chromium z IWER na istniejącym Venomie pod adresem lokalnym. Zastępuje zapis odpowiedzią testową, opóźniając każdą próbkę kroku 7 o 200 ms. Nadzór korzysta z rzeczywistej akcji serwera. Test odrzuca inne ścieżki sieciowe, wymaga jednoczesności żądań i zgłasza błąd przy braku 8/8 lub wygaśnięciu zgody.

Pierwszy przebieg równolegle z USB trwał 150,017 s. 1299 spośród 1734 MOVE wysłano w trakcie oczekiwania na odpowiedź zapisu. Brak przerw renderowania powyżej 43 ms, dwa wygaśnięcia po 53,098 i 128,690 s od wznowienia, wynik 7/8. W drugim oknie ślad Next.js obejmuje żądanie strony trwające 281 ms. Brak identyfikatora łączącego żądanie z konkretnym sygnałem.


Drugi przebieg wykonano po zakończeniu bramki i testów USB, od 14:09:20 UTC. Wynik **8/8** po 125,437 s, w tym 120 s ciągłego ruchu w ostatnim kroku. Wysłano 1097 spośród 1453 MOVE podczas oczekiwania na odpowiedź telemetrii. Po wznowieniu zarejestrowano 1453 aktualne odpowiedzi, zero wygaśnięć, maksymalny czas odpowiedzi 98 ms, maksymalny odstęp wysyłki 99 ms i renderowania 32 ms. W obu testach PC nie było prób połączenia z robotami. Różnica wyników wskazuje, że warto kontrolować obciążenie przy powtórce. Nie pozwala przypisać mu przyczyny wygaśnięcia na USB.

## 5E — natywne WebXR

Wariant `/xr?training=1#touch` uruchamia panel z zaznaczoną opcją „Test Touch na HUD”. Na tej stronie ukryte są przyciski kamery, emulatora i automatu. Wybór „Wejdź do VR” uruchamia żądanie sesji w przeglądarce. Na torze obraz pochodzi z lokalnego WebRTC. Wyniki wznowienia są zapisywane również dla prowadzonych prób ręcznych.

Do zaliczenia na sprzęcie potrzebne są sesja WebXR w przeglądarce Questa, oba fizyczne Touch i końcowy zapis 8/8. HUD prowadzi od pozycji neutralnej przez prawy gaz z lewym drążkiem do przodu i prawym w bok, hamowanie lewym spustem, zwolnienie samego hamulca z utrzymanym gazem, powrót do neutralnej pozycji, uśpienie i wznowienie, ponowne centrowanie i powtórzenie ruchu. X kończy próbę. Przy ocenie należy sprawdzić również `training.afterDual` i `resume.expired`. Wskaźnik `quest` oznacza rozpoznanie przeglądarki gogli, sam nie potwierdza użycia kontrolerów.

Na fizycznym Queście 3 o 14:04:36 UTC zapisano gotowość WebXR (`ready`). Do zakończenia okna pomiarowego brak kliknięcia, przyznania sesji i próbek fizycznych Touch. Gogle przeszły w stan uśpienia. **5E pozostaje niepotwierdzona na sprzęcie**. Osobny test `node tests/web/immersive.mjs` w Chromium z IWER przeszedł 8/8 w trybie prowadzonym, z 15 wspólnymi próbkami drążków po powrocie. Próbki tego testu pozostały w pamięci procesu.

Po pomiarach przywrócono pierwotne mapowanie USB 3300 → 3300 i zamknięto tymczasowy przekaźnik. Windows odrzucał bezpośrednie połączenie z 127.0.0.1:3300 mimo dostępności Venoma w WSL. Przed kolejną sesją należy ponownie sprawdzić dostępność strony treningowej z Windows i w razie potrzeby przywrócić tunel do WSL.

## Kontrole techniczne i dalsze kroki

- Moduł XR — `node --experimental-strip-types --test tests/web/*.test.*` (43/43), `node_modules/.bin/tsc -p tsconfig.json`, `node tests/web/fault-matrix.mjs` (13 usterek), `node tests/web/quest-loss.mjs`.
- Host — test `tests/optional-module-sources.test.ts`, ESLint zmienionych plików, TypeScript bez emisji i `make pr-fast` przeszły. Pokrycie zmienionych linii N/A. Bramka nie wykryła mierzalnych linii, moduł XR ma osobne repozytorium.
- Lokalny Venom — odpowiedź 200 na `/xr?training=1`, `/chat2` i `/chat2/pilot`. Zapis poprawnego rekordu 204, odrzucony dostęp 403, błędny rekord 400, nieznany moduł 404.
- **5D.5** Powiązać czasy wysyłki i odbioru konkretnych MOVE w przeglądarce, na USB i w procesie serwera. Oddzielić postoje głównego wątku od czasu obsługi żądania. Powtórzyć test 120 s z aktywnymi goglami bez równoległego testu PC. Zachować limity.
- **5E** Dokończyć próbę na fizycznych Touch. Do obu etapów wystarcza tor bez robota.
