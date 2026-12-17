from pathlib import Path
import re


MIGRATION = (
    Path(__file__).parents[1]
    / "migrations"
    / "202612070001_initial_schema.sql"
)


def test_migration_creates_all_mvp_tables_with_rls():
    sql = MIGRATION.read_text(encoding="utf-8").lower()
    tables = (
        "profiles",
        "subjects",
        "assignments",
        "notes",
        "skills",
        "skill_progress",
        "ai_history",
    )
    for table in tables:
        assert re.search(rf"create table public\.{table}\s*\(", sql)
        assert f"alter table public.{table} enable row level security" in sql
        if table == "profiles":
            assert "create policy profiles_owner_select" in sql
            assert "create policy profiles_owner_insert" in sql
            assert "create policy profiles_owner_update" in sql
        elif table == "skill_progress":
            assert "create policy skill_progress_owner_select" in sql
            assert "create policy skill_progress_owner_insert" in sql
        elif table == "ai_history":
            assert "create policy ai_history_owner_select" in sql
            assert "create policy ai_history_owner_insert" in sql
            assert "create policy ai_history_owner_delete" in sql
        else:
            assert f"create policy {table}_owner_all" in sql
    assert "grant select, insert on public.skill_progress to authenticated" in sql
    assert "revoke update, delete on public.skill_progress from authenticated" in sql
    assert "grant select, insert, update on public.profiles to authenticated" in sql
    assert "revoke delete on public.profiles from authenticated" in sql
    assert "grant select, insert, delete on public.ai_history to authenticated" in sql
    assert "revoke update on public.ai_history from authenticated" in sql
    assert "from public, anon" in sql
    assert "revoke all on function public.eduforge_handle_new_auth_user() from public, anon, authenticated" in sql
    assert "grant select, insert, update, delete on\n    public.skill_progress,\n    public.ai_history" not in sql


def test_migration_has_owner_scoped_policy_checks():
    sql = MIGRATION.read_text(encoding="utf-8").lower()
    assert sql.count("(select auth.uid())") >= 14
    assert sql.count("foreign key (subject_id, user_id)") == 2
    assert "foreign key (skill_id, user_id)" in sql


def test_messaging_membership_helper_only_checks_the_current_user():
    sql = (Path(__file__).parents[1] / "migrations" / "202612160001_messaging.sql").read_text(encoding="utf-8").lower()
    assert re.search(r"eduforge_is_conversation_member\s*\(\s*p_conversation_id uuid\s*\)", sql)
    assert "cm.user_id = auth.uid()" in sql
    assert "eduforge_is_conversation_member(uuid, uuid)" not in sql


def test_existing_profile_backfill_is_idempotent_and_non_destructive():
    sql = (Path(__file__).parents[1] / "migrations" / "202612150001_backfill_existing_profiles.sql").read_text(encoding="utf-8").lower()
    assert "insert into public.profiles (id, display_name)" in sql
    assert "from auth.users as u" in sql
    assert "on conflict (id) do nothing" in sql
    assert "drop " not in sql
    assert "delete from " not in sql
