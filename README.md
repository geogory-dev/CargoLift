# CargoLift

CargoLift estimates deployed air-cargo capacity for a few Asia hubs and shows the split between freighter lift and belly-hold lift on passenger aircraft. It is a personal portfolio project. It is not an Enviros system and it is not a Rotate product.

The kilograms are planning figures from cited aircraft documents. They are not weighed cargo. OpenSky coverage is uneven and thinner than a paid tracking feed. Unknown types stay visible.

## What is built

- A Python pipeline that ingests a synthetic fixture or, when you allow it, OpenSky flight records.
- Classification from a versioned rules file, with payloads only where a public source is cited. See [docs/METHODS.md](docs/METHODS.md).
- Postgres rollups by week and month, for routes and for departing airports.
- A NestJS API over those rollups, plus paged flight drill-down, alert rules, and a grounded analyst.
- An Angular dashboard: overview, explore, flights, alerts, analyst, and admin.
- The same seven analyst tools behind an MCP stdio server.
- An evaluation script that prints a real pass or fail once a Gemini key is set, and refuses to invent a score without one.

## Stack

Angular 21 (standalone components and signals), NestJS 11, PostgreSQL 16, Python 3.12 with Polars, the Vercel AI SDK with Gemini, and Langfuse when keys are present. Angular 22's CLI wants a newer Node than 24.14, so this repo stays on Angular 21.

Original code is MIT. OpenSky and OurAirports data stay under their publishers' terms. This repository does not redistribute OpenSky extracts. `fixtures/flights.csv` is synthetic.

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

The repository is https://github.com/geogory-dev/CargoLift. A contact email is still unset. There is no live demo in this repository until the OpenSky terms question is settled.
