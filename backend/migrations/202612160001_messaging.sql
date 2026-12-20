-- EduForge student messaging. Requires the initial profiles schema to be installed first.
-- Conversation and message access is restricted to conversation members.

CREATE TABLE public.conversations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    kind varchar(10) NOT NULL CHECK (kind IN ('direct', 'group')),
    name varchar(120),
    created_by uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
    direct_user_a uuid REFERENCES public.profiles (id) ON DELETE CASCADE,
    direct_user_b uuid REFERENCES public.profiles (id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    last_message_at timestamptz,
    CONSTRAINT conversations_kind_members_check CHECK (
        (kind = 'direct' AND name IS NULL AND direct_user_a IS NOT NULL
            AND direct_user_b IS NOT NULL AND direct_user_a < direct_user_b)
        OR
        (kind = 'group' AND nullif(btrim(name), '') IS NOT NULL
            AND direct_user_a IS NULL AND direct_user_b IS NULL)
    ),
    CONSTRAINT conversations_direct_pair_unique UNIQUE (direct_user_a, direct_user_b)
);

CREATE TABLE public.conversation_members (
    conversation_id uuid NOT NULL REFERENCES public.conversations (id) ON DELETE CASCADE,
    user_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
    role varchar(10) NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'member')),
    joined_at timestamptz NOT NULL DEFAULT now(),
    last_read_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (conversation_id, user_id)
);

CREATE TABLE public.messages (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    conversation_id uuid NOT NULL,
    user_id uuid NOT NULL,
    content text NOT NULL CHECK (char_length(btrim(content)) BETWEEN 1 AND 10000),
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT messages_sender_member_fk
        FOREIGN KEY (conversation_id, user_id)
        REFERENCES public.conversation_members (conversation_id, user_id)
        ON DELETE CASCADE
);

CREATE INDEX conversations_created_by_idx
    ON public.conversations (created_by, created_at DESC);
CREATE INDEX conversation_members_user_activity_idx
    ON public.conversation_members (user_id, last_read_at, conversation_id);
CREATE INDEX messages_conversation_created_idx
    ON public.messages (conversation_id, created_at DESC, id DESC);
CREATE INDEX messages_sender_created_idx
    ON public.messages (user_id, created_at DESC);

CREATE FUNCTION public.eduforge_is_conversation_member(
    p_conversation_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT auth.uid() IS NOT NULL AND EXISTS (
        SELECT 1 FROM public.conversation_members AS cm
        WHERE cm.conversation_id = p_conversation_id
          AND cm.user_id = auth.uid()
    )
$$;

CREATE FUNCTION public.eduforge_is_conversation_owner(p_conversation_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.conversation_members AS cm
        WHERE cm.conversation_id = p_conversation_id
          AND cm.user_id = auth.uid()
          AND cm.role = 'owner'
    )
$$;

-- This function allows a conversation creator to add the initial members,
-- and thereafter only a group owner (or direct-pair creator) can add members.
CREATE FUNCTION public.eduforge_can_add_conversation_member(
    p_conversation_id uuid,
    p_user_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.conversations AS c
        WHERE c.id = p_conversation_id
          AND (
              (c.created_by = auth.uid() AND p_user_id = auth.uid())
              OR (c.created_by = auth.uid() AND c.kind = 'direct'
                  AND p_user_id IN (c.direct_user_a, c.direct_user_b))
              OR (c.kind = 'group'
                  AND public.eduforge_is_conversation_owner(c.id))
          )
    )
$$;

-- Return only a minimal student directory projection; profiles remain private.
CREATE FUNCTION public.eduforge_search_students(p_query text, p_limit integer DEFAULT 20)
RETURNS TABLE (id uuid, display_name text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT p.id, coalesce(nullif(btrim(p.display_name), ''), 'Student')::text
    FROM public.profiles AS p
    WHERE auth.uid() IS NOT NULL
      AND p.id <> auth.uid()
      AND char_length(btrim(coalesce(p_query, ''))) BETWEEN 2 AND 80
      AND position(lower(btrim(p_query)) in lower(coalesce(p.display_name, ''))) > 0
    ORDER BY lower(coalesce(p.display_name, '')), p.id
    LIMIT least(greatest(coalesce(p_limit, 20), 1), 20)
$$;

CREATE FUNCTION public.eduforge_validate_student_ids(p_user_ids uuid[])
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT coalesce(cardinality(p_user_ids), 0) <= 100
       AND coalesce(cardinality(p_user_ids), 0) = (
            SELECT count(DISTINCT ids.user_id)
            FROM unnest(coalesce(p_user_ids, ARRAY[]::uuid[])) AS ids(user_id)
       )
       AND coalesce(cardinality(p_user_ids), 0) = (
            SELECT count(*) FROM public.profiles AS p
            WHERE p.id = ANY(coalesce(p_user_ids, ARRAY[]::uuid[]))
              AND p.id <> auth.uid()
       )
$$;

-- Caller must be a member. This exposes only names and IDs for that conversation.
CREATE FUNCTION public.eduforge_conversation_members(p_conversation_id uuid)
RETURNS TABLE (user_id uuid, display_name text, role text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT cm.user_id,
           coalesce(nullif(btrim(p.display_name), ''), 'Student')::text,
           cm.role::text
    FROM public.conversation_members AS cm
    JOIN public.profiles AS p ON p.id = cm.user_id
    WHERE public.eduforge_is_conversation_member(p_conversation_id)
      AND cm.conversation_id = p_conversation_id
    ORDER BY cm.joined_at, cm.user_id
$$;

CREATE FUNCTION public.eduforge_set_conversation_last_message()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    UPDATE public.conversations
    SET last_message_at = NEW.created_at
    WHERE id = NEW.conversation_id;
    RETURN NEW;
END;
$$;

CREATE TRIGGER messages_set_conversation_last_message
    AFTER INSERT ON public.messages
    FOR EACH ROW EXECUTE FUNCTION public.eduforge_set_conversation_last_message();

ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversation_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;

CREATE POLICY conversations_member_select ON public.conversations
    FOR SELECT TO authenticated
    USING (
        public.eduforge_is_conversation_member(id)
        OR created_by = (SELECT auth.uid())
    );
CREATE POLICY conversations_creator_insert ON public.conversations
    FOR INSERT TO authenticated
    WITH CHECK (
        created_by = auth.uid()
        AND (kind <> 'direct' OR auth.uid() IN (direct_user_a, direct_user_b))
    );
CREATE POLICY conversation_members_member_select ON public.conversation_members
    FOR SELECT TO authenticated
    USING (public.eduforge_is_conversation_member(conversation_id));
CREATE POLICY conversation_members_owner_insert ON public.conversation_members
    FOR INSERT TO authenticated
    WITH CHECK (public.eduforge_can_add_conversation_member(conversation_id, user_id));
CREATE POLICY conversation_members_self_read_update ON public.conversation_members
    FOR UPDATE TO authenticated
    USING (user_id = auth.uid())
    WITH CHECK (user_id = auth.uid());

CREATE POLICY messages_member_select ON public.messages
    FOR SELECT TO authenticated
    USING (public.eduforge_is_conversation_member(conversation_id));
CREATE POLICY messages_member_insert ON public.messages
    FOR INSERT TO authenticated
    WITH CHECK (
        user_id = auth.uid()
        AND public.eduforge_is_conversation_member(conversation_id)
    );

GRANT USAGE ON SCHEMA public TO authenticated;
REVOKE ALL PRIVILEGES ON TABLE public.conversations, public.conversation_members, public.messages
    FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.conversations TO authenticated;
GRANT SELECT, INSERT ON public.conversation_members TO authenticated;
GRANT UPDATE (last_read_at) ON public.conversation_members TO authenticated;
GRANT SELECT, INSERT ON public.messages TO authenticated;

REVOKE ALL ON FUNCTION public.eduforge_is_conversation_member(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.eduforge_is_conversation_owner(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.eduforge_can_add_conversation_member(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.eduforge_search_students(text, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.eduforge_validate_student_ids(uuid[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.eduforge_conversation_members(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.eduforge_set_conversation_last_message() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.eduforge_is_conversation_member(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.eduforge_is_conversation_owner(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.eduforge_can_add_conversation_member(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.eduforge_search_students(text, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.eduforge_validate_student_ids(uuid[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.eduforge_conversation_members(uuid) TO authenticated;

-- Supabase projects expose the supabase_realtime publication by default. Keep
-- this migration usable in isolated PostgreSQL tests that do not define it.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
       AND NOT EXISTS (
           SELECT 1 FROM pg_publication_tables
           WHERE pubname = 'supabase_realtime'
             AND schemaname = 'public'
             AND tablename = 'messages'
       ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.messages;
    END IF;
END;
$$;
