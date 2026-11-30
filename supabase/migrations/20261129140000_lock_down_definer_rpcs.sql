-- Lock down exposed SECURITY DEFINER functions found by Supabase Security Advisor.
-- Trigger functions are not public RPC endpoints; revoke direct API execution.
REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.prepare_arhio_message() FROM PUBLIC, anon, authenticated;

-- Expiry cleanup is a privileged maintenance operation, not a client RPC.
REVOKE ALL ON FUNCTION public.delete_expired_stories() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_expired_stories() TO service_role;

-- View-once RPC is authenticated-only and supports group participants.
CREATE OR REPLACE FUNCTION public.mark_message_viewed(message_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  UPDATE public.messages m
  SET viewed_at = now(),
      expires_at = now()
  WHERE m.id = message_id
    AND m.view_once = true
    AND m.viewed_at IS NULL
    AND EXISTS (
      SELECT 1
      FROM public.conversations c
      WHERE c.id = m.conversation_id
        AND (
          (c.is_group = false AND auth.uid() IN (c.user_one, c.user_two))
          OR (c.is_group = true AND private.is_arhio_group_member(c.id))
        )
    );
END;
$function$;
REVOKE ALL ON FUNCTION public.mark_message_viewed(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_message_viewed(uuid) TO authenticated;

-- Fold group membership into the existing roster SELECT policy.
DROP POLICY IF EXISTS "Users can view conversation members" ON public.conversation_members;
DROP POLICY IF EXISTS conversation_members_group_select ON public.conversation_members;
CREATE POLICY conversation_members_participant_select ON public.conversation_members
FOR SELECT TO authenticated
USING (
  user_id = (SELECT auth.uid())
  OR EXISTS (
    SELECT 1 FROM public.conversations c
    WHERE c.id = conversation_members.conversation_id
      AND (SELECT auth.uid()) IN (c.user_one, c.user_two)
  )
  OR private.is_arhio_group_member(conversation_id)
);
