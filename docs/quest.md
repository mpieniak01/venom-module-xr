# Venom XR from the Quest library

[Polska instrukcja](#uruchamianie-na-queście) · [XR controls](../README.md)

## Daily use

1. Keep the PC signed in and Venom running with XR enabled. Connect Quest to the same private Wi-Fi network. The headset does not need a USB cable for normal use.
2. Open **Library → Unknown sources → Venom XR** (`pl.venom.xr`). Look under the library's filter for sideloaded apps. The first screen is a robot picker. Launching the app alone does not open a robot connection.
3. For Rider select **Rider-Pi · wejdź do VR**. For Loona select **Loona · otwórz kamerę**, then **Steruj Looną w VR** when the preview is ready. Allow immersive VR if Quest prompts. Until immersive mode opens, the sticks interact with the browser.
4. Check the left and right controllers and wait for **Gotowy** with sticks centered and triggers released. Right trigger applies throttle, left trigger brakes, B stops, X exits. Disconnecting the cable is independent of robot control.

## Uruchamianie na Queście

1. Zostaw włączony komputer z zalogowanym użytkownikiem, uruchomionym Venomem i aktywnym modułem XR. Połącz gogle z tą samą prywatną siecią Wi-Fi. Kabel USB służy do instalacji, aktualizacji i diagnostyki.
2. W bibliotece aplikacji wybierz filtr **Nieznane źródła** i **Venom XR** (`pl.venom.xr`). Wybór robota otworzy się w przeglądarce Meta. Samo otwarcie aplikacji nie łączy się z robotami.
3. Wskaż przednim spustem **Rider-Pi · wejdź do VR** lub **Loona · otwórz kamerę**. Przy Loonie poczekaj na podgląd i wybierz **Steruj Looną w VR**. Jeżeli Quest wyświetli systemowe pytanie o wejście do VR, zaakceptuj je. Dopiero w VR drążki sterują robotem.
4. Sprawdź obie strony HUD, puść spusty i wycentruj drążki. Po „Gotowy” prawy spust to gaz, lewy to hamulec. B zatrzymuje, X kończy sesję. [Pełna mapa](../README_PL.md).
5. Po długiej przerwie uruchom Venom XR ponownie z biblioteki. Stara karta może mieć wygasłą sesję. Przy „Brak połączenia” sprawdź Wi-Fi i działanie Venoma, następnie wybierz **Spróbuj ponownie**.

## How it works

The sideloaded Android launcher uses the headset's Meta browser to render immersive WebXR. It packages the same XRPanel React component and scene as the Venom web module. The UI starts without loading the desktop shell, a dev server websocket or the PC emulator. The Android service checks the Venom XR status endpoint over HTTPS, then opens a single-use link on headset loopback. A fixed local origin keeps browser permissions stable across launches. The app does not set browser permissions.

Only the app trusts the supplied public Caddy CA for its HTTPS connection to the configured private IPv4 address. Certificate and IP verification stay enabled. The relay binds to 127.0.0.1:39463 on the headset, allows only XR routes and the robot endpoints used by the panel, requires a session cookie and checks same-origin writes. It stops after about ten minutes without authenticated API requests. The headset's browser handles Loona WebRTC media. The PC must still run Venom and its HTTPS service.

## Installation and maintenance

The Windows setup uses Node, Python with pythonw, the Android SDK and a signed-in private Wi-Fi profile. Reserve both addresses in DHCP. On this installation the PC uses 192.168.1.179 and Quest uses 192.168.1.34. The Windows relay listens on the PC Wi-Fi address on TCP 3443 for the configured Quest IP and passes TLS to Caddy on 127.0.0.1:3443. An existing Windows portproxy can own the same listener instead and has its own access rules. The installer does not change Windows Firewall or portproxy.

Copy the two script pairs from `scripts/` to a Windows directory before running them in PowerShell. Use the actual IPs and headset serial. The optional USB helper restores only the authorized headset's port 3300 on connection. The Wi-Fi APK does not use it.

```powershell
.\quest_wifi.ps1 -WifiAddress 192.168.1.179 -QuestAddress 192.168.1.34
.\install_quest_usb.ps1 -Serial YOUR_QUEST_SERIAL -Start
```

If only the Quest IP changes, rerun the Wi-Fi installer with the new Quest address. If the PC address changes, also update the Caddy site and build the APK with the new PC address. The same applies to rebuilding after replacing the Caddy CA or changing the bundled XR client. To remove the startup helpers use `quest_wifi.ps1 -Remove` and `install_quest_usb.ps1 -Uninstall`. Removing the helpers leaves the APK installed.

### Building on Ubuntu-Venom in WSL

Use a JDK with the compiler module and keytool, Windows Android SDK platform 35 and build-tools 35.0.1, the module's frontend dependencies from CI and the sibling Loona module. The default SDK location comes from Windows LOCALAPPDATA. Set ANDROID_SDK_ROOT to a WSL path to override it. Run from the XR repository.

```bash
VENOM_WIFI_ADDRESS=192.168.1.179 ../../.venv/bin/python quest/build.py
node tests/web/rider-device-mock.mjs --apk
node tests/web/quest-modes.mjs
node --test tests/web/quest-wifi.test.mjs
../../.venv/bin/python -m pytest -q tests/test_quest_usb_restore.py
mkdir -p build/quest/tests
java -m jdk.compiler/com.sun.tools.javac.Main -d build/quest/tests quest/src/Relay.java quest/tests/RelayTest.java
java -cp build/quest/tests pl.venom.xr.RelayTest
```

The build embeds only the public root certificate from `~/.config/venom/https/data/caddy/pki/authorities/local/root.crt`. Keep the signing key and password under `~/.local/share/venom-xr/` private and backed up to retain upgrade compatibility. The APK fixture uses unzip and Playwright, intercepts every request and runs with emulated Touch. It never drives a robot.

Copy `build/quest/VenomXR.apk` to a local Windows directory. With the paired Quest connected for installation, run from that directory in PowerShell.

```powershell
$adb = "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe"
& $adb -s YOUR_QUEST_SERIAL install -r .\VenomXR.apk
& $adb -s YOUR_QUEST_SERIAL shell am start -W -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -p pl.venom.xr
```

The second command checks the same launcher intent without picking a robot. A successful launch, WebXR support and a connected controller are distinct observations. Only an immersive frame confirms rendering in VR.
