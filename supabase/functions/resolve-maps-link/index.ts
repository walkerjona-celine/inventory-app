// Resolve a shared Google Maps / Apple Maps link to coordinates and a readable address.
// Deploy with the Supabase CLI.
// SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, and SUPABASE_ANON_KEY are provided by the Edge runtime.

import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const MAPS_HOSTS = new Set([
  'maps.app.goo.gl',
  'goo.gl',
  'maps.google.com',
  'www.google.com',
  'google.com',
  'maps.apple.com',
]);

const MAX_REDIRECTS = 5;
const FETCH_TIMEOUT_MS = 4000;
const NOMINATIM_TIMEOUT_MS = 3500;
const MAX_HTML_CHARS = 400000;
const MAPS_UA = 'DepotDispatch/1.0 (maps-link-resolve)';
const NOMINATIM_UA = 'DepotDispatch/1.0 (maps-link-resolve; nominatim-reverse)';

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json' },
  });
}

function finitePin(lat: unknown, lng: unknown) {
  const y = Number(lat);
  const x = Number(lng);
  if (!Number.isFinite(y) || !Number.isFinite(x)) return null;
  if (y < -90 || y > 90 || x < -180 || x > 180) return null;
  return { lat: y, lng: x };
}

function decodeMapsText(text: string) {
  let raw = String(text || '');
  for (let i = 0; i < 2; i++) {
    try {
      const next = decodeURIComponent(raw.replace(/\+/g, ' '));
      if (next === raw) break;
      raw = next;
    } catch (_e) {
      break;
    }
  }
  return raw;
}

function extractMapsCoords(text: string) {
  const raw = decodeMapsText(text);
  if (!raw.trim()) return null;
  const patterns = [
    /!3d(-?\d{1,3}\.\d+)!4d(-?\d{1,3}\.\d+)/,
    /@(-?\d{1,3}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/,
    /[?&](?:q|ll|daddr|destination|sll)=(-?\d{1,3}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/i,
    /geo:(-?\d{1,3}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/i,
    /(?:^|[^\d.])(-?\d{1,3}\.\d{3,})\s*,\s*(-?\d{1,3}\.\d{3,})(?:[^\d.]|$)/,
  ];
  for (let i = 0; i < patterns.length; i++) {
    const m = raw.match(patterns[i]);
    if (!m) continue;
    const pin = finitePin(m[1], m[2]);
    if (pin) return pin;
  }
  return null;
}

function allowedMapsUrl(raw: string) {
  let parsed: URL;
  try { parsed = new URL(String(raw || '').trim()); } catch (_e) { return null; }
  if (parsed.protocol !== 'https:') return null;
  if (parsed.username || parsed.password) return null;
  const host = parsed.hostname.toLowerCase();
  if (!MAPS_HOSTS.has(host)) return null;
  if (host === 'goo.gl' && !parsed.pathname.toLowerCase().startsWith('/maps')) return null;
  if ((host === 'google.com' || host === 'www.google.com') && !parsed.pathname.toLowerCase().startsWith('/maps')) return null;
  return parsed;
}

function extractHtmlMapsUrl(html: string, base: string) {
  const text = String(html || '');
  const patterns = [
    /<meta[^>]+property=["']og:url["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:url["']/i,
    /<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i,
    /<meta[^>]+http-equiv=["']refresh["'][^>]+content=["'][^"']*url=([^"'\s>]+)["']/i,
    /<meta[^>]+content=["'][^"']*url=([^"'\s>]+)["'][^>]+http-equiv=["']refresh["']/i,
  ];
  for (let i = 0; i < patterns.length; i++) {
    const m = text.match(patterns[i]);
    if (!m || !m[1]) continue;
    try { return new URL(m[1].replace(/&amp;/g, '&'), base).href; } catch (_e) { /* try the next tag */ }
  }
  return '';
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal, redirect: 'manual' });
  } finally {
    clearTimeout(timer);
  }
}

async function followMapsRedirects(start: URL) {
  let current = start;
  let lastHtml = '';
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const pin = extractMapsCoords(current.href);
    if (pin) return { pin, resolved: current.href, html: lastHtml };

    let res: Response;
    try {
      res = await fetchWithTimeout(current.href, {
        method: 'GET',
        headers: {
          'User-Agent': MAPS_UA,
          Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
        },
      }, FETCH_TIMEOUT_MS);
    } catch (_e) {
      return { pin: null, resolved: current.href, html: lastHtml, error: 'Could not open that maps link' };
    }

    const loc = res.headers.get('Location') || '';
    if (res.status >= 300 && res.status < 400 && loc) {
      if (hop === MAX_REDIRECTS) {
        return { pin: null, resolved: current.href, html: lastHtml, error: 'That maps link redirected too many times' };
      }
      let next: URL;
      try { next = new URL(loc, current.href); } catch (_e) {
        return { pin: null, resolved: current.href, html: lastHtml, error: 'That maps link redirected to an invalid address' };
      }
      const allowed = allowedMapsUrl(next.href);
      if (!allowed) {
        return { pin: null, resolved: current.href, html: lastHtml, error: 'That maps link redirected off the allowed Maps sites' };
      }
      current = allowed;
      continue;
    }

    const finalPin = extractMapsCoords(res.url || current.href);
    if (finalPin) return { pin: finalPin, resolved: res.url || current.href, html: '' };

    let html = '';
    try { html = (await res.text()).slice(0, MAX_HTML_CHARS); } catch (_e) { html = ''; }
    lastHtml = html;
    const htmlPin = extractMapsCoords(html);
    if (htmlPin) return { pin: htmlPin, resolved: current.href, html };

    const nested = extractHtmlMapsUrl(html, current.href);
    if (nested && nested !== current.href) {
      const allowed = allowedMapsUrl(nested);
      if (allowed) {
        const nestedPin = extractMapsCoords(allowed.href);
        if (nestedPin) return { pin: nestedPin, resolved: allowed.href, html };
        if (hop < MAX_REDIRECTS) {
          current = allowed;
          continue;
        }
      }
    }
    return { pin: null, resolved: current.href, html };
  }
  return { pin: null, resolved: current.href, html: lastHtml, error: 'That maps link redirected too many times' };
}

function shortRegion(state: string) {
  const s = String(state || '').trim();
  if (!s || /saskatchewan/i.test(s) || /^sk$/i.test(s)) return 'SK';
  return s;
}

function formatReverseAddress(data: Record<string, unknown> | null, lat: number, lng: number) {
  const fallback = lat + ', ' + lng;
  if (!data) return fallback;
  const addr = (data.address && typeof data.address === 'object') ? data.address as Record<string, unknown> : {};
  const house = String(addr.house_number || '').trim();
  const road = String(addr.road || addr.pedestrian || addr.street || '').trim();
  const street = [house, road].filter(Boolean).join(' ').trim();
  const city = String(addr.city || addr.town || addr.village || addr.hamlet || addr.municipality || addr.county || '').trim();
  const region = shortRegion(String(addr.state || '').trim());
  if (street) return [street, city, region].filter(Boolean).join(', ');
  if (road) return [road, city, region].filter(Boolean).join(', ');
  return fallback;
}

async function reverseGeocode(lat: number, lng: number) {
  const url = 'https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat='
    + encodeURIComponent(String(lat)) + '&lon=' + encodeURIComponent(String(lng));
  try {
    const res = await fetchWithTimeout(url, {
      method: 'GET',
      headers: {
        'User-Agent': NOMINATIM_UA,
        Accept: 'application/json',
      },
    }, NOMINATIM_TIMEOUT_MS);
    if (!res.ok) return lat + ', ' + lng;
    const data = await res.json().catch(() => null);
    return formatReverseAddress(data && typeof data === 'object' ? data as Record<string, unknown> : null, lat, lng);
  } catch (_e) {
    return lat + ', ' + lng;
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ ok: false, error: 'POST only' }, 405);

  const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') || '';
  if (!supabaseUrl || !serviceKey) return json({ ok: false, error: 'Missing Supabase service settings' }, 500);

  const auth = req.headers.get('Authorization') || '';
  const token = auth.replace(/^Bearer\s+/i, '');
  if (!token) return json({ ok: false, error: 'Sign in required' }, 401);

  const userClient = createClient(supabaseUrl, anonKey || serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: 'Bearer ' + token } },
  });
  const { data: userData, error: userErr } = await userClient.auth.getUser(token);
  if (userErr || !userData || !userData.user) return json({ ok: false, error: 'Sign in required' }, 401);

  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch (_e) { body = {}; }
  const rawUrl = String(body.url || '').trim();
  if (!rawUrl) return json({ ok: false, error: 'Need a maps link' }, 400);

  const start = allowedMapsUrl(rawUrl);
  if (!start) return json({ ok: false, error: 'That maps link is not allowed' }, 400);

  const followed = await followMapsRedirects(start);
  if (!followed.pin) {
    return json({ ok: false, error: followed.error || 'Could not find coordinates in that maps link' }, 422);
  }

  const address = await reverseGeocode(followed.pin.lat, followed.pin.lng);
  return json({
    ok: true,
    lat: followed.pin.lat,
    lng: followed.pin.lng,
    address: address,
    resolved_url: followed.resolved,
  });
});
