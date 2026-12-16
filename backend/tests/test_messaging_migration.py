from pathlib import Path


MIGRATION = Path(__file__).parents[1] / "migrations" / "202612160001_messaging.sql"


def test_messaging_schema_is_additive_and_member_scoped():
    sql = MIGRATION.read_text(encoding="utf-8").lower()
    for table in ("conversations", "conversation_members", "messages"):
        assert f"create table public.{table}" in sql
        assert f"alter table public.{table} enable row level security" in sql
    assert "foreign key (conversation_id, user_id)" in sql
    assert "references public.conversation_members (conversation_id, user_id)" in sql
    assert "public.eduforge_is_conversation_member(id)" in sql
    assert "public.eduforge_is_conversation_member(conversation_id)" in sql
    assert "grant select, insert on public.messages to authenticated" in sql
    assert "grant update on public.messages" not in sql
    assert "grant delete on public.messages" not in sql
    assert "revoke all on function public.eduforge_search_students(text, integer) from public" in sql
    assert "alter publication supabase_realtime add table public.messages" in sql
    assert not any(op in sql for op in ("drop table", "drop column", "truncate", "delete from"))
