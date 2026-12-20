# Faza 5D.1 — automatyczny test Touch w Venom XR

W zakładce XR przy zamkniętej kamerze przycisk **Autotest offline** uruchamia lokalny tor WebRTC i dwa wirtualne Touch w IWER. Można go użyć w przeglądarce PC lub Questa. Wymaga działającego Venoma do nadzoru symulacji i zapisu telemetrii. Test sam steruje emulatorem, kończy sesję przez X i przywraca poprzednią obsługę WebXR. Esc przerywa próbę. Limit czasu sesji testowej wynosi 30 s. Niepełny wynik pozostaje widoczny jako liczba zaliczonych kroków.

Opcja **Test Touch na HUD** pojawia się po wybraniu toru treningowego lub otwarciu podglądu. Służy do prób z własnymi wejściami. Wskazówki są w dolnej części obrazu, a przyczyny STOP pozostają w stopce. Postęp jest też dostępny w diagnostyce PC i w podsumowaniu sesji. Zapis `trial.passed` oznacza liczbę potwierdzonych kroków. Autotest zawsze ma `trial.auto=true`, `emulated=true` i liczniki obrazu treningowego, także gdy działa w przeglądarce gogli.

## Co sprawdzamy

1. Oba Touch są śledzone, drążki wycentrowane, spusty zwolnione i symulator gotowy.
2. Przy aktywnym gazie lewy drążek jest wychylony do przodu, prawy w bok i trwa ruch wirtualny.
3. Lewy spust przy wciąż aktywnym gazie wywołuje STOP z powodu hamulca.
4. Po puszczeniu samego hamulca utrzymany gaz pozostaje zablokowany.
5. Powrót do stanu neutralnego przywraca gotowość.
6. WebXR przechodzi przez stan `hidden` i wraca do `visible`. Samo rozmycie obrazu nie wystarcza.
7. Po wznowieniu wymagane są oba Touch, nowe klatki i neutralne wejście.
8. Powtórzenie gazu i obu drążków z nowym obrazem potwierdza ponowne uzbrojenie.

[Ocena próby](../web-next/trial.ts) wymaga przynajmniej trzech próbek z nową klatką w każdym kroku wejściowym. Minimalne czasy to 800 ms dla kombinacji drążków, 600 ms dla blokady po zwolnieniu hamulca i 250 ms dla pozostałych wejść. Utrata gazu podczas sekwencji hamowania unieważnia tę sekwencję. Wymuszenie STOP przy ponownej próbie ruchu cofa test do stanu neutralnego. Automatyczne podawanie wejść działa wyłącznie w emulatorze na torze offline. Ruch sprzętowy jest wyłączony.

## Wyniki z 20 grudnia 2026 r.

Próby uruchomiono po USB w przeglądarce fizycznego Questa 3, w głównym Venomie pod `/xr?training=1`. Zestawienie pochodzi z końcowych rekordów sesji w lokalnej telemetrii.

| Początek UTC | Czas | Klatki | Oba Touch i obraz | Oba drążki w ruchu i obraz | W tym po powrocie | Wynik |
|---|---:|---:|---:|---:|---:|---:|
| 13:09:08 | 29,808 s | 114 | 99 | 32 | 16 | 8/8 |
| 13:10:53 | 9,982 s | 171 | 150 | 48 | 32 | 8/8 |
| 13:11:25 | 6,742 s | 106 | 95 | 32 | 16 | 8/8 |

Pierwsza próba obejmowała rzeczywiste uśpienie gogli przed pierwszym zaliczonym krokiem i wybudzenie przez ADB. W drugim przebiegu po wznowieniu dwukrotnie wygasła zgoda serwera. Test cofnął się z 7 do 6 i wymagał ponownego potwierdzenia neutralnego wejścia. W trzecim przebiegu nie było cofnięć. Wszystkie trzy sesje zakończyły się przez X. Tymczasowe przekierowanie USB zostało usunięte. Problem bezpośredniego dostępu Windows do portu 3300 opisany w [5D](phase-5d.md) pozostaje poza zakresem.

W osobnej próbie Chromium z zastępczym strumieniem kamery i wejściami IWER ręczny wariant HUD pokazał 8/8. Testy zniknięcia lewego i prawego kontrolera, zamrożenia obrazu oraz blokady po przywróceniu widoczności przeszły w środowisku testowym.

### Powtarzanie regresji w katalogu modułu

```sh
node_modules/.bin/tsc -p tsconfig.json
node --experimental-strip-types --test tests/web/*.test.*
node tests/web/immersive.mjs
node tests/web/quest-loss.mjs
```

Wyniki opisują wirtualne wejścia i symulowaną zmianę widoczności sesji. Nie potwierdzają ruchu fizycznych Touch ani powrotu po rzeczywistym uśpieniu z aktywnym gazem. Próby nie otwierały kamery Loony i nie zmieniają wyniku sprzętowego z fazy 5D.

Kolejny proponowany krok to automatyczny pomiar przerw w odpowiedziach nadzoru po wznowieniu XR z osobnymi czasami dla renderowania, wideo i potwierdzeń serwera. Pozostawiamy obecne progi STOP.
