# Venom XR 0.4.0

[English version](README.md)

Opcjonalny moduł Venoma dla Meta Quest 3. Po rezerwacji pilota i uruchomieniu obrazu wybierz **Steruj Looną z PC** lub **Steruj Looną w VR**. Tryb fizyczny działa przez jedną sesję. Osobny przycisk symulacji uruchamia trening bez sterowania robotem. [Sterowanie na PC i w goglach, limity i wymagania](docs/phase-7.md).

Do sterowania użyj Venom Loona 0.4.0 ze sterownikiem Loona-Robot 0.3.0. Zainstaluj też wersję Venoma z obsługą tras telemetrii i nadzoru XR. Starszy klient kamery może pokazywać obraz bez opcji jazdy.

## Zakładka w Venomie

W menu automatyki i urządzeń wybierz **Venom XR** lub otwórz [panel XR](http://localhost:3300/xr). Na komputerze można włączyć emulator WebXR dla tego samego adresu. Serwer deweloperski Venoma śledzi zmiany w źródłach modułu. Po dodaniu nowego modułu uruchom ponownie frontend z włączoną flagą `NEXT_PUBLIC_FEATURE_XR=true`. Moduł korzysta z klienta WebRTC z zainstalowanego obok modułu Loony.

1. Zarezerwuj Loonę w Venomie i zamknij inne podglądy jej kamery.
2. Wybierz **Włącz kamerę Loony**, zaczekaj na obraz i wybierz **Wejdź do VR**. Symulacja działa też bez kamery.
3. Po wyjściu z VR wybierz **Zamknij podgląd**. Jeśli po uśpieniu obraz nie wraca, zamknij i ponownie otwórz podgląd. Sprawdź rezerwację po restarcie backendu.

Na PC bez aktywnego WebXR wybierz **Uruchom emulator Quest 3** zamiast **Wejdź do VR**. WASD obsługuje lewy drążek, strzałki prawy. Przytrzymaj U, W i → jednocześnie podczas podglądu. B zatrzymuje symulację, X lub Esc kończy sesję. W raporcie sprawdź **Oba drążki z obrazem**. Pole `emulated` oznacza sesję wbudowanego emulatora, a `dualStickSamples` zlicza próbki z nową klatką i jednoczesnym wychyleniem obu śledzonych drążków.

W emulatorze boczne panele odczytują stan kontrolerów WebXR. Zielony oznacza lewą stronę, niebieski prawą. Przytrzymaj Shift, aby sprawdzić wychylenie drążków i nacisk spustów lub chwytów na poziomie 50%.

| Wejście Touch | Lewy pad | Prawy pad |
| --- | --- | --- |
| Drążek | WASD | Strzałki |
| Klik drążka | C | M |
| Spust | Q (hamulec) | U (gaz) |
| Chwyt | E | O |
| Dolny przycisk | X (wyjście) | R (A, reset) |
| Górny przycisk | Y | B (stop symulacji) |

Chwyty, kliknięcie lewego drążka i Y służą do diagnostyki. Przyciski systemowe pozostają poza mapą aplikacji.

| Touch | Funkcja |
| --- | --- |
| Lewy drążek | Przód i tył, na boki skręt podczas jazdy |
| Prawy drążek | Góra i dół zmieniają kąt głowy. Na boki obrót w miejscu z gazem. Klik centruje głowę |
| A | Reset ustawień |
| B | STOP w symulacji i żądanie zatrzymania w trybie fizycznym. Potwierdź postój robota |
| X | Wyjście z VR |

Po wyjściu z VR strona pokazuje wynik ostatniej sesji. ✓ oznacza wykrycie, a — brak potwierdzenia. Test jednoczesny wymaga przyrostu liczby klatek przy obu śledzonych kontrolerach. Po 1,5 s bez nowych klatek scena ukrywa obraz. Ostatni wynik pozostaje w localStorage dla danego adresu. Serwer Venoma dodatkowo zapisuje historię w `~/.local/state/venom-xr/RRRR-MM-DD.jsonl` według UTC. Pliki pozostają do ręcznego usunięcia. Zapis obejmuje start, zmiany wykrycia, próbki co 5 sekund, widoczność i zakończenie. Nie zapisuje obrazu, dźwięku ani pozycji. Po przerwaniu połączenia w pliku może brakować końcówki sesji.

Grupuj rekordy po `id` i wybieraj najwyższy `seq`. Flagi są narastające. `combined` wymaga nowej klatki z oboma śledzonymi kontrolerami, `jointSamples` liczy takie próbki, a `movingWithVideo` dodatkowo wymaga ruchu w symulacji. `frames` liczy przyrosty między próbkami oddalonymi o najwyżej 250 ms. Zakończenie potwierdza wyłącznie zdarzenie `end`.

W oknie przeglądarki drążki mogą przewijać stronę. Wskaż **Wejdź do VR** i zatwierdź przednim spustem. Dopiero w widocznej sesji WebXR aplikacja odbiera dane Touch. Podnieś kontrolery przed siebie, aby zobaczyć schematy. Turkus oznacza drążek lub dotyk, żółty wciśnięcie. Po utracie śledzenia lub zatrzymaniu zwolnij spusty i wycentruj drążki. Obraz z kamery jest płaski, wyświetlany na ekranie w przestrzeni VR. Klient multimediów Loony może przekazywać klatki do lokalnego backendu.

## Faza 3C — diagnostyka na PC

Otwórz **Diagnostyka XR** w zakładce XR lub na pasku emulatora. Aby obserwować gogle, otwórz na nich XR na tej samej instancji Venoma. Panel odczytuje wyłącznie telemetrię, bez przejmowania kamery ani rezerwacji. Wbudowany emulator ma osobną kartę. Gogle rozpoznajemy po identyfikatorze przeglądarki OculusBrowser, QuestBrowser lub Meta Quest. Nierozpoznane przeglądarki i dawne wpisy bez oznaczenia trafiają do „Inne WebXR”. To rozpoznanie diagnostyczne, nie potwierdzenie tożsamości sprzętu.

Panel odświeża się co 3 s, gdy jest rozwinięty. Pokazuje ostatni etap WebXR i ostatnią sesję dla każdego źródła z ich własnymi czasami. Po 12 s bez próbki przestaje pokazywać sesję jako aktywną. Stan w próbce pochodzi z pola `signal` (bity 1 lewy, 2 prawy, 4 widoczny obraz). Stan w sesji jest narastający. Do potwierdzenia równoczesności służą liczniki świeżych klatek. Odczyt obejmuje końcowe 256 KiB każdego z 7 najnowszych plików obu typów. Starsza historia pozostaje na dysku.

## Faza 3D — scenariusze z kamerą Loony

Uruchom w katalogu modułu `node scripts/test-live.mjs --camera-only` w tym samym środowisku użytkownika, w którym działa Venom. Test korzysta z Chromium dla Playwright i działającego panelu http://localhost:3300/xr. Otwiera osobną sesję przeglądarki w tle. Wymaga aktywnej rezerwacji, stanu `stop_sent`, wolnej kamery i braku programu lub pokazu. Wykonuj go na żądanie, poza CI.

Osiem scenariuszy obejmuje neutralne drążki, oba wychylenia 100%, oba wychylenia 50% ze spustem i chwytem, odwrotną parę chwytu i spustu, oba kliknięcia drążków, Y i A, B z wychylonym drążkiem oraz zwolnienie. Każdy sprawdza wskazania WebXR przed i po co najmniej sześciu nowych klatkach. X kończy sesję. Test odczytuje z dysku zapis końcowy o identyfikatorze tej sesji i wymaga co najmniej dwóch próbek z nową klatką i oboma wychylonymi drążkami.

Skrypt ogranicza żądania do API Loony w przeglądarce do listy dozwolonych operacji multimedialnych i odczytów. Sam nie odnawia rezerwacji ani nie wysyła rozkazów ruchu lub STOP do robota. HTTP 409 oznacza nieudane otwarcie kamery. Sprawdź zajętość podglądu i stan pilota. Odnowienie pilota może chwilowo przywrócić autonomię.

Wynik trafia do `~/.local/state/venom-xr/tests/<czas-UTC>.json`. Kod wyjścia 0 potwierdza przejście scenariuszy, telemetrię, zamknięcie podglądu i zachowanie tej samej rezerwacji ze stanem `stop_sent`. Raport nie zawiera obrazu ani dźwięku.

## Integracja

Zakładka nie wymaga osobnego API XR. Opcjonalny GET `/api/xr/v1/status` opisuje moduł bez wykrywania sprzętu. Aby zarejestrować moduł przy planowanym wdrożeniu, dopisz `manifest:/pełna/ścieżka/modules/venom-module-xr/module.json` do istniejącej listy `API_OPTIONAL_MODULES`, ustaw `NEXT_PUBLIC_FEATURE_XR=true` i odśwież nawigację zgodnie z instrukcją hosta. WebXR wymaga zaufanego HTTPS lub localhost.

## Testy bez sprzętu

W katalogu XR z Node 24, Chromium dla Playwright i środowiskiem Pythona Venoma wykonaj

```sh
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

## Faza 3E — test zabezpieczeń w emulatorze Quest 3

W zakładce XR zaznacz **Test zabezpieczeń** i uruchom emulator. Bez kamery test uruchamia lokalny tor wideo z fazy 3F. Telemetria kamery pomija jego klatki. Jeżeli podgląd Loony działa przed startem, test używa jego połączenia i licznika klatek do końca sesji. Utrata kamery nie przełącza testu na sztuczne klatki.

Po komunikacie „Gotowy” przytrzymaj U (prawy spust) i użyj WASD. Puść U lub naciśnij Q albo B, aby zatrzymać znacznik. Podczas ruchu przytrzymaj 1 (zamrożenie obrazu testowego lub licznika kamery), 2 (utrata prawego Touch) albo 3 (utrata łącza). Te skróty symulują awarie bez odłączania urządzeń. Po STOP zwolnij oba spusty i wycentruj drążki, poczekaj na gotowość i ponownie naciśnij U. Esc kończy sesję.

Progi symulacji to ponad 10% nacisku dla gazu lub hamulca, 300 ms bez nowej klatki obrazu i ponad 200 ms między klatkami XR. Zawieszenie skryptu można wykryć dopiero po wznowieniu pracy. Test nie zapewnia fizycznego zatrzymania robota ani niezależnego nadzoru po stronie napędu.

Testy offline uruchom w katalogu modułu poleceniami `node --experimental-strip-types --test tests/web/*.test.*` i `node tests/web/immersive.mjs`.

## Faza 3F — tor wideo offline

W XR pozostaw kamerę wyłączoną, zaznacz **Test zabezpieczeń · offline** i wybierz **Uruchom emulator Quest 3**. Na torze widać numerowane słupki, kurs, pozycję i numer wygenerowanej klatki. Po komunikacie „Gotowy” przytrzymaj U i W, a równocześnie użyj strzałki w prawo. Sprawdź, czy rośnie licznik „Oba drążki z obrazem”. Przytrzymaj 1 do komunikatu STOP, puść wszystkie klawisze i zakończ przez Esc.

Tor generuje obraz na canvasie z docelową częstotliwością 20 Hz. Strumień MediaStream trafia do elementu video i tekstury Three.js. Funkcja requestVideoFrameCallback potwierdza przekazanie klatki do kompozytora przeglądarki. Licznik w planszy mierzy generowanie, a statystyki sesji mierzą przyrost odtwarzanych klatek oraz próbki z nowym obrazem. Jedna próbka może obejmować kilka klatek. Klawisz 1 wstrzymuje generowanie obrazu. Klawisz 3 dodatkowo sygnalizuje zerwanie połączenia w symulatorze.

Ostatnie podsumowanie toru pozostaje lokalnie w przeglądarce. Dane obrazu z toru nie podnoszą liczników kamery w diagnostyce Venoma. Test nie mierzy opóźnień sieci ani pracy dekodera WebRTC. W teście Chromium z 20.12.2026 odnotowano 28 klatek, 23 próbki z oboma Touch i 15 z oboma drążkami. To przykład wyniku, liczby zależą od czasu sesji i wydajności PC.

## Faza 3G — lokalna transmisja WebRTC

Ten sam **Test zabezpieczeń · offline** prowadzi teraz obraz toru przez dwa obiekty RTCPeerConnection w jednej przeglądarce. Nadawca koduje strumień canvasu. Odbiorca dekoduje go do elementu video używanego przez Three.js. Sygnalizacja odbywa się w pamięci, lista serwerów ICE jest pusta. Tor nie potrzebuje rezerwacji, kamery ani danych robota. Nie ma przełączenia na bezpośredni podgląd w razie błędu WebRTC.

Na dole klatki widoczny jest mały pasek z numerem klatki i jego negacją. Odbiorca odrzuca błędne lub powtórzone numery. Czas biegnie od oznaczenia klatki przed requestFrame do odczytu numeru z odebranego wideo w requestVideoFrameCallback. Wynik obejmuje kodowanie, lokalny transport, dekodowanie i obsługę w przeglądarce. Nie mierzy fizycznego wyświetlacza ani opóźnienia sieci Wi-Fi. Panel i ostatni raport lokalny podają liczbę poprawnie dopasowanych próbek, medianę, 95. percentyl i maksimum z ostatnich 600 pomiarów. Liczniki wspólnej aktywności są próbkowane oddzielnie w pętli XR.

W emulatorze przytrzymanie 1 wstrzymuje generowanie klatek. Klawisz 3 odłącza ścieżkę nadawcy i zgłasza utratę łącza symulatorowi. Test automatyczny dodatkowo odłącza ścieżkę przez replaceTrack(null) bez sygnalizowania awarii symulatorowi. Sprawdza w ten sposób wykrywanie braku nowych klatek przy nadal zestawionym połączeniu. Po wznowieniu wymagane są neutralna pozycja drążka, zwolnienie spustu i ponowne uzbrojenie.

### Pomiar w Chromium z 20.12.2026

Uruchomienie `node tests/web/immersive.mjs` w katalogu modułu. Przeglądarka przechwytuje wszystkie żądania HTTP. Test sprawdza odebrane RTP, brak dodatkowych wywołań API robota podczas treningu, izolację liczników i zamknięcie obu połączeń po wyjściu.

| Pomiar | Wynik |
|---|---|
| Przed awariami, 121 dopasowanych klatek | p50 36 ms, p95 44 ms, maksimum 53 ms |
| Zatrzymanie generowania, czas do komunikatu STOP | 318, 342, 347 ms |
| Odłączenie ścieżki bez ostrzeżenia, czas do komunikatu STOP | 310, 331, 354 ms |
| Od wznowienia nadawania do potwierdzenia blokady ruchu po powrocie klatek | 50–104 ms |

Próg 300 ms liczony jest od ostatniej zmiany licznika w pętli XR. Pomiar od wywołania awarii do zmiany komunikatu obejmuje też klatki w buforze i odświeżanie interfejsu. Wyniki opisują pojedynczy przebieg testowy. Nie stanowią gwarancji czasu zatrzymania fizycznego urządzenia.

## Faza 3H — nadzór nad ruchem wirtualnym

W trybie **Test zabezpieczeń · offline** emulator pyta serwer głównego Venoma o zgodę na ruch. Tryb offline wymaga działającego Venoma na PC. Nie potrzebuje robota. Zwykła symulacja bez zaznaczonego testu i podgląd kamery pozostają poza tym trybem.

Wirtualny odbiornik działa w pamięci jednego procesu Node. Każda odpowiedź wydaje nowy jednorazowy identyfikator. Pełny cykl wymaga zablokowanego startu, neutralnych kontrolek i naciśnięcia spustu. Pętla XR odnawia zgodę co około 75 ms oraz przy zmianie intencji. Ruch wymaga potwierdzenia serwera. Termin dla ruchu wynosi 350 ms od wydania poprzedniego identyfikatora przez serwer. Zwłoka w dostarczeniu polecenia skraca pozostały czas. Timer serwera usuwa stan ruchu nawet bez kolejnej wiadomości. Spóźnione, powtórzone i nieznane identyfikatory nie uruchamiają ruchu. Powrót łącza z wciśniętym spustem wymaga zwolnienia obu spustów i wycentrowania drążków.

Testy w katalogu modułu uruchamiają polecenia `node --experimental-strip-types --test tests/web/*.test.*` i `node tests/web/immersive.mjs`. Drugi test używa tego samego odbiornika w procesie Node poza stroną, z transportem Playwright. Zatrzymuje JS karty przez Debugger.pause, a w osobnym scenariuszu odrzuca wiadomości przed odbiornikiem. Stan sprawdza co około 5 ms, zanim przywróci komunikację lub wznowi kartę. Weryfikuje brak automatycznego restartu i ponowne uzbrojenie. Oddzielny test ręczny lub automatyczny na /xr sprawdza transport Next.js.

| Próba z 20.12.2026 | Od awarii do wyłączenia stanu ruchu | Od ostatniego przyjętego polecenia ruchu |
|---|---|---|
| Wstrzymane wykonywanie JS | 205 i 251 ms | 319 i 266 ms |
| Niedostarczone polecenia | 260 i 260 ms | 270 i 336 ms |

Mechanizm chroni symulację przed awarią karty. Nie gwarantuje terminowości przy zablokowaniu procesu Node lub całego systemu. Nie steruje napędem. Wiele instancji serwera wymagałoby wspólnego odbiornika albo przypisania sesji do jednego procesu.

## Faza 3I — fizyczny Quest, wirtualny tor

W Meta Quest Browser otwórz [tor offline](http://localhost:3300/xr?training=1) przez istniejący tunel USB do głównego Venoma. Zostaw podłączony kabel. Tor używa lokalnego WebRTC i nadzoru z 3H. W tym widoku nie ma przycisku kamery. Na PC otwórz [diagnostykę XR](http://localhost:3300/xr) i sprawdzaj sekcję Questa osobno od emulatora.

1. Siedząc, wybierz **Wejdź do VR**. Wybudź oba Touch, puść spusty i wycentruj drążki. Poczekaj na obraz i komunikat „Gotowy”.
2. Przytrzymaj prawy spust, wychyl lewy drążek do przodu i prawy w bok przez 3 s. Puść drążki i spust. Sprawdź na PC, czy oba liczniki z obrazem rosną.
3. Krótko naciśnij zasilanie, odczekaj 10 s i wybudź Quest. Sprawdź, czy obraz wrócił i znacznik stoi. Puść spust, wycentruj drążki i powtórz krok 2. B zatrzymuje ruch, X kończy sesję.
4. W ramach jednego identyfikatora sesji oczekuj przyrostu liczników ukrycia i wznowienia oraz dodatnich próbek obu Touch i obu drążków po powrocie. Porównaj liczbę próbek obu drążków przed uśpieniem i po nim. Licznik po wznowieniu dotyczy ostatniego powrotu.

Utrata pełnej widoczności WebXR obejmuje też menu systemowe. Samo zdarzenie nie potwierdza uśpienia urządzenia. Jeśli przeglądarka zakończy sesję, ponownie wybierz **Wejdź do VR** i odnotuj nową sesję osobno. Test w immersive.mjs odtwarza ukrycie i powrót WebXR z wychylonymi drążkami i wciśniętym spustem, sprawdza blokadę samoczynnego ruchu i ponowne uzbrojenie. Fizyczne uśpienie wymaga osobnej próby w goglach.

## Faza 3I.1 — diagnostyka Touch

[Monitor PC](http://localhost:3300/xr?monitor=1) otwiera sam odczyt. W goglach wybierz [tor treningowy](http://localhost:3300/xr?training=1) i wejdź do VR. Obserwuj kartę **Gogle Quest**. Monitor pobiera dane 400 ms po poprzedniej odpowiedzi. Zmienione stany zapisujemy najwyżej cztery razy na sekundę, stabilne co około sekundę, zmiany widoczności i koniec osobno. Po 3 s bez aktualizacji panel oznacza dane jako ostatni zapis.

- Wychyl oba drążki przez 2 s bez spustu. Surowe osie WebXR pokazujemy jako procent zakresu (Y ujemne do przodu). Licznik obu drążków zlicza klatki XR poza martwą strefą 16% nawet przy blokadzie. Osobny licznik obu drążków z obrazem wymaga też ruchu symulacji i nowej klatki filmu.
- Sprawdź spusty, chwyty, kliknięcia drążków, Y, A i B. Zielone pola oznaczają wciśnięcie w próbce. Liczby pokazują sumy wykrytych naciśnięć. Historia obejmuje osiem ostatnich naciśnięć z czasem od początku próby. X zostaw na koniec.
- Wycentruj drążki i zwolnij oba spusty do 10% lub mniej. Po gotowości wciśnij prawy spust powyżej 10%, następnie wychyl oba drążki. Sprawdź ruch wirtualny, naciśnij B i przywróć neutralne położenie.
- Powtórz próbę po uśpieniu zgodnie z 3I. Zanik śledzenia oznacza brak prawidłowej pozy kontrolera w widocznej sesji lub ukrycie XR. Nie rozstrzyga przyczyny sprzętowej. Dane szczegółowe dotyczą tylko toru offline. Są częścią istniejących lokalnych plików JSONL, bez zapisu położenia dłoni i głowy.

## Faza 3J — sterowanie na wirtualnym torze

Otwórz [tor offline](http://localhost:3300/xr?training=1) i wybierz **Uruchom emulator Quest 3**. Podpowiedzi nad kontrolerami pokazują funkcje i siłę nacisku. W goglach pojawiają się przy podniesieniu dłoni. HUD pokazuje oba drążki, nacisk spustów, kąt wirtualnej głowy oraz stan ruchu.

- Po komunikacie „Gotowy” przytrzymaj prawy spust (U). Sam gaz nie rusza pojazdu. Nacisk skaluje jazdę i obrót. Lewym drążkiem wybierz przód lub tył (W/S) i skręcaj podczas jazdy (A/D).
- Przy neutralnym lewym drążku wychyl prawy w bok (←/→) z gazem, aby obrócić się w miejscu. Jeśli prawy był już wychylony podczas jazdy, najpierw go wycentruj.
- Prawy drążek w pionie (↑/↓) zmienia kąt od −30° do +30° także na postoju bez gazu. Klik prawego drążka (M) przywraca poziom. Na torze zmienia się widok wirtualnej kamery. Ekran VR pozostaje nieruchomy.
- Lewy spust (Q) natychmiast zatrzymuje jazdę i obrót również przy wciśniętym gazie. Po STOP puść oba spusty, wycentruj drążki i poczekaj na gotowość. Ponownie wciśnij gaz.

## Fazy 3K i 3L — profile treningowe

[Otwórz tor w Venomie](http://localhost:3300/xr?training=1). Wybierz profil przed wejściem do emulatora lub WebXR. W zwykłej zakładce XR profile są dostępne po włączeniu ćwiczenia offline przy zamkniętym podglądzie kamery.

| Profil | Lewy drążek | Prawy drążek | Prawy spust |
| --- | --- | --- | --- |
| Tor swobodny (domyślny) | Przód, tył, skręt po łuku | Obrót w miejscu i ruch głowy | Płynny gaz |
| [Loona](docs/loona-contract.md) | Przód i tył | Skręt impulsowy, głowa pionowo na postoju | Zezwolenie na ruch |
| [Rider-Pi](docs/rider-contract.md) | Przód i tył | Obrót w miejscu w profilu DemoPi v1, bez osi głowy | Zezwolenie na ruch |

Dla obu robotów aktywny jest jeden kierunek naraz. Przy jednoczesnym wychyleniu przód/tył i prawego drążka w bok pierwszeństwo ma jazda. Przed obrotem wycentruj prawy drążek. Próba jazdy po łuku lewym drążkiem z gazem zatrzymuje symulację. Lewy spust hamuje we wszystkich profilach. Kąt, prędkość i tor ruchu pokazują zachowanie symulatora. W szczególności profil skrętu Loony nie gwarantuje fizycznego obrotu w miejscu.

1. Na postoju zwolnij spusty, wycentruj drążki i kliknij lewy drążek (C na PC).
2. Wychyl go w bok (A/D na PC) i wróć do środka. Menu zatrzymuje ruch. Karty pokazują funkcje profilu testowego.
3. Kliknij ponownie, żeby zatwierdzić. B anuluje wybór i zatrzymuje ruch. Zmiana profilu zeruje wirtualną pozycję i kąt głowy. X kończy sesję.

[Monitor PC](http://localhost:3300/xr?monitor=1) pokazuje aktywny lub ostatni profil. Liczniki dotyczą całej sesji, również po zmianie profilu. Starsze wpisy bez nazwy profilu są nadal obsługiwane.

## Faza 4A — odpowiedzi symulowane

HUD i pasek emulatora pokazują przykład żądania i odpowiedzi dla bieżącego stanu. Wymiana odbywa się w pamięci, bez sesji robota, uzbrajania ani przesyłania poleceń. Tor nadal korzysta z lokalnego WebRTC, nadzoru i telemetrii Venoma. Zmiana profilu nie zmienia urządzenia w panelach robotów.

- Dla Loony test podstawia odpowiedź HTTP 202 do istniejącego klienta. Stan `queued` oznacza przyjęcie do kolejki. Przy neutralnych drążkach na postoju nie ma żądania.
- Dla Rider-Pi test korzysta z listy kierunków, funkcji odczytujących odpowiedź panelu i walidatora `Command` w sąsiednim repozytorium. `executed` z `physical_completion=not_applicable` jest przykładowym potwierdzeniem. Pełny cykl przytrzymania i zwolnienia gestu pozostaje w panelu Rider-Pi.
- Scenariusz `tests/web/immersive.mjs` sprawdza m.in. oba profile, blokadę wyboru podczas jazdy, zatrzymanie w menu, ruch głowy, obrót, hamowanie i powrót na tor swobodny. Odpowiedzi sieciowe są podstawione lokalnie.

## Faza 4B — osobno uzgadniana próba obrazu

Przed połączeniem uzgodnij urządzenie i możliwość jego wybudzenia. Dla Loony po zgodzie użyj procedury 3D z opcją `--camera-only`. Bez tej opcji skrypt kończy się przed pierwszym odczytem. Wymagana jest już istniejąca rezerwacja przy zatrzymanym napędzie. Przy braku rezerwacji lub zajętej kamerze zakończ próbę bez odnowienia pilota. Sprawdź przyrost klatek, równoczesność obu emulowanych Touch z obrazem, zamknięcie podglądu i zachowanie rezerwacji. Próba nie obejmuje jazdy ani weryfikacji fizycznych kontrolerów. Źródło obrazu Rider-Pi wymaga osobnego wyboru.

## Faza 4C — pomiar obrazu i obu kontrolerów

Po uzgodnieniu próby i spełnieniu warunków z 4B uruchom w katalogu modułu `node scripts/test-live.mjs --camera-only --measure`. Skrypt nie odnawia pilota przy HTTP 409. Przed próbą i po niej sprawdza stan pilota, napędu i kamery.

Po ośmiu scenariuszach emulator przez co najmniej 30 s powtarza naciśnięcie gazu (U), wychylenie obu drążków (W i →), hamowanie (Q) i zwolnienie wejść. Raport JSON w `~/.local/state/venom-xr/tests/` zawiera statystyki i stan sesji bez zapisu obrazu i dźwięku.

- `firstFrameMs` mierzy czas od kliknięcia do pierwszego wywołania `requestVideoFrameCallback`. `receiveToDisplayMs` obejmuje odcinek od odbioru ostatniego pakietu klatki do przewidywanej prezentacji w przeglądarce. Przy braku wiarygodnego czasu przechwycenia `estimatedCaptureToDisplayMs.n` wynosi 0. Pełne opóźnienie od sceny do ekranu wymaga wtedy pomiaru optycznego.
- `fps` wynika z liczników odtwarzacza po odjęciu pominiętych klatek. Liczba wywołań zwrotnych może być mniejsza. `stalls300` liczy przerwy w obserwowanych prezentacjach od 300 ms. Statystyki WebRTC obejmują osobno utratę pakietów, zamrożenia, bufor, jitter oraz RTT.
- `controls` mierzy czas od zdarzenia klawiatury w przeglądarce do aktualizacji wskazania Touch na PC. `fresh` zlicza zmiany z ostatnią obserwacją obrazu sprzed mniej niż 300 ms. Percentyle p50 i p95 opisują próbki z emulatora. Czasy reakcji fizycznych kontrolerów i napędu pozostają poza zakresem próby.

## Fazy 4C.1–5A — obraz na PC i w goglach, zaniki oraz audyt pilota

[Raport, warunki i wyniki](docs/phase-4c1-5a.md) obejmują test optyczny `node scripts/test-live.mjs --camera-only --optical` po uzgodnieniu dostępu do kamery, [diagnostykę HTTP 409](docs/camera-reopen.md), [regresję offline](docs/quest-loss.md) oraz [weryfikację zabezpieczeń](docs/safety-5a.md). Sterowanie pozostaje wirtualne.

## Faza 5B — zabezpieczenia pilota

[Kontrakt, wyniki pomiarów offline i ograniczenia](docs/safety-5b.md). W fazie 5B jazda była symulowana.

## Faza 5C — automatyczne próby awarii

[Scenariusze, wyniki i polecenia testowe](docs/safety-5c.md) obejmują oba Touch w IWER, nadzór XR i odtworzenie żądań przez pilota w pamięci. Jazda fizyczna pozostaje wyłączona.

## Faza 5D — fizyczny Quest 3 i kamera Loony

[Wyniki dwóch sesji i ograniczenia próby](docs/phase-5d.md) obejmują obraz, oba Touch, hamulec, utratę śledzenia i wznowienie obrazu. Sterowanie pozostało wirtualne.

## Faza 5D.1 — autotest kontrolerów

Przy zamkniętej kamerze wybierz **Autotest offline**. Venom sam przeprowadzi osiem kroków w emulatorze. Na torze treningowym lub przy otwartej kamerze można włączyć **Test Touch na HUD** z podpowiedziami. [Przebieg testu i wyniki z przeglądarki Questa](docs/phase-5d1.md).

## Faza 5D.2 — opóźnienia nadzoru po wznowieniu

[Diagnoza i wyniki 22 prób na Queście 3](docs/phase-5d2.md). Autotest zapisuje czasy klatek XR, obrazu treningowego i nadzoru oraz przyczyny przerwania wirtualnej jazdy. Zwykła próba nie wprowadza opóźnień.

## Fazy 5D.3–5E — niezależny zapis i testy na torze

[Transport telemetrii, pomiary na USB i test natywnych Touch](docs/phase-5d3-5e.md). Wymagana wersja hosta z obsługą tras telemetrii modułów.

## Fazy 5D.5–5F — opóźnienia i odporność XR

[Pomiary USB, fizyczne Touch i testy utraty sygnału](docs/phase-5d5-5f.md).

## Fazy 5D.6–5G — nadzór i próby przed integracją

[Transport nadzoru, strony kontrolerów Touch i ocena gotowości](docs/phase-5d6-5g.md).

## Faza 5H — pomiar bez zakładania gogli

[Automatyczny test Questa 3 przez USB na wirtualnym torze](docs/phase-5h.md).

[5I i 5J — automatyczny tor WebXR i pięciominutowy test odporności](docs/phase-5i-5j.md).

[5K i 5L — wspólny kontrakt i testy przepływu poleceń obu profili](docs/phase-5k-5l.md).

[5M–5O — stan Loony, obraz z kamery i symulacja awarii na PC](docs/phase-5m-5o.md).

[5P–5R — dłuższa transmisja, natywne Touch i ocena gotowości](docs/phase-5p-5r.md).

[6A — potwierdzony pierwszy ruch Loony z pilota Venoma i granice sterowania XR](docs/phase-6a.md).
