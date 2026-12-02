-- PHASE 3: quotation maker, advance on won deals, "client meeting done" step. Safe to run more than once.

-- ---------- price list (from your price posters) and quotation text
create table if not exists price_list (
  key text primary key, name text not null, detail text not null default '', unit text not null default 'each',
  price numeric not null check (price >= 0), pos int not null default 0, active boolean not null default true
);
create table if not exists quote_settings (key text primary key, value text not null);

insert into price_list(key, name, detail, unit, price, pos) values
 ('logo',           'Logo Design Package',            'Logo files (PNG, JPEG, SVG), primary & secondary logo, color palette, typography', 'each', 8000, 1),
 ('brand_identity', 'Brand Identity Package',         '3 creative logo concepts, logo suite, color palette, typography system, moodboard, brand pattern, social media kit, stationery kit (business card, letterhead, envelope), custom T-shirt design, 10-page brand guidelines', 'each', 20000, 2),
 ('tagline',        'Tagline Design',                 'Creative and meaningful taglines that capture your brand identity', 'each', 2000, 3),
 ('brand_name',     'Brand Name Selection',           'A unique and powerful brand name for your business', 'each', 5000, 4),
 ('brochure',       'Brochure Design (per page)',     'Professional brochure design per page', 'page', 1000, 5),
 ('label_main',     'Label Design - Main Design',     'Complete label design with the master layout and typography', 'each', 3000, 6),
 ('label_variant',  'Label Design - Variant Design',  'Approved design adapted for a different flavour/variant (product image, colours, flavour details)', 'each', 1500, 7),
 ('packaging_main', 'Packaging Design - Main Design', 'Complete packaging design with the master layout and typography', 'each', 4000, 8),
 ('packaging_variant','Packaging Design - Variant Design','Approved design adapted for a different flavour/variant (product image, colours, flavour details)', 'each', 2000, 9),
 ('tshirt',         'T-Shirt Design',                 'Professional custom T-shirt design', 'each', 2000, 10),
 ('business_card',  'Business Card Design',           'Clean, professional and unique business card design', 'each', 1800, 11)
on conflict (key) do nothing;

insert into quote_settings(key, value) values
 ('from_name',   'Brandstro'),
 ('from_lines',  E'Zameel (Founder)\nKanyakumari, Tamil Nadu'),
 ('thanks',      E'Thank you for your business.\nBrandstro — Build. Brand. Beyond.'),
 ('payment_title','Payment Details'),
 ('payment_lines', E'Account Name:|AHAMED ZAMEEL SYED A\nAccount Number:|100011428147\nIFSC Code:|ESFB0001090\nBranch:|Nagercoil\nBank:|Equitas Small Finance Bank\nGoogle Pay / PayPal Number:|+91 8825574979'),
 ('footer',      'Kindly share the payment screenshot once the transaction is completed. Thank you')
on conflict (key) do nothing;

-- ---------- quotations (numbers continue after 0059)
create sequence if not exists quote_seq start 690;
create table if not exists quotes (
  id uuid primary key default gen_random_uuid(),
  number text not null unique,
  quote_date date not null,
  client text not null, phone text not null default '', brand text not null default '', business text not null default '',
  items jsonb not null, discount numeric not null default 0, total numeric not null, notes text not null default '',
  lead_id uuid references leads(id), created_by uuid references profiles(id), created_at timestamptz not null default now()
);
alter table price_list enable row level security; alter table quote_settings enable row level security; alter table quotes enable row level security;
drop policy if exists price_read on price_list;      create policy price_read on price_list for select to authenticated using (app_is('owner','crm','sales'));
drop policy if exists qsettings_read on quote_settings; create policy qsettings_read on quote_settings for select to authenticated using (app_is('owner','crm','sales'));
drop policy if exists quotes_read on quotes;         create policy quotes_read on quotes for select to authenticated using (app_is('owner','crm') or (app_is('sales') and created_by = auth.uid()));
grant select on price_list, quote_settings, quotes to authenticated;

create or replace function create_quote(p_client text, p_phone text, p_brand text, p_business text, p_items jsonb, p_discount numeric, p_notes text, p_lead uuid default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare sub numeric := 0; it jsonb; q numeric; r numeric; num text; qid uuid; d date := (now() at time zone 'Asia/Kolkata')::date; tot numeric;
begin
  if not app_is('owner','crm','sales') then raise exception 'Not allowed'; end if;
  if coalesce(trim(p_client),'') = '' then raise exception 'Client name is required'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Add at least one item'; end if;
  for it in select * from jsonb_array_elements(p_items) loop
    q := coalesce((it->>'qty')::numeric, 0); r := coalesce((it->>'rate')::numeric, -1);
    if coalesce(trim(it->>'desc'),'') = '' or q <= 0 or r < 0 then raise exception 'Each item needs a name, a quantity and a rate'; end if;
    sub := sub + q * r;
  end loop;
  if coalesce(p_discount,0) < 0 or coalesce(p_discount,0) > sub then raise exception 'Discount is more than the total'; end if;
  tot := sub - coalesce(p_discount,0);
  num := lpad(nextval('quote_seq')::text, 4, '0');
  insert into quotes(number, quote_date, client, phone, brand, business, items, discount, total, notes, lead_id, created_by)
  values (num, d, trim(p_client), coalesce(p_phone,''), coalesce(p_brand,''), coalesce(p_business,''), p_items, coalesce(p_discount,0), tot, coalesce(p_notes,''), p_lead, auth.uid())
  returning id into qid;
  if p_lead is not null then
    update leads set quote_amount = tot, status = case when status in ('new','contacted','spoke','no_answer') then 'quote_sent' else status end where id = p_lead;
    insert into lead_events(lead_id, who, type, note) values (p_lead, auth.uid(), 'outcome', 'quote_sent');
  end if;
  return jsonb_build_object('id', qid, 'number', num, 'date', d, 'total', tot);
end $$;

-- ---------- advance entered by Sales when a deal is won
alter table leads add column if not exists won_advance numeric not null default 0;
drop function if exists set_lead_status(uuid, text, numeric, date);
create or replace function set_lead_status(p_lead uuid, p_status text, p_amount numeric default 0, p_follow_up date default null, p_advance numeric default 0)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not app_is('owner','crm','sales') then raise exception 'Not allowed'; end if;
  if p_status not in ('contacted','spoke','no_answer','quote_sent','won','lost') then raise exception 'Unknown status'; end if;
  if p_status in ('quote_sent','won') and coalesce(p_amount,0) <= 0 then raise exception 'Enter the amount'; end if;
  if p_status = 'won' and (coalesce(p_advance,0) < 0 or coalesce(p_advance,0) > p_amount) then raise exception 'Advance cannot be more than the deal amount'; end if;
  update leads set status = p_status,
         quote_amount = case when p_status = 'quote_sent' then p_amount else quote_amount end,
         won_amount   = case when p_status = 'won' then p_amount else won_amount end,
         won_advance  = case when p_status = 'won' then coalesce(p_advance,0) else won_advance end,
         won_by       = case when p_status = 'won' then auth.uid() else won_by end,
         next_follow_up = p_follow_up
   where id = p_lead;
  insert into lead_events(lead_id, who, type, note) values (p_lead, auth.uid(), 'outcome', p_status);
end $$;

-- ---------- "client meeting done" -> the project goes to the creative team
do $$ begin
  if not exists (select 1 from information_schema.columns where table_name = 'projects' and column_name = 'meeting_at') then
    alter table projects add column meeting_at timestamptz;
    update projects set meeting_at = created_at;      -- every project that exists today counts as already met
  end if;
end $$;
alter table project_log drop constraint if exists project_log_type_check;
alter table project_log add constraint project_log_type_check
  check (type in ('CREATE','STAGE','PAYMENT','FEEDBACK','NOTE','MESSAGE','EDIT','ASSIGN','BRIEF','MEETING'));

create or replace function meeting_done(pid uuid, p_note text default '')
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not app_is('owner','crm') then raise exception 'Only the Client Manager or Owner can do this'; end if;
  if not exists (select 1 from projects where id = pid) then raise exception 'Project not found'; end if;
  update projects set meeting_at = coalesce(meeting_at, now()) where id = pid;
  perform log_(pid, 'MEETING', null, 'Client meeting done. Sent to the creative team to assign' || case when coalesce(trim(p_note),'') = '' then '' else '. ' || trim(p_note) end);
end $$;

revoke execute on all functions in schema public from public, anon;
grant  execute on all functions in schema public to authenticated;
revoke execute on function log_(uuid, text, text, text) from authenticated;
grant execute on function ingest_leads(text, jsonb) to anon;
grant execute on function export_backup(text) to anon;
revoke execute on function export_backup(text) from authenticated;
