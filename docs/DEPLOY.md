# Deploy notes

Do not put a public URL up until the current OpenSky terms have been re-read. Their FAQ has said that operational use of the REST API in a live product or automated system needs a prior written agreement, including for non-profit use. A local demo and a GitHub repository do not need that. A scheduled public ingest might.

Free-tier limits change. Re-check each host at signup.

## Neon

1. Create a project and copy the pooled connection string into `DATABASE_URL`. Copy the direct string into `DATABASE_URL_UNPOOLED`. `neon deploy` writes both.
2. From a machine with those URLs set, run `python -m cargolift migrate`. The pipeline uses the direct URL for migrations and loads. The API keeps the pooled URL.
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

## OpenSky ingest

The dashboard does not download flights. Ingest is a manual pipeline run. The scheduled workflow stays off.

OpenSky retired username/password access for the REST API. Create an API client on the OpenSky account page and put that client's id and secret in the environment. The website login and the Trino password are different credentials and will not work here.

```bash
# In .env, after re-reading https://opensky-network.org/about/terms-of-use
# and https://openskynetwork.github.io/opensky-api/rest.html
OPENSKY_CLIENT_ID=
OPENSKY_CLIENT_SECRET=
OPENSKY_TERMS_CONFIRMED=yes
OPENSKY_TERMS_CHECKED_ON=2026-11-30
```

`OPENSKY_TERMS_CHECKED_ON` must be an ISO date from the last 30 days. If either terms variable is missing or stale, `python -m cargolift run --source opensky` records `skipped_terms` and does not call the API.

With the terms gate open, the same command loads arrivals and departures for WMKK, WSSS, and VHHH. Each request covers one UTC day, because the airport endpoints reject a longer window and return 404 when a day has no flights. The default lookback is 90 days. Set `LOOKBACK_DAYS` to a smaller number for the first run. The API reads the latest successful run, so a successful OpenSky run replaces the fixture on the dashboard.

For a hosted database, set `DATABASE_URL` on the machine that runs the command. The manual GitHub Action `.github/workflows/ingest.yml` uses the same variables as repository secrets. Do not add a cron schedule to that workflow.
