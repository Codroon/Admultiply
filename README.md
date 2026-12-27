# AdMultiply

AI video repurposing platform: upload **one winning video ad** (60–120s) and AdMultiply AI generates **three high-converting 9:16 micro-ad variations** — helping brands, agencies and creators beat creative fatigue and extend the lifespan of their best creatives.

**Live:** [admultiply.io](https://admultiply.io) · Launching September 2026

---

## Status at a glance

### ✅ Done (frontend, live or on branch)

| Area | State |
|---|---|
| **Waitlist funnel** (archived at launch, 8 December 2026) | Off the site. `/waitlist` sends people to `/`, and `/api/waitlist` answers 410 unless `WAITLIST_OPEN=1` is set. The screens are kept in `src/components/waitlist/`. The addresses it collected stay in the Supabase `waitlist` table and show in the admin. |
| **Landing page** (homepage `/`) | Live. Hero, How It Works (one pinned window that changes as you scroll, drawn with the real dashboard screens and the content of a real upload, see `src/components/landing/demo.ts`), pricing (6 plans), FAQ. The full pricing page with the plan comparison is at `/pricing`. |
| **Auth pages** (`/login`, `/signup`) | UI complete (Notion-style, email-first). **Not wired to Supabase Auth yet.** |
| **User dashboard** (`/dashboard`, noindex) | **Two modes, one contract.** With `NEXT_PUBLIC_PIPELINE_URL` set it uploads to the real pipeline API — live stage stepper, slots named as planning finishes, clips revealed as each render lands, captions toggle gated to paid plans. Without it, a simulated demo so the deployed site works with no backend. Workspace (greeting hero, showcase marquee, upload with real file metadata), simulated pipeline (4-stage stepper with live narration, progressive 3-slot reveal), results (watermark preview vs tier-gated HD downloads → contextual upgrade modal), library grouped by source ad, billing (6-plan grid + usage meter), settings (incl. demo-only plan switcher). |
| **AI pipeline** (`spike/`) | **Live.** One ad in, three vertical clips out, or two when a third would repeat them. The ad is divided into numbered lines from its words, its pauses and its shots. One model writes more ideas than are needed, another reviews them, and the code picks the best set that are truly different, then looks at every finished file before a customer does. How it works, what a customer can count on, and what it costs are in [`spike/README.md`](spike/README.md). |
| **Admin dashboard** (`/admin`, noindex) | Six screens on the same mocked-contract pattern: **Overview** (pulse, conditional alerts, 14-day throughput, system health, queue), **Users** (search/filter, drawer with append-only token ledger + audit-trailed adjustments, suspend), **Jobs** (pipeline triage — stage timeline, classified errors, retry, token refund), **AI Usage & Cost** (spend per provider, cost-per-video vs the $0.15 baseline, token movement, free-tier burn, **flywheel win-rates**), **Billing** (MRR/ARPU/conversion + Stripe deep-links, no rebuilt ledger), **Waitlist** (live Supabase data + CSV export). ⌘K command palette. Sample data is deterministic and fully reconciled — every figure derives from generated rows. |
| **Domain & deploy** | `admultiply.io`, DNS and hosting on Cloudflare, see [Cloudflare](#cloudflare). The video pipeline is on Railway. |
| **Design system** | Brand tokens (orange scale, Inter, light/dark), ui primitives in `src/components/ui/`, shared plan data in `src/lib/plans.ts`. |

### 🔜 Remaining (path to launch)

1. ~~**Pipeline spike**~~ — **done.** The question it existed to answer ("can we make three cuts a marketer would run?") is answered yes, on real client ads. See `spike/README.md`.
2. **Backend** — promote `spike/api.py` to the real service: Celery/Redis instead of a thread, R2 instead of a local folder, Supabase instead of a JSON file per job. The pipeline itself (`spike/pipeline.py`) carries over unchanged.
3. **Auth** — wire `/login`, `/signup` to Supabase Auth; protect `/dashboard`, and gate `/admin` on `users.role = 'admin'`.
4. **Real data** — the customer dashboard already talks to the pipeline API; swap `admin-provider.tsx` for Supabase/FastAPI + Realtime. The admin write-side contract is specified in [`docs/backend-architecture.md` §6](docs/backend-architecture.md) — `src/lib/admin-types.ts` is the schema.
5. **Billing** — Stripe subscriptions, token ledger (1 token = 1 upload = 3 variations; downloads gated by tier, never tokens), Customer Portal.
6. **Analytics** — PostHog (behaviour/funnels) + Metabase on Postgres (investor dashboards) + event capture for the data flywheel.
7. **Admin basics** — user/job overview, dead-letter queue view.
8. **Public showcase (backend-driven)** — the "Made with AdMultiply" gallery goes live-data only when (a) the customer has **opted in** to sharing (`share_publicly`, default OFF, toggle in Settings) and (b) the library holds enough real micro-ads (**~50–100**, configurable). Until then it runs on sample clips.
9. **Launch flip** — landing back to `/`, waitlist to `/waitlist`, real showcase content + demo video, ToS/Privacy (incl. AI-training clause), remove demo controls, rotate keys, transfer accounts to client.

Full architecture and costs: see [`docs/backend-mvp-plan.md`](docs/backend-mvp-plan.md) and [`docs/backend-architecture.md`](docs/backend-architecture.md).

---

## Stack

- **Frontend:** Next.js 16 (App Router) · TypeScript · Tailwind v4 · framer-motion · next-themes (light/dark)
- **Data (current):** Supabase Postgres (waitlist), server-side via service key in `/api/waitlist`
- **Planned backend:** FastAPI · Celery + Redis · Cloudflare R2 · TwelveLabs · OpenAI (GPT-4o Mini, Whisper) · FFmpeg · Stripe · PostHog · Metabase

## Running locally

```bash
npm install
npm run dev        # http://localhost:3000
npm run build      # production build
```

Create `.env.local` (never commit — gitignored):

```
SUPABASE_URL=<project url>
SUPABASE_SERVICE_ROLE_KEY=<service role key>   # server-only, never exposed client-side
```

The waitlist is closed, so nothing is stored through `/api/waitlist` unless `WAITLIST_OPEN=1` is also set (see `src/app/api/waitlist/route.ts`).

## Routes

| Route | Purpose |
|---|---|
| `/` | Landing page |
| `/pricing` | Pricing page: six plans, plan comparison, pricing FAQ |
| `/terms`, `/privacy`, `/refund-policy` | Legal pages, one shared layout (`src/components/legal`). Names and contact details come from `src/lib/company.ts` |
| `/preview`, `/waitlist` | Old addresses, both redirect to `/` (see `next.config.ts`) |
| `/dashboard` (+ `/library`, `/billing`, `/settings`) | Customer dashboard demo, noindex, mocked data |
| `/admin` (+ `/users`, `/jobs`, `/ai-usage`, `/billing`, `/waitlist`) | Admin panel demo, noindex, mocked data |
| `/login`, `/signup` | Auth UI (not yet functional) |
| `/api/waitlist` | Closed at launch. Answers 410 unless `WAITLIST_OPEN=1` is set, then POST (capture) and PATCH (survey) write to Supabase |

## Theme and sessions

- **Theme:** one for the whole site, set on `<html>` by next-themes. It follows the visitor's device, and a signed in customer can pick light or dark in Settings, Appearance. Set up in `src/app/layout.tsx`.
- **Sessions:** a customer is logged out after 12 hours without use, or 7 days in any case. Both limits are Supabase settings (Auth, Sessions), not code, so a new Supabase project needs them set again. `src/middleware.ts` sends an ended session to the login with a message.

## Workflow

Feature branch, push to GitHub, checks green, then `main`. Once the checks pass on `main` as well, [release.yml](.github/workflows/release.yml) puts it live on Cloudflare.

## Checks

Every push runs [checks.yml](.github/workflows/checks.yml) on GitHub: types, lint, the build, the pipeline's tests inside the image Railway builds, and the dashboard in Chrome, Edge, Android, Firefox, Firefox without video decoders, Safari and iPhone. [mac.yml](.github/workflows/mac.yml) repeats the Safari ones on a Mac when GitHub has one free. A branch goes to `main` once **Ready to go live** is green, and not before.

[live.yml](.github/workflows/live.yml) opens the real site once an hour, and [release.yml](.github/workflows/release.yml) after each release. When something is wrong, GitHub emails the person who last changed that file.

The same checks on a laptop:

```bash
npm run lint && npm run types && node scripts/check-house-rules.mjs
npx playwright install firefox webkit   # once
npm run e2e:build && npm run e2e        # needs no accounts, keys or tokens
cd spike && python -m unittest discover --pattern "test_*.py"
node scripts/check-live.mjs             # the live site, read only
```

`e2e:build` leaves a test build in `.next`. Run `npm run build` again before `npm start`.

## Cloudflare

The site runs on Cloudflare Workers. One build, two parts:

| Part | Runs | Answers |
|---|---|---|
| `admultiply` ([wrangler.jsonc](wrangler.jsonc), [cloudflare/front.ts](cloudflare/front.ts)) | near the visitor | public pages and files. Has no secrets |
| `admultiply-server` ([cloudflare/server.jsonc](cloudflare/server.jsonc), [cloudflare/server.ts](cloudflare/server.ts)) | near the database | the dashboard, the admin, the API and the daily job. Only the first part can call it |

- `npm run cf:build` makes it. It refuses to run where there are `.env` files, because they would become part of what is uploaded.
- `npm run cf:start` runs both parts on this computer.
- `npm run cf:deploy` uploads the server first, then the front.
- A new public page works without doing anything. Add it to the list in `front.ts` to have it answered near the visitor.

GitHub's checks run the browser tests on Cloudflare's own engine as well.

**What GitHub needs to release by itself** (repository Settings, Secrets and variables, Actions). Until it has them, `release.yml` says so and does nothing.

| Kind | Names |
|---|---|
| Secrets | `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` |
| Variables | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_PIPELINE_URL` |

**Going back to Vercel.** The DNS records still point there, and Cloudflare stands in front of them. Removing the three routes from the Worker `admultiply` hands the main address and www back at once. The admin address also needs its DNS record set to "DNS only".

## Payments

`/dashboard/checkout/<plan>` is our own payment page. The form on it is Stripe's, in a frame of Stripe's, so card numbers never reach us. Stripe is the seller (Managed Payments): it adds, collects and pays VAT and sales tax. Without `STRIPE_PUBLISHABLE_KEY`, or with one from the other mode, paying goes through Stripe's own page instead. Changing or cancelling a plan is done in Stripe's portal.

Only [the webhook](src/app/api/stripe/webhook/route.ts) ever changes a plan. `node scripts/stripe-setup.mjs` makes the plans and the portal in whichever mode its key belongs to, and is safe to run again.

## Docs

| File | Contents |
|---|---|
| `docs/backend-mvp-plan.md` | Lean MVP scope, verified 2026 API cost model, plan margins, client checklist |
| `docs/backend-architecture.md` | Pipeline architecture + the self-improving AI loop (data flywheel) |
| `docs/tech-overview.md` · `docs/flywheel.md` · `docs/qa-cheatsheet.md` | Investor-meeting materials (some details superseded by the two docs above — those take precedence) |
