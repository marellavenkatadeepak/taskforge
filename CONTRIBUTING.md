# Contributing to TaskForge

Start from [development setup](DEVELOPMENT.md) and read the [transaction boundaries](ARCHITECTURE.md). Keep changes scoped to one observable behavior. Use synthetic fixtures and a disposable local stack.

## Adding a job type

1. Add the kind and validate its input in the job model. Bound nested data, CPU, memory and result size. Declare what malformed input should do.
2. Implement the handler in `handlers.py`. Return JSON-compatible data. Avoid shell access, dynamic code, user-selected filesystem paths and outbound requests. Repeated execution must be safe.
3. Test the handler in isolation, then submit it through the API. Verify output through the job detail endpoint, a repeated idempotency key, an invalid input and one cancellation race.
4. Document the input, output, limits and whether retrying is useful. Update the web form only when the complete interaction works.

## Review checklist

- Explain why each state transition is valid and which transaction owns it. Include a regression test for concurrent claims or late completion when changing dispatch.
- Demonstrate that a second account cannot read or mutate the first account's resources. Remove credentials and customer data from examples, screenshots and logs.
- For schema changes, document the upgrade path for existing volumes and compatibility with old workers. A fresh install alone is insufficient.
- Include commands and observed results. Separate local timings from targets. For UI changes capture desktop and narrow-width views and check keyboard access.
- Keep generated dependencies, local environment files and test identities out of commits. Report sensitive issues through [the security process](SECURITY.md).
