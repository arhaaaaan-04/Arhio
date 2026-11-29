-- Arhio chat media support.
-- Extends the existing messages model without replacing the existing chat architecture.

ALTER TABLE public.messages
  ALTER COLUMN body DROP NOT NULL;

ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS message_type text NOT NULL DEFAULT 'text'
    CHECK (message_type IN ('text', 'image', 'video', 'voice', 'gif', 'sticker', 'file')),
  ADD COLUMN IF NOT EXISTS media_path text,
  ADD COLUMN IF NOT EXISTS media_name text,
  ADD COLUMN IF NOT EXISTS media_mime_type text,
  ADD COLUMN IF NOT EXISTS media_size_bytes bigint,
  ADD COLUMN IF NOT EXISTS media_duration_ms integer;

ALTER TABLE public.messages
  DROP CONSTRAINT IF EXISTS messages_body_check;

ALTER TABLE public.messages
  ADD CONSTRAINT messages_content_check CHECK (
    (message_type = 'text' AND length(trim(coalesce(body, ''))) BETWEEN 1 AND 4000
      AND media_path IS NULL)
    OR
    (message_type <> 'text' AND media_path IS NOT NULL
      AND coalesce(length(trim(body)), 0) <= 4000)
  );

CREATE INDEX IF NOT EXISTS idx_messages_type
  ON public.messages (conversation_id, message_type, created_at DESC);

DROP POLICY IF EXISTS "message_sender_insert" ON public.messages;
CREATE POLICY "message_sender_insert"
ON public.messages FOR INSERT TO authenticated
WITH CHECK (
  sender_id = auth.uid()
  AND (
    (message_type = 'text' AND length(trim(coalesce(body, ''))) BETWEEN 1 AND 4000 AND media_path IS NULL)
    OR
    (message_type <> 'text' AND media_path IS NOT NULL AND coalesce(length(trim(body)), 0) <= 4000)
  )
  AND EXISTS (
    SELECT 1 FROM public.conversations c
    WHERE c.id = messages.conversation_id
      AND auth.uid() IN (c.user_one, c.user_two)
  )
);

GRANT UPDATE ON public.messages TO authenticated;

DROP POLICY IF EXISTS "message_sender_update" ON public.messages;
CREATE POLICY "message_sender_update"
ON public.messages FOR UPDATE TO authenticated
USING (sender_id = auth.uid())
WITH CHECK (sender_id = auth.uid());

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'chat-media',
  'chat-media',
  false,
  52428800,
  ARRAY[
    'image/jpeg','image/png','image/webp','image/gif',
    'video/mp4','video/webm','video/quicktime',
    'audio/webm','audio/ogg','audio/mp4','audio/mpeg',
    'application/pdf','text/plain',
    'application/zip','application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  ]
)
ON CONFLICT (id) DO UPDATE
SET public = false,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "chat_media_owner_insert" ON storage.objects;
CREATE POLICY "chat_media_owner_insert"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'chat-media'
  AND (storage.foldername(name))[1] = auth.uid()::text
);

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
      AND auth.uid() IN (c.user_one, c.user_two)
      AND (m.expires_at IS NULL OR m.expires_at > now())
  )
);

DROP POLICY IF EXISTS "chat_media_owner_delete" ON storage.objects;
CREATE POLICY "chat_media_owner_delete"
ON storage.objects FOR DELETE TO authenticated
USING (
  bucket_id = 'chat-media'
  AND (storage.foldername(name))[1] = auth.uid()::text
);

-- Keep Realtime aware of message inserts/updates/deletes.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'messages'
    ) THEN
      BEGIN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.messages;
      EXCEPTION WHEN insufficient_privilege THEN NULL;
      END;
    END IF;
  END IF;
END;
$$;
