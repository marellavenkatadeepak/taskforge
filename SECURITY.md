# Security policy

TaskForge has a local development stack and an invite-only hosted demonstration. Use synthetic inputs and disposable accounts. Do not publish the Compose services through a tunnel. Only run controlled failure experiments on isolated infrastructure you own.

## Report a vulnerability

Use the repository's private vulnerability reporting channel if enabled. Otherwise, ask the maintainer for a private contact channel without posting exploit details. Include the version, affected component, expected boundary, observed impact and a minimal reproduction using synthetic data. Remove session values, API keys, personal information, request bodies and environment files.

## Current controls and limits

- Passwords use Argon2 through argon2-cffi. Registration lowercases email addresses. A session expires after 24 hours. Labeled developer keys expire after 90 days. PostgreSQL stores token digests. Development login returns a raw credential. Secure staging omits it from JSON and marks the HttpOnly SameSite Strict cookie Secure.
- An Authorization header takes precedence over the cookie. Logout deletes the credential used for that request. Revoke developer keys by the identifier returned by `GET /keys`. Review all remaining keys after credential loss. Only a signed-in session can create or revoke keys. Queue controls and audit reads require an administrator session. A key still grants broad access to account jobs.
- Job reads, cancellation and replay check the owner. Queue pause affects all tenants and requires an admin. Worker names, heartbeat times and queue metadata are shared. Operator-level isolation needs further review.
- The middleware applies IP buckets per minute, 30 for login and registration together and 5,000 for other paths except health. In development, Redis failure blocks new authentication and allows existing sessions to use the durable queue. Secure mode fails closed on rate-limit errors except health probes. Configure a trusted proxy chain before relying on apparent client IPs.
- The registered handlers accept data. No handler evaluates submitted programs or fetches arbitrary URLs. The input model bounds serialized parameters, and thumbnails accept only JPEG or PNG up to four million pixels. Validate the full body at ingress because a Content-Length check alone cannot bound streamed requests.

[HTTPS staging](STAGING.md) separates runtime and owner roles, disables registration and the lab, and limits access to Caddy. Staging defaults to loopback.

## Before exposing any instance

1. Replace development credentials. Keep PostgreSQL and Redis on private networks with authenticated, encrypted connections. Restrict broker publishers to trusted services. [Celery security guidance](https://docs.celeryq.dev/en/stable/userguide/security.html)
2. Terminate HTTPS, mark the cookie Secure, remove browser access to raw session tokens, enforce origin and CSRF checks on mutations, and redact sensitive headers and payloads from all logs. [OWASP session management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)
3. Disable lab features, limit registration, cap outstanding jobs and scheduled runs per account, limit request sizes before parsing and isolate worker CPU, memory and egress. Keep metrics private.
4. Introduce scoped API credentials, reviewed migrations, backup restoration tests and a purge process. There is no automatic data deletion guarantee. Database rows and backups may retain inputs and results after logout.
5. Pin and scan dependencies and images, test cross-account denial and expired keys, and separately review any new file decoder. A successful local run does not establish public deployment safety.
