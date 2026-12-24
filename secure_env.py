"""Initialize a private staging configuration in a new file. Never print secrets."""

import os, secrets, sys

with open(os.open(sys.argv[1], os.O_CREAT | os.O_WRONLY | os.O_EXCL, 0o600), "w") as f:
    f.write("FORGE_HOST=localhost\nORIGIN_PORT=:8443\n")
    for key in ("MIGRATION_SECRET", "RUNTIME_SECRET", "REDIS_SECRET"):
        f.write(f"{key}={secrets.token_urlsafe(36)}\n")
