# 6A — pierwszy fizyczny ruch Loony z pilota Venoma

**20 grudnia 2026 operator potwierdził jeden ruch do przodu i postój.** Po osobnej zgodzie na jeden impuls użyto istniejącego API pilota z PC. Operator był przy robocie, na wolnej płaskiej podłodze poza ładowarką, z możliwością zatrzymania na miejscu. Zakres tej próby obejmował pilota i napęd. Sterowanie z Questa pozostaje odłączone. [Ocena 5R](phase-5p-5r.md) nadal dotyczy całego toru XR.

## Co się wydarzyło

Przed próbą proces API nie zwracał pola `movement_token`. Po HTTP 409 kamery przeładowano samo API z aktualnym SDK, w ramach jednego uzgodnionego odnowienia pilota. Po restarcie licznik generacji zaczął się od nowa. Rezerwacja generacji 1 potwierdziła STOP. Stan przed impulsem obejmował tryb 1000, postawę 50000, baterię 61%, brak programu, pokazu, obrazu i zajętej operacji. Po kontrolnym STOP pobrano świeży jednorazowy token.

| Czas UTC | Zdarzenie pilota |
| --- | --- |
| 17:22:22,270 | STOP na postoju, operacja zakończona |
| 17:22:22,571 | Jedna ramka przód, prędkość SDK 40, kąt 270°, plan 300 ms |
| 17:22:22,830 | Osobny STOP, prędkość 0, po 259 ms od ramki ruchu |

SDK miało własny zegar STOP. Dodatkowy STOP z PC zaplanowano na 300 ms od rozpoczęcia żądania, przed upływem pełnego profilu liczonego od startu napędu w SDK. Pilot zakończył `forward-stop` jako `cancelled` z opisem „Wysłano osobną ramkę STOP.” i operację `stop` jako `completed`. Ponowny odczyt potwierdził `stop_sent` oraz tę samą rezerwację. Wysłano dokładnie jedno żądanie ruchu. Operator potwierdził kierunek, pojedynczy ruch i zatrzymanie. Odstęp 259 ms dotyczy zapisu wysyłek. Nie mierzono czasu hamowania ani drogi. Zgoda na ten impuls została wykorzystana.

## Co blokuje sterowanie z Questa

W [scenie XR](../web-next/scene.ts) nadzór serwera działa na torze treningowym i podczas testu kamery w emulatorze PC. Natywny WebXR z kamerą korzysta z lokalnej blokady. [Podgląd poleceń](../web-next/loona-fixture.ts) używa fikcyjnego tokenu. Hamulec, B i wygaśnięcie zgody XR zatrzymują symulację. Nie wysyłają STOP do pilota.

Przed próbą z Touch trzeba wykazać działanie nadzoru przy natywnym obrazie, pojedyncze przekazanie do istniejącego pilota i pierwszeństwo sprzętowego STOP po hamowaniu, utracie obrazu, kontrolera, łącza, zgody lub widoczności sesji. Sprawdzić te przypadki na atrapie transportu, w tym brak ponowienia po powrocie sygnału i po utracie odpowiedzi. Wynik [5C](safety-5c.md) dotyczy odtworzenia śladów offline. Próba ręczna z panelu Loony może ocenić tylko pilota i napęd.

## Warunki ewentualnej kolejnej próby po osobnej zgodzie

1. Uzgodnić źródło sterowania i jeden impuls do przodu. Operator na miejscu widzi robota i ma możliwość przerwania próby niezależnie od XR. Zapewnić płaskie, wolne pole bez krawędzi, przeszkód, osób i zwierząt. Przy goglach potrzebna jest osoba obserwująca robota. Bez możliwości lokalnego zatrzymania odłożyć próbę.
2. Sprawdzić bezpośrednio przed próbą aktualną baterię, postawę wyprostowaną, tryb 1000, aktywnego pilota, niezmienioną generację rezerwacji i brak innych operatorów, programu, pokazu czy zajętej operacji. Potwierdzić działanie STOP na postoju oraz wzrokowo nieruchome koła. Brak lub niepewność któregokolwiek potwierdzenia wstrzymuje start.
3. Potwierdzić wersję [zabezpieczeń 5B](safety-5b.md) w działającym SDK. Po STOP potrzebna jest nowa jednorazowa zgoda. W lokalnym kodzie SDK ważność wynosi 1,5 s, a oczekiwanie na start w kolejce maksymalnie 350 ms i najwyżej do wygaśnięcia zgody. Zachować neutralne wejście do świadomego rozpoczęcia. Jeden impuls prosty ma zaplanowane 300 ms przy wartości SDK 40. Nie przewiduje regulacji prędkości spustem ani gwarantowanej drogi hamowania.
4. W razie niezgodności, utraty odpowiedzi, błędu lub nieoczekiwanego ruchu użyć STOP istniejącego pilota, przerwać próbę i w razie potrzeby skorzystać z lokalnego zatrzymania. Nie czekać na zakończenie ruchu przed awaryjnym STOP. Nie powtarzać impulsu, nie odnawiać ani nie zwalniać rezerwacji. Wątek STOP współdzieli proces i łącze z pilotem.
5. Zapisać liczbę poleceń, wynik operacji, wysłanie STOP, stan napędu i generację rezerwacji. Osobno potwierdzić obserwacją operatora kierunek, pojedynczy ruch, zatrzymanie kół i brak samoczynnego wznowienia. HTTP 202 oznacza przyjęcie do kolejki, a `stop_sent` wysłanie ramki. Bez potwierdzenia fizycznego postoju wynik pozostaje nierozstrzygnięty. Pozostawić zarezerwowanego pilota z wysłanym STOP.

## Seria pięciu manewrów z obrazem na PC

20 grudnia 2026 operator przy Loonie potwierdził wolne miejsce we wszystkich kierunkach, a po teście zgodność wszystkich pięciu ruchów i zatrzymań oraz końcowy postój. To osobna seria po pierwszym impulsie 6A. Po HTTP 409 przed pierwszym manewrem wykonano jedno uzgodnione odnowienie rezerwacji z automatycznym STOP. Kamera zwróciła HTTP 202. Po kontrolnym STOP na postoju rozpoczęto serię z rezerwacją generacji 2.

Jednorazowy skrypt Node z Playwrightem sprawdzał w emulatorze na stronie `/xr` bieżący obraz, zezwolenie nadzoru, stan HUD i zgodność kierunku z ustaloną kolejnością. Korzystał z emulowanych kontrolerów. Każdy ruch zlecał osobno przez istniejącego pilota Venoma ze świeżym tokenem i limitem czasu. Przeglądarka nie uzyskała uprawnień do sterowania sprzętem. W czasie serii licznik wyświetlonych klatek wzrósł o 342.

| Manewr | Zdarzenia pilota | Ramki ruchu | Pierwsza ramka → STOP | Wysłanie STOP (UTC) |
| --- | --- | ---: | ---: | --- |
| Przód | 21–23 | 1 | 250 ms | 17:34:31.283 |
| Tył | 24–26 | 1 | 259 ms | 17:34:34.360 |
| Lewo | 27–39 | 11 | 811 ms | 17:34:37.803 |
| Prawo | 40–49 | 8 | 692 ms | 17:34:41.090 |
| Przód z hamowaniem | 50–52 | 1 | 163 ms | 17:34:43.849 |

Czasy obejmują odstęp pomiędzy wysłanymi ramkami. Nie mierzono czasu zatrzymania kół ani drogi hamowania. Każda operacja ruchu zakończyła się jako `cancelled` z komunikatem „Wysłano osobną ramkę STOP.” Każda osobna operacja STOP zakończyła się jako `completed`. Skręty to pojedyncze profile SDK z wieloma ramkami.

W ostatniej próbie skrypt wysłał STOP po wykryciu hamulca w HUD, po 171 ms od zlecenia ruchu, przed zapasowym limitem 230 ms. Po zwolnieniu hamulca przy nadal wciśniętym gazie emulator utrzymał blokadę. Pilot nie otrzymał kolejnego ruchu. Po zamknięciu podglądu sprawdzono stan `reserved`, `active`, `stop_sent`, brak zajętej operacji i wyłączone media. Odczyt baterii wynosił 52%.

Testy offline `node tests/web/command-flow.mjs` i `node tests/web/fault-matrix.mjs` przeszły. Próba fizyczna nie obejmowała celowego zrywania łączności podczas jazdy, sterowania ciągłego ani natywnego WebXR z kontrolerami Touch. Jednorazowy skrypt nie jest częścią aplikacji.
