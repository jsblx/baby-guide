"""The one baby profile. Every field is optional."""

from dataclasses import dataclass
from datetime import date
from typing import Optional

from app.ages import current_age


@dataclass(frozen=True)
class Profile:
    name: str = ""
    birth_date: Optional[date] = None
    due_date: Optional[date] = None

    def age(self, today=None):
        return current_age(self.birth_date, self.due_date, today or date.today())


def _to_date(text):
    return date.fromisoformat(text) if text else None


def load_profile(conn):
    row = conn.execute(
        "SELECT name, birth_date, due_date FROM profile WHERE id = 1"
    ).fetchone()
    if row is None:
        return Profile()
    return Profile(row["name"], _to_date(row["birth_date"]), _to_date(row["due_date"]))


def save_profile(conn, profile):
    conn.execute(
        "INSERT OR REPLACE INTO profile (id, name, birth_date, due_date)"
        " VALUES (1, ?, ?, ?)",
        (
            profile.name,
            profile.birth_date.isoformat() if profile.birth_date else None,
            profile.due_date.isoformat() if profile.due_date else None,
        ),
    )
