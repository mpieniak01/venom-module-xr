# XR 6B–6E · napęd i głowa Loony

> Opis historyczny wersji 0.3.0. [Aktualne sterowanie i próba 7G](phase-7.md).

## Uruchomienie

Zarezerwuj pilota w panelu Loony. W [Venom XR](http://localhost:3300/xr) włącz kamerę i poczekaj na ruchomy obraz. Podczas testów fizycznych zapewnij wolne miejsce, płaską podłogę i bezpośredni nadzór przy robocie. W goglach potrzebujesz drugiej osoby do obserwacji i zatrzymania robota.

Wybierz **Steruj Looną z PC** albo **Steruj Looną w VR** na Queście. Ten przycisk włącza sterowanie kołami i głową na jedną sesję. Sam podgląd i przycisk „Symulacja” nie wysyłają poleceń ruchu. Poczekaj na „Gotowy” przy wycentrowanych drążkach i puszczonych spustach.

HUD odróżnia zadaną prędkość od ostatniego polecenia przyjętego przez pilota. Wartość 40/40 oznacza maksymalną wartość polecenia w tej sesji. HUD nie mierzy ruchu kół. Przy HTTP 409 rozróżnia problem rezerwacji i odrzucenie polecenia. Osobno pokazuje brak połączenia, przekroczenie czasu odpowiedzi i brak potwierdzenia STOP.

| Funkcja | Quest Touch | Emulator |
| --- | --- | --- |
| Gaz | Prawy spust wskazujący | U |
| Hamulec | Lewy spust wskazujący | Q |
| Przód i tył | Lewy drążek ↑ ↓ z gazem | W S z U |
| Łuk podczas jazdy | Lewy drążek po skosie z gazem | Trzymaj U i W lub S, dodaj A albo D |
| Obrót | Prawy drążek ← → z gazem, lewy w środku | ← → z U |
| Głowa na postoju | Prawy drążek ↑ ↓ przy obu spustach zwolnionych | ↑ ↓ |
| Wycentrowanie głowy | Klik prawego drążka | M |
| STOP i wyjście | B zatrzymuje, X kończy sesję | B oraz X lub Esc |

Shift zmniejsza jednocześnie wychylenie i nacisk. Gaz mnoży się przez wychylenie po martwej strefie, do 40 jednostek pilota. Głowa korzysta z zakresu 300–550 z centrum 400 i zerową prędkością kół. Postawa podczas jazdy i STOP wraca do standardu pilota. Wskaźniki HUD pokazują wartości zadane. Nie ma informacji zwrotnej o rzeczywistej prędkości ani kącie.

## Granice sterowania

- W trybie fizycznym obecny nadzór WebXR korzysta z POST `/api/loona/v1/teleop` zamiast demo. Wymaga jednego aktywnego pilota, obrazu z jego sesji WebRTC, obu śledzonych kontrolerów i stanu neutralnego. Utrata widoczności sesji i lokalny hamulec używają POST `/api/loona/v1/stop`. Zwykłe testy kamery nadal mają listę dozwolonych żądań ograniczoną do mediów i odczytów.
- Serwer sprawdza tryb, postawę, rezerwację, identyfikator kamery, licznik klatek klienta i jednorazową zgodę. Wymaga odczytu baterii co najmniej 20% sprzed najwyżej 30 s. Stan „moving” oznacza przyjęcie przez pilota. Potwierdzeniem wysyłki są wpisy „Wysłano 100” i „Wysłano STOP”. Fizyczny efekt ocenia obserwator.
- Podczas jazdy w przód lub w tył można płynnie zmieniać kąt skrętu do 45° w każdą stronę. Po rozpoczęciu jazdy sterownik ustawia kamerę w pozycji środkowej. Klient przerywa po 1,8 s. Niezależny wątek pilota ogranicza przejazd do 2 s, zgodę do 350 ms od wydania poprzedniego tokenu, brak nowej klatki do 300 ms. To limity programowe, a nie gwarantowany czas mechanicznego zatrzymania. Proces pilota i jego połączenie z robotem muszą działać, aby wysłać STOP.
- Zmiana między jazdą w przód, w tył i obrotem, puszczenie gazu i hamulec wymagają powrotu do neutralnej pozycji. Po błędzie pilota wyjdź z sesji i usuń przyczynę. Kolejne wejście w symulację nie wznawia sterowania fizycznego. Kamera i rezerwacja pozostają niezależne.
- Osobne repozytoria wymagają zgodnych wersji modułu XR, klienta WebRTC i pakietu Python Loony. Integracja wykorzystuje wewnętrzne metody pilota SDK. Po aktualizacji SDK powtórz test transportu w `tests/test_safety_5a.py` z zainstalowanymi modułami. Testy z atrapami nie potwierdzają ruchu sprzętu.

## Próba sprzętowa 20 grudnia 2026

Operator i obserwator potwierdzili ruch oraz zatrzymanie Loony. W tabeli podano czas od pierwszej wysyłki ruchu do pierwszego STOP w dzienniku pilota. Nie mierzyliśmy czasu mechanicznego hamowania.

| Sterowanie z PC przez Venom XR i WebRTC | Polecenia wysłane do napędu | Czas do STOP | Przyczyna zatrzymania |
| --- | ---: | ---: | --- |
| Przód | 7, gaz 8 → 40 | 492 ms | Lewy spust |
| Tył | 5 | 313 ms | Puszczenie gazu |
| Lewo | 3 | 296 ms | B |
| Prawo | 4 | 271 ms | Lewy spust |

Na postoju pilot wysłał 10 zmian położenia głowy w zakresie 369–459 z powrotem do 400. Po pierwszym hamowaniu dodatkowy zegar testu wysłał zapasowy STOP już po zatrzymaniu, co przerwało skrypt. Pozostałe trzy kierunki wykonano w drugiej sesji bez powtarzania przodu. Przy ponownym otwieraniu kamery na PC i w goglach wystąpił konflikt HTTP 409. Pilota odnowiono z wysyłką STOP.

### Quest 3 i fizyczne Touch

Sesja WebXR trwała 79,086 s. Zapis końcowy zawiera 1578 klatek 800 × 600 i 1175 próbek obu kontrolerów z obrazem. Każdy kontroler dwukrotnie stracił i odzyskał śledzenie. Licznik jednoczesnego wychylenia obu drążków z obrazem wyniósł zero.

Pilot wysłał pozycję głowy 414 oraz dziewięć odcinków skrętu (pięć w lewo i cztery w prawo, 25–704 ms). Każdy kończy się wpisem STOP. Dziennik nie zawiera jazdy prosto ani cofania z Touch. Telemetria odnotowała lewy hamulec. Pole `stop` w raporcie klienta dotyczy przycisku B, a potwierdzenie wysłania STOP pochodzi z dziennika pilota.

Po 280 odpowiedziach HTTP 200 na `/teleop` jedna próbka dostała HTTP 409 po żądaniu STOP. Sterowanie pozostało zablokowane do wyjścia. Log nie wskazuje dokładnej przyczyny odmowy. To osobne zdarzenie od konfliktu otwarcia kamery. Następna diagnostyka powinna rozróżnić powody odrzucenia próbek po STOP bez zmiany limitów nadzoru.

Koniec próby potwierdzono zdarzeniem `end`, zamknięciem audio i wideo oraz stanami `reserved` i `stop_sent`. Przywrócono standardowe przekierowanie USB 3300 i zweryfikowano HTTP 200 na `/xr`.
