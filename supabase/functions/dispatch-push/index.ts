// Dispatch Web Push sender. Deploy with the Supabase CLI.
// Secrets (never commit these): VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT.
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by the Edge runtime.

import { createClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push';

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

function previewSnippet(text: unknown) {
  const line = String(text || '').split(/\r?\n/).map((s) => s.trim()).find(Boolean) || '';
  if (!line) return 'New Dispatch post';
  return line.length > 80 ? line.slice(0, 77) + '...' : line;
}

function paymentPreview(text: unknown) {
  const line = String(text || '').split(/\r?\n/).map((s) => s.trim()).find(Boolean) || '';
  if (!line) return 'Cha-Ching! Payment received';
  return line.length > 80 ? line.slice(0, 77) + '...' : line;
}

function isPostKey(key: string) {
  const k = String(key || '');
  return k.indexOf('dsp:') === 0
    && k.indexOf('dsp:cust:') !== 0
    && k.indexOf('dsp:meet:') !== 0
    && k.indexOf('dsp:meet-seed:') !== 0
    && k.indexOf('dsp:push:') !== 0
    && k.indexOf('dsp:tally:') !== 0
    && k.indexOf('dsp:scan:') !== 0
    && k.indexOf('media:') !== 0
    && k !== 'dsp:sms_templates';
}

function isActivePost(post: Record<string, unknown> | null) {
  if (!post) return false;
  const status = String(post.status || '');
  return status !== 'done' && status !== 'delivered' && status !== 'scheduled';
}

function buildPayload(input: {
  postId?: string;
  title?: string;
  preview?: string;
  unreadCount?: number;
}) {
  const unread = Number(input.unreadCount);
  return {
    title: input.title || 'New Dispatch Post',
    body: previewSnippet(input.preview || ''),
    url: './#/dispatch',
    unreadCount: Number.isFinite(unread) && unread > 0 ? unread : 0,
    tag: input.postId ? ('dispatch-' + input.postId) : 'dispatch',
  };
}

function buildPaymentPayload(input: {
  paymentId?: string;
  title?: string;
  preview?: string;
  url?: string;
}) {
  return {
    title: input.title || 'Cha-Ching!',
    body: paymentPreview(input.preview || ''),
    url: input.url || './#/dispatch',
    unreadCount: 0,
    tag: input.paymentId ? ('payment-' + input.paymentId) : 'payment',
  };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);

  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch (e) { body = {}; }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  const vapidPublic = Deno.env.get('VAPID_PUBLIC_KEY') || '';
  const vapidPrivate = Deno.env.get('VAPID_PRIVATE_KEY') || '';
  const vapidSubject = Deno.env.get('VAPID_SUBJECT') || 'mailto:depot@localhost';
  if (!supabaseUrl || !serviceKey) return json({ error: 'Missing Supabase service settings' }, 500);
  if (!vapidPublic || !vapidPrivate) return json({ error: 'Missing VAPID secrets' }, 500);

  webpush.setVapidDetails(vapidSubject, vapidPublic, vapidPrivate);
  const sb = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  const { data: pushRows, error: pushErr } = await sb.from('app_settings').select('key,value').like('key', 'dsp:push:%').limit(5000);
  if (pushErr) return json({ error: 'Could not read subscriptions' }, 500);

  const isPayment = String(body.kind || '') === 'payment';
  let unreadCount = 1;
  if (!isPayment) {
    try {
      const { data: postRows } = await sb.from('app_settings').select('key,value').like('key', 'dsp:%').limit(5000);
      let active = 0;
      (postRows || []).forEach((row: { key: string; value: string }) => {
        if (!isPostKey(row.key)) return;
        let post: Record<string, unknown> | null = null;
        try { post = JSON.parse(row.value); } catch (e) { post = null; }
        if (isActivePost(post)) active += 1;
      });
      if (active > 0) unreadCount = active;
    } catch (e) { /* keep a minimum badge of 1 for a new post */ }
  } else {
    unreadCount = 0;
  }

  const payload = isPayment
    ? buildPaymentPayload({
      paymentId: String(body.paymentId || body.postId || ''),
      title: String(body.title || 'Cha-Ching!'),
      preview: String(body.preview || ''),
      url: String(body.url || './#/dispatch'),
    })
    : buildPayload({
      postId: String(body.postId || ''),
      title: String(body.title || 'New Dispatch Post'),
      preview: String(body.preview || ''),
      unreadCount,
    });
  const senderDeviceId = String(body.senderDeviceId || '');
  const includeSender = body.includeSender === true;

  let sent = 0;
  let skipped = 0;
  let removed = 0;
  for (const row of pushRows || []) {
    let rec: { subscription?: webpush.PushSubscription; deviceId?: string } | null = null;
    try { rec = JSON.parse(row.value); } catch (e) { rec = null; }
    const sub = rec && rec.subscription;
    if (!sub || !sub.endpoint) { skipped += 1; continue; }
    if (!includeSender && senderDeviceId && rec && rec.deviceId === senderDeviceId) { skipped += 1; continue; }
    try {
      await webpush.sendNotification(sub, JSON.stringify(payload));
      sent += 1;
    } catch (err) {
      const status = Number((err as { statusCode?: number }).statusCode || 0);
      if (status === 404 || status === 410) {
        await sb.from('app_settings').delete().eq('key', row.key);
        removed += 1;
      }
    }
  }

  return json({ ok: true, sent, skipped, removed, unreadCount: payload.unreadCount });
});
