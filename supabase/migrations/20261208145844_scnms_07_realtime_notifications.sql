/*
# SCNMS Part 1g - Enable realtime for notifications

1. Purpose
Adds the notifications table to the supabase_realtime publication so the frontend
receives instant INSERT events (live notification bell without polling).

2. Changed Objects
- supabase_realtime publication: add public.notifications.

3. Security
- Realtime respects RLS; notifications SELECT policy is owner-only (auth.uid() = profile_id),
  so users only receive events for their own rows.
*/

ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
