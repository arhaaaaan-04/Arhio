-- Arhio chat: replies, reactions, editing, typing/presence support, pins and groups.
-- This extends the existing chat architecture; it does not replace existing 1:1 conversations.

ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS reply_to_message_id uuid REFERENCES public.messages(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS edited_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_messages_reply_to
  ON public.messages (reply_to_message_id);

CREATE TABLE IF NOT EXISTS public.group_members (
  conversation_id uuid NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('owner','admin','member')),
  joined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (conversation_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_group_members_user
  ON public.group_members(user_id, conversation_id);

ALTER TABLE public.group_members ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "group_members_participant_select" ON public.group_members;
CREATE POLICY "group_members_participant_select"
ON public.group_members FOR SELECT TO authenticated
USING (
  user_id = auth.uid()
  OR EXISTS (
    SELECT 1 FROM public.conversations c
    WHERE c.id = group_members.conversation_id AND c.created_by = auth.uid()
  )
);

DROP POLICY IF EXISTS "group_members_owner_insert" ON public.group_members;
CREATE POLICY "group_members_owner_insert"
ON public.group_members FOR INSERT TO authenticated
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.conversations c
    WHERE c.id = group_members.conversation_id
      AND c.is_group = true
      AND c.created_by = auth.uid()
  )
);

DROP POLICY IF EXISTS "group_members_self_insert" ON public.group_members;
CREATE POLICY "group_members_self_insert"
ON public.group_members FOR INSERT TO authenticated
WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "group_members_owner_delete" ON public.group_members;
CREATE POLICY "group_members_owner_delete"
ON public.group_members FOR DELETE TO authenticated
USING (
  user_id = auth.uid()
  OR EXISTS (
    SELECT 1 FROM public.group_members own
    WHERE own.conversation_id = group_members.conversation_id
      AND own.user_id = auth.uid()
      AND own.role IN ('owner','admin')
  )
);

CREATE TABLE IF NOT EXISTS public.message_reactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id uuid NOT NULL REFERENCES public.messages(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  reaction text NOT NULL CHECK (reaction IN ('👍','❤️','😂','😮','😢','🔥')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(message_id, user_id, reaction)
);

CREATE INDEX IF NOT EXISTS idx_message_reactions_message
  ON public.message_reactions(message_id);

ALTER TABLE public.message_reactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "message_reactions_participant_select" ON public.message_reactions;
CREATE POLICY "message_reactions_participant_select"
ON public.message_reactions FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.messages m
    JOIN public.conversations c ON c.id = m.conversation_id
    WHERE m.id = message_reactions.message_id
      AND (
        auth.uid() IN (c.user_one, c.user_two)
        OR EXISTS (
          SELECT 1 FROM public.group_members gm
          WHERE gm.conversation_id = c.id AND gm.user_id = auth.uid()
        )
      )
  )
);

DROP POLICY IF EXISTS "message_reactions_own_insert" ON public.message_reactions;
CREATE POLICY "message_reactions_own_insert"
ON public.message_reactions FOR INSERT TO authenticated
WITH CHECK (
  user_id = auth.uid()
  AND EXISTS (
    SELECT 1 FROM public.messages m
    JOIN public.conversations c ON c.id = m.conversation_id
    WHERE m.id = message_reactions.message_id
      AND (
        auth.uid() IN (c.user_one, c.user_two)
        OR EXISTS (
          SELECT 1 FROM public.group_members gm
          WHERE gm.conversation_id = c.id AND gm.user_id = auth.uid()
        )
      )
  )
);

DROP POLICY IF EXISTS "message_reactions_own_delete" ON public.message_reactions;
CREATE POLICY "message_reactions_own_delete"
ON public.message_reactions FOR DELETE TO authenticated
USING (user_id = auth.uid());

ALTER TABLE public.conversations
  ADD COLUMN IF NOT EXISTS is_group boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS group_name text,
  ADD COLUMN IF NOT EXISTS created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS public.group_members (
  conversation_id uuid NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('owner','admin','member')),
  joined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (conversation_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_group_members_user
  ON public.group_members(user_id, conversation_id);

ALTER TABLE public.group_members ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "group_members_participant_select" ON public.group_members;
CREATE POLICY "group_members_participant_select"
ON public.group_members FOR SELECT TO authenticated
USING (
  user_id = auth.uid()
  OR EXISTS (
    SELECT 1 FROM public.group_members own
    WHERE own.conversation_id = group_members.conversation_id
      AND own.user_id = auth.uid()
  )
);

DROP POLICY IF EXISTS "group_members_owner_insert" ON public.group_members;
CREATE POLICY "group_members_owner_insert"
ON public.group_members FOR INSERT TO authenticated
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.conversations c
    WHERE c.id = group_members.conversation_id
      AND c.is_group = true
      AND c.created_by = auth.uid()
  )
);

DROP POLICY IF EXISTS "group_members_self_insert" ON public.group_members;
CREATE POLICY "group_members_self_insert"
ON public.group_members FOR INSERT TO authenticated
WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "group_members_owner_delete" ON public.group_members;
CREATE POLICY "group_members_owner_delete"
ON public.group_members FOR DELETE TO authenticated
USING (
  user_id = auth.uid()
  OR EXISTS (
    SELECT 1 FROM public.group_members own
    WHERE own.conversation_id = group_members.conversation_id
      AND own.user_id = auth.uid()
      AND own.role IN ('owner','admin')
  )
);

-- Group-aware message access. Existing 1:1 policies remain in place.
DROP POLICY IF EXISTS "message_group_select" ON public.messages;
CREATE POLICY "message_group_select"
ON public.messages FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.conversations c
    WHERE c.id = messages.conversation_id
      AND (
        auth.uid() IN (c.user_one, c.user_two)
        OR EXISTS (
          SELECT 1 FROM public.group_members gm
          WHERE gm.conversation_id = c.id AND gm.user_id = auth.uid()
        )
      )
);

DROP POLICY IF EXISTS "message_group_insert" ON public.messages;
CREATE POLICY "message_group_insert"
ON public.messages FOR INSERT TO authenticated
WITH CHECK (
  sender_id = auth.uid()
  AND EXISTS (
    SELECT 1 FROM public.conversations c
    WHERE c.id = messages.conversation_id
      AND (
        auth.uid() IN (c.user_one, c.user_two)
        OR EXISTS (
          SELECT 1 FROM public.group_members gm
          WHERE gm.conversation_id = c.id AND gm.user_id = auth.uid()
        )
      )
);

DROP POLICY IF EXISTS "message_group_update" ON public.messages;
CREATE POLICY "message_group_update"
ON public.messages FOR UPDATE TO authenticated
USING (sender_id = auth.uid())
WITH CHECK (sender_id = auth.uid());

-- Let group media be read by group members too.
DROP POLICY IF EXISTS "chat_media_participant_read" ON storage.objects;
CREATE POLICY "chat_media_participant_read"
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'chat-media'
  AND EXISTS (
    SELECT 1
    FROM public.messages m
    JOIN public.conversations c ON c.id = m.conversation_id
    WHERE m.media_path = storage.objects.name
      AND (
        auth.uid() IN (c.user_one, c.user_two)
        OR EXISTS (
          SELECT 1 FROM public.group_members gm
          WHERE gm.conversation_id = c.id AND gm.user_id = auth.uid()
        )
      )
      AND (m.expires_at IS NULL OR m.expires_at > now())
  )
);

CREATE TABLE IF NOT EXISTS public.conversation_pins (
  conversation_id uuid NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  message_id uuid NOT NULL REFERENCES public.messages(id) ON DELETE CASCADE,
  pinned_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  pinned_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (conversation_id, message_id)
);

ALTER TABLE public.conversation_pins ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "conversation_pins_participant_select" ON public.conversation_pins;
CREATE POLICY "conversation_pins_participant_select"
ON public.conversation_pins FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.conversations c
    WHERE c.id = conversation_pins.conversation_id
      AND (
        auth.uid() IN (c.user_one, c.user_two)
        OR EXISTS (
          SELECT 1 FROM public.group_members gm
          WHERE gm.conversation_id = c.id AND gm.user_id = auth.uid()
        )
      )
);

DROP POLICY IF EXISTS "conversation_pins_participant_insert" ON public.conversation_pins;
CREATE POLICY "conversation_pins_participant_insert"
ON public.conversation_pins FOR INSERT TO authenticated
WITH CHECK (
  pinned_by = auth.uid()
  AND EXISTS (
    SELECT 1 FROM public.conversations c
    WHERE c.id = conversation_pins.conversation_id
      AND (
        auth.uid() IN (c.user_one, c.user_two)
        OR EXISTS (
          SELECT 1 FROM public.group_members gm
          WHERE gm.conversation_id = c.id AND gm.user_id = auth.uid()
        )
      )
);

DROP POLICY IF EXISTS "conversation_pins_participant_delete" ON public.conversation_pins;
CREATE POLICY "conversation_pins_participant_delete"
ON public.conversation_pins FOR DELETE TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.conversations c
    WHERE c.id = conversation_pins.conversation_id
      AND (
        auth.uid() IN (c.user_one, c.user_two)
        OR EXISTS (
          SELECT 1 FROM public.group_members gm
          WHERE gm.conversation_id = c.id AND gm.user_id = auth.uid()
        )
      )
);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'message_reactions'
    ) THEN
      BEGIN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.message_reactions;
      EXCEPTION WHEN insufficient_privilege THEN NULL;
      END;
    END IF;
  END IF;
END;
$$;
