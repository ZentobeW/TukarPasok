"""Applies database/schema.sql and database/seed.sql to PostgreSQL or Supabase.

Usage:
  backend/.venv/Scripts/python backend/scripts/init_db.py
"""

from __future__ import annotations

from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "backend"))

import psycopg  # noqa: E402

from app.config import settings  # noqa: E402
from app.db.connection import is_supabase_url, normalize_database_url  # noqa: E402


def main() -> int:
    schema_path = ROOT / "database" / "schema.sql"
    seed_path = ROOT / "database" / "seed.sql"

    conninfo = normalize_database_url(settings.database_url)
    provider = "Supabase PostgreSQL" if is_supabase_url(conninfo) else "PostgreSQL"
    print(f"Connecting to {provider}...")

    try:
        with psycopg.connect(conninfo, autocommit=True, prepare_threshold=None, connect_timeout=10) as conn:
            with conn.cursor() as cur:
                print(f"Applying {schema_path.name} (tables, indexes, HITL trigger, RLS)...")
                cur.execute(schema_path.read_text(encoding="utf-8"))
                print(f"Applying {seed_path.name} (synthetic Java BOMs & domestic mills)...")
                cur.execute(seed_path.read_text(encoding="utf-8"))

                cur.execute("select count(*) from public.boms")
                boms = cur.fetchone()[0]
                cur.execute("select count(*) from public.domestic_suppliers")
                mills = cur.fetchone()[0]
                cur.execute(
                    """
                    select count(*) from pg_tables
                    where schemaname = 'public' and rowsecurity = true
                    """
                )
                rls_tables = cur.fetchone()[0]
        print(f"Done! Seeded {boms} BOMs, {mills} domestic mills, RLS enabled on {rls_tables} tables.")
        return 0
    except Exception as exc:
        print(f"Database initialization failed: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
