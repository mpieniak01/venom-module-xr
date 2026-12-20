# XR 5M–5O — obraz z Loony i wirtualne sterowanie na PC

Próba z 20 grudnia 2026 w głównym Venomie. Chromium uruchomił emulator Quest 3
na stronie `/xr`. Źródłem obrazu była fizyczna kamera Loony. Wejścia obu Touch
pochodziły z emulatora. Odpowiedzi na polecenia ruchu pochodziły z profilu
testowego w pamięci. Przeglądarka miała dostęp do obrazu, telemetrii XR
i nadzoru wirtualnego. Lista dozwolonych żądań blokowała sterowanie sprzętem.

## 5M — stan i funkcje

Przed rezerwacją poprzedni zapis miał ponad dwie godziny. Po odświeżeniu
stanu operacja `read-state` zakończyła się po 1,22 s. Raport zawierał
100% baterii, a po teście 98%. Działające API podało wiek całego stanu,
bez osobnego wieku baterii. Zgłoszone funkcje obejmowały wideo, cztery
kierunki oraz zakres głowy 100–1300 z pozycją bazową 400.

Pasywną kontrolę można powtórzyć w katalogu modułu poleceniem
`node scripts/loona-state.mjs --read-only`. Wykonuje wyłącznie GET
statusu, rezerwacji i funkcji. Brak danych, nieprawidłowy czas lub stan
starszy niż 60 s oznaczają kod wyjścia 1. Bez `battery_age_seconds`
świeżość baterii pozostaje niepotwierdzona. Ten próg służy wyłącznie
diagnostyce. Skrypt nie wysyła żądania odświeżenia ani nie rezerwuje pilota.

## 5N — podgląd poleceń

W emulatorze na PC po włączeniu kamery zaznaczyć „Test zabezpieczeń · kamera Loony · API demo”.
Panel pokazuje wynik istniejącego nadzoru i przykładową odpowiedź API dla
profilu Loony. W/S odpowiada za przód i tył, strzałki w bok za skręt,
a góra i dół za głowę na postoju. U to gaz, Q to hamulec, B to STOP.
Przy jednoczesnym wychyleniu obu drążków w przód i w prawo priorytet miał przód.

Po osobnym uzgodnieniu użycia sprzętu, z aktywnym pilotem i wysłanym STOP,
uruchomić `node scripts/test-live.mjs --camera-only --shadow`.
Skrypt sprawdza rezerwację i brak aktywnej kamery przed startem.
Wykonuje jedną próbę otwarcia. Przy HTTP 409 kończy pracę bez odnawiania pilota.
Po zakończeniu zamyka podgląd i sprawdza generację rezerwacji i stan STOP.

Sesja `14e5f9f8-c72b-42e2-b1ee-50c06bf52f1e` trwała 8,029 s.
Kamera odpowiedziała HTTP 202. Telemetria zapisała 158 klatek 800 × 600,
115 próbek z nowym obrazem i oboma Touch oraz 11 próbek z oboma drążkami
wychylonymi podczas ruchu wirtualnego. Dziewięć kroków obejmowało położenie
neutralne, oba drążki, hamulec, chwyty, spusty, kliknięcia drążków,
przyciski literowe i wznowienie. Wyjście przez X potwierdził końcowy zapis
`/xr/telemetry`. Lokalny raport znajduje się w katalogu stanu XR pod
`tests/2026-12-20T16-29-28.221Z.json`.

## 5O — zakłócenia w przeglądarce

| Bodziec | Czas do widocznego STOP w emulatorze |
| --- | ---: |
| Zamrożenie licznika klatek dla nadzoru | 349 ms |
| Utrata prawego Touch | 68 ms |
| Utrata sygnału połączenia dla nadzoru | 74 ms |
| Pauza odtwarzacza wideo | 50 ms |

Czasy obejmują obsługę zdarzeń w Playwright i odczyt komunikatu z panelu.
Każdy wynik pochodzi z jednej próby. Po każdym zakłóceniu wyświetlono
symulowane `/stop`. Po powrocie sygnału i pięciu klatkach przy wciśniętym
gazie nadal obowiązywała blokada. Zwolnienie spustu i wycentrowanie drążków
przywracało gotowość. Końcowa próba nowego ruchu wirtualnego przeszła.

Od rezerwacji w logu backendu wystąpiło jedno żądanie rezerwacji i jedno
żądanie STOP. Pozostałe wywołania Loony dotyczyły mediów i odczytów.
Po zamknięciu kamery pilot nadal był zarezerwowany w generacji 13
ze stanem `stop_sent`. To potwierdzenie wysłania STOP. Próba nie mierzyła
hamowania sprzętu ani rzeczywistej utraty łączności z robotem.

## Dalej

Pozostają natywny WebXR na Queście po obsłużeniu dialogu Guardiana,
pełna próba fizycznych Touch z powrotem po uśpieniu i ponowna ocena
[5G](phase-5d6-5g.md). Próba ruchu sprzętu wymaga odrębnej decyzji.
