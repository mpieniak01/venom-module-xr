# Loona w XR — przegląd interfejsów i próba offline

**Sterowanie w aktualnej sesji fizycznej.** [Mapa XR](../README_PL.md) obejmuje jazdę po łuku i sterowanie głową także w ruchu. Przy pełnym wychyleniu drążka pilot otrzymuje docelowo `speed=24` bez gazu i `speed=40` z pełnym gazem. Pozioma oś lewego drążka zmienia kierunek jazdy maksymalnie o ±45°. Zakres głowy to 300–550 z pozycją środkową 400. Poniższe przykłady impulsowe dotyczą starszego interfejsu używanego na torze offline.

## 3K. Co udostępnia istniejący panel

Punktem odniesienia jest `venom-module-loona` w wersji `14c6d9fd7b5b928ce895c8bd051a82a9793301d0`. Pliki `web-next/lib/loona-api.ts` i `web-next/lib/use-loona.ts` definiują klienta i warunki jego użycia. Moduł montuje współdzielony router `loona_robot.http` pod `/api/loona/v1`. Standardowy panel korzysta z rezerwacji pilota, trybu aktywnego 1000 i stanu bez zajętej operacji ani programu. Przy złożeniu robota (postura 40000) panel blokuje jazdę i zmianę pozycji.

| Wejście XR | Kontrakt HTTP | Ograniczenie |
|---|---|---|
| Jazda w przód lub tył | POST `/movements` z kierunkiem `forward` lub `backward` | Ruch impulsowy. Brak pola prędkości i sterowania po łuku. |
| Obrót na torze | POST `/movements` z kierunkiem `left` lub `right` | W bibliotece są to profile skrętu. Brak gwarancji obrotu w miejscu. |
| Ustawienie głowy na postoju | POST `/pose` z osią `head` i pozycją całkowitą | Kontroler wysyła pozycję z zerową prędkością kół. Jazda i ustawienie głowy osobno. |
| STOP | POST `/stop` bez treści | Opisuje zatrzymanie. Zamknięcie pilota i zwolnienie rezerwacji to osobne operacje. |
| Obraz | Sesja WebRTC w `web-next/lib/loona-webrtc.ts` | W teście offline źródłem jest lokalny tor. |

## 4A. Zakres symulacji

`web-next/loona-fixture.ts` przelicza jeden stan XR na przykład wymiany HTTP w pamięci. Przy zatrzymaniu pokazuje STOP z pierwszeństwem nad pozostałymi wejściami. Przy jeździe pokazuje tylko kierunek. Łuk odrzuca z opisem ograniczenia. Na postoju wychylenie prawego drążka w pionie lub jego kliknięcie wyświetla pozycję głowy. Po zwolnieniu drążka podgląd wskazuje brak żądania. Przyjęta do demonstracji skala −30° → 100, 0° → 400, +30° → 1300 odzwierciedla zakres i pozycję domową biblioteki. Kalibracja fizyczna pozostaje nieznana.

Wartość `operator_ready: true` w danych przykładowych służy wyłącznie do sprawdzenia wymaganego formatu. Nie stanowi zgody na sterowanie. Przykład `202 queued` oznacza przyjęcie do kolejki. Nie potwierdza wykonania ani zatrzymania. Podgląd nie ustanawia rezerwacji, nie otwiera kamery, nie wywołuje klienta HTTP i nie uruchamia kolejki poleceń.

Uruchom w katalogu XR `node --experimental-strip-types --test tests/web/loona-fixture.test.ts`. Test korzysta z kodu klienta sąsiedniego modułu, podstawia lokalne odpowiedzi zamiast sieci, sprawdza ścieżki, treści i odpowiedzi oraz odmowę przepuszczenia tych żądań przez reguły podglądu XR. Wymaga kodu sąsiedniego modułu w układzie używanym w CI.

## Przed testem obrazu

Faza 4B wymaga oddzielnego uzgodnienia dostępu do sprzętu. Zakres tej próby może objąć sam obraz. Zmiana rezerwacji lub wznowienie pilota mogą wpłynąć na autonomię urządzenia. Przed ewentualnym sterowaniem trzeba osobno rozstrzygnąć różnice między torem a impulsami sprzętowymi oraz zapewnić zatrzymanie po stronie odbiornika.
