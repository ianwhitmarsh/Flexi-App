// Push a shift offer to the workers in one offer batch.
//
// Runs on the server because push tokens are device addresses: no employer's
// phone may read a worker's token (BIG-89). The caller's own JWT proves they
// own the batch; only then does the service role read the tokens.
import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'jsr:@supabase/supabase-js@2';

const URL = Deno.env.get('SUPABASE_URL')!;
const ANON = Deno.env.get('SUPABASE_ANON_KEY')!;
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  const { batchId } = await req.json().catch(() => ({}));
  if (!batchId) return json({ error: 'batchId is required' }, 400);

  // As the caller: RLS only returns the batch to the business that owns it.
  const asCaller = createClient(URL, ANON, {
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
  });
  const { data: batch } = await asCaller
    .from('offer_batches')
    .select('id, shift_id')
    .eq('id', batchId)
    .maybeSingle();
  if (!batch) return json({ error: 'Batch not found' }, 404);

  const admin = createClient(URL, SERVICE);
  const [{ data: shift }, { data: offers }] = await Promise.all([
    admin
      .from('shifts')
      .select('id, title, pay_rate_cents, pay_type, businesses(company_name)')
      .eq('id', batch.shift_id)
      .single(),
    admin.from('offers').select('worker_id').eq('batch_id', batchId).eq('status', 'sent'),
  ]);
  const workerIds = (offers ?? []).map((o) => o.worker_id);
  if (!shift || workerIds.length === 0) return json({ sent: 0 });

  const { data: tokens } = await admin
    .from('push_tokens')
    .select('token')
    .in('user_id', workerIds);
  if (!tokens?.length) return json({ sent: 0 });

  const rate = `$${(shift.pay_rate_cents / 100).toFixed(2).replace(/\.00$/, '')}/${shift.pay_type}`;
  const company = (shift.businesses as { company_name?: string } | null)?.company_name ?? 'A local business';
  const messages = tokens.map(({ token }) => ({
    to: token,
    title: `New shift offer · ${rate}`,
    body: `${company} offered you "${shift.title}". First to accept gets it.`,
    sound: 'default',
    data: { type: 'offer', shiftId: shift.id },
  }));

  const res = await fetch('https://exp.host/--/api/v2/push/send', {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify(messages),
  });
  return json({ sent: messages.length, expo: res.status });
});
