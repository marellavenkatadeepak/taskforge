# Local development

Use a Compose v2 installation with Linux containers. Run commands from the repository root. PostgreSQL and Redis stay inside the Compose network. The database persists in the named data volume. Use only synthetic inputs and local-only passwords.

```sh
docker compose config --quiet
docker compose up --build -d
docker compose ps
docker compose logs --tail 50 scheduler worker
```

Open [the dashboard](http://127.0.0.1:3123), [OpenAPI](http://127.0.0.1:8123/docs) or [database health](http://127.0.0.1:8123/health). A healthy API alone does not prove worker availability.

## End-to-end smoke test

Run the following with host Python 3.12 in an isolated virtual environment. The first command installs the HTTP client used by both scripts. The benchmark submits one job and checks the returned word count. The smoke test exercises owner isolation, duplicate submission, cancellation, timeout, retries and a four-node workflow. Both create disposable accounts.

```sh
python -m pip install "httpx>=0.28,<1"
python bench.py 1
python smoke.py
```

The API starts by running Alembic upgrades through `python forge.py init`. Inspect the revisions under `migrations/` when reviewing schema changes. Keep the working directory at the repository root for relative paths.

For load tests use host Python with HTTPX installed and the default port mapping. Run `python bench.py 100` on an isolated stack. Each invocation writes new records. Check the worker list as well as throughput. Use `docker compose up -d --scale worker=1` for a single replica and restore three with `docker compose up -d --scale worker=3`. Drain active work before scaling down.

## Editing the application

The backend image copies the Python files. Rebuild after changing them. For web-only development, stop the Compose web service, leave the API running, then run the following in a second terminal using Node 22.

```sh
cd web
npm ci
npm run dev
```

Open [Next.js development](http://localhost:3000). The local rewrite forwards /api to 127.0.0.1:8123. Use `npm test` for the TypeScript check and `npm run build` for the production build. These checks do not exercise browser behavior.

## Troubleshooting

| Observation | Check |
|---|---|
| Jobs remain created | Check scheduler logs and database readiness. A scheduled job also needs its due instant to pass. |
| Queued but idle | Inspect queue pause state and worker heartbeats. A failed publication can wait 60 seconds for another reservation. |
| Credentials stop working | Inspect expiry and revocation. A supplied bearer token takes precedence over cookies. |
| Heartbeat active but low throughput | Check queue wait, worker memory and job duration separately. Add concurrency only after measuring resource headroom. |

Set configuration through a local copy of `.env.example` before creating a new database. Use a URL-safe database password because Compose interpolates it in a connection URL. Changing an environment variable alone does not rotate an existing database password. Run `docker compose down` to stop without deleting the data volume.

