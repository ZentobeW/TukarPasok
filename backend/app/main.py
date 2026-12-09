"""FastAPI application entrypoint for TukarPasok v2."""

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes import router
from app.config import settings

app = FastAPI(
    title="TukarPasok v2 API",
    description=(
        "Neuro-Symbolic B2B Digital E-Procurement & FX-Shock Supply-Network Agent "
        "(Tech League 2026 — GDGoC IPB University)"
    ),
    version="0.1.0",
)

origins = [o.strip() for o in settings.backend_cors_origins.split(",") if o.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(router)
