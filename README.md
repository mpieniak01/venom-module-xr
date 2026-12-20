# Venom XR

Opcjonalny moduł Venoma dla gogli XR. Pierwszym urządzeniem testowym jest Meta Quest 3.

## Zakres 0.1.0

- GET `/api/xr/v1/status` zwraca tryb pracy modułu. Odpowiedź nie potwierdza obecności gogli.
- Strona `/xr` po wybraniu **Test WebXR** sprawdza bezpieczny kontekst, WebRTC i dostępność sesji VR oraz AR w bieżącej przeglądarce. ✓ oznacza obsługę, ✗ brak obsługi, — brak API, ? błąd zapytania.
- Test nie otwiera sesji immersyjnej, kamer ani mikrofonu. Nie wysyła poleceń do robotów.

## Integracja

Klonuj repozytorium do `modules/venom-module-xr` w katalogu Venoma. Zachowaj osobną historię Git.
Aby włączyć moduł, dopisz `manifest:/pełna/ścieżka/modules/venom-module-xr/module.json` do istniejącej listy `API_OPTIONAL_MODULES`, ustaw `NEXT_PUBLIC_FEATURE_XR=true` i odśwież nawigację modułów zgodnie z instrukcją hosta. Zastosuj profil przy planowanym uruchomieniu Venoma. WebXR wymaga bezpiecznego kontekstu przeglądarki.

## Rozwój

Uruchom w katalogu modułu w środowisku Python 3.13+ z FastAPI, pytest i httpx.

```sh
python -m pytest -q tests
```

W katalogu Venoma sprawdź kontrakt modułu.

```sh
.venv/bin/python scripts/check_optional_modules_contracts.py --manifest modules/venom-module-xr/module.json
```

Kolejne prace prowadź na krótkich gałęziach w tym repozytorium. Najpierw sprawdź odczyt kontrolerów i ruchu głowy w symulacji. Rezerwacja, STOP i obsługa sprzętu pozostają w module robota. Testy automatyczne nie mogą wymagać fizycznego urządzenia.
