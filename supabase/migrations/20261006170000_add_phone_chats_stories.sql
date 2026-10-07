-- Arhio phone profile defaults, private conversations, and expiring stories.

-- Phone-auth signups have no email address. Give every new account a stable,
-- non-empty temporary username; the signup UI can replace it after verification.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  base_name text;
BEGIN
  base_name := lower(regexp_replace(
    coalesce(
      NEW.raw_user_meta_data->>'username',
      nullif(split_part(coalesce(NEW.email, ''), '@', 1), ''),
      'member'
    ),
    '[^a-zA-Z0-9_.]+', '_', 'g'
  ));
  base_name := trim(both '_' from base_name);
  IF length(base_name) < 3 THEN
    base_name := 'member';
  END IF;

  INSERT INTO public.profiles (id, username, display_name)
  VALUES (
    NEW.id,
    left(base_name, 16) || '_' || left(replace(NEW.id::text, '-', ''), 8),
    coalesce(NEW.raw_user_meta_data->>'display_name', base_name)
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

CREATE TABLE IF NOT EXISTS public.conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_one uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  user_two uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  retention_hours integer NOT NULL DEFAULT 0 CHECK (retention_hours IN (0, 24, 168)),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (user_one < user_two),
  UNIQUE (user_one, user_two)
);

CREATE TABLE IF NOT EXISTS public.conversation_members (
  conversation_id uuid NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  hidden_at timestamptz,
  last_read_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (conversation_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  sender_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  body text NOT NULL CHECK (length(trim(body)) BETWEEN 1 AND 4000),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_conversations_user_one_updated
  ON public.conversations (user_one, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_conversations_user_two_updated
  ON public.conversations (user_two, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_messages_conversation_created
  ON public.messages (conversation_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_messages_expiration
  ON public.messages (expires_at) WHERE expires_at IS NOT NULL;

ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversation_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "conversation_participant_select" ON public.conversations;
CREATE POLICY "conversation_participant_select"
ON public.conversations FOR SELECT TO authenticated
USING (auth.uid() IN (user_one, user_two));

DROP POLICY IF EXISTS "conversation_participant_insert" ON public.conversations;
CREATE POLICY "conversation_participant_insert"
ON public.conversations FOR INSERT TO authenticated
WITH CHECK (
  auth.uid() IN (user_one, user_two)
  AND user_one <> user_two
  AND user_one < user_two
);

DROP POLICY IF EXISTS "conversation_participant_update" ON public.conversations;
CREATE POLICY "conversation_participant_update"
ON public.conversations FOR UPDATE TO authenticated
USING (auth.uid() IN (user_one, user_two))
WITH CHECK (auth.uid() IN (user_one, user_two));

REVOKE UPDATE ON public.conversations FROM authenticated;
GRANT SELECT, INSERT ON public.conversations TO authenticated;
GRANT UPDATE (retention_hours) ON public.conversations TO authenticated;

DROP POLICY IF EXISTS "conversation_member_select_own" ON public.conversation_members;
CREATE POLICY "conversation_member_select_own"
ON public.conversation_members FOR SELECT TO authenticated
USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "conversation_member_update_own" ON public.conversation_members;
CREATE POLICY "conversation_member_update_own"
ON public.conversation_members FOR UPDATE TO authenticated
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);

REVOKE UPDATE ON public.conversation_members FROM authenticated;
GRANT SELECT ON public.conversation_members TO authenticated;
GRANT UPDATE (hidden_at, last_read_at) ON public.conversation_members TO authenticated;

DROP POLICY IF EXISTS "message_participant_select" ON public.messages;
CREATE POLICY "message_participant_select"
ON public.messages FOR SELECT TO authenticated
USING (
  (expires_at IS NULL OR expires_at > now())
  AND EXISTS (
    SELECT 1 FROM public.conversations c
    WHERE c.id = messages.conversation_id
      AND auth.uid() IN (c.user_one, c.user_two)
  )
);

DROP POLICY IF EXISTS "message_sender_insert" ON public.messages;
CREATE POLICY "message_sender_insert"
ON public.messages FOR INSERT TO authenticated
WITH CHECK (
  sender_id = auth.uid()
  AND length(trim(body)) BETWEEN 1 AND 4000
  AND EXISTS (
    SELECT 1 FROM public.conversations c
    WHERE c.id = messages.conversation_id
      AND auth.uid() IN (c.user_one, c.user_two)
  )
);

DROP POLICY IF EXISTS "message_sender_delete" ON public.messages;
CREATE POLICY "message_sender_delete"
ON public.messages FOR DELETE TO authenticated
USING (sender_id = auth.uid());
GRANT SELECT, INSERT, DELETE ON public.messages TO authenticated;

CREATE OR REPLACE FUNCTION public.protect_conversation_identity()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.id <> OLD.id
    OR NEW.user_one <> OLD.user_one
    OR NEW.user_two <> OLD.user_two
    OR NEW.created_at <> OLD.created_at
  THEN
    RAISE EXCEPTION 'Conversation participants and identity cannot be changed';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS protect_conversation_identity_before_update ON public.conversations;
CREATE TRIGGER protect_conversation_identity_before_update
BEFORE UPDATE ON public.conversations
FOR EACH ROW EXECUTE FUNCTION public.protect_conversation_identity();

CREATE OR REPLACE FUNCTION public.initialize_conversation_members()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.conversation_members (conversation_id, user_id)
  VALUES (NEW.id, NEW.user_one), (NEW.id, NEW.user_two)
  ON CONFLICT DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_conversation_created ON public.conversations;
CREATE TRIGGER on_conversation_created
AFTER INSERT ON public.conversations
FOR EACH ROW EXECUTE FUNCTION public.initialize_conversation_members();

CREATE OR REPLACE FUNCTION public.prepare_arhio_message()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  keep_hours integer;
BEGIN
  SELECT retention_hours INTO keep_hours
  FROM public.conversations
  WHERE id = NEW.conversation_id;

  NEW.sender_id := auth.uid();
  NEW.created_at := now();
  NEW.expires_at := CASE
    WHEN coalesce(keep_hours, 0) = 0 THEN NULL
    ELSE now() + make_interval(hours => keep_hours)
  END;

  UPDATE public.conversations
  SET updated_at = NEW.created_at
  WHERE id = NEW.conversation_id;
  UPDATE public.conversation_members
  SET hidden_at = NULL
  WHERE conversation_id = NEW.conversation_id;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS before_arhio_message_insert ON public.messages;
CREATE TRIGGER before_arhio_message_insert
BEFORE INSERT ON public.messages
FOR EACH ROW EXECUTE FUNCTION public.prepare_arhio_message();

CREATE TABLE IF NOT EXISTS public.stories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  image_path text NOT NULL,
  caption text NOT NULL DEFAULT '' CHECK (length(caption) <= 200),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '24 hours'),
  CHECK (expires_at <= created_at + interval '24 hours')
);

CREATE INDEX IF NOT EXISTS idx_stories_expiration_user
  ON public.stories (expires_at, user_id, created_at DESC);

ALTER TABLE public.stories ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "stories_followed_active_select" ON public.stories;
CREATE POLICY "stories_followed_active_select"
ON public.stories FOR SELECT TO authenticated
USING (
  expires_at > now()
  AND (
    user_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.follows f
      WHERE f.follower_id = auth.uid()
        AND f.following_id = stories.user_id
    )
  )
);

DROP POLICY IF EXISTS "stories_owner_insert" ON public.stories;
CREATE POLICY "stories_owner_insert"
ON public.stories FOR INSERT TO authenticated
WITH CHECK (
  user_id = auth.uid()
  AND image_path LIKE auth.uid()::text || '/%'
  AND expires_at <= now() + interval '24 hours'
  AND expires_at > now()
);

DROP POLICY IF EXISTS "stories_owner_delete" ON public.stories;
CREATE POLICY "stories_owner_delete"
ON public.stories FOR DELETE TO authenticated
USING (user_id = auth.uid());
GRANT SELECT, INSERT, DELETE ON public.stories TO authenticated;

CREATE OR REPLACE FUNCTION public.set_arhio_story_expiration()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.created_at := now();
  NEW.expires_at := NEW.created_at + interval '24 hours';
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS before_story_insert ON public.stories;
CREATE TRIGGER before_story_insert
BEFORE INSERT ON public.stories
FOR EACH ROW EXECUTE FUNCTION public.set_arhio_story_expiration();

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('stories', 'stories', false, 10485760, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO UPDATE
SET public = false,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "stories_storage_owner_insert" ON storage.objects;
CREATE POLICY "stories_storage_owner_insert"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'stories'
  AND (storage.foldername(name))[1] = auth.uid()::text
);

DROP POLICY IF EXISTS "stories_storage_authorized_read" ON storage.objects;
CREATE POLICY "stories_storage_authorized_read"
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'stories'
  AND EXISTS (
    SELECT 1
    FROM public.stories s
    WHERE s.image_path = storage.objects.name
      AND s.expires_at > now()
      AND (
        s.user_id = auth.uid()
        OR EXISTS (
          SELECT 1 FROM public.follows f
          WHERE f.follower_id = auth.uid()
            AND f.following_id = s.user_id
        )
      )
  )
);

DROP POLICY IF EXISTS "stories_storage_owner_delete" ON storage.objects;
CREATE POLICY "stories_storage_owner_delete"
ON storage.objects FOR DELETE TO authenticated
USING (
  bucket_id = 'stories'
  AND (storage.foldername(name))[1] = auth.uid()::text
);

-- Keep private chat updates visible to Realtime clients when the publication is enabled.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'messages'
    ) THEN
      BEGIN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.messages;
      EXCEPTION
        WHEN insufficient_privilege THEN NULL;
      END;
    END IF;
  END IF;
END;
$$;

-- Supabase projects with pg_cron installed periodically remove expired rows;
-- RLS still blocks access immediately even when scheduled cleanup is unavailable.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    EXECUTE $schedule$
      SELECT cron.schedule(
        'arhio-expiring-content-cleanup',
        '*/15 * * * *',
        'DELETE FROM public.messages WHERE expires_at IS NOT NULL AND expires_at <= now()'
      )
    $schedule$;
    EXECUTE $schedule$
      SELECT cron.schedule(
        'arhio-expired-stories-cleanup',
        '*/15 * * * *',
        'DELETE FROM public.stories WHERE expires_at <= now()'
      )
    $schedule$;
  END IF;
EXCEPTION
  WHEN OTHERS THEN NULL;
END;
$$;
