-- Consolidate overlapping chat RLS policies and support group roster reads.
-- Replaces permissive OR-combined policies with one explicit participant rule per action.

DROP POLICY IF EXISTS "Users can view their conversations" ON public.conversations;
DROP POLICY IF EXISTS conversations_group_member_select ON public.conversations;
CREATE POLICY conversations_participant_select ON public.conversations
FOR SELECT TO authenticated
USING (
  (SELECT auth.uid()) IN (user_one, user_two)
  OR (is_group = true AND private.is_arhio_group_member(id))
);

DROP POLICY IF EXISTS "Users can view messages" ON public.messages;
DROP POLICY IF EXISTS message_group_select ON public.messages;
CREATE POLICY messages_participant_select ON public.messages
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.conversations c
    WHERE c.id = messages.conversation_id
      AND (
        (SELECT auth.uid()) IN (c.user_one, c.user_two)
        OR (c.is_group = true AND private.is_arhio_group_member(c.id))
      )
  )
);

DROP POLICY IF EXISTS "Users can send messages" ON public.messages;
DROP POLICY IF EXISTS "message_sender_insert" ON public.messages;
DROP POLICY IF EXISTS message_group_insert ON public.messages;
CREATE POLICY messages_participant_insert ON public.messages
FOR INSERT TO authenticated
WITH CHECK (
  sender_id = (SELECT auth.uid())
  AND (
    (message_type = 'text' AND length(trim(coalesce(body, ''))) BETWEEN 1 AND 4000 AND media_path IS NULL)
    OR (message_type <> 'text' AND media_path IS NOT NULL AND coalesce(length(trim(body)), 0) <= 4000)
  )
  AND EXISTS (
    SELECT 1 FROM public.conversations c
    WHERE c.id = messages.conversation_id
      AND (
        (c.is_group = false AND (SELECT auth.uid()) IN (c.user_one, c.user_two))
        OR (c.is_group = true AND private.is_arhio_group_member(c.id))
      )
  )
);

DROP POLICY IF EXISTS "Users can update messages" ON public.messages;
DROP POLICY IF EXISTS message_sender_update ON public.messages;
DROP POLICY IF EXISTS message_group_update ON public.messages;
CREATE POLICY messages_sender_update ON public.messages
FOR UPDATE TO authenticated
USING (
  sender_id = (SELECT auth.uid())
  AND EXISTS (
    SELECT 1 FROM public.conversations c
    WHERE c.id = messages.conversation_id
      AND (
        (c.is_group = false AND (SELECT auth.uid()) IN (c.user_one, c.user_two))
        OR (c.is_group = true AND private.is_arhio_group_member(c.id))
      )
  )
)
WITH CHECK (
  sender_id = (SELECT auth.uid())
  AND EXISTS (
    SELECT 1 FROM public.conversations c
    WHERE c.id = messages.conversation_id
      AND (
        (c.is_group = false AND (SELECT auth.uid()) IN (c.user_one, c.user_two))
        OR (c.is_group = true AND private.is_arhio_group_member(c.id))
      )
  )
);

DROP POLICY IF EXISTS messages_sender_delete_only ON public.messages;
CREATE POLICY messages_sender_delete_only ON public.messages
FOR DELETE TO authenticated
USING (sender_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS conversation_members_group_select ON public.conversation_members;
CREATE POLICY conversation_members_group_select ON public.conversation_members
FOR SELECT TO authenticated
USING (
  private.is_arhio_group_member(conversation_id)
);

DROP POLICY IF EXISTS group_members_participant_select ON public.group_members;
DROP POLICY IF EXISTS "group_members_participant_select" ON public.group_members;
CREATE POLICY group_members_participant_select ON public.group_members
FOR SELECT TO authenticated
USING (
  user_id = (SELECT auth.uid())
  OR private.is_arhio_group_member(conversation_id)
  OR EXISTS (
    SELECT 1 FROM public.conversations c
    WHERE c.id = group_members.conversation_id
      AND c.created_by = (SELECT auth.uid())
  )
);
