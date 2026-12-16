// Let Flexi staff open someone's account (BIG-97).
//
// Checks the caller is staff, writes the access-log row FIRST — so a session
// that is never closed cleanly still leaves a record — then returns a
// one-time sign-in token for the target account. The app keeps the staff
// member's own session aside and restores it on Leave.
import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'jsr:@supabase/supabase-js@2';

const URL = Deno.env.get('SUPABASE_URL')!;
const ANON = Deno.env.get('SUPABASE_ANON_KEY')!;
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  const { userId, reason } = await req.json().catch(() => ({}));
  if (!userId) return json({ error: 'Which account?' }, 400);
  if (!reason || !String(reason).trim()) return json({ error: 'Say why you need to open this account.' }, 400);

  const asCaller = createClient(URL, ANON, {
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
  });
  const { data: me } = await asCaller.auth.getUser();
  const { data: isStaff } = await asCaller.rpc('is_staff');
  if (!me.user || isStaff !== true) return json({ error: 'Flexi staff only.' }, 403);
  if (me.user.id === userId) return json({ error: 'That is your own account.' }, 400);

  const admin = createClient(URL, SERVICE);
  const { data: profile } = await admin
    .from('profiles')
    .select('id, email, role, deactivated_at, worker_profiles(full_name), businesses(company_name)')
    .eq('id', userId)
    .maybeSingle();
  if (!profile?.email) return json({ error: 'No such account.' }, 404);
  if (profile.deactivated_at) return json({ error: 'That account is closed.' }, 400);

  const label =
    (profile.worker_profiles as { full_name?: string } | null)?.full_name ??
    (profile.businesses as { company_name?: string } | null)?.company_name ??
    profile.email;

  const { data: entry, error: logErr } = await admin
    .from('staff_access_log')
    .insert({
      staff_id: me.user.id,
      user_id: userId,
      user_label: label,
      role: profile.role ?? 'worker',
      reason: String(reason).trim(),
    })
    .select()
    .single();
  if (logErr) return json({ error: logErr.message }, 500);

  const { data: link, error: linkErr } = await admin.auth.admin.generateLink({
    type: 'magiclink',
    email: profile.email,
  });
  if (linkErr || !link.properties?.hashed_token) {
    return json({ error: linkErr?.message ?? 'Could not open the account.' }, 500);
  }

  return json({ entry, tokenHash: link.properties.hashed_token });
});
