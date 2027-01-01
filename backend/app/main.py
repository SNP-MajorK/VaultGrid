import os

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from . import __version__
from .config import UPLOAD_DIR
from .routers import backup, dashboard, export, furniture, images, items, locations, search, slots, tags, vault_import

app = FastAPI(title="VaultGrid API", version=__version__, docs_url="/api/docs", openapi_url="/api/openapi.json")

app.add_middleware(
    CORSMiddleware,
    # Nur für lokale Entwicklung ohne Nginx-Proxy (Vite-Dev-Server)
    allow_origins=["http://localhost:9050", "http://127.0.0.1:9050"],
    allow_methods=["*"],
    allow_headers=["*"],
)

API = "/api/v1"
app.include_router(locations.router, prefix=f"{API}/locations", tags=["locations"])
app.include_router(furniture.router, prefix=f"{API}/furniture", tags=["furniture"])
app.include_router(slots.router, prefix=f"{API}/slots", tags=["slots"])
app.include_router(items.router, prefix=f"{API}/items", tags=["items"])
app.include_router(tags.router, prefix=f"{API}/tags", tags=["tags"])
app.include_router(images.router, prefix=f"{API}/images", tags=["images"])
app.include_router(search.router, prefix=f"{API}", tags=["search"])
app.include_router(export.router, prefix=f"{API}", tags=["export"])
app.include_router(vault_import.router, prefix=f"{API}/import", tags=["import"])
app.include_router(dashboard.router, prefix=API, tags=["dashboard"])
app.include_router(backup.router, prefix=API, tags=["backup"])


@app.on_event("startup")
async def _startup() -> None:
    os.makedirs(os.path.join(UPLOAD_DIR, "originals"), exist_ok=True)
    os.makedirs(os.path.join(UPLOAD_DIR, "thumbs"), exist_ok=True)
    # NAS-Auto-Backup-Scheduler (laeuft erst, wenn in den Einstellungen aktiviert)
    app.state.backup_task = backup.start_scheduler()


@app.on_event("shutdown")
async def _shutdown() -> None:
    task = getattr(app.state, "backup_task", None)
    if task is not None:
        task.cancel()


@app.get("/api/health")
def health() -> dict:
    return {"status": "ok", "app": "vaultgrid", "version": __version__}
