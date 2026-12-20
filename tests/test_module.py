import json
from importlib import import_module
from pathlib import Path

from fastapi import FastAPI
from fastapi.testclient import TestClient


def test_manifest_and_read_only_api():
    root = Path(__file__).resolve().parents[1]
    manifest = json.loads((root / "module.json").read_text())
    assert manifest["module_id"] == "xr"
    assert manifest["enabled_by_default"] is False
    assert manifest["frontend"]["nav_path"] == "/xr"
    assert (root / "web-next/page.tsx").is_file()
    module, name = manifest["backend"]["router_import"].split(":")
    router = getattr(import_module(module), name)
    assert all(route.methods == {"GET"} for route in router.routes)
    app = FastAPI()
    app.include_router(router)
    with TestClient(app) as client:
        response = client.get("/api/xr/v1/status")
        assert response.status_code == 200
        assert response.json() == {"module_id": "xr", "mode": "diagnostics"}
