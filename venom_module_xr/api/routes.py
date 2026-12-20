"""Read-only module metadata. Device capabilities are checked in the browser."""

from fastapi import APIRouter

router = APIRouter(prefix="/api/xr/v1", tags=["XR"])


@router.get("/status")
def status() -> dict[str, str]:
    return {"module_id": "xr", "mode": "diagnostics"}
