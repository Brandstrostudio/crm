// ManyChat "External Request" -> Brandstro CRM Leads tab. Cloudflare Pages Function: POST https://brandstro.pages.dev/api/manychat-lead
// ManyChat sends header  X-Brandstro-Key: <MANYCHAT_KEY>  and the JSON body set up in "Automation September 06":
//   { "subscriberId": Contact Id, "name": Full Name, "instagram": Username, "phone": Phone, "business": User business name,
//     "service": Serviceneeded, "budget": Client budget, "timeline": Timeline, "message": Userinput }
// The lead time is the moment it arrives (ManyChat's sheet date is sometimes the contact's old first-seen date).
// One lead per contact per day: a second message the same day is ignored, a new enquiry on another day is a new lead.
// Secrets (Cloudflare Pages > brandstro > Settings > Variables): MANYCHAT_KEY, INGEST_SECRET.
// Today the lead is saved through the Supabase RPC ingest_leads; after the move to Cloudflare only this file changes, the URL stays.
const SUPABASE_URL = 'https://cgryircxhtkhrsfdajzb.supabase.co';
const SUPABASE_KEY = 'sb_publishable_JpCxIMvnyqYuo3rOBYcogQ_WSOjE-NU';   // public key, safe
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

export async function onRequestPost({ request, env }) {
  if (!env.MANYCHAT_KEY || request.headers.get('x-brandstro-key') !== env.MANYCHAT_KEY) return json({ ok: false, error: 'Wrong or missing X-Brandstro-Key' }, 401);
  let b;
  try { b = await request.json(); } catch { return json({ ok: false, error: 'Body must be JSON' }, 400); }
  const s = v => String(v ?? '').replace(/\s+/g, ' ').trim();
  const pick = (...keys) => { for (const k of keys) { const v = s(b[k]); if (v && !/^\{\{.*\}\}$/.test(v)) return v; } return ''; };   // ignore unfilled {{placeholders}}

  if (b.test === true) return save(env, []).then(n => json({ ok: true, test: true, crm: 'reachable' }), e => json({ ok: false, error: e.message }, 502));

  const phone = pick('phone', 'whatsapp', 'phone_number').replace(/[^\d+]/g, '');
  const name = pick('name', 'full_name', 'first_name');
  if (!phone && !name) return json({ ok: false, error: 'No name or phone in the request' }, 400);
  const service = pick('service', 'requirement'), brand = pick('brand', 'business'), ig = pick('instagram', 'ig_username').replace(/^@/, '');
  const contact = pick('subscriberId', 'contact_id', 'user_id') || phone || name;
  const extra = [['Budget', pick('budget')], ['Timeline', pick('timeline')], ['Message', pick('message')]].filter(x => x[1] && x[1] !== service).map(x => `${x[0]}: ${x[1]}`);
  const now = new Date(), dayIST = new Date(now.getTime() + 19800000).toISOString().slice(0, 10);
  const row = { ext_key: `mcx:${contact}:${dayIST}`, received_at: now.toISOString(), name: name.slice(0, 120), phone: phone.slice(0, 40),
    brand: brand.slice(0, 160), service: service.slice(0, 160), requirement: [service, ...extra, ig ? `IG: @${ig}` : ''].filter(Boolean).join(' | ').slice(0, 600) };
  try { return json({ ok: true, added: await save(env, [row]) }); }
  catch (e) { return json({ ok: false, error: e.message }, 502); }
}

async function save(env, rows) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/ingest_leads`, {
    method: 'POST', headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_secret: env.INGEST_SECRET, p_rows: rows })
  });
  const t = await r.text();
  if (!r.ok) throw new Error('CRM refused the lead: ' + t.slice(0, 150));
  return Number(t) || 0;
}

export const onRequest = () => json({ ok: false, error: 'Use POST' }, 405);
