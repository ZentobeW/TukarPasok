"""Demo personas for separation of duties.

The competition demo has no login, so the browser picks a persona (OPERATOR or
APPROVER). The server owns each persona's identity: the client sends only the
role, never a free-text name, so it cannot pose as someone else. In production
these identities would come from Supabase Auth instead of this table.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

UserRole = Literal["OPERATOR", "APPROVER"]


@dataclass(frozen=True)
class Persona:
    role: UserRole
    name: str


PERSONAS: dict[str, Persona] = {
    "OPERATOR": Persona(role="OPERATOR", name="Rina Wulandari (PPIC Staff)"),
    "APPROVER": Persona(role="APPROVER", name="Budi Santoso (Procurement Manager)"),
}


def persona_for(role: UserRole) -> Persona:
    return PERSONAS[role]
