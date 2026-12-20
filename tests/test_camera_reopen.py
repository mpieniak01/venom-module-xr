"""Exercise the optional Loona pilot and its HTTP contract entirely in-process."""

from unittest.mock import Mock

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient


@pytest.mark.parametrize("stopped", [False, True], ids=["awaiting-stop", "already-stopped"])
def test_camera_reopen_depends_on_remote_stop_even_when_status_looks_idle(stopped):
    pytest.importorskip("loona_robot", reason="Requires the optional Loona pilot SDK")
    from loona_robot.controller import PILOT_MODE, Pilot
    from loona_robot.http import create_router

    # No host, worker, transport, or real media session.
    pilot = Pilot(None)
    pilot.phase = "active"
    pilot.mode = PILOT_MODE
    media = Mock(stopped=stopped)
    pilot.media = media
    pilot.close_media("offline test")

    prefix = "/api/loona/v1"
    app = FastAPI()
    app.include_router(
        create_router(pilot, prefix=prefix, setup_enabled=False, passive_status=True)
    )
    with TestClient(app) as client:
        status = client.get(f"{prefix}/status").json()
        assert status["media"] is None
        assert status["busy"] is False
        response = client.post(f"{prefix}/media")

    assert pilot.worker is None
    if stopped:
        assert response.status_code == 202
        assert response.json()["state"] == "queued"
        assert response.json()["action"] == "media-open"
        media.send_session.assert_not_called()
    else:
        assert response.status_code == 409
        assert "nie potwierdziła" in response.json()["detail"]
        assert pilot.media_request is None
        assert pilot.media_stopping is media
        media.send_session.assert_called_once()
