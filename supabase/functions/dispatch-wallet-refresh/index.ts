// Count It refresh. Deploy with the Supabase CLI.
// Secrets (never commit these): DISPATCH_WALLET_WEBHOOK_URL, DISPATCH_WALLET_WEBHOOK_SECRET.
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by the Edge runtime.

import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json' },
  });
}

function tallyKey(date: string) {
  return 'dsp:tally:' + date;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);

  const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') || '';
  const webhookUrl = Deno.env.get('DISPATCH_WALLET_WEBHOOK_URL') || '';
  const webhookSecret = Deno.env.get('DISPATCH_WALLET_WEBHOOK_SECRET') || '';
  if (!supabaseUrl || !serviceKey) return json({ error: 'Missing Supabase service settings' }, 500);
  if (!webhookUrl || !webhookSecret) return json({ error: 'Missing wallet webhook secrets' }, 500);

  const auth = req.headers.get('Authorization') || '';
  const token = auth.replace(/^Bearer\s+/i, '');
  if (!token) return json({ error: 'Sign in required' }, 401);

  const userClient = createClient(supabaseUrl, anonKey || serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: 'Bearer ' + token } },
  });
  const { data: userData, error: userErr } = await userClient.auth.getUser(token);
  if (userErr || !userData || !userData.user) return json({ error: 'Sign in required' }, 401);

  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch (e) { body = {}; }
  const date = String(body.date || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return json({ error: 'Need a date' }, 400);

  let hookRes: Response;
  try {
    hookRes = await fetch(webhookUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + webhookSecret,
      },
      body: JSON.stringify({ date: date, requestedBy: userData.user.id }),
    });
  } catch (e) {
    return json({ error: 'Webhook did not respond' }, 502);
  }
  if (!hookRes.ok) return json({ error: 'Webhook refused the count' }, 502);

  let tally: Record<string, unknown> | null = null;
  try { tally = await hookRes.json(); } catch (e) { tally = null; }
  if (tally && typeof tally === 'object' && (tally.total != null || tally.updatedAt)) {
    const sb = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const rec = {
      total: Number(tally.total) || 0,
      cash: Number(tally.cash) || 0,
      etransfer: Number(tally.etransfer) || 0,
      pickups: Number(tally.pickups) || 0,
      expenses: Number(tally.expenses) || 0,
      boxes: Number(tally.boxes) || 0,
      updatedAt: String(tally.updatedAt || new Date().toISOString()),
      questions: Array.isArray(tally.questions) ? tally.questions : [],
    };
    const { error } = await sb.from('app_settings').upsert({
      key: tallyKey(date),
      value: JSON.stringify(rec),
      updated_at: rec.updatedAt,
    });
    if (error) return json({ error: 'Count finished but the tally could not be saved' }, 500);
    return json({ ok: true, tally: rec });
  }

  return json({ ok: true });
});
