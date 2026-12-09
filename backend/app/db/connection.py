"""Supabase-compatible PostgreSQL connection pool (psycopg v3 + psycopg_pool).

Important Supabase Pooler Compatibility:
- Sets `prepare_threshold=None` so PgBouncer Transaction Pooler (port 6543)
  never fails on named prepared statements.
- Automatically appends `sslmode=require` when connecting to *.supabase.co
  or *.supabase.com if sslmode is not already specified.
"""

from __future__ import annotations

from contextlib import contextmanager
from typing import Any, Iterator
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from psycopg import connect as pg_connect
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

from app.config import settings

_pool: ConnectionPool | None = None


def normalize_database_url(raw_url: str) -> str:
    """Ensures Supabase URLs include sslmode=require without mutating credentials."""
    url = raw_url.strip()
    if not url:
        return url
    parts = urlsplit(url)
    host = (parts.hostname or "").lower()
    is_supabase = host.endswith(".supabase.co") or host.endswith(".supabase.com")
    if not is_supabase:
        return url
    query = dict(parse_qsl(parts.query, keep_blank_values=True))
    if "sslmode" not in query:
        query["sslmode"] = "require"
    return urlunsplit((parts.scheme, parts.netloc, parts.path, urlencode(query), parts.fragment))


def is_supabase_url(raw_url: str) -> bool:
    host = (urlsplit(raw_url.strip()).hostname or "").lower()
    return host.endswith(".supabase.co") or host.endswith(".supabase.com")


def get_pool() -> ConnectionPool:
    global _pool
    if _pool is None:
        conninfo = normalize_database_url(settings.database_url)
        _pool = ConnectionPool(
            conninfo=conninfo,
            min_size=0,
            max_size=8,
            open=True,
            timeout=6.0,
            kwargs={
                "row_factory": dict_row,
                "prepare_threshold": None,
                "connect_timeout": 5,
            },
        )
    return _pool


def close_pool() -> None:
    global _pool
    if _pool is not None:
        _pool.close()
        _pool = None


@contextmanager
def get_conn() -> Iterator[Any]:
    pool = get_pool()
    with pool.connection() as conn:
        yield conn


def check_db_health() -> dict[str, Any]:
    """Verifies PostgreSQL/Supabase reachability and checks if schema tables exist."""
    conninfo = normalize_database_url(settings.database_url)
    provider = "supabase" if is_supabase_url(conninfo) else "postgresql"
    try:
        with pg_connect(
            conninfo,
            row_factory=dict_row,
            prepare_threshold=None,
            connect_timeout=3,
        ) as conn:
            with conn.cursor() as cur:
                cur.execute("select current_database() as db_name, version() as pg_version")
                meta = cur.fetchone() or {}
                cur.execute(
                    """
                    select count(*)::int as table_count
                    from information_schema.tables
                    where table_schema = 'public'
                      and table_name in (
                        'boms', 'bom_items', 'domestic_suppliers', 'fx_snapshots',
                        'procurement_runs', 'allocation_plans', 'agent_trace_steps',
                        'rfq_dispatches', 'approver_policies'
                      )
                    """
                )
                tbl = cur.fetchone() or {"table_count": 0}
                bom_count = 0
                if tbl["table_count"] == 9:
                    cur.execute("select count(*)::int as c from public.boms")
                    bom_count = (cur.fetchone() or {"c": 0})["c"]
        return {
            "connected": True,
            "provider": provider,
            "schema_ready": tbl["table_count"] == 9,
            "tables_found": tbl["table_count"],
            "seeded_boms": bom_count,
            "database": meta.get("db_name"),
        }
    except Exception as exc:
        return {
            "connected": False,
            "provider": provider,
            "schema_ready": False,
            "tables_found": 0,
            "seeded_boms": 0,
            "error": str(exc).splitlines()[0][:240],
        }
