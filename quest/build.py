"""Build the local Quest launcher from WSL with the Windows Android SDK."""

import ipaddress
import os
import secrets
import shutil
import subprocess
import tempfile
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
OUT = HERE.parent / "build/quest"
HOME = Path.home()
KEYS = HOME / ".local/share/venom-xr"
CA = HOME / ".config/venom/https/data/caddy/pki/authorities/local/root.crt"


def run(*args, **kwargs):
    subprocess.run(args, check=True, **kwargs)


def windows(path):
    return subprocess.check_output(["wslpath", "-w", path], text=True).strip()


def sign(bt, work):
    KEYS.mkdir(mode=0o700, parents=True, exist_ok=True)
    key = KEYS / "quest.keystore"
    password = KEYS / "quest.pass"
    if not password.exists() and not key.exists():
        with password.open("x") as handle:
            handle.write(secrets.token_hex(32))
    env = dict(os.environ, XR_PASS=password.read_text().strip())
    if not key.exists():
        run(
            "keytool",
            "-genkeypair",
            "-alias",
            "venomxr",
            "-keystore",
            key,
            "-storepass:env",
            "XR_PASS",
            "-keyalg",
            "RSA",
            "-keysize",
            "3072",
            "-validity",
            "10000",
            "-dname",
            "CN=Venom XR",
            env=env,
        )
    signer = ["java", "-jar", bt / "lib/apksigner.jar"]
    apk = OUT / "VenomXR.apk"
    run(
        *signer,
        "sign",
        "--ks",
        key,
        "--ks-pass",
        "env:XR_PASS",
        "--out",
        apk,
        work / "aligned.apk",
        env=env,
    )
    run(*signer, "verify", "--verbose", apk)
    print(apk)


def build():
    os.umask(0o077)
    sdk = (
        Path(os.environ["ANDROID_SDK_ROOT"])
        if "ANDROID_SDK_ROOT" in os.environ
        else Path(
            subprocess.check_output(
                [
                    "wslpath",
                    "-u",
                    subprocess.check_output(
                        ["cmd.exe", "/c", "echo", "%LOCALAPPDATA%"],
                        text=True,
                        cwd="/mnt/c",
                    )
                    .strip()
                    .splitlines()[-1],
                ],
                text=True,
            ).strip()
        )
        / "Android/Sdk"
    )
    bt = sdk / "build-tools/35.0.1"
    android = sdk / "platforms/android-35/android.jar"
    ip = ipaddress.IPv4Address(os.environ.get("VENOM_WIFI_ADDRESS", "192.168.1.179"))
    if not ip.is_private or ip.is_loopback:
        raise ValueError("Set the private LAN IPv4 address of Venom")
    OUT.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=sdk.parent, prefix="venomxr-") as tmp:
        work = Path(tmp)
        shutil.copytree(HERE / "res", work / "res")
        shutil.copy(HERE / "AndroidManifest.xml", work)
        (work / "res/raw").mkdir()
        shutil.copy(CA, work / "res/raw/venom_ca.crt")
        assets = work / "assets"
        assets.mkdir()
        shutil.copy(HERE / "ui/index.html", assets)
        bundler = HERE.parent / "node_modules/.bin/esbuild"
        run(
            bundler,
            HERE / "ui/main.tsx",
            "--bundle",
            "--minify",
            "--jsx=automatic",
            "--target=chrome110",
            "--tsconfig=" + str(HERE.parent / "tsconfig.json"),
            "--outfile=" + str(assets / "panel.js"),
        )
        aapt = bt / "aapt2.exe"
        run(aapt, "compile", "--dir", "res", "-o", "res.zip", cwd=work)
        run(
            aapt,
            "link",
            "-I",
            windows(android),
            "--manifest",
            "AndroidManifest.xml",
            "-A",
            "assets",
            "-o",
            "base.apk",
            "--java",
            "gen",
            "res.zip",
            cwd=work,
        )
        site = work / "Site.java"
        site.write_text(
            "package pl.venom.xr; final class Site { static final String ORIGIN = "
            f'"https://{ip}:3443"; }}'
        )
        run(
            "java",
            "-m",
            "jdk.compiler/com.sun.tools.javac.Main",
            "-Xlint:-options",
            "-source",
            "8",
            "-target",
            "8",
            "-encoding",
            "UTF-8",
            "-classpath",
            android,
            "-d",
            work / "classes",
            site,
            work / "gen/pl/venom/xr/R.java",
            *sorted((HERE / "src").glob("*.java")),
        )
        with zipfile.ZipFile(work / "classes.jar", "w") as archive:
            for path in (work / "classes").rglob("*.class"):
                archive.write(path, path.relative_to(work / "classes"))
        run(
            "java",
            "-cp",
            bt / "lib/d8.jar",
            "com.android.tools.r8.D8",
            "--min-api",
            "29",
            "--lib",
            android,
            "--output",
            work,
            work / "classes.jar",
        )
        with zipfile.ZipFile(work / "base.apk", "a") as archive:
            archive.write(work / "classes.dex", "classes.dex")
        run(bt / "zipalign.exe", "-f", "4", "base.apk", "aligned.apk", cwd=work)
        sign(bt, work)


if __name__ == "__main__":
    build()
