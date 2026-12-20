# 5B. Ważność ruchu i niezależny STOP

Jazda z XR pozostaje wyłączona. Zmiany dotyczą istniejącego pilota w SDK Loona-Robot i jego klientów. Symulator XR buduje przykładowe żądania z fikcyjnym tokenem. Nie pobiera zgody z urządzenia i nie wysyła żądań ruchu.

## Kontrakt pilota

- `GET /status` wydaje jednorazowy `movement_token` w aktywnej sesji gotowej do przyjęcia kierunku. Odpowiedź ma `Cache-Control: no-store`. Pilot pamięta do 32 ostatnich zgód, najwyżej przez 1,5 s. Limit uwzględnia odpytywanie paneli co 500–550 ms. Token określa świeżość i sesję. Nie identyfikuje człowieka.
- `POST /movements` wymaga kierunku, potwierdzenia gotowości i tokenu. Blok `/program/direction` przekazuje token pobrany przez panel oraz identyfikator kroku. Brak wymaganego pola daje 422. Wygasła, zużyta lub obca zgoda daje 409. Nie ponawiamy ruchu po utracie odpowiedzi.
- Przyjęcie ruchu, STOP lub zamknięcie unieważnia wszystkie wcześniejsze zgody. Pilot sprawdza sesję i termin ponownie przed pierwszą próbką. Obowiązuje wcześniejszy z dwóch terminów — koniec ważności tokenu i 350 ms od wejścia do `Pilot.submit`. Drugi limit nie obejmuje czasu w sieci przed zgłoszeniem do SDK. Odświeżanie rezerwacji nie wydłuża żadnego z terminów.
- Przycisk STOP może wyprzedzić zaległe żądanie kierunku. Odrębny wątek czeka do końca profilu lub na STOP albo zamknięcie. Współdzieli z pętlą pilota jedną próbę zatrzymania i istniejące połączenie. Po STOP pozostałe próbki skrętu są odrzucane. Błąd zatrzymania ustawia stan `unknown` i blokuje kolejne impulsy w tej sesji.
- Zakres obejmuje cztery kierunki kół. Pozy, pokazy, programy Blockly i ruch autonomiczny pozostają poza tym mechanizmem.

## Pomiar offline

W Ubuntu-Venom uruchomiono po trzy impulsy każdego rodzaju z atrapą transportu. Każde pierwsze wywołanie odbioru spało przez 900 ms. Zegar monotoniczny mierzył odstęp od pierwszego wywołania ruchu do wywołania prędkości zero. We wszystkich 12 próbach wystąpił jeden zapis ruchu i jeden zapis STOP przed powrotem z odbioru.

| Kierunek | Plan | Mediana | Zakres |
|---|---:|---:|---:|
| Przód | 300 ms | 299,94 ms | 299,89–299,96 ms |
| Tył | 300 ms | 299,92 ms | 299,84–299,94 ms |
| Prawo | 702 ms | 701,86 ms | 701,86–701,92 ms |
| Lewo | 816 ms | 815,96 ms | 815,91–815,97 ms |

Termin jest ustalany przed pierwszym zapisem, stąd nieznacznie krótsze odstępy. To mała próba w jednym środowisku. Nie mierzy czasu hamowania ani dostarczenia ramki. [Testy regresji](../tests/test_safety_5a.py) dodatkowo sprawdzają zamrożony odbiór, błędy STOP, powtórki, zmianę sesji i komendę sprzed 35 s. Testy SDK obejmują też atrapę oczekiwania TLS i awarię startu wątku.

## Granice i następne kroki

Nadzór pracuje w procesie SDK. Utrata łączności, zawieszenie całego procesu lub zablokowany zapis TLS mogą uniemożliwić dostarczenie STOP. Stan `stop_sent` opisuje wysyłkę. Brakuje niezależnego potwierdzenia fizycznego postoju. Zmiany wymagają wspólnego wydania SDK oraz klientów. Stare API nie zapewnia tych właściwości.

**5C** obejmuje automatyczną matrycę awarii od wejścia XR po atrapę pilota, w tym odwróconą kolejność żądań, utratę odpowiedzi, powrót do neutralnego wejścia i ponowne uzbrojenie. **5D** obejmuje próbę w goglach z obrazem i kontrolerami po uzgodnieniu dostępu do kamery. Ruch sprzętowy wymaga osobnej decyzji.
