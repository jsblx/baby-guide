import sqlite3
import tempfile
import unittest
from contextlib import closing
from pathlib import Path

from app.db import MigrationError, migrate


class MigrationTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.database = self.root / "test.db"

    def write(self, feature, name, sql):
        (self.root / feature).mkdir(exist_ok=True)
        (self.root / feature / name).write_text(sql)

    def run_migrations(self, *features):
        return migrate(self.database, [(f, self.root / f) for f in features])

    def query(self, sql):
        with closing(sqlite3.connect(self.database)) as conn:
            return conn.execute(sql).fetchall()

    def test_each_feature_numbers_its_own_and_upgrades_once(self):
        self.write("one", "0001_a.sql", "CREATE TABLE one_a (x); INSERT INTO one_a VALUES (';');")
        self.write("two", "0001_a.sql", "CREATE TABLE two_a (x);")
        self.assertEqual([("one", 1), ("two", 1)], self.run_migrations("one", "two"))
        self.assertEqual([], self.run_migrations("one", "two"))
        self.write("one", "0002_b.sql", "ALTER TABLE one_a ADD COLUMN y; -- comment at the end")
        self.assertEqual([("one", 2)], self.run_migrations("one", "two"))
        self.assertEqual([(";", None)], self.query("SELECT x, y FROM one_a"))

    def test_a_failing_migration_changes_nothing(self):
        self.write("one", "0001_a.sql", "CREATE TABLE one_a (x); CREATE TABLE oops (;")
        with self.assertRaises(MigrationError):
            self.run_migrations("one")
        self.assertEqual([], self.query("SELECT name FROM sqlite_master WHERE name = 'one_a'"))
        self.assertEqual([], self.query("SELECT * FROM schema_migrations"))

    def test_broken_references_are_refused(self):
        self.write("one", "0001_a.sql",
                   "CREATE TABLE p (id INTEGER PRIMARY KEY);"
                   "CREATE TABLE c (p REFERENCES p(id));"
                   "INSERT INTO c VALUES (9);")
        with self.assertRaisesRegex(MigrationError, "broken references"):
            self.run_migrations("one")

    def test_two_files_with_one_number_are_refused(self):
        self.write("one", "0001_a.sql", "SELECT 1;")
        self.write("one", "0001_b.sql", "SELECT 1;")
        with self.assertRaisesRegex(MigrationError, "both use number 0001"):
            self.run_migrations("one")
