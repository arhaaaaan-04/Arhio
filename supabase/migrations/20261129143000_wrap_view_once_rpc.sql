-- Keep the exposed RPC as SECURITY INVOKER; isolate privileged work in private schema.
CREATE OR REPLACE FUNCTION private.mark_message_viewed(p_message_id uuid)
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
  WHERE m.id = p_message_id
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
REVOKE ALL ON FUNCTION private.mark_message_viewed(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.mark_message_viewed(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.mark_message_viewed(message_id uuid)
RETURNS void
LANGUAGE sql
SECURITY INVOKER
SET search_path = public, private, pg_temp
AS $function$
  SELECT private.mark_message_viewed(message_id);
$function$;
REVOKE ALL ON FUNCTION public.mark_message_viewed(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_message_viewed(uuid) TO authenticated;
