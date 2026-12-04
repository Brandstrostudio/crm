# Brandstro Work System (CRM + ERP)

Live web app that replaced Brandstro's Google Sheets portals. Owner: Zameel (founder, non-technical).
**Rules for whoever continues this work (human or Claude Code):**
- Reply to Zameel in **English** (he writes Tamil sometimes). Guide him **one step at a time**; he is not technical and sends screenshots.
- Money rule (owner decision 4 Dec 2026, upgrade branch): income, money received, project values and company totals are **Founder only**. The Client Manager (CRM) sees per-client amounts needed to enter payments and send reminders, and, with the Creative Head, **only what is still to be collected** (pending balances, client by client: monthly report "To collect", RPC `to_collect`). HR (Founder's PA) sees the accounts. Sales sees only own sales totals. Team leads and designers never see money.
- Do not commit passwords, `config.js`, or the backup/ingest secrets.

## Stack (current, working)
- Frontend: static React 18 + Vite SPA (`app/`), build output `app/dist`, relative base (`./`). Runtime settings in `app/public/config.js` (copy from `config.example.js`).
- Backend: **Supabase** (Postgres + Auth + Row Level Security), Mumbai region, project ref `cgryircxhtkhrsfdajzb`. Free plan; DB is tiny. All writes go through `SECURITY DEFINER` SQL functions (RPCs). Logins are `username@brandstro.team`.
- Hosting today: Netlify (drag-and-drop of `dist`). Free plan = 300 credits/month, each production deploy ~15 credits, so it runs out. **Planned move: Cloudflare Pages (hosting only).** Keep Supabase as is. Deploy command: `cd app && npm install && npm run build && npx wrangler pages deploy dist --project-name brandstro`. After moving, the new URL must be allowed nowhere (Supabase has no CORS allowlist needed for this setup), just tell the team the new link.
- Google Apps Script: `leadsync/SyncLeads.gs` copies ManyChat leads from a Google Sheet into Supabase every 5 minutes via RPC `ingest_leads` (secret in `app_secrets`). `backup/Backup.gs` calls RPC `export_backup` nightly and saves JSON into a private Google Drive folder.
- No LLM is used yet. The quotation prompt parser (`app/src/quote.js`) is keyword based. An AI layer (transcript to discovery answers) is a possible later step.

## Run / build / test
```
cd app && npm install
cp public/config.example.js public/config.js   # then fill in real values
npm run dev          # local dev
npm run build        # outputs app/dist
node src/logic.test.mjs && node src/quote.test.mjs
```
Browser tests (Playwright + a fake Supabase on PGlite) are in `uitest/`: `fake_supabase.mjs` loads `supabase/schema.sql`, `phase2..5.sql` and `backup/backup.sql`, serves `http://127.0.0.1:54321`; build with a test `config.js` pointing there; run `ui_test.py`, `p2_test.py`, `q_test.py`, `d_test.py`, `p5_test.py`. `ui_test.py` has one benign expected failure (a wrong-password 400). `desk_test.py` is stale.

## Database setup order (new Supabase project)
`supabase/schema.sql` -> `phase2.sql` -> `backup/backup.sql` (set the backup secret) -> `phase3.sql` -> `phase4.sql` -> `phase5.sql` -> `upgrade1.sql` -> `arena.sql` -> `upgrade2.sql` -> `upgrade3.sql` -> `upgrade4.sql` (old-sheet import: "please confirm" checks, sheet history, cash book balance; branch feature/sheet-import until live; the import DATA is generated outside the repo because it holds client names and money) (re-run arena.sql and the files after it after re-running any earlier file; upgrade files are on branch feature/crm-upgrade until it goes live). All are safe to re-run. **Lock-down:** the SQL revokes default grants, so every NEW table needs `grant select ... to authenticated` and the revoke/grant block at the end of each phase file must be re-run after adding functions (also: `revoke execute on function log_ from authenticated`, `grant execute on ingest_leads to anon`, `export_backup` anon-only).

## Roles (17 logins)
owner (Zameel), crm (Akhil, Client Manager), sales, head (Prabha, Creative Team Head), lead (team leads: Ajay S for Logo and Brand Identity Package; Raashith for everything else), designer, hr. Tabs per role are in `app/src/App.jsx`.

## Business rules
- Logo projects: **3 concepts + 5 corrections**. Logo and Brand Identity Package go to Ajay S's team; everything else to Raashith.
- Final files go to a Google Drive link on the project.
- Zameel acts as sales too. Incentives/payroll are out of scope.

## Workflow built so far
1. **Leads**: ManyChat -> sheet -> Supabase (`leads`, newest first). Sales updates status; `quote_sent` is set when a quotation is made.
2. **Quotation Maker** (Quotes tab, Owner and Sales; `app/src/quotes.jsx`, `quote.js`): type what the client wants -> items priced from the `price_list` table (editable in Supabase) -> RPC `create_quote` gives sequential number (`quote_seq`, next ones continue from 0690) -> A4 PDF in the Brandstro template (html2canvas + jsPDF, built in advance so iOS Safari share works) -> Download PDF / Share PDF / WhatsApp. Bank details live in `quote_settings`.
3. **Won deal**: Sales marks Won with total and advance (`set_lead_status` with `p_advance`). The CRM sees "won deals waiting for project setup" and creates the project (Add project is prefilled).
4. **Add closed deal** (Leads tab, Owner/CRM): deals closed outside the sales flow (referral, walk-in...). RPC `add_closed_deal` creates a won lead with `source`, then the project form opens.
5. **Discovery** (new tab for Owner/CRM, `app/src/discovery.jsx` + `discovery.js` = the Discovery Call Guide as data): new projects with no `meeting_at` wait here. CRM runs the call on Google Meet from the page (Meet link field, questions in 5 themes, MUST / IF TIME / PACKAGE, Client-stated and Not known tags, reaction exercise, Tamil/English dictation), ends the call -> Brief Confirmation PDF (facts only, open points tagged `[CLIENT INPUT REQUIRED]`) -> sent -> client replies Confirmed -> RPC `discovery_status('confirmed')` locks it and sets `meeting_at`. Or the CRM taps "Discovery done (outside the portal)" (RPC `meeting_done`). `meeting_at` is the gate: only then does the project appear in the creative head's / team lead's "Needs assigning" list. Old projects were back-filled as done. Table `discovery`: RLS lets Owner/CRM read all, and others only when confirmed and they can see the project.
6. **Assign and daily reports** (phase2): Creative Head / team lead assign designer (`assign_designer`), designers post daily work reports (`add_work_report`: completed / in process / review), CRM posts briefs (`add_brief`).
7. **Backups**: nightly JSON to Drive, includes all tables (not the `arena_*` tables yet).
8. **Brandstro Arena** (branch `feature/brandstro-arena`, not live yet): XP for real CRM work, weekly 0-1000 league for designers/team leads, review step (lead/Creative Head accepts or sends back "Sent for review"), owner Control Center. Off by default. Details: `docs/brandstro-arena/README.md`. Tests: `node uitest/arena_sql_test.mjs`, `uitest/arena_ui_test.mjs`.

## Known open items
- Old sheets are being retired: keep SyncLeads running, make old sheets view-only.
- About 42 old active projects have no designer assigned; Ajay S / Raashith must assign.
- Discovery: automatic filling of answers from the Google Meet transcript (needs a Claude API key and a transcript source such as a Workspace plan with Meet transcripts) is not built.
- Deferred ideas: client intake link, "ready for review" alert for Prabha, report reminders, wall board, accounts/HR, AI layer.
- Free-tier watch: Supabase egress (5 GB/month) and Netlify credits (move to Cloudflare Pages).
