"""FastAPI application entrypoint for TukarPasok v2."""

import asyncio
from contextlib import asynccontextmanager
import os

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes import router
from app.config import settings
from app.db.connection import close_pool
from app.services.telegram_sync import telegram_polling_loop


@asynccontextmanager
async def lifespan(_app: FastAPI):
    stop_event = asyncio.Event()
    poller_task: asyncio.Task[None] | None = None
    # Skip background polling on Vercel serverless (ephemeral containers);
    # production Vercel uses POST /api/webhooks/telegram + on-demand status sync.
    if settings.telegram_bot_token.strip() and not os.environ.get("VERCEL"):
        poller_task = asyncio.create_task(telegram_polling_loop(stop_event))
    try:
        yield
    finally:
        stop_event.set()
        if poller_task is not None:
            poller_task.cancel()
            try:
                await poller_task
            except asyncio.CancelledError:
                pass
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
    allow_origin_regex=r"^https://tukarpasok-web[a-z0-9-]*\.vercel\.app$",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(router)
