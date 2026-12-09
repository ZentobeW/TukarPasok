"""FastAPI application entrypoint for TukarPasok v2."""

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes import router
from app.config import settings
from app.db.connection import close_pool


@asynccontextmanager
async def lifespan(_app: FastAPI):
    yield
    close_pool()


app = FastAPI(
    title="TukarPasok v2 API",
    description=(
        "Neuro-Symbolic B2B Digital E-Procurement & FX-Shock Supply-Network Agent "
        "(Tech League 2026, GDGoC IPB University)"
    ),
    version="0.2.0",
    lifespan=lifespan,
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
