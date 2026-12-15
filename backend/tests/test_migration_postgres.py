"""Optional behavioral migration tests against a disposable local PostgreSQL DB.

Set EDUFORGE_TEST_DATABASE_URL to a freshly created database on localhost whose
name ends with ``_test``. The explicit guard prevents accidentally targeting a
remote or conventionally named production database.
"""

import asyncio
import os
from pathlib import Path
from datetime import datetime, timezone
from uuid import uuid4

import asyncpg
import pytest
from sqlalchemy.engine import make_url


MIGRATION = (
    Path(__file__).parents[1]
    / "migrations"
    / "202612070001_initial_schema.sql"
)
TEST_DATABASE_URL = os.getenv("EDUFORGE_TEST_DATABASE_URL")
if not TEST_DATABASE_URL:
    pytest.skip("EDUFORGE_TEST_DATABASE_URL is not configured", allow_module_level=True)

_URL = make_url(TEST_DATABASE_URL)
if _URL.host not in {"localhost", "127.0.0.1", "::1"}:
    pytest.fail("Migration integration tests only allow a loopback database host")
if not (_URL.database or "").endswith("_test"):
    pytest.fail("Migration integration tests require a database name ending in _test")


def _run(coroutine):
    return asyncio.run(coroutine)


@pytest.fixture(scope="module")
def test_db():
    """Install the migration into a fresh local test database and seed two users."""

    async def setup():
        connection = await asyncpg.connect(TEST_DATABASE_URL)
        try:
            await connection.execute(
                "DO $$ BEGIN CREATE ROLE authenticated NOLOGIN; "
                "EXCEPTION WHEN duplicate_object THEN NULL; END $$;"
            )
            await connection.execute("CREATE SCHEMA auth")
            await connection.execute(
                "CREATE TABLE auth.users ("
                "id uuid PRIMARY KEY, raw_user_meta_data jsonb NOT NULL DEFAULT '{}'::jsonb)"
            )
            await connection.execute(
                "CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS "
                "$$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$"
            )
            await connection.execute("GRANT USAGE ON SCHEMA auth TO authenticated")
            await connection.execute("GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated")
            await connection.execute(MIGRATION.read_text(encoding="utf-8"))

            first_user, second_user = uuid4(), uuid4()
            await connection.execute(
                "INSERT INTO auth.users (id, raw_user_meta_data) VALUES "
                "($1, '{\"display_name\": \"Student One\"}'), "
                "($2, '{\"display_name\": \"Student Two\"}')",
                first_user,
                second_user,
            )
            first_subject = await connection.fetchval(
                "INSERT INTO public.subjects (user_id, name) VALUES ($1, 'First subject') "
                "RETURNING id",
                first_user,
            )
            second_subject = await connection.fetchval(
                "INSERT INTO public.subjects (user_id, name) VALUES ($1, 'Second subject') "
                "RETURNING id",
                second_user,
            )
            skill_id = await connection.fetchval(
                "INSERT INTO public.skills (user_id, name) VALUES ($1, 'Python') RETURNING id",
                first_user,
            )
            second_skill_id = await connection.fetchval(
                "INSERT INTO public.skills (user_id, name) VALUES ($1, 'Geometry') RETURNING id",
                second_user,
            )
            progress_id = await connection.fetchval(
                "INSERT INTO public.skill_progress (user_id, skill_id, level) "
                "VALUES ($1, $2, 25) RETURNING id",
                first_user,
                skill_id,
            )
            await connection.execute(
                "INSERT INTO public.skill_progress (user_id, skill_id, level) VALUES ($1, $2, 40)",
                second_user,
                second_skill_id,
            )
            for student_id, subject_id, task_type in (
                (first_user, first_subject, "chat"),
                (second_user, second_subject, "quiz"),
            ):
                assignment_id = await connection.fetchval(
                    "INSERT INTO public.assignments (user_id, subject_id, title) "
                    "VALUES ($1, $2, 'Assignment') RETURNING id",
                    student_id,
                    subject_id,
                )
                note_id = await connection.fetchval(
                    "INSERT INTO public.notes (user_id, subject_id, title, content) "
                    "VALUES ($1, $2, 'Note', 'Study material') RETURNING id",
                    student_id,
                    subject_id,
                )
                if student_id == first_user:
                    first_assignment = assignment_id
                    first_note = note_id
                await connection.execute(
                    "INSERT INTO public.ai_history (user_id, task_type, prompt, response) "
                    "VALUES ($1, $2, 'Prompt', 'Response')",
                    student_id,
                    task_type,
                )
            return {
                "first_user": first_user,
                "second_user": second_user,
                "first_subject": first_subject,
                "second_subject": second_subject,
                "first_assignment": first_assignment,
                "first_note": first_note,
                "first_skill": skill_id,
                "second_skill": second_skill_id,
                "progress_id": progress_id,
            }
        finally:
            await connection.close()

    return _run(setup())


async def _run_as_authenticated(user_id, statements):
    connection = await asyncpg.connect(TEST_DATABASE_URL)
    try:
        async with connection.transaction():
            await connection.execute("SELECT set_config('role', 'authenticated', true)")
            await connection.execute(
                "SELECT set_config('request.jwt.claim.sub', $1, true)", str(user_id)
            )
            return await statements(connection)
    finally:
        await connection.close()


def test_migration_installs_schema_indexes_triggers_and_rls(test_db):
    async def inspect():
        connection = await asyncpg.connect(TEST_DATABASE_URL)
        try:
            assert await connection.fetchval(
                "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace "
                "WHERE n.nspname='public' AND c.relkind='r' AND c.relname = ANY($1)",
                ["profiles", "subjects", "assignments", "notes", "skills", "skill_progress", "ai_history"],
            ) == 7
            assert await connection.fetchval(
                "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace "
                "WHERE n.nspname='public' AND c.relkind='r' AND c.relrowsecurity"
            ) == 7
            assert await connection.fetchval(
                "SELECT count(*) FROM pg_constraint c JOIN pg_namespace n "
                "ON n.oid=c.connamespace WHERE n.nspname='public' AND c.contype='f'"
            ) == 10
            assert await connection.fetchval(
                "SELECT count(*) FROM pg_indexes WHERE schemaname='public'"
            ) >= 21
            assert await connection.fetchval(
                "SELECT count(*) FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid "
                "JOIN pg_namespace n ON n.oid=c.relnamespace "
                "WHERE NOT t.tgisinternal AND "
                "(n.nspname='public' OR (n.nspname='auth' AND c.relname='users'))"
            ) == 6
            assert await connection.fetchval(
                "SELECT count(*) FROM pg_policies WHERE schemaname='public'"
            ) == 12
        finally:
            await connection.close()

    _run(inspect())


def test_updated_at_triggers_refresh_all_mutable_tables(test_db):
    async def inspect():
        connection = await asyncpg.connect(TEST_DATABASE_URL)
        try:
            baseline = datetime(2000, 1, 1, tzinfo=timezone.utc)
            targets = (
                ("profiles", test_db["first_user"]),
                ("subjects", test_db["first_subject"]),
                ("assignments", test_db["first_assignment"]),
                ("notes", test_db["first_note"]),
                ("skills", test_db["first_skill"]),
            )
            for table, row_id in targets:
                row = await connection.fetchrow(
                    f"UPDATE public.{table} SET updated_at = $1 WHERE id = $2 "
                    "RETURNING updated_at",
                    baseline,
                    row_id,
                )
                assert row["updated_at"] > baseline
        finally:
            await connection.close()

    _run(inspect())


def test_signup_trigger_creates_profiles(test_db):
    async def inspect():
        connection = await asyncpg.connect(TEST_DATABASE_URL)
        try:
            names = await connection.fetch(
                "SELECT display_name FROM public.profiles ORDER BY display_name"
            )
            assert [row["display_name"] for row in names] == ["Student One", "Student Two"]
        finally:
            await connection.close()

    _run(inspect())


def test_rls_returns_only_the_authenticated_students_records(test_db):
    table_owner_column = {
        "profiles": "id",
        "subjects": "user_id",
        "assignments": "user_id",
        "notes": "user_id",
        "skills": "user_id",
        "skill_progress": "user_id",
        "ai_history": "user_id",
    }

    async def select_all_owned_rows(connection):
        found = {}
        for table, owner_column in table_owner_column.items():
            rows = await connection.fetch(
                f"SELECT {owner_column} FROM public.{table}"
            )
            found[table] = {row[owner_column] for row in rows}
        return found

    rows = _run(
        _run_as_authenticated(test_db["first_user"], select_all_owned_rows)
    )
    assert rows == {
        table: {test_db["first_user"]} for table in table_owner_column
    }


@pytest.mark.parametrize(
    "table, columns, values",
    [
        ("subjects", "user_id, name", "$1, 'Foreign subject'"),
        ("assignments", "user_id, title", "$1, 'Foreign assignment'"),
        ("notes", "user_id, title", "$1, 'Foreign note'"),
        ("skills", "user_id, name", "$1, 'Foreign skill'"),
        (
            "ai_history",
            "user_id, task_type, prompt, response",
            "$1, 'chat', 'Prompt', 'Response'",
        ),
    ],
)
def test_rls_rejects_cross_user_insert_for_every_owned_table(
    test_db, table, columns, values
):
    async def insert_foreign_row(connection):
        await connection.execute(
            f"INSERT INTO public.{table} ({columns}) VALUES ({values})",
            test_db["second_user"],
        )

    with pytest.raises(asyncpg.InsufficientPrivilegeError):
        _run(_run_as_authenticated(test_db["first_user"], insert_foreign_row))


def test_rls_rejects_cross_user_profile_insert(test_db):
    async def insert_other_profile(connection):
        await connection.execute(
            "INSERT INTO public.profiles (id) VALUES ($1)", test_db["second_user"]
        )

    with pytest.raises(asyncpg.InsufficientPrivilegeError):
        _run(_run_as_authenticated(test_db["first_user"], insert_other_profile))


def test_composite_foreign_key_rejects_other_students_subject(test_db):
    async def attach_other_subject(connection, table):
        if table == "assignments":
            await connection.execute(
                "INSERT INTO public.assignments (user_id, subject_id, title) "
                "VALUES ($1, $2, 'Cross-owner link')",
                test_db["first_user"],
                test_db["second_subject"],
            )
        else:
            await connection.execute(
                "INSERT INTO public.notes (user_id, subject_id, title, content) "
                "VALUES ($1, $2, 'Cross-owner link', '')",
                test_db["first_user"],
                test_db["second_subject"],
            )

    for table in ("assignments", "notes"):
        with pytest.raises(asyncpg.ForeignKeyViolationError):
            _run(
                _run_as_authenticated(
                    test_db["first_user"],
                    lambda connection: attach_other_subject(connection, table),
                )
            )


def test_composite_foreign_key_rejects_other_students_skill(test_db):
    async def attach_other_skill(connection):
        await connection.execute(
            "INSERT INTO public.skill_progress (user_id, skill_id, level) "
            "VALUES ($1, $2, 50)",
            test_db["first_user"],
            test_db["second_skill"],
        )

    with pytest.raises(asyncpg.ForeignKeyViolationError):
        _run(_run_as_authenticated(test_db["first_user"], attach_other_skill))


def test_authenticated_role_cannot_rewrite_skill_progress(test_db):
    async def update_progress(connection):
        await connection.execute(
            "UPDATE public.skill_progress SET level = 90 WHERE id = $1",
            test_db["progress_id"],
        )

    with pytest.raises(asyncpg.InsufficientPrivilegeError):
        _run(_run_as_authenticated(test_db["first_user"], update_progress))


def test_authenticated_role_cannot_delete_profiles(test_db):
    async def delete_profile(connection):
        await connection.execute(
            "DELETE FROM public.profiles WHERE id = $1", test_db["first_user"]
        )

    with pytest.raises(asyncpg.InsufficientPrivilegeError):
        _run(_run_as_authenticated(test_db["first_user"], delete_profile))


def test_authenticated_grants_preserve_append_only_boundaries(test_db):
    async def inspect():
        connection = await asyncpg.connect(TEST_DATABASE_URL)
        try:
            permissions = await connection.fetchrow(
                "SELECT "
                "has_table_privilege('authenticated', 'public.skill_progress', 'SELECT') AS progress_select, "
                "has_table_privilege('authenticated', 'public.skill_progress', 'INSERT') AS progress_insert, "
                "has_table_privilege('authenticated', 'public.skill_progress', 'UPDATE') AS progress_update, "
                "has_table_privilege('authenticated', 'public.skill_progress', 'DELETE') AS progress_delete, "
                "has_table_privilege('authenticated', 'public.ai_history', 'UPDATE') AS history_update, "
                "has_table_privilege('authenticated', 'public.ai_history', 'DELETE') AS history_delete"
            )
            assert dict(permissions) == {
                "progress_select": True,
                "progress_insert": True,
                "progress_update": False,
                "progress_delete": False,
                "history_update": False,
                "history_delete": True,
            }
        finally:
            await connection.close()

    _run(inspect())
