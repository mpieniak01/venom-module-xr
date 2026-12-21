import subprocess

from scripts.quest_usb_watch import mounted_mode, read_state, state_of


def test_usb_uses_actual_power_state_only():
    for device, expected in (
        ("HEADSET_MOUNTED", "mounted"),
        ("HEADSET_UNMOUNTED", "unmounted"),
        ("STANDBY", "standby"),
        ("WAITING_FOR_SLEEP_MSG", "unknown"),
    ):
        dump = f"Virtual proximity state: DISABLED\r\nState: {device}\r\nEvent log:\n  transition to HEADSET_MOUNTED"
        assert state_of(dump) == expected
        assert state_of(dump.replace("DISABLED", "CLOSE")) == "override"
    assert state_of("State: HEADSET_MOUNTED") == "unknown"
    assert read_state("/no/such/adb", "fixture") == "unavailable"


def test_quest_mode_uses_top_activity_only():
    link = "ActivityRecord{103 u0 com.oculus.xrstreamingclient/.MainActivity t10}"
    browser = "ActivityRecord{555 u0 com.oculus.browser/.BrowserActivity t31}"
    assert (
        mounted_mode(f"  ResumedActivity: {link}\r\n  ResumedActivity: {browser}")
        == "link"
    )
    assert (
        mounted_mode(f"mResumedActivity: {link}\ntopResumedActivity={browser}")
        == "browser"
    )
    assert (
        mounted_mode(f"ResumedActivity: {browser}\nmTopResumedActivity: {link}")
        == "link"
    )
    assert (
        mounted_mode(f"ResumedActivity: other/.Main\nResumedActivity: {link}")
        == "mounted"
    )
    assert mounted_mode(f"History: {link}\nLastResumedActivity: {link}") == "mounted"
    assert (
        mounted_mode("ResumedActivity: com.oculus.browser.other/.MainActivity")
        == "mounted"
    )
    assert (
        mounted_mode("ResumedActivity: com.oculus.xrstreamingclient/.MainActivityExtra")
        == "mounted"
    )
    assert mounted_mode("ResumedActivity: null") == "mounted"


def test_foreground_probe_requires_mount_and_retains_power_on_timeout(
    monkeypatch, capsys
):
    calls = []
    power = "HEADSET_UNMOUNTED"

    def fake_adb(args, **kwargs):
        assert args[:5] == ["fixture-adb", "-s", "fixture", "shell", "dumpsys"]
        calls.append(args[5:])
        if args[5:] == ["vrpowermanager"]:
            return f"Virtual proximity state: DISABLED\nState: {power}"
        if calls.count(["activity", "activities"]) == 1:
            return (
                "ResumedActivity: com.oculus.xrstreamingclient/.MainActivity\nprivate"
            )
        raise subprocess.TimeoutExpired(args, 4)

    monkeypatch.setattr(subprocess, "check_output", fake_adb)
    assert read_state("fixture-adb", "fixture") == "unmounted"
    assert calls == [["vrpowermanager"]]
    power = "HEADSET_MOUNTED"
    assert read_state("fixture-adb", "fixture") == "link"
    assert calls[-1] == ["activity", "activities"]
    assert read_state("fixture-adb", "fixture") == "mounted"
    assert capsys.readouterr() == ("", "")
