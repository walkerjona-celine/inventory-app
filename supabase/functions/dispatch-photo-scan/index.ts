// Photo scan. Deploy with the Supabase CLI.
// Secrets (never commit these): DISPATCH_SCAN_WEBHOOK_URL, DISPATCH_SCAN_WEBHOOK_SECRET.
// SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, and SUPABASE_ANON_KEY are provided by the Edge runtime.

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

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);

  const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') || '';
  const webhookUrl = Deno.env.get('DISPATCH_SCAN_WEBHOOK_URL') || '';
  const webhookSecret = Deno.env.get('DISPATCH_SCAN_WEBHOOK_SECRET') || '';
  if (!supabaseUrl || !serviceKey) return json({ error: 'Missing Supabase service settings' }, 500);
  if (!webhookUrl || !webhookSecret) return json({ error: 'Missing scan webhook secrets' }, 500);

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
  const scanId = String(body.scanId || '');
  if (!/^[a-zA-Z0-9_-]{4,64}$/.test(scanId)) return json({ error: 'Need a scan id' }, 400);

  let hookRes: Response;
  try {
    hookRes = await fetch(webhookUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + webhookSecret,
      },
      body: JSON.stringify({ scanId: scanId, requestedBy: userData.user.id }),
    });
  } catch (e) {
    return json({ error: 'Webhook did not respond' }, 502);
  }
  if (!hookRes.ok) return json({ error: 'Webhook refused the scan' }, 502);

  return json({ ok: true, scanId: scanId });
});
