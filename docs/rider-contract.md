# Rider-Pi w XR — próba lokalna 3K / 4A

Punktem odniesienia jest moduł `venom-module-rider` w rewizji `41efc31d`.
Profil testowy odpowiada `DemoPi(simulate=True)`. W tym wariancie
`control_modes.in_place_turn_version` wynosi 1. Panel i serwis sprawdzają tę
funkcję osobno. Samo wykrycie modułu Rider nie potwierdza jej na urządzeniu.

## Od drążka do panelu

| Wejście XR | Intencja panelu | Ograniczenia |
| --- | --- | --- |
| Jazda w przód lub w tył | `move`, `hold`, `forward` lub `backward` | Kierunek wybiera profil. Wartości napędu i rampy określa Rider. |
| Obrót w miejscu | `move`, `hold`, `left` lub `right`, `turn_mode=in_place` | Wymaga wersji 1. Bez niej próba zwraca `in_place_turn_unsupported`. |
| Łuk lub głowa | Brak | Kontrakt obsługuje jeden kierunek. Zwykłe `left` i `right` mają osobne ustawienia. Wysokość i balans dotyczą korpusu. |
| Postój | Brak nowej intencji | Próbka nie utrzymuje poprzedniego gestu. |
| Jawny STOP | `action=stop` | Przykład globalnego STOP w danych testowych. W DemoPi STOP rozbraja i zmienia generację. |

W panelu `web-next/lib/hold-controller.ts` rozróżnia `pulse`, `hold` i `release`.
Zakończenie zwykłego przytrzymania wymaga `release` przypisanego do gestu.
Jest to inna operacja niż globalny STOP lub zakończenie pętli z kamerą.
XR prezentuje niezależne przykłady, bez zarządzania sesją lub odnawiania gestu.

## Granica integracji

- `web-next/lib/use-rider.ts` mapuje `MovementIntent` na `action=move`, `device_settings=true` i pola intencji. Panel używa `POST /api/v1/rider/control`. XR tworzy w pamięci wyłącznie część domenową przykładowego żądania.
- `venom_module_rider/api/routes.py` oraz `api/schemas.py` sprawdzają kształt żądania. `service.py` weryfikuje obsługę obrotu. Przykład odpowiedzi używa pól `confirmed`, `pending` i `ack` z `venom_module_rider/demo.py`. Status `executed` dotyczy wyłącznie zaślepki, z `physical_completion=not_applicable`.
- XR nie pobiera sesji, nie wybiera urządzenia w module Rider, nie uzbraja, nie otwiera kamery i nie wysyła żądań. Nie tworzy generacji, numerów sekwencji, czasu, TTL ani rewizji ustawień. W prawdziwym panelu powiązanie tych pól z aktualną sesją, właścicielem i zgodą operatora należy do istniejącego mechanizmu sterowania.
- Obraz panelu Rider korzysta z `/api/v1/rider/camera/{źródło}` lub MJPEG `/api/v1/rider/camera/stream/{źródło}`. Osobna próba 4B wymaga uzgodnienia źródła obrazu i urządzenia. Zmiana urządzenia w panelu może zatrzymać poprzednią sesję. Nie powinna następować automatycznie przy wyborze profilu XR.

## Sprawdzenie

W katalogu XR uruchom `node --experimental-strip-types --test tests/web/rider-fixture.test.ts`.
Przy sąsiednim repozytorium Rider test pobiera listę kierunków z jego `web-next/lib/model.ts`, odczytuje odpowiedzi funkcjami `commandAccepted` i `data` oraz przekazuje cztery przykłady ruchu oraz STOP do oryginalnego modelu Pydantic `Command`. W samodzielnym checkout XR ten test integracyjny jest pomijany. Sprawdza zgodność pól, bez wywoływania serwisu i bez sprawdzania uprawnień sprzętowych.
