# CargoLift

CargoLift is a free-time project that estimates how much air-cargo capacity leaves Hong Kong, Kuala Lumpur, and Singapore each week. It separates freighter lift from belly-hold lift on passenger aircraft.

The kilogram figures are planning values taken from cited aircraft documents. OpenSky coverage is uneven and thinner than a paid tracking feed. Flights whose type cannot be classified stay visible, and they are left out of the kilogram totals.

Live demo: not published yet.

Screenshots below are from a local run of the synthetic fixture in `fixtures/flights.csv`.

![CargoLift landing page, with weekly freighter and belly estimates for Kuala Lumpur](docs/images/landing.png)

## Dashboard

The dashboard covers the three hubs in scope: Hong Kong (VHHH), Kuala Lumpur (WMKK), and Singapore (WSSS).

**Overview.** Latest-week departing lift, the week-on-week change, open alerts, and the lanes between the hubs.

![Overview of estimated departing lift for Hong Kong, Kuala Lumpur, and Singapore](docs/images/overview.png)

**Explore.** Freighter, belly, and unknown lift for an airport or a route, by week or month, with a CSV export.

![Explore view for Kuala Lumpur, split into freighter and belly](docs/images/explore.png)

**Flights.** The individual flights behind a rollup, with type, body category, and the estimated kilograms attached to each one.

![Flights departing Kuala Lumpur, with freighter and belly rows](docs/images/flights.png)

**Alerts.** A signed-in rule compares the latest week or month with the one before. When the previous value is zero, no percentage is produced and no alert is raised.

![Alert for a week-on-week jump on the Kuala Lumpur to Hong Kong lane](docs/images/alerts.png)

**Analyst.** Questions are answered only from the loaded estimates for WMKK, WSSS, and VHHH. The model has no SQL. It calls the same seven tools as the MCP server, and numeric claims are checked against that tool output.

![Analyst page with suggested questions about freighter and belly capacity](docs/images/analyst.png)

## What is included

- A Python pipeline that loads the synthetic fixture or, once OpenSky terms are confirmed, OpenSky flight records.
- Classification from a versioned rules file. A payload is attached only where a public source is cited. See [docs/METHODS.md](docs/METHODS.md).
- Postgres rollups by week and month, for routes and for departing airports.
- A NestJS API over those rollups, with paged flight drill-down, alert rules, and the analyst.
- An Angular dashboard: overview, explore, flights, alerts, analyst, and admin.
- The same seven analyst tools behind an MCP stdio server.
- An evaluation script that prints a real pass or fail once a Gemini key is set, and exits without a score when the key is missing.

## Stack

Angular 21 (standalone components and signals), NestJS 11, PostgreSQL 16, Python 3.12 with Polars, the Vercel AI SDK with Gemini, and Langfuse when keys are present. Angular 22's CLI wants a newer Node than 24.14, so this repo stays on Angular 21.

Original code is MIT. OpenSky and OurAirports data stay under their publishers' terms. See [DATA_LICENSE.md](DATA_LICENSE.md). This repository does not redistribute OpenSky extracts. `fixtures/flights.csv` is synthetic.

## Run it locally

Install Docker Desktop, copy `.env.example` to `.env`, then:

```bash
docker compose up --build
npm run seed:fixtures
```

Open http://127.0.0.1:4200. The API is on port 3000. The dashboard calls the API on the same host as the page, so a session cookie set from the login form is sent with later requests. Sign in with the viewer or admin account from `.env`.

Without Docker, with Postgres already listening:

```bash
npm install
python -m pip install -e "./pipeline[dev]"
python -m cargolift migrate
python -m cargolift run --source fixture
npm run build -w @cargolift/analyst-tools
npm run start:api
npm run start:web
```

`npm run seed:fixtures` is the Docker path. The Python command above is the same fixture load on the host.

## OpenSky

Leave the terms variables unset until you have re-read https://opensky-network.org/about/terms-of-use and the FAQ. The pipeline then records `skipped_terms` and does not call the API. A scheduled public ingest is not enabled. See [docs/DEPLOY.md](docs/DEPLOY.md).

OurAirports data is public domain: https://ourairports.com/data/ and https://github.com/davidmegginson/ourairports-data (Unlicense).

## Tests

```bash
python -m pytest pipeline/tests -q
npm test
```

`npm run eval` calls Gemini against `evals/cases.yaml`. With no key it exits 2 and prints that the eval did not run.

The Playwright smoke test expects the dashboard on port 4200:

```bash
npx playwright install chromium
npx playwright test
```

## Accounts and secrets

Nothing in git is a real secret. `.env.example` lists the local demo passwords. Change them before any shared deploy. Production refuses to boot without a `JWT_SECRET` of at least 16 characters.

## Contact

Not published yet.

## Repository

https://github.com/geogory-dev/CargoLift
