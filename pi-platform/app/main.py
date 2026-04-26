from __future__ import annotations

from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app.bootstrap import initialize_app_state
from app.db import Base, engine
from app.routes import router
from app.services.mic_worker import MicWorker
from app.services.sensor_worker import SensorWorker


@asynccontextmanager
async def lifespan(app: FastAPI):
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    await initialize_app_state()
    sensor_worker = SensorWorker()
    mic_worker = MicWorker()
    sensor_worker.start()
    mic_worker.start()
    app.state.sensor_worker = sensor_worker
    app.state.mic_worker = mic_worker
    yield
    sensor_worker.stop()
    mic_worker.stop()
    sensor_worker.join(timeout=2.0)
    mic_worker.join(timeout=2.0)


app = FastAPI(title="Morgan@Home", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.include_router(router)

static_dir = Path(__file__).resolve().parent / "static"
if static_dir.is_dir():

    @app.get("/")
    async def root_index():
        index = static_dir / "index.html"
        if not index.is_file():
            raise HTTPException(status_code=404, detail="UI bundle missing")
        return FileResponse(index)

    assets_dir = static_dir / "assets"
    if assets_dir.is_dir():
        app.mount("/assets", StaticFiles(directory=assets_dir), name="assets")

    @app.get("/{full_path:path}")
    async def spa(full_path: str):
        if full_path.startswith("api"):
            raise HTTPException(status_code=404, detail="Not found")
        candidate = static_dir / full_path
        if candidate.is_file():
            return FileResponse(candidate)
        index = static_dir / "index.html"
        if not index.is_file():
            raise HTTPException(status_code=404, detail="UI bundle missing")
        return FileResponse(index)
