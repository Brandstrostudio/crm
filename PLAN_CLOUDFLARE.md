# Brandstro CRM: move everything to Cloudflare

Written 3 December 2026. This is the agreed plan for taking the CRM off Supabase and off Google Scripts/Sheets.
Each step is ticked when it is done.

## What we want (the goal)
1. **One place for everything: Cloudflare.** Website, database, logins and lead intake all run on the Brandstro Cloudflare account (brandstromedia@gmail.com). No Supabase.
2. **No Google Scripts or Sheets in the daily work.** No sheet copying to sheet, no 5-minute scripts. (Google Forms for client briefs can stay; they are separate.)
3. **Instagram leads arrive in the CRM by themselves, within seconds:** Instagram DM → ManyChat → CRM Leads tab.
4. **Keep everything we have today:** all clients, projects, payments, leads, quotes, discovery notes, work reports, and the 17 logins with **the same usernames and passwords**.
5. **Same rules as today.** Only the Owner and the Client Manager see money. Sales see only their own sales totals. Team leads, the Creative Head and designers never see money. Each role sees the same tabs as now.
6. **Safe:** automatic daily backups, and a way to undo the move if something is wrong.
7. **Free plan.** The Cloudflare free tier is far above what Brandstro uses.

## How it is set up today (found on 3 Dec 2026)
| Part | Where it is now | Problem |
|---|---|---|
| Website | Cloudflare Pages: https://brandstro.pages.dev (old copy still on Netlify) | none |
| Data and logins | Supabase (15 tables, 32 database functions, 15 access rules) | the owner wants it on Cloudflare |
| Leads | Instagram → ManyChat → sheet "Branding leads September 2026" → (script missing) → CRM | **leads stopped**: no working sync script; ManyChat also adds new rows with older dates |
| Nightly backup | Google Apps Script "Brandstro Backup" → Google Drive | depends on Supabase |
| Old sheet portal | sheets "Brandstro CRM Data" and "Brandstro Portal Data", still updated by old scripts inside the sheets | not used by the new CRM; confusing |
| Temporary fix | new script "Brandstro Lead Sync" (made 3 Dec) | waiting for its password to be saved; will be removed after the move |

## The new setup
```
Instagram DM → ManyChat ──(instant web request)──┐
                                                  ▼
 Team's phones / laptops ──→ brandstro.pages.dev ──→ Cloudflare Worker (/api) ──→ Cloudflare D1 database
                                                          │
                                                          └─ every night: backup file → Cloudflare R2
```
- **Cloudflare D1** (database) holds all the tables. D1 also keeps a 30-day "time travel" history, so any minute of the last 30 days can be restored.
- **Cloudflare Worker / Pages Functions** (`/api/...` on the same website) does everything the Supabase functions do today: login, every save (new project, payment, stage move, quote number, discovery...), and the "who may see what" rules.
- **Logins:** same usernames and passwords. Passwords stay scrambled (bcrypt), so they cannot be read; the scrambled copies are moved over as they are.
- **Leads:** ManyChat sends each new lead straight to `/api/leads/ingest` with a private key. If the ManyChat plan cannot send web requests, the fallback is one small Cloudflare job that reads the sheet (no Google script).
- **Backups:** D1 time travel, plus a nightly backup file in Cloudflare R2 (keeps 90 days).

## Steps
### 0. Get access (owner)
- [ ] Supabase database connection string (Connect → URI), to copy the data out. Reset that password when the move is done.
- [ ] ManyChat: confirm the plan has **External Request** (Pro), and give access to set up the request (or follow the steps given).
- [x] Cloudflare account logged in on this computer (done).
- [x] Google account logged in for scripts (done; used only to switch off old scripts at the end).

### 1. Recovery copy, then cut the Google Script / Sheet connections (owner's decision, 3 Dec)
- [x] Full CRM database export saved to `zameel crm/RECOVERY_2026-12-03/crm_database` (274 projects, 260 payments, 66 leads, 18 people).
- [x] Code of all standalone Google scripts saved to `RECOVERY_2026-12-03/google_scripts`.
- [x] "Brandstro Lead Sync" switched off (removes its own timer on its next run).
- [x] All 8 Brandstro sheets copied (exact copy + Excel) to Drive folder "Brandstro Recovery 2026-12-03".
- [x] Scripts inside the old sheets saved and switched off: old ERP portal (in "Brandstro CRM Data") and old sales portal + the original SyncLeads (in "Brandstro Portal Data"). Their timers remove themselves on the next run; their web links show "moved to brandstro.pages.dev". The ManyChat sheet's script was empty.
- [x] ManyChat plan is PRO, so External Request (direct ManyChat → CRM) is available.
- Kept on purpose until the replacement is live: ManyChat → leads sheet (otherwise new leads are lost), and the nightly "Brandstro Backup".
- Note: the ManyChat sheet has ~2,000 rows but only 66 leads are in the CRM; all sheet leads are imported during the move.

### 1b. ManyChat → CRM directly, no Google script (3 Dec)
- [x] "System 2" (old Brandstro ERP at brandstro-erp.brandstroerp.workers.dev, another Cloudflare account) is NOT used; owner confirmed. ManyChat was sending leads there.
- [x] Lead receiver on our site: `POST https://brandstro.pages.dev/api/manychat-lead` (`app/functions/api/manychat-lead.js`). Keys are Cloudflare Pages secrets MANYCHAT_KEY and INGEST_SECRET. The URL stays the same after the database move.
- [x] 6 leads the old sync had skipped (back-dated rows) added to the CRM.
- [x] ManyChat "Automation September 06" External Request switched to the new URL and key, body unchanged, published 3 Dec 15:16 IST. ManyChat test → `200 {"ok":true,"added":1}`, lead seen in the CRM. Old settings saved in `RECOVERY_2026-12-03/manychat_old_external_request.txt`.
- Note: ManyChat's sheet Date column is "Subscribed" (the contact's FIRST message date), which caused the back-dated rows. The direct route uses the real arrival time.
- Not changed: "Actions #1" after Send Message #5 (never used: 0 sent).

### 2. Build the new back end on Cloudflare (live CRM not touched)
- [ ] D1 database with the same tables.
- [ ] Login and sessions.
- [ ] All 32 actions and the visibility rules, with tests for every role (especially: money hidden from designers, leads, head, sales except own totals).
- [ ] Lead intake endpoint for ManyChat, ignoring duplicates.
- [ ] Nightly backup to R2.
- [ ] Change the website to talk to `/api` instead of Supabase. Screens stay the same.

### 3. Test with a copy of the real data
- [ ] Copy today's Supabase data into a **test** D1 database.
- [ ] Preview link (not the live one). Owner and one person per role log in with their normal passwords and check their screens.
- [ ] Counts must match Supabase exactly (clients, projects, payments, leads, quotes).

### 4. Switch over (about 30 minutes, at a quiet time, owner picks the time)
- [ ] Tell the team: no changes for 30 minutes.
- [ ] Final copy of the data from Supabase to D1, then check the counts again.
- [ ] Publish the new website on brandstro.pages.dev.
- [ ] Owner and Client Manager log in and check.
- [ ] Undo plan: if anything is wrong, republish the previous website version (one command); Supabase still has all data.

### 5. Turn on direct leads and clean up
- [ ] ManyChat External Request → CRM. Send one test DM and see it in the Leads tab.
- [ ] Switch off the Google scripts: "Brandstro Lead Sync", "Brandstro Backup", and the old copy scripts inside the old portal sheets.
- [ ] Mark the old sheets view-only (keep as history; delete nothing).
- [ ] After 2 weeks with no problems: pause the Supabase project and turn off the Netlify site.
- [ ] Update README/CLAUDE.md to the new setup.

## Rules while doing this
- The live CRM keeps working during steps 1–3. Nothing changes for the team until step 4.
- No passwords or keys in GitHub or in chat logs; keys go into Cloudflare's secret settings.
- Delete nothing old (sheets, Supabase) until the new system has run cleanly for 2 weeks.
