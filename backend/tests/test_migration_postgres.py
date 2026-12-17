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
PROFILE_BACKFILL = (
    Path(__file__).parents[1]
    / "migrations"
    / "202612150001_backfill_existing_profiles.sql"
)
MESSAGING_MIGRATION = (
    Path(__file__).parents[1]
    / "migrations"
    / "202612160001_messaging.sql"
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
    """Install migrations in a disposable local database and seed students."""

    async def setup():
        connection = await asyncpg.connect(TEST_DATABASE_URL)
        try:
            await connection.execute(
                "DO $$ BEGIN CREATE ROLE authenticated NOLOGIN; "
                "EXCEPTION WHEN duplicate_object THEN NULL; END $$;"
            )
            await connection.execute(
                "DO $$ BEGIN CREATE ROLE anon NOLOGIN; "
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
            await connection.execute(
                "ALTER DEFAULT PRIVILEGES IN SCHEMA public "
                "GRANT ALL ON TABLES TO anon, authenticated"
            )
            await connection.execute(
                "ALTER DEFAULT PRIVILEGES IN SCHEMA public "
                "GRANT EXECUTE ON FUNCTIONS TO anon, authenticated"
            )
            first_user, second_user, outsider_user = uuid4(), uuid4(), uuid4()
            await connection.execute(
                "INSERT INTO auth.users (id, raw_user_meta_data) VALUES "
                "($1, '{\"display_name\": \"Student One\"}'), "
                "($2, '{\"display_name\": \"Student Two\"}'), "
                "($3, '{\"display_name\": \"Student Three\"}')",
                first_user,
                second_user,
                outsider_user,
            )
            await connection.execute(MIGRATION.read_text(encoding="utf-8"))
            await connection.execute(
                "INSERT INTO public.profiles (id, display_name) VALUES ($1, 'Existing Custom Profile')",
                first_user,
            )
            await connection.execute(PROFILE_BACKFILL.read_text(encoding="utf-8"))
            await connection.execute("CREATE PUBLICATION supabase_realtime")
            await connection.execute(MESSAGING_MIGRATION.read_text(encoding="utf-8"))

            conversation_id = await connection.fetchval(
                "INSERT INTO public.conversations (kind, created_by, direct_user_a, direct_user_b) "
                "VALUES ('direct', $1, least($1::uuid, $2::uuid), "
                "greatest($1::uuid, $2::uuid)) RETURNING id",
                first_user,
                second_user,
            )
            await connection.execute(
                "INSERT INTO public.conversation_members (conversation_id, user_id) VALUES "
                "($1, $2), ($1, $3)", conversation_id, first_user, second_user
            )
            message_id = await connection.fetchval(
                "INSERT INTO public.messages (conversation_id, user_id, content) "
                "VALUES ($1, $2, 'Private message') RETURNING id",
                conversation_id,
                first_user,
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
                "outsider_user": outsider_user,
                "conversation_id": conversation_id,
                "message_id": message_id,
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
                [
                    "profiles",
                    "subjects",
                    "assignments",
                    "notes",
                    "skills",
                    "skill_progress",
                    "ai_history",
                    "conversations",
                    "conversation_members",
                    "messages",
                ],
            ) == 10
            assert await connection.fetchval(
                "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace "
                "WHERE n.nspname='public' AND c.relkind='r' AND c.relrowsecurity"
            ) == 10
            assert await connection.fetchval(
                "SELECT count(*) FROM pg_constraint c JOIN pg_namespace n "
                "ON n.oid=c.connamespace WHERE n.nspname='public' AND c.contype='f'"
            ) == 16
            assert await connection.fetchval(
                "SELECT count(*) FROM pg_indexes WHERE schemaname='public'"
            ) >= 21
            assert await connection.fetchval(
                "SELECT count(*) FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid "
                "JOIN pg_namespace n ON n.oid=c.relnamespace "
                "WHERE NOT t.tgisinternal AND "
                "(n.nspname='public' OR (n.nspname='auth' AND c.relname='users'))"
            ) == 7
            assert await connection.fetchval(
                "SELECT count(*) FROM pg_policies WHERE schemaname='public'"
            ) == 19
            assert await connection.fetchval(
                "SELECT count(*) FROM pg_publication_tables "
                "WHERE pubname='supabase_realtime' AND schemaname='public' "
                "AND tablename='messages'"
            ) == 1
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
            signup_user = uuid4()
            await connection.execute(
                "INSERT INTO auth.users (id, raw_user_meta_data) "
                "VALUES ($1, '{\"display_name\": \"Signup Student\"}')",
                signup_user,
            )
            names = await connection.fetch(
                "SELECT display_name FROM public.profiles ORDER BY display_name"
            )
            assert [row["display_name"] for row in names] == [
                "Existing Custom Profile",
                "Signup Student",
                "Student Three",
                "Student Two",
            ]
        finally:
            await connection.close()

    _run(inspect())


def test_profile_backfill_creates_only_missing_profiles(test_db):
    async def inspect():
        connection = await asyncpg.connect(TEST_DATABASE_URL)
        try:
            return await connection.fetchval(
                "SELECT count(*) FROM public.profiles WHERE id = ANY($1::uuid[])",
                [test_db["first_user"], test_db["second_user"], test_db["outsider_user"]],
            )
        finally:
            await connection.close()

    assert _run(inspect()) == 3


def test_profile_backfill_does_not_overwrite_existing_profile(test_db):
    async def inspect():
        connection = await asyncpg.connect(TEST_DATABASE_URL)
        try:
            return await connection.fetchval(
                "SELECT display_name FROM public.profiles WHERE id = $1",
                test_db["first_user"],
            )
        finally:
            await connection.close()

    assert _run(inspect()) == "Existing Custom Profile"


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


def test_anon_has_no_table_or_rpc_privileges(test_db):
    async def inspect():
        connection = await asyncpg.connect(TEST_DATABASE_URL)
        try:
            for table in (
                "profiles",
                "subjects",
                "assignments",
                "notes",
                "skills",
                "skill_progress",
                "ai_history",
                "conversations",
                "conversation_members",
                "messages",
            ):
                for privilege in ("SELECT", "INSERT", "UPDATE", "DELETE"):
                    assert not await connection.fetchval(
                        "SELECT has_table_privilege('anon'::name, $1::text, $2::text)",
                        f"public.{table}",
                        privilege,
                    )

            for function in (
                "eduforge_is_conversation_member(uuid)",
                "eduforge_is_conversation_owner(uuid)",
                "eduforge_can_add_conversation_member(uuid,uuid)",
                "eduforge_search_students(text,integer)",
                "eduforge_validate_student_ids(uuid[])",
                "eduforge_conversation_members(uuid)",
            ):
                assert not await connection.fetchval(
                    "SELECT has_function_privilege('anon'::name, $1::regprocedure, 'EXECUTE')",
                    f"public.{function}",
                )
        finally:
            await connection.close()

    _run(inspect())


def test_conversation_rls_hides_private_messages_from_nonmembers(test_db):
    async def visible_rows(connection):
        conversations = await connection.fetch(
            "SELECT id FROM public.conversations WHERE id = $1", test_db["conversation_id"]
        )
        messages = await connection.fetch(
            "SELECT id, content FROM public.messages WHERE conversation_id = $1",
            test_db["conversation_id"],
        )
        members = await connection.fetch(
            "SELECT user_id FROM public.conversation_members WHERE conversation_id = $1",
            test_db["conversation_id"],
        )
        return len(conversations), len(messages), len(members)

    assert _run(_run_as_authenticated(test_db["first_user"], visible_rows)) == (1, 1, 2)
    assert _run(_run_as_authenticated(test_db["second_user"], visible_rows)) == (1, 1, 2)
    assert _run(_run_as_authenticated(test_db["outsider_user"], visible_rows)) == (0, 0, 0)


def test_group_owner_can_add_members_but_regular_member_cannot(test_db):
    async def create_group(connection):
        assert await connection.fetchval(
            "SELECT $1::uuid = auth.uid() AND "
            "('group'::varchar(10) <> 'direct' OR "
            "auth.uid() IN (NULL::uuid, NULL::uuid))",
            test_db["first_user"],
        )
        conversation_id = await connection.fetchval(
            "INSERT INTO public.conversations (kind, name, created_by) "
            "VALUES ('group', 'Test Study Group', $1) RETURNING id",
            test_db["first_user"],
        )
        await connection.execute(
            "INSERT INTO public.conversation_members (conversation_id, user_id, role) "
            "VALUES ($1, $2, 'owner')",
            conversation_id,
            test_db["first_user"],
        )
        await connection.execute(
            "INSERT INTO public.conversation_members (conversation_id, user_id) "
            "VALUES ($1, $2)",
            conversation_id,
            test_db["second_user"],
        )
        await connection.execute(
            "INSERT INTO public.messages (conversation_id, user_id, content) "
            "VALUES ($1, $2, 'Group message')",
            conversation_id,
            test_db["first_user"],
        )
        return conversation_id

    group_id = _run(_run_as_authenticated(test_db["first_user"], create_group))

    async def non_owner_adds_member(connection):
        await connection.execute(
            "INSERT INTO public.conversation_members (conversation_id, user_id) "
            "VALUES ($1, $2)",
            group_id,
            test_db["outsider_user"],
        )

    with pytest.raises(asyncpg.InsufficientPrivilegeError):
        _run(_run_as_authenticated(test_db["second_user"], non_owner_adds_member))

    async def visible_group_rows(connection):
        return (
            await connection.fetchval(
                "SELECT count(*) FROM public.conversations WHERE id = $1", group_id
            ),
            await connection.fetchval(
                "SELECT count(*) FROM public.messages WHERE conversation_id = $1", group_id
            ),
        )

    assert _run(_run_as_authenticated(test_db["first_user"], visible_group_rows)) == (1, 1)
    assert _run(_run_as_authenticated(test_db["second_user"], visible_group_rows)) == (1, 1)
    assert _run(_run_as_authenticated(test_db["outsider_user"], visible_group_rows)) == (0, 0)


def test_direct_conversation_creator_can_create_and_add_both_members(test_db):
    user_a, user_b = sorted((test_db["first_user"], test_db["outsider_user"]))

    async def create_direct(connection):
        conversation_id = await connection.fetchval(
            "INSERT INTO public.conversations "
            "(kind, created_by, direct_user_a, direct_user_b) "
            "VALUES ('direct', $1, $2, $3) RETURNING id",
            test_db["first_user"],
            user_a,
            user_b,
        )
        await connection.execute(
            "INSERT INTO public.conversation_members (conversation_id, user_id) "
            "VALUES ($1, $2), ($1, $3)",
            conversation_id,
            user_a,
            user_b,
        )
        return conversation_id

    direct_id = _run(_run_as_authenticated(test_db["first_user"], create_direct))

    async def visible(connection):
        return await connection.fetchval(
            "SELECT count(*) FROM public.conversations WHERE id = $1", direct_id
        )

    assert _run(_run_as_authenticated(test_db["first_user"], visible)) == 1
    assert _run(_run_as_authenticated(test_db["outsider_user"], visible)) == 1
    assert _run(_run_as_authenticated(test_db["second_user"], visible)) == 0


def test_membership_helper_checks_only_current_user(test_db):
    async def inspect(connection):
        is_current_member = await connection.fetchval(
            "SELECT public.eduforge_is_conversation_member($1)", test_db["conversation_id"]
        )
        two_argument_overload_exists = await connection.fetchval(
            "SELECT to_regprocedure('public.eduforge_is_conversation_member(uuid,uuid)') IS NOT NULL"
        )
        return is_current_member, two_argument_overload_exists

    assert _run(_run_as_authenticated(test_db["first_user"], inspect)) == (True, False)
    assert _run(_run_as_authenticated(test_db["outsider_user"], inspect)) == (False, False)


def test_authenticated_messages_are_append_only(test_db):
    async def inspect():
        connection = await asyncpg.connect(TEST_DATABASE_URL)
        try:
            permissions = await connection.fetchrow(
                "SELECT has_table_privilege('authenticated','public.messages','SELECT') AS sel, "
                "has_table_privilege('authenticated','public.messages','INSERT') AS ins, "
                "has_table_privilege('authenticated','public.messages','UPDATE') AS upd, "
                "has_table_privilege('authenticated','public.messages','DELETE') AS del"
            )
            assert dict(permissions) == {"sel": True, "ins": True, "upd": False, "del": False}
        finally:
            await connection.close()

    _run(inspect())
