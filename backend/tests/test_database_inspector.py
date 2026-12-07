import asyncio

from inspect_database import EXPECTED_TABLES, inspect_connection
from inspect_database import AUTHENTICATED_GRANTS_QUERY


class FakeResult:
    def __init__(self, rows=()):
        self.rows = list(rows)

    def mappings(self):
        return self

    def all(self):
        return self.rows


class FakeReadOnlyConnection:
    def __init__(self):
        self.statements = []

    async def execute(self, statement):
        sql = str(statement)
        self.statements.append(sql)
        if "AS role_exists" in sql:
            return FakeResult([{"role_exists": False}])
        return FakeResult()


def test_database_inspector_starts_read_only_and_only_selects_metadata():
    connection = FakeReadOnlyConnection()

    report = asyncio.run(inspect_connection(connection))

    assert connection.statements[0] == "SET TRANSACTION READ ONLY"
    assert all(
        statement.lstrip().upper().startswith("SELECT")
        for statement in connection.statements[1:]
    )
    assert report["eduforge_expected_tables"] == sorted(EXPECTED_TABLES)
    assert report["missing_eduforge_tables"] == sorted(EXPECTED_TABLES)
    assert report["authenticated_grants"] is None


def test_grant_inspection_tolerates_expected_tables_not_created_yet():
    assert "to_regclass('public.profiles') IS NULL" in AUTHENTICATED_GRANTS_QUERY
    assert "to_regclass('public.skill_progress') IS NULL" in AUTHENTICATED_GRANTS_QUERY
    assert "to_regclass('public.ai_history') IS NULL" in AUTHENTICATED_GRANTS_QUERY
