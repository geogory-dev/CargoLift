# Deploy notes

Do not put a public URL up until the current OpenSky terms have been re-read. Their FAQ has said that operational use of the REST API in a live product or automated system needs a prior written agreement, including for non-profit use. A local demo and a GitHub repository do not need that. A scheduled public ingest might.

Free-tier limits change. Re-check each host at signup.

## Neon

1. Create a project and copy the pooled connection string into `DATABASE_URL`.
2. From a machine with the URL set, run `python -m cargolift migrate`.
3. Keep the scope to the Asia hubs. If storage gets tight, delete old `flights_raw` rows before touching `capacity_rollups`.

## Render

`render.yaml` describes the API service. Set the secrets in the Render dashboard, including `JWT_SECRET` (16 characters or more), the database URL, and `CORS_ORIGIN` set to the static site origin. `COOKIE_SECURE` should be `true` on HTTPS.

The free instance sleeps. The dashboard polls `/api/v1/health` and shows an "API waking" line instead of a blank failure.

## Vercel or Cloudflare Pages

Build command: `npm run build -w web`

Output directory: `apps/web/dist/web/browser`

Before the build, set `API_URL` to the Render origin plus `/api/v1` and run `npm run write-web-config`, or edit `apps/web/public/config.json`. The browser loads that file at startup.

## Gemini and Langfuse

Set `GEMINI_API_KEY` only on the API host. Set `GEMINI_MODEL` to the free-tier model name you actually have. Set `ai_daily_cap` in admin settings to a number inside that quota.

Langfuse hobby keys are optional. Without them, questions still run and the trace id stays empty.

## Ingest

`.github/workflows/ingest.yml` is manual. It records `skipped_terms` unless `OPENSKY_TERMS_CONFIRMED=yes` and `OPENSKY_TERMS_CHECKED_ON` is an ISO date from the last 30 days.
