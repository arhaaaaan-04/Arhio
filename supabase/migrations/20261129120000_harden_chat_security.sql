-- Arhio production hardening: safe group membership and group-aware chat access.
-- Idempotent corrective migration. Does not delete existing conversations or messages.

ALTER TABLE public.conversations
  ADD COLUMN IF NOT EXISTS is_group boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS group_name text,
  ADD COLUMN IF NOT EXISTS created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS reply_to_message_id uuid REFERENCES public.messages(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS edited_at timestamptz;

CREATE TABLE IF NOT EXISTS public.group_members (
  conversation_id uuid NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('owner','admin','member')),
  joined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (conversation_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_group_members_user ON public.group_members(user_id, conversation_id);
ALTER TABLE public.group_members ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.message_reactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id uuid NOT NULL REFERENCES public.messages(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  reaction text NOT NULL CHECK (reaction IN ('👍','❤️','😂','😮','😢','🔥')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(message_id, user_id, reaction)
);
CREATE INDEX IF NOT EXISTS idx_message_reactions_message ON public.message_reactions(message_id);
ALTER TABLE public.message_reactions ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.conversation_pins (
  conversation_id uuid NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  message_id uuid NOT NULL REFERENCES public.messages(id) ON DELETE CASCADE,
  pinned_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  pinned_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (conversation_id, message_id)
);
ALTER TABLE public.conversation_pins ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, DELETE ON public.group_members TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.message_reactions TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.conversation_pins TO authenticated;

-- SECURITY DEFINER membership predicate avoids recursive RLS policy evaluation.
CREATE OR REPLACE FUNCTION public.is_arhio_group_member(p_conversation_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.group_members gm
    WHERE gm.conversation_id = p_conversation_id
      AND gm.user_id = auth.uid()
  );
$$;
REVOKE ALL ON FUNCTION public.is_arhio_group_member(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_arhio_group_member(uuid) TO authenticated;

-- A user may see their own membership; group creators may see all members.
DROP POLICY IF EXISTS group_members_participant_select ON public.group_members;
DROP POLICY IF EXISTS "group_members_participant_select" ON public.group_members;
CREATE POLICY group_members_participant_select ON public.group_members
  FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.conversations c
      WHERE c.id = group_members.conversation_id
        AND c.created_by = auth.uid()
    )
  );

-- Only the group creator may add members. Self-join is intentionally forbidden.
DROP POLICY IF EXISTS group_members_self_insert ON public.group_members;
DROP POLICY IF EXISTS "group_members_self_insert" ON public.group_members;
DROP POLICY IF EXISTS group_members_owner_insert ON public.group_members;
DROP POLICY IF EXISTS "group_members_owner_insert" ON public.group_members;
CREATE POLICY group_members_creator_insert ON public.group_members
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.conversations c
      WHERE c.id = group_members.conversation_id
        AND c.is_group = true
        AND c.created_by = auth.uid()
    )
  );

DROP POLICY IF EXISTS group_members_owner_delete ON public.group_members;
DROP POLICY IF EXISTS "group_members_owner_delete" ON public.group_members;
CREATE POLICY group_members_creator_or_self_delete ON public.group_members
  FOR DELETE TO authenticated
  USING (
    user_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.conversations c
      WHERE c.id = group_members.conversation_id
        AND c.created_by = auth.uid()
    )
  );

-- Group members can read the group conversation row without recursive RLS.
DROP POLICY IF EXISTS conversations_group_member_select ON public.conversations;
CREATE POLICY conversations_group_member_select ON public.conversations
  FOR SELECT TO authenticated
  USING (
    is_group = true
    AND (created_by = auth.uid() OR public.is_arhio_group_member(id))
  );

-- Group-aware message access. Existing direct-chat policies are retained.
DROP POLICY IF EXISTS message_group_select ON public.messages;
CREATE POLICY message_group_select ON public.messages
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.conversations c
      WHERE c.id = messages.conversation_id
        AND c.is_group = true
        AND public.is_arhio_group_member(c.id)
    )
  );

DROP POLICY IF EXISTS message_group_insert ON public.messages;
CREATE POLICY message_group_insert ON public.messages
  FOR INSERT TO authenticated
  WITH CHECK (
    sender_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.conversations c
      WHERE c.id = messages.conversation_id
        AND c.is_group = true
        AND public.is_arhio_group_member(c.id)
    )
  );

DROP POLICY IF EXISTS message_group_update ON public.messages;
CREATE POLICY message_group_update ON public.messages
  FOR UPDATE TO authenticated
  USING (
    sender_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.conversations c
      WHERE c.id = messages.conversation_id
        AND (NOT c.is_group OR public.is_arhio_group_member(c.id))
    )
  )
  WITH CHECK (sender_id = auth.uid());

-- Reaction reads/writes are limited to actual participants.
DROP POLICY IF EXISTS message_reactions_participant_select ON public.message_reactions;
DROP POLICY IF EXISTS "message_reactions_participant_select" ON public.message_reactions;
CREATE POLICY message_reactions_participant_select ON public.message_reactions
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.messages m
      JOIN public.conversations c ON c.id = m.conversation_id
      WHERE m.id = message_reactions.message_id
        AND (
          (NOT c.is_group AND auth.uid() IN (c.user_one, c.user_two))
          OR (c.is_group AND public.is_arhio_group_member(c.id))
        )
    )
  );

DROP POLICY IF EXISTS message_reactions_own_insert ON public.message_reactions;
DROP POLICY IF EXISTS "message_reactions_own_insert" ON public.message_reactions;
CREATE POLICY message_reactions_own_insert ON public.message_reactions
  FOR INSERT TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.messages m
      JOIN public.conversations c ON c.id = m.conversation_id
      WHERE m.id = message_reactions.message_id
        AND (
          (NOT c.is_group AND auth.uid() IN (c.user_one, c.user_two))
          OR (c.is_group AND public.is_arhio_group_member(c.id))
        )
    )
  );

DROP POLICY IF EXISTS message_reactions_own_delete ON public.message_reactions;
DROP POLICY IF EXISTS "message_reactions_own_delete" ON public.message_reactions;
CREATE POLICY message_reactions_own_delete ON public.message_reactions
  FOR DELETE TO authenticated
  USING (user_id = auth.uid());

-- Pins are visible and mutable only to conversation participants.
DROP POLICY IF EXISTS conversation_pins_participant_select ON public.conversation_pins;
DROP POLICY IF EXISTS "conversation_pins_participant_select" ON public.conversation_pins;
CREATE POLICY conversation_pins_participant_select ON public.conversation_pins
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.conversations c
      WHERE c.id = conversation_pins.conversation_id
        AND (
          (NOT c.is_group AND auth.uid() IN (c.user_one, c.user_two))
          OR (c.is_group AND public.is_arhio_group_member(c.id))
        )
    )
  );

DROP POLICY IF EXISTS conversation_pins_participant_insert ON public.conversation_pins;
DROP POLICY IF EXISTS "conversation_pins_participant_insert" ON public.conversation_pins;
CREATE POLICY conversation_pins_participant_insert ON public.conversation_pins
  FOR INSERT TO authenticated
  WITH CHECK (
    pinned_by = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.conversations c
      WHERE c.id = conversation_pins.conversation_id
        AND (
          (NOT c.is_group AND auth.uid() IN (c.user_one, c.user_two))
          OR (c.is_group AND public.is_arhio_group_member(c.id))
        )
    )
  );

DROP POLICY IF EXISTS conversation_pins_participant_delete ON public.conversation_pins;
DROP POLICY IF EXISTS "conversation_pins_participant_delete" ON public.conversation_pins;
CREATE POLICY conversation_pins_participant_delete ON public.conversation_pins
  FOR DELETE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.conversations c
      WHERE c.id = conversation_pins.conversation_id
        AND (
          (NOT c.is_group AND auth.uid() IN (c.user_one, c.user_two))
          OR (c.is_group AND public.is_arhio_group_member(c.id))
        )
    )
  );

-- Private media remains private; group members may read media attached to their messages.
DROP POLICY IF EXISTS chat_media_participant_read ON storage.objects;
DROP POLICY IF EXISTS "chat_media_participant_read" ON storage.objects;
CREATE POLICY chat_media_participant_read ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'chat-media'
    AND EXISTS (
      SELECT 1
      FROM public.messages m
      JOIN public.conversations c ON c.id = m.conversation_id
      WHERE m.media_path = storage.objects.name
        AND (
          (NOT c.is_group AND auth.uid() IN (c.user_one, c.user_two))
          OR (c.is_group AND public.is_arhio_group_member(c.id))
        )
        AND (m.expires_at IS NULL OR m.expires_at > now())
    )
  );

-- Enable realtime for collaborative chat metadata.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename='message_reactions') THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.message_reactions;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename='conversation_pins') THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.conversation_pins;
    END IF;
  END IF;
END;
$$;
