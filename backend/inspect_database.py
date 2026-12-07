"""Read-only inspection of EduForge objects in the configured PostgreSQL database.

Run from the backend directory with ``python inspect_database.py``. The script
sets its transaction read-only before catalog queries and never prints the DSN.
"""

import asyncio
import json
import sys

from sqlalchemy import text

from core.database import get_engine


EXPECTED_TABLES = {
    "profiles",
    "subjects",
    "assignments",
    "notes",
    "skills",
    "skill_progress",
    "ai_history",
}

QUERIES = {
    "server": "SELECT version() AS version, current_database() AS database",
    "schemas": "SELECT schema_name FROM information_schema.schemata ORDER BY schema_name",
    "tables": """SELECT table_schema, table_name, table_type
                  FROM information_schema.tables
                  WHERE table_schema NOT IN ('pg_catalog', 'information_schema')
                  ORDER BY table_schema, table_name""",
    "foreign_keys": """SELECT source_ns.nspname AS schema_name,
                          source_table.relname AS table_name,
                          fk.conname AS constraint_name,
                          source_column.attname AS column_name,
                          target_ns.nspname AS foreign_table_schema,
                          target_table.relname AS foreign_table_name,
                          target_column.attname AS foreign_column_name,
                          source_key.ordinality AS ordinal_position
                   FROM pg_constraint fk
                   JOIN pg_class source_table ON source_table.oid = fk.conrelid
                   JOIN pg_namespace source_ns ON source_ns.oid = source_table.relnamespace
                   JOIN pg_class target_table ON target_table.oid = fk.confrelid
                   JOIN pg_namespace target_ns ON target_ns.oid = target_table.relnamespace
                   JOIN LATERAL unnest(fk.conkey) WITH ORDINALITY
                     AS source_key(attnum, ordinality) ON true
                   JOIN LATERAL unnest(fk.confkey) WITH ORDINALITY
                     AS target_key(attnum, ordinality)
                     ON target_key.ordinality = source_key.ordinality
                   JOIN pg_attribute source_column
                     ON source_column.attrelid = fk.conrelid
                    AND source_column.attnum = source_key.attnum
                   JOIN pg_attribute target_column
                     ON target_column.attrelid = fk.confrelid
                    AND target_column.attnum = target_key.attnum
                   WHERE fk.contype = 'f'
                     AND source_ns.nspname NOT IN ('pg_catalog', 'information_schema')
                   ORDER BY source_ns.nspname, source_table.relname,
                            fk.conname, source_key.ordinality""",
    "indexes": """SELECT schemaname AS schema_name, tablename AS table_name,
                        indexname AS index_name, indexdef AS definition
                 FROM pg_indexes
                 WHERE schemaname NOT IN ('pg_catalog', 'information_schema')
                 ORDER BY schemaname, tablename, indexname""",
    "triggers": """SELECT event_object_schema AS schema_name,
                         event_object_table AS table_name, trigger_name,
                         event_manipulation, action_timing
                  FROM information_schema.triggers
                  WHERE event_object_schema NOT IN ('pg_catalog', 'information_schema')
                  ORDER BY event_object_schema, event_object_table, trigger_name""",
    "rls_tables": """SELECT n.nspname AS schema_name, c.relname AS table_name,
                            c.relrowsecurity AS rls_enabled,
                            c.relforcerowsecurity AS rls_forced
                     FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                     WHERE c.relkind = 'r'
                       AND n.nspname NOT IN ('pg_catalog', 'information_schema')
                     ORDER BY n.nspname, c.relname""",
    "policies": """SELECT schemaname AS schema_name, tablename AS table_name,
                          policyname AS policy_name, roles, cmd,
                          qual AS using_expression, with_check
                   FROM pg_policies
                   ORDER BY schemaname, tablename, policyname""",
    "extensions": "SELECT extname AS name, extversion AS version FROM pg_extension ORDER BY extname",
    "authenticated_role": "SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') AS role_exists",
    "auth_users_triggers": """SELECT n.nspname AS schema_name, c.relname AS table_name,
                                   t.tgname AS trigger_name
                            FROM pg_trigger t
                            JOIN pg_class c ON c.oid = t.tgrelid
                            JOIN pg_namespace n ON n.oid = c.relnamespace
                            WHERE n.nspname = 'auth' AND c.relname = 'users'
                              AND NOT t.tgisinternal
                            ORDER BY t.tgname""",
    "eduforge_routines": """SELECT p.proname AS routine_name,
                                   pg_get_function_identity_arguments(p.oid) AS arguments
                            FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                            WHERE n.nspname = 'public'
                              AND p.proname IN ('eduforge_set_updated_at',
                                               'eduforge_handle_new_auth_user')
                            ORDER BY p.proname""",
    "eduforge_trigger_name_conflicts": """SELECT n.nspname AS schema_name,
                                                    c.relname AS table_name,
                                                    t.tgname AS trigger_name
                                             FROM pg_trigger t
                                             JOIN pg_class c ON c.oid = t.tgrelid
                                             JOIN pg_namespace n ON n.oid = c.relnamespace
                                             WHERE NOT t.tgisinternal AND t.tgname IN (
                                               'profiles_set_updated_at',
                                               'subjects_set_updated_at',
                                               'assignments_set_updated_at',
                                               'notes_set_updated_at',
                                               'skills_set_updated_at',
                                               'eduforge_create_profile_after_signup')
                                             ORDER BY n.nspname, c.relname, t.tgname""",
    "eduforge_policy_name_conflicts": """SELECT schemaname AS schema_name,
                                                   tablename AS table_name,
                                                   policyname AS policy_name
                                            FROM pg_policies WHERE policyname IN (
                                              'profiles_owner_select', 'profiles_owner_insert',
                                              'profiles_owner_update', 'subjects_owner_all',
                                              'assignments_owner_all', 'notes_owner_all',
                                              'skills_owner_all', 'skill_progress_owner_select',
                                              'skill_progress_owner_insert',
                                              'ai_history_owner_select',
                                              'ai_history_owner_insert',
                                              'ai_history_owner_delete')
                                            ORDER BY schemaname, tablename, policyname""",
    "eduforge_index_name_conflicts": """SELECT schemaname AS schema_name,
                                                  tablename AS table_name,
                                                  indexname AS index_name
                                           FROM pg_indexes WHERE schemaname = 'public'
                                             AND indexname IN (
                                               'subjects_user_created_idx',
                                               'assignments_user_due_idx',
                                               'assignments_user_status_due_idx',
                                               'assignments_subject_owner_idx',
                                               'notes_user_updated_idx',
                                               'notes_subject_owner_idx',
                                               'notes_tags_gin_idx',
                                               'skills_user_created_idx',
                                               'skill_progress_user_skill_recorded_idx',
                                               'ai_history_user_created_idx')
                                           ORDER BY indexname""",
    "eduforge_constraint_name_conflicts": """SELECT n.nspname AS schema_name,
                                                       c.relname AS table_name,
                                                       con.conname AS constraint_name
                                                FROM pg_constraint con
                                                JOIN pg_class c ON c.oid = con.conrelid
                                                JOIN pg_namespace n ON n.oid = c.relnamespace
                                                WHERE n.nspname = 'public' AND con.conname IN (
                                                  'subjects_user_name_unique',
                                                  'subjects_id_user_unique',
                                                  'assignments_subject_owner_fk',
                                                  'notes_subject_owner_fk',
                                                  'skills_user_name_unique',
                                                  'skills_id_user_unique',
                                                  'skill_progress_skill_owner_fk')
                                                ORDER BY c.relname, con.conname""",
}

AUTHENTICATED_GRANTS_QUERY = """SELECT
    CASE WHEN to_regclass('public.profiles') IS NULL THEN NULL
         ELSE has_table_privilege('authenticated', 'public.profiles', 'DELETE') END
        AS profile_delete,
    CASE WHEN to_regclass('public.skill_progress') IS NULL THEN NULL
         ELSE has_table_privilege('authenticated', 'public.skill_progress', 'SELECT') END
        AS progress_select,
    CASE WHEN to_regclass('public.skill_progress') IS NULL THEN NULL
         ELSE has_table_privilege('authenticated', 'public.skill_progress', 'INSERT') END
        AS progress_insert,
    CASE WHEN to_regclass('public.skill_progress') IS NULL THEN NULL
         ELSE has_table_privilege('authenticated', 'public.skill_progress', 'UPDATE') END
        AS progress_update,
    CASE WHEN to_regclass('public.skill_progress') IS NULL THEN NULL
         ELSE has_table_privilege('authenticated', 'public.skill_progress', 'DELETE') END
        AS progress_delete,
    CASE WHEN to_regclass('public.ai_history') IS NULL THEN NULL
         ELSE has_table_privilege('authenticated', 'public.ai_history', 'UPDATE') END
        AS ai_history_update,
    CASE WHEN to_regclass('public.ai_history') IS NULL THEN NULL
         ELSE has_table_privilege('authenticated', 'public.ai_history', 'DELETE') END
        AS ai_history_delete"""


def _records(result):
    return [dict(row) for row in result.mappings().all()]


async def inspect_connection(connection):
    """Collect database metadata after enforcing read-only transaction mode."""
    await connection.execute(text("SET TRANSACTION READ ONLY"))
    metadata = {}
    for name, statement in QUERIES.items():
        metadata[name] = _records(await connection.execute(text(statement)))

    existing_tables = {
        row["table_name"]
        for row in metadata["tables"]
        if row["table_schema"] == "public" and row["table_type"] == "BASE TABLE"
    }
    metadata["eduforge_expected_tables"] = sorted(EXPECTED_TABLES)
    metadata["missing_eduforge_tables"] = sorted(EXPECTED_TABLES - existing_tables)
    metadata["additional_public_tables"] = sorted(existing_tables - EXPECTED_TABLES)

    if metadata["authenticated_role"][0]["role_exists"]:
        result = await connection.execute(text(AUTHENTICATED_GRANTS_QUERY))
        metadata["authenticated_grants"] = _records(result)[0]
    else:
        metadata["authenticated_grants"] = None
    return metadata


def _failure_category(exc):
    original = getattr(exc, "orig", exc)
    message = str(original).lower()
    if "password authentication failed" in message or "authentication failed" in message:
        return "AUTHENTICATION_REJECTED"
    if "getaddrinfo" in message or "name or service not known" in message:
        return "DNS_FAILURE"
    if "timeout" in message or "timed out" in message:
        return "TIMEOUT"
    if "ssl" in message or "certificate" in message:
        return "TLS_FAILURE"
    if "refused" in message:
        return "CONNECTION_REFUSED"
    return type(original).__name__


async def _inspect():
    engine = get_engine()
    try:
        async with engine.connect() as connection:
            async with connection.begin():
                metadata = await inspect_connection(connection)
        print(json.dumps(metadata, indent=2, default=str))
    finally:
        await engine.dispose()


def main() -> int:
    try:
        asyncio.run(_inspect())
        return 0
    except Exception as exc:
        print(f"DATABASE_INSPECTION_FAILED={_failure_category(exc)}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
