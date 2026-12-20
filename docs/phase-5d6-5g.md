# XR 5D.6, 5E.1 i 5G — 20 grudnia 2026

Wszystkie próby wykonujemy w profilu `sim` na wirtualnym torze. Źródłem obrazu jest lokalne WebRTC. Wyniki nie opisują opóźnienia kamery ani reakcji fizycznego napędu.

## 5D.6 — transport i czas odpowiedzi

Klient wysyła żądania nadzoru przez `POST /xr/supervision` bez kolejki akcji Next.js. Zapis próbek nadal korzysta z osobnego `POST /xr/telemetry`. Host musi obsługiwać obie trasy modułu. Żądania mają ograniczony rozmiar i wymagają aktywnego XR, JSON i zgodnego pochodzenia. Odbiornik pozostaje lokalnym symulatorem w jednym procesie Node. Nie dodano adaptera urządzenia.

Okres nadzoru wynosi 75 ms, a ważność zgody 350 ms. Opóźniony MOVE nie odnawia zgody na pełne 350 ms od odbioru. STOP może ominąć oczekujący MOVE. Klient odrzuca jego spóźnioną odpowiedź. Po utracie zgody nadal trzeba wrócić do pozycji neutralnej.

### Próby diagnostyczne

- Krótka próba USB o 14:42 UTC zakończyła się wynikiem 8/8. Po wznowieniu zarejestrowano 25 odpowiedzi, maksymalnie 59 ms, bez wygaśnięć.
- Pod obciążeniem równoległym próba PC zakończyła się wynikiem 7/8 i jednym wygaśnięciem przy 352 ms. W przerwanej próbie USB zgoda wygasła przy 362 ms. Obserwacje nie rozstrzygają przyczyny.
- Od 14:50 UTC na działanie autotestu nałożyła się sesja natywna. Zapisano dwa wygaśnięcia przy 396 i 379 ms. W jednym z powolnych MOVE od zakończenia odbioru do obsługi w JS minęło 208 ms. Późniejsza przerwa w renderowaniu trwała ponad 125 s. Tej próby nie można wykorzystać jako izolowanego pomiaru.
- W próbie rozpoczętej o 14:53:20 UTC telemetria zatrzymała się po 11,255 s. System zarejestrował uśpienie. Wybudzenie po USB bez utrzymania aktywności gogli trwało około 15 s.

## 5E.1 — fizyczne Touch

Lewy kontroler X/Y odpowiada za hamowanie i kierunek jazdy, prawy A/B za gaz, obrót i głowę. HUD grupuje spust i drążek tej samej ręki w jednej kolumnie. Przestrzenne etykiety są ograniczone do odpowiednich stron względem głowy. Odczyt wejścia nadal opiera się na `handedness` WebXR. Użytkownik potwierdził strony po zmianie.

W natywnej sesji swobodnej 14:50:59–14:53:04 UTC zapisano 2488 klatek toru, 2142 wspólne próbki obrazu i obu kontrolerów, 37 klatek wejścia z wychyleniem obu drążków i 17 próbek hamulca. Obie osie i oba spusty osiągnęły pełny zakres. Nie było wspólnej próbki ruchu z oboma drążkami. Wyjście przez X zakończyło sesję. Test prowadzony wymaga osobnego przebiegu.

## 5G — procedura oceny

1. W przeglądarce Quest przez USB na lokalnym Venomie otworzyć `/xr?training=1#autotest=long-touch`. Utrzymać aktywną kartę w goglach przez cały test. Nie uruchamiać jednocześnie innego WebXR ani pomiarów PC. Próba wymaga ciągłych 120 s po wznowieniu, a po 150 s kończy się również przy niepowodzeniu.
2. Po zmianie ekranu na „Quest · fizyczne kontrolery Touch” wejść do VR. Sam test ręczny jest też dostępny pod `/xr?training=1#touch`. Wykonać 8 kroków HUD z rzeczywistymi Touch, uśpieniem, powrotem i wyjściem X.
3. Uruchomić z katalogu modułu `node tests/web/readiness.mjs 2026-12-20T14:49:50Z`, podstawiając początek prób z jednego dnia UTC. Raport porównuje ostatnią próbę automatyczną i ostatnią sesję natywną. Sprawdza ciągłość, rozłączne przedziały, wznowienie, wynik HUD i wygaśnięcia. Kod 1 oznacza brak pełnego potwierdzenia. Identyfikację fizycznych gogli trzeba dodatkowo zestawić z dziennikiem USB. W zapisie sprzed 5H samo oznaczenie emulacji nie rozróżnia PC i Questa.
4. Osobno sprawdzić `node tests/web/transport.mjs`, `node tests/web/immersive.mjs`, `node tests/web/fault-matrix.mjs` i `node tests/web/quest-loss.mjs`. Raport nie uruchamia urządzeń i nie odblokowuje napędu.

## Wyniki po zmianie HUD

- Pomiar z licznikiem od 14:57:49 UTC na Queście zakończył się wynikiem 6/8. Po wznowieniu zarejestrowano 188 odpowiedzi, maksymalnie 131 ms, bez zarejestrowanych wygaśnięć zgody podczas ruchu. Po kolejnym uśpieniu wyrwa w renderowaniu wyniosła 155,447 s. Limit 150 s działa w przeglądarce, więc przy zawieszeniu karty zdarzenie końca może pojawić się dopiero po jej wznowieniu. Licznik jest obliczany z ciągłego okresu spełnienia warunków ruchu, bez osobnego zegara zaliczającego próbę.
- W sesji swobodnej rozpoczętej o 14:56:16 UTC oba kontrolery uczestniczyły w 1333 próbkach obrazu. Zarejestrowano jednoczesne wychylenie obu drążków w 237 klatkach wejścia, ale żadnej wspólnej próbki obrazu i ruchu z oboma drążkami. Odświeżenie aplikacji zakończyło tę sesję.
- Przy ponowieniu o 15:06:05 UTC ostatnia próbka o 15:06:31 pokazywała 7/8 i 194 próbki ruchu po wznowieniu z obrazem i oboma drążkami wirtualnymi. W dzienniku Questa usługa `VrPowerManagerService` dwukrotnie zgłosiła przejście z `HEADSET_UNMOUNTED` do `WAITING_FOR_SLEEP_MSG`, ostatnio o 15:06:32 UTC, około 15 s po wybudzeniu. System uznał gogle za zdjęte. Zapis nie rozstrzyga przyczyny tej detekcji. Nie zmieniano czujnika ani zasad uśpienia. Nie zaliczono ciągłych 120 s.
- Test PC na lokalnym Venomie z opóźnieniem odpowiedzi telemetrii o 200 ms zakończył się wynikiem **8/8 w 125,186 s**, w tym 120 s ciągłego ruchu. 1018 z 1451 żądań MOVE wysłano w trakcie oczekiwania na telemetrię. Po wznowieniu zarejestrowano 1453 odpowiedzi, maksymalnie 96 ms, zero wygaśnięć i 1830 próbek ruchu ze świeżym obrazem oraz oboma drążkami. Brak prób wywołania interfejsów robotów. Weryfikacja obejmuje licznik i przejście na ekran fizycznych Touch.
- Test prowadzonego HUD w Chromium z wejściem IWER osiągnął 8/8, w tym 14 wspólnych próbek ruchu po wznowieniu. Test sprawdza kolejność kolumn X/Y i A/B. Macierz usterek przeszła 13/13 scenariuszy. Osobny test utraty kontrolerów potwierdził blokadę po powrocie.

Walidacja kodu obejmowała `node --experimental-strip-types --test tests/web/*.test.*` (50/50), TypeScript modułu i hosta, ESLint zmienionych plików TS hosta oraz test generatora opcjonalnych modułów (1/1). W głównym repozytorium `make pr-fast` przeszedł z wynikiem 6989 testów zaliczonych, 14 pominiętych i 2 ostrzeżeń. Pokrycie zmienionych linii N/A. Wybrany zakres backendu nie wykrył linii do pomiaru, a XR jest osobnym repozytorium.

**Decyzja 5G przed [testem 5H](phase-5h.md) — wstrzymać integrację sprzętową.** Brakuje dwóch oddzielnych dowodów na aktywnym Queście. Pierwszy to 120 s z wynikiem 8/8 bez wygaśnięć. Drugi to pełna próba prowadzona z fizycznymi Touch, hamowaniem i ruchem po wznowieniu. Samo jednoczesne wykrycie drążków nie wystarcza do potwierdzenia ruchu. Przywrócono przekierowanie USB 3300 → 3300 i zamknięto tymczasowy przekaźnik pomiarowy.
