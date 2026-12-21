# Rider-Pi w Venom XR · 8A–8K

## Dwa sposoby ćwiczenia

- W `/xr?training=1` wybierz profil Rider-Pi. Tor WebRTC pokazuje przykładowe żądania w pamięci. Nie wymaga modułu Rider.
- W zwykłej zakładce `/xr` wybierz **Symulacja → Rider-Pi · DemoPi**. Użyj izolowanej instancji z aktywnym modułem Rider i wybraną wbudowaną symulacją. Pozostaw symulator rozbrojony. Zamknij inne podglądy. XR sprawdza konfigurację, otwiera obraz PNG z DemoPi i uruchamia sterowanie ręczne w symulacji. Nie przełącza urządzenia. Jeśli wybrano sprzęt, kończy po lokalnym odczycie konfiguracji.
- Do samodzielnych testów bez dotykania konfiguracji stosu użyj polecenia z sekcji 8F. Nie przełączaj pracującego panelu fizycznego na demo na potrzeby testu.

## 8A–8C · sterowanie

| Funkcja | Touch | Klawiatura |
| --- | --- | --- |
| Przyspieszenie | Prawy spust | U, z Shift mniejsze wychylenia |
| Jazda i cofanie | Lewy drążek pionowo | W lub S |
| Łuki w obu kierunkach | Lewy drążek po przekątnej | Dodaj A lub D |
| Obrót w miejscu | Wycentruj lewy drążek, wychyl prawy w bok | ← lub → |
| Hamowanie | Lewy spust | Q |
| Zatrzymanie i rozbrojenie | B | B |
| Zakończenie | X | X lub Esc |

Po wejściu do sterowania puść wszystko, wycentruj drążki i zaczekaj na „Gotowy”. Pełne wychylenie daje 60% żądania XR. Prawy spust zwiększa je do 100%. Puszczenie gazu przywraca prędkość bazową. Jazda ma pierwszeństwo przed obrotem. Gdy przestaniesz jechać w przód lub w tył, wychylony w bok prawy drążek uruchomi obrót. Wycentruj oba drążki, żeby zatrzymać ruch.

DemoPi przyjmuje pełne wartości osi XR. W sesji fizycznej XR mnoży każdą oś przez 0,25. Pełne wychylenie w przód daje więc `vx=0.15` bez gazu i `vx=0.25` z pełnym gazem. Pi dobiera profil każdego kierunku. Dla aktywnej osi stosuje `max(minimum, abs(oś) × speed)` ze znakiem kierunku. Przy wysokim minimum oba polecenia mogą dać ten sam wynik. Kierunek z zerowym ustawieniem prędkości jest wyłączony. Pi realizuje rampę, więc procent żądania nie wyznacza drogi hamowania.

Po hamowaniu, użyciu B lub utracie sterowania puść wszystkie przyciski i spusty, wycentruj drążki i zaczekaj na „Gotowy”. Po B lub awarii transportu zacznij nową sesję. Pion prawego drążka pozostaje wolny. Interfejs Pi nie udostępnia osobnego pochylenia kamery. Wysokość i balans dotyczą korpusu.

## 8D–8E · przepływ i diagnostyka

1. XR odczytuje `GET /api/v1/rider/config`. Wymaga trybu demo i `demo_guard_version=1`. Każde następne żądanie zawiera zgodne `X-Rider-Session` i `X-Rider-Demo-Session`. Serwer wiąże operację z lokalnym symulatorem. Zmiana urządzenia unieważnia sesję.
2. Stan sterowania musi potwierdzić wersję 1 funkcji `analog_hold_version`, `in_place_turn_version` i obsługę panelu. XR korzysta z zegara serwera, rewizji ustawień, generacji, właściciela, sekwencji i czasu ważności polecenia. Nie przejmuje zajętego panelu.
3. Rider udostępnia syntetyczny obraz `/camera/raw` z wartościami symulacji. Liczą się zdekodowane klatki z rosnącym identyfikatorem i aktualnym znacznikiem czasu. Obraz starszy niż 300 ms nie podtrzymuje ruchu. Liczniki treningowe oddzielają symulację od kamery fizycznej.
4. `POST /api/v1/rider/control` przyjmuje ręczny `move` w trybie `hold` z `device_settings=true` i `analog={vx,yaw}` w zakresie od −1 do 1. Dodatnie wartości oznaczają przód oraz skręt w prawo. Dla obrotu z zerowym vx obowiązuje `turn_mode=in_place`. Rider stosuje ustawienia kierunkowe, w tym minima. Procenty HUD to żądanie operatora. Licznik potwierdzeń PC obejmuje też odnowienia. ACK symulatora ma `physical_completion=not_applicable`.
5. Wycentrowanie obu drążków lub hamulec wysyła `release` przypisane do gestu. Wznowienie wymaga świeżego wejścia. Brak kolejnych próbek nie odnawia polecenia. B, koniec sesji i błąd transportu wywołują STOP. Gdy łącze jest niedostępne, znaczenie ma lokalne wygasanie na Pi. XR zamyka tylko podgląd, który sam włączył.

## 8F · powtarzalny test bez urządzeń

Z katalogu modułu XR w drzewie Venoma z sąsiednim modułem Rider, środowiskiem `../../.venv`, zależnościami XR i Chromium uruchom

```sh
node_modules/.bin/tsc -p tsconfig.json
node --experimental-strip-types --test tests/web/*.test.*
node tests/web/rider-quest.mjs
```

Ostatni test uruchamia `tests/xr_demo_server.py` z repozytorium Rider na losowym porcie pętli lokalnej. Serwer ma wyłącznie wbudowane DemoPi. Chromium z IWER ładuje panel XR. Test weryfikuje potwierdzenia, jazdę, łuki, obroty, mniejszy gaz, hamowanie, utratę ostrości okna, zamrożenie obrazu, utratę Touch i łącza, zerwanie odczytu klatki oraz przerwanie odnowienia ruchu. Sprawdza też końcowy STOP i zamknięcie podglądu.

Polecenie `node tests/web/rider-device-mock.mjs` sprawdza widok sprzętowy na symulowanych odpowiedziach HTTP. Test przechwytuje wszystkie żądania, sprawdza uzbrojenie pierwszym gestem jazdy, cztery kierunki, hamulec i STOP po zamrożeniu obrazu. Flaga `--direct` sprawdza przerwę w obrazie podczas skrętu, hamulec, zmianę kierunku oraz powrót obrazu. Flaga `--delay-arm` sprawdza zwolnienie kierunku przed odpowiedzią Pi.

Dodatkowo można odtworzyć polecenia z tej samej próby przez lokalny moduł wykonawczy Pi z `FakeAdapter`. Wskaż lokalne repozytorium Pi z jego własnym środowiskiem testowym. Wykonawca korzysta z osobnego zegara, generacji i rewizji ustawień. Test sprawdza znaki obu osi wszystkich ośmiu manewrów oraz zatrzymania. Nie korzysta z urządzenia ani magistrali.

```sh
PI=/home/ubuntu/riderpi
PYTHONPATH="$PI:$PI/tests" RIDER_TEST_ISOLATED=1 ENV_FILE=/dev/null \
  "$PI/.venv/bin/python" -m pytest -c /dev/null --noconftest -p no:cacheprovider -q -s tests/course_8f.py
```

## 8G–8I · sesja sprzętowa na PC

1. W panelu Rider wybierz urządzenie fizyczne, zakończ poprzednie sterowanie i sprawdź stan napędu. W zwykłej zakładce XR wybierz **Rider-Pi · panel sterowania**. XR wymaga identyfikatora `rider-pi`, trybu `device` i `device_guard_version=1`. Odczyty i polecenia po pobraniu konfiguracji używają pary nagłówków `X-Rider-Session` i `X-Rider-Device-Session`. Serwer odrzuca zmianę celu podczas sesji.
2. Podgląd korzysta z JPEG z Pi. Przy rozruchu oczekuje do 5 s na pierwszą klatkę przy HTTP 503. Po wyłączeniu usługi stary znacznik obrazu może pozostać w statusie. Klient potwierdza wówczas wyłączenie procesu i czeka na aktualny obraz. Kontroluje źródło, sesję, kolejność i wiek, wliczając czas pobierania i dekodowania. Powtórzenie klatki nie odnawia jej ważności. Przed pierwszym żądaniem uzbrojenia klient odrzuca spóźniony JPEG i czeka do 5 s na nowszy obraz z tego samego źródła. W goglach i przy obserwacji przez kamerę podczas jazdy obowiązuje limit wieku obrazu 300 ms. Po potwierdzonym zwolnieniu jazdy krótki zastój nie zamyka panelu. Na PC operator widzący robota może przed sesją wybrać obserwację bezpośrednią. Po pierwszej klatce kamera może odnawiać podgląd niezależnie od sterowania. Zmiana źródła, utrata sterowania lub błędne potwierdzenie nadal przerywają sesję.
3. Na wolnej płaskiej podłodze, z odłączonym lub zabezpieczonym kablem i możliwością natychmiastowego zatrzymania, puść klawisze i zaczekaj na „Gotowy”. Naciśnij klawisz jazdy lub obrotu. Pierwszy taki gest wysyła żądanie uzbrojenia. Po potwierdzeniu Pi klient wysyła ruch wyłącznie na podstawie bieżącego wejścia operatora. Puszczenie klawiszy kierunku podczas oczekiwania anuluje ruch. U przyspiesza. Q lub puszczenie klawiszy kierunku hamuje z rampą. B wysyła STOP i kończy sterowanie.
4. HUD oddziela polecenie operatora od odpowiedzi Pi. „Czekam na potwierdzenie Pi” oznacza brak potwierdzenia bieżącego gestu. „Pi potwierdził polecenie” oznacza otrzymanie co najmniej jednego poprawnego ACK od początku gestu. Po zwolnieniu sterowania poprzedni ACK traci ważność dla kolejnego gestu.
5. Porównaj liczbę potwierdzeń `riderHolds` w telemetrii z `safety.recent_acks` na Pi. Licznik obejmuje odnowienia. Po zakończeniu sprawdź `DISARMED`, `sdk_output.stopped` i zerowe kroki. Rzeczywisty ruch i zatrzymanie potwierdza operator. Zaniki łączności wymuszaj w izolowanym DemoPi.

## 8I.1 · jak sprawdzić, dokąd dotarło polecenie

1. W diagnostyce wejścia sprawdź czas, urządzenie i wejście w sesję. Sam status `ready` oznacza gotowość przeglądarki do WebXR. W sesji sprawdź przyrost klatek i próbki obu Touch.
2. W zapisie XR porównaj `riderAck.panel` z pierwszymi ośmioma znakami `panel_id` w `safety.recent_acks` na Pi w tym samym czasie. Globalny STOP może nie mieć identyfikatora panelu. Historia Pi jest ograniczona, więc sprawdzaj ją podczas próby.
3. `riderAck` zawiera stan, błąd i liczniki potwierdzeń `arm`, `hold` według kierunku, `release` i `stop`. Liczba odnowień zależy od długości gestu. Gdy brakuje potwierdzeń, porównaj żądania POST w Venomie i na Pi oraz stan właściciela. Nie ponawiaj ruchu w celu odzyskania brakującego potwierdzenia.
4. Po zamknięciu sprawdź końcowy zapis sesji, rozbrojenie i zerowe kroki po stronie Pi. Rzeczywisty przejazd i postój potwierdza obserwator.

Pole `riderVideo` rozdziela klatki zdekodowane z Pi (`decoded`), odświeżenia widocznej sceny z pozycją gogli (`ticks`) i różne klatki przekazane do renderowania w scenie (`shown`). Gdy kamera dostarcza obraz, a Quest przestaje odświeżać scenę, panel zgłasza przerwę WebXR. Same liczniki obrazu nie potwierdzają ruchu robota.

## 8J–8K · fizyczny Quest i płynność sterowania

Przed próbą zapewnij obserwatora z możliwością zatrzymania robota, wolną i płaską podłogę z dala od krawędzi oraz zabezpieczony lub odłączony kabel. Wybierz urządzenie jak w 8G. W goglach otwórz **/xr → Rider-Pi · wejdź do VR**. Przy płynnym obrazie i widocznych obu Touch puść wszystkie przyciski i wycentruj drążki. Po „Gotowy” wychylenie drążka do jazdy lub obrotu włącza sterowanie tak jak na PC. Prawy spust przyspiesza. Chwyty nie są wymagane.

Użyj mapy z 8A–8C. Limit 25% dotyczy osi wejściowych. Klient wysyła aktualne wychylenia zgodnie z interwałem Pi (150 ms w profilu testowym). Przerwa w sterowaniu podczas ruchu od 200 ms lub wygaśnięcie obrazu po 300 ms powoduje zatrzymanie. Pi osobno nadzoruje ważność ruchu (500 ms w profilu testowym). Utrata widoczności sesji VR podczas jazdy lub uzbrajania kończy sterowanie. Po B lub takiej przerwie puść wszystko, wycentruj drążki, wyjdź przez X i zacznij od podglądu.

Test `node tests/web/rider-device-mock.mjs --touch` przechodzi przez ścieżkę VR z emulowanymi Touch i przechwyconym HTTP. Wariant bez flagi ćwiczy klawiaturę. Zamrożenie obrazu testuj tylko w symulacji.

## Automatyczna próba USB z rzeczywistym obrazem

W katalogu modułu XR ustaw `ADB` i `ANDROID_SERIAL` dla podłączonego Quest 3. Wybierz Rider-Pi w Venomie. Zamknij inne podglądy, pozostaw robota rozbrojonego i gogle w czuwaniu. Uruchom `node tests/web/rider-usb.mjs --camera-only --wake --relay`. Wariant PC to `node tests/web/rider-usb.mjs --camera-only --pc`. Próba wymaga lokalnych zależności frontendowych. W WSL z Windows ADB potrzebny jest również `node.exe` na PATH.

Opcja `--relay` zajmuje na czas próby istniejące przekierowanie USB 3300 → 3300. Nie używaj równocześnie panelu w goglach. Skrypt przywraca przekierowanie, zamyka własną kartę oraz kamerę. Wariant `--wake` wysyła zwykłe wybudzenie. Guardian może zatrzymać próbę.

Na sprzęcie pracują sesja WebXR oraz kamera. Oba Touch są generowane w osobnej stronie testowej. Polecenia i ich potwierdzenia pozostają w lokalnej symulacji. Stan Pi i licznik poleceń są odczytywane przed próbą i po niej. Nie interpretuj licznika `mock.hold` jako przebiegu jazdy fizycznej.

## Obserwacja jazdy operatora

Przed otwarciem zwykłej sesji Quest w Venomie uruchom z katalogu modułu `../../.venv/bin/python scripts/rider_observe.py --seconds 90` (HTTPX, NumPy, OpenCV). Obserwator korzysta wyłącznie z GET i lokalnego dziennika XR. Nie uruchamia kamery ani napędu. Nie zapisuje obrazów. Porównuje świeże klatki z tej samej kamery, pomija powtórki i szuka przesunięcia cech w różnych częściach obrazu.

Kod wyjścia 0 oznacza zbieżność danych XR, nowego potwierdzenia Pi z niezerowym wyjściem SDK i co najmniej dwóch przesunięć obrazu w oknie ±450 ms względem odczytu potwierdzenia oraz końcowy STOP i rozbrojenie. Kod 2 oznacza brak pełnej korelacji. Ruch kamery lub otoczenia może zmienić obraz bez jazdy. Wynik nie wyznacza drogi ani fizycznego kierunku skrętu. Ruch na podłodze ocenia obserwator.

## Lista kontroli sprzętu

- **8G** Wdrożyć zgodną wersję najpierw na Pi, potem w module Rider i XR. Na postoju odczytać identyfikację urządzenia, tryb, baterię, stan operatora, ustawienia kierunków, czasy i wersje funkcji. Zachować blokadę poleceń analogowych dla starszego Pi.
- **8H** Dodać osobny podgląd rzeczywistej kamery Rider. Sprawdzić format, wiek i ciągłość klatek, opóźnienie i ponowne otwarcie bez ruchu.
- **8I** Podłączyć fizyczne sterowanie przez istniejącego właściciela panelu Rider. Zostawić tryb DemoPi odizolowany. Na wolnej podłodze sprawdzić minimalny gaz, hamowanie, kierunki, obrót i zachowanie po zaniku sygnału. Porównać efekt z zapisem po stronie Pi.
- **8J** Powtórzyć na fizycznym Queście z oboma Touch i obserwatorem. Sprawdzić też wyjście i wznowienie bez samoczynnego ruchu.
- **8K** Porównać zmienny gaz, łuki, hamowanie i odpowiedzi Pi z obserwacją toru jazdy.

Obecny przycisk DemoPi nie uruchamia jazdy sprzętowej. Próby offline nie potwierdzają fizycznego kierunku skrętu, odległości hamowania, parametrów kamery ani opóźnienia sieci robota.
