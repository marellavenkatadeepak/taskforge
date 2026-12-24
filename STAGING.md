# HTTPS deployment and operations

The secure Compose project uses separate volumes and networks from the developer lab. Only Caddy publishes ports. The default bindings are loopback. Never reuse development credentials or connect the development database to this stack.

## First launch

Run these commands in the repository root on a trusted Docker host. The initializer creates a new file exclusively and refuses to overwrite a previous configuration. Keep it outside the build context in a private, access-controlled location.

```sh
python secure_env.py ../.env.stage
docker compose --env-file ../.env.stage -f compose.secure.yaml up --build -d --wait
docker compose --env-file ../.env.stage -f compose.secure.yaml run --rm migrate python bootstrap.py operator@example.invalid admin
```

Use a real operator address in place of the example. Enter the password interactively. Use the role member for ordinary users. The runtime cannot register users, change roles, alter migration state or delete audit logs. Provisioning and migrations run with a separate owner login. Signed-in browser sessions use Secure, HttpOnly and SameSite Strict cookies. The production response omits the raw session token. Developer keys are issued and revoked from browser sessions.

## Local verification

Caddy issues a local certificate for localhost. The probe trusts only the local CA in memory for its test connection, without changing the system trust store. It creates a synthetic staging user and a text job, verifies blocked registration, metrics and lab access, checks the worker result and signs out.

```sh
python -m pip install httpx
python secure_smoke.py ../.env.stage
```

This probe is strictly for disposable localhost staging. The default HTTPS endpoint is https://localhost:8443. Browsers will not trust the local CA automatically.

## Dedicated host

Use a distinct secure configuration and dedicated Docker project. Set FORGE_HOST to the public DNS name, ORIGIN_PORT to an empty value, HTTP_BIND to 0.0.0.0:80 and HTTPS_BIND to 0.0.0.0:443 only after authorizing the host and reviewing network access. Ensure DNS points at the host and the gateway can obtain a publicly trusted certificate. Keep all other ports private. The worker network has no public egress. Keep administrative secrets out of shell history, logs and Git. Docker administrators can inspect container environment variables. Use a managed secret store before operating across multiple hosts.

## Recovery and retention

Before changes, take a protected PostgreSQL logical backup with pg_dump. Restore into a fresh database with no workers attached. Check the migration version and reconcile job, attempt, event and result counts before cutover. The December 24 staging rehearsal restored revision 0002 and matched both jobs and both results. It was a small restore check. Do not treat it as a disaster recovery time guarantee.

Preview cleanup from the maintenance container with the following command.

```sh
docker compose --env-file ../.env.stage -f compose.secure.yaml run --rm migrate python retention.py --days 90
```

Only add --apply after reviewing the preview and backup. Each pass selects up to 500 finished graphs and 1,000 terminal jobs, preserving active graph dependencies. It also removes expired tokens, heartbeat samples older than seven days and audit rows beyond the requested period. Removing jobs releases their idempotency keys. The default is preview only. No unattended purge is installed.

## Monitoring and drills

Start the development monitoring profile with `docker compose --profile monitoring up -d`. Open Grafana on localhost port 3100 and find TaskForge operations. The alert rules detect unavailable metrics, no workers, overdue scheduler commits and sustained queue delay. They have no configured external notification destination. The secure deployment blocks the browser metrics endpoint. Use a separately authenticated internal collector before hosting.

For a broker-loss drill, first build the development API image. Set LAB=1 in a local shell and run `python reconnect.py`. This starts a dedicated taskforge-reconnect Compose project on port 18123. Stop the drill services afterward with `docker compose -p taskforge-reconnect -f compose.yaml -f reconnect.yaml stop`. Keep the production deployment separate from fault experiments.
