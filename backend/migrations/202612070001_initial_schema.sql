-- EduForge MVP schema. Review and run once in the Supabase SQL Editor only
-- after approval. This migration creates tables and policies; it does not drop data.

CREATE TABLE public.profiles (
    id uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
    display_name varchar(120),
    avatar_url text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.subjects (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
    name varchar(120) NOT NULL,
    description text,
    color varchar(7) CHECK (color IS NULL OR color ~ '^#[0-9A-Fa-f]{6}$'),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT subjects_user_name_unique UNIQUE (user_id, name),
    CONSTRAINT subjects_id_user_unique UNIQUE (id, user_id)
);

CREATE TABLE public.assignments (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
    subject_id uuid,
    title varchar(200) NOT NULL,
    description text,
    due_at timestamptz,
    status varchar(20) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'in_progress', 'completed')),
    priority varchar(10) NOT NULL DEFAULT 'medium'
        CHECK (priority IN ('low', 'medium', 'high')),
    completed_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT assignments_subject_owner_fk
        FOREIGN KEY (subject_id, user_id)
        REFERENCES public.subjects (id, user_id) ON DELETE NO ACTION
);

CREATE TABLE public.notes (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
    subject_id uuid,
    title varchar(200) NOT NULL,
    content text NOT NULL DEFAULT '',
    tags text[] NOT NULL DEFAULT ARRAY[]::text[],
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT notes_subject_owner_fk
        FOREIGN KEY (subject_id, user_id)
        REFERENCES public.subjects (id, user_id) ON DELETE NO ACTION
);

CREATE TABLE public.skills (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
    name varchar(120) NOT NULL,
    category varchar(80),
    description text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT skills_user_name_unique UNIQUE (user_id, name),
    CONSTRAINT skills_id_user_unique UNIQUE (id, user_id)
);

CREATE TABLE public.skill_progress (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
    skill_id uuid NOT NULL,
    level numeric(5, 2) NOT NULL CHECK (level >= 0 AND level <= 100),
    note text,
    recorded_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT skill_progress_skill_owner_fk
        FOREIGN KEY (skill_id, user_id)
        REFERENCES public.skills (id, user_id) ON DELETE CASCADE
);

CREATE TABLE public.ai_history (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
    task_type varchar(20) NOT NULL
        CHECK (task_type IN ('chat', 'summarize', 'quiz', 'study_plan')),
    prompt text NOT NULL,
    response text NOT NULL,
    provider varchar(80),
    model varchar(120),
    input_tokens integer CHECK (input_tokens IS NULL OR input_tokens >= 0),
    output_tokens integer CHECK (output_tokens IS NULL OR output_tokens >= 0),
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX subjects_user_created_idx
    ON public.subjects (user_id, created_at DESC);
CREATE INDEX assignments_user_due_idx
    ON public.assignments (user_id, due_at);
CREATE INDEX assignments_user_status_due_idx
    ON public.assignments (user_id, status, due_at);
CREATE INDEX assignments_subject_owner_idx
    ON public.assignments (subject_id, user_id);
CREATE INDEX notes_user_updated_idx
    ON public.notes (user_id, updated_at DESC);
CREATE INDEX notes_subject_owner_idx
    ON public.notes (subject_id, user_id);
CREATE INDEX notes_tags_gin_idx
    ON public.notes USING gin (tags);
CREATE INDEX skills_user_created_idx
    ON public.skills (user_id, created_at DESC);
CREATE INDEX skill_progress_user_skill_recorded_idx
    ON public.skill_progress (user_id, skill_id, recorded_at DESC);
CREATE INDEX ai_history_user_created_idx
    ON public.ai_history (user_id, created_at DESC);

CREATE FUNCTION public.eduforge_set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
    NEW.updated_at := now();
    RETURN NEW;
END;
$$;

CREATE TRIGGER profiles_set_updated_at
    BEFORE UPDATE ON public.profiles
    FOR EACH ROW EXECUTE FUNCTION public.eduforge_set_updated_at();
CREATE TRIGGER subjects_set_updated_at
    BEFORE UPDATE ON public.subjects
    FOR EACH ROW EXECUTE FUNCTION public.eduforge_set_updated_at();
CREATE TRIGGER assignments_set_updated_at
    BEFORE UPDATE ON public.assignments
    FOR EACH ROW EXECUTE FUNCTION public.eduforge_set_updated_at();
CREATE TRIGGER notes_set_updated_at
    BEFORE UPDATE ON public.notes
    FOR EACH ROW EXECUTE FUNCTION public.eduforge_set_updated_at();
CREATE TRIGGER skills_set_updated_at
    BEFORE UPDATE ON public.skills
    FOR EACH ROW EXECUTE FUNCTION public.eduforge_set_updated_at();

-- Create a profile for each new Supabase Auth user without trusting client SQL.
CREATE FUNCTION public.eduforge_handle_new_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    INSERT INTO public.profiles (id, display_name)
    VALUES (
        NEW.id,
        left(nullif(NEW.raw_user_meta_data ->> 'display_name', ''), 120)
    )
    ON CONFLICT (id) DO NOTHING;
    RETURN NEW;
END;
$$;

CREATE TRIGGER eduforge_create_profile_after_signup
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION public.eduforge_handle_new_auth_user();

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subjects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.skills ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.skill_progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_history ENABLE ROW LEVEL SECURITY;

CREATE POLICY profiles_owner_select ON public.profiles
    FOR SELECT TO authenticated
    USING (id = (SELECT auth.uid()));
CREATE POLICY profiles_owner_insert ON public.profiles
    FOR INSERT TO authenticated
    WITH CHECK (id = (SELECT auth.uid()));
CREATE POLICY profiles_owner_update ON public.profiles
    FOR UPDATE TO authenticated
    USING (id = (SELECT auth.uid()))
    WITH CHECK (id = (SELECT auth.uid()));
CREATE POLICY subjects_owner_all ON public.subjects
    FOR ALL TO authenticated
    USING (user_id = (SELECT auth.uid()))
    WITH CHECK (user_id = (SELECT auth.uid()));
CREATE POLICY assignments_owner_all ON public.assignments
    FOR ALL TO authenticated
    USING (user_id = (SELECT auth.uid()))
    WITH CHECK (user_id = (SELECT auth.uid()));
CREATE POLICY notes_owner_all ON public.notes
    FOR ALL TO authenticated
    USING (user_id = (SELECT auth.uid()))
    WITH CHECK (user_id = (SELECT auth.uid()));
CREATE POLICY skills_owner_all ON public.skills
    FOR ALL TO authenticated
    USING (user_id = (SELECT auth.uid()))
    WITH CHECK (user_id = (SELECT auth.uid()));
CREATE POLICY skill_progress_owner_select ON public.skill_progress
    FOR SELECT TO authenticated
    USING (user_id = (SELECT auth.uid()));
CREATE POLICY skill_progress_owner_insert ON public.skill_progress
    FOR INSERT TO authenticated
    WITH CHECK (user_id = (SELECT auth.uid()));
CREATE POLICY ai_history_owner_select ON public.ai_history
    FOR SELECT TO authenticated
    USING (user_id = (SELECT auth.uid()));
CREATE POLICY ai_history_owner_insert ON public.ai_history
    FOR INSERT TO authenticated
    WITH CHECK (user_id = (SELECT auth.uid()));
CREATE POLICY ai_history_owner_delete ON public.ai_history
    FOR DELETE TO authenticated
    USING (user_id = (SELECT auth.uid()));

-- Supabase projects may grant new public tables to anon through default ACLs.
-- RLS also denies anon rows, but revoke those API privileges explicitly.
REVOKE ALL PRIVILEGES ON TABLE
    public.profiles,
    public.subjects,
    public.assignments,
    public.notes,
    public.skills,
    public.skill_progress,
    public.ai_history
FROM PUBLIC, anon;

GRANT USAGE ON SCHEMA public TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.profiles TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON
    public.subjects,
    public.assignments,
    public.notes,
    public.skills
TO authenticated;
REVOKE DELETE ON public.profiles FROM authenticated;
GRANT SELECT, INSERT ON public.skill_progress TO authenticated;
REVOKE UPDATE, DELETE ON public.skill_progress FROM authenticated;
GRANT SELECT, INSERT, DELETE ON public.ai_history TO authenticated;
REVOKE UPDATE ON public.ai_history FROM authenticated;

REVOKE ALL ON FUNCTION public.eduforge_set_updated_at() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.eduforge_handle_new_auth_user() FROM PUBLIC, anon, authenticated;
