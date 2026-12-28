"""The local SQLite database and its numbered migrations.

Each feature has its own migration folder and its own numbering, so work on two
features never competes for a number:

    app/migrations/0001_name.sql                  feature "core"
    app/screens/<screen>/migrations/0001_name.sql feature "<screen>"

Rules for a migration:

* Name it ``NNNN_short_name.sql``. Never edit or renumber one that has shipped;
  add the next number instead.
* Prefix a screen's table names with the screen's name (``memories_entry``).
  A screen may refer to core tables, not to another screen's tables, because
  only "core" is guaranteed to have run first.
* Do not write BEGIN or COMMIT: each file already runs in one transaction.
"""

import re
import sqlite3
from pathlib import Path

CORE_FEATURE = "core"
CORE_MIGRATIONS = Path(__file__).parent / "migrations"
_FILE_NAME = re.compile(r"^(\d{4})_[a-z0-9_]+\.sql$")


class MigrationError(Exception):
    pass


def connect(path):
    conn = sqlite3.connect(str(path), timeout=10)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def find_migrations(directory):
    """Return ``[(number, path)]`` for a migration folder, lowest number first."""
    directory = Path(directory)
    if not directory.is_dir():
        return []
    found = {}
    for path in sorted(directory.glob("*.sql")):
        match = _FILE_NAME.match(path.name)
        if not match:
            raise MigrationError(f"{path}: name it NNNN_short_name.sql")
        number = int(match.group(1))
        if number in found:
            raise MigrationError(
                f"{path} and {found[number].name} both use number {number:04d}"
            )
        found[number] = path
    return sorted(found.items())


def _statements(script):
    buffer = ""
    for piece in re.split(r"(;)", script):
        buffer += piece
        if piece == ";" and sqlite3.complete_statement(buffer):
            yield buffer
            buffer = ""
    if buffer.strip():
        yield buffer


def migrate(path, features):
    """Apply every migration not yet applied.

    ``features`` is ``[(feature_name, migration_folder)]`` in the order to run.
    A migration that fails leaves the database as it was before that file.
    Returns the ``(feature, number)`` pairs applied now.
    """
    plan = [(name, find_migrations(folder)) for name, folder in features]
    applied = []
    # isolation_level=None: transactions are opened and closed by hand below.
    conn = sqlite3.connect(str(path), timeout=10, isolation_level=None)
    try:
        # Off while migrating so a table can be rebuilt without cascading
        # deletes. References are checked before each commit instead.
        conn.execute("PRAGMA foreign_keys = OFF")
        conn.execute(
            "CREATE TABLE IF NOT EXISTS schema_migrations ("
            " feature TEXT NOT NULL,"
            " number INTEGER NOT NULL,"
            " name TEXT NOT NULL,"
            " applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,"
            " PRIMARY KEY (feature, number))"
        )
        for feature, migrations in plan:
            for number, file in migrations:
                if _apply(conn, feature, number, file):
                    applied.append((feature, number))
    finally:
        conn.close()
    return applied


def _apply(conn, feature, number, file):
    conn.execute("BEGIN IMMEDIATE")
    try:
        done = conn.execute(
            "SELECT 1 FROM schema_migrations WHERE feature = ? AND number = ?",
            (feature, number),
        ).fetchone()
        if done:
            conn.execute("ROLLBACK")
            return False
        for statement in _statements(file.read_text(encoding="utf-8")):
            conn.execute(statement)
        if conn.execute("PRAGMA foreign_key_check").fetchone():
            raise MigrationError("it leaves broken references between tables")
        conn.execute(
            "INSERT INTO schema_migrations (feature, number, name) VALUES (?, ?, ?)",
            (feature, number, file.name),
        )
        conn.execute("COMMIT")
    except Exception as error:
        if conn.in_transaction:
            conn.execute("ROLLBACK")
        raise MigrationError(f"{file}: {error}") from error
    return True
