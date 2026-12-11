# HIRA AI Architecture

## Current MVP

- **Frontend:** responsive HTML, CSS, browser JavaScript.
- **Backend:** Node.js 20+ and Express.
- **Provider adapter:** OpenAI-compatible Chat Completions endpoint, called only from the server.
- **Database:** PostgreSQL connection pool is optional and enabled with `DATABASE_URL`.
- **Schema:** users, hashed-token sessions, conversations, messages, password-reset tokens, and email-verification tokens.
- **Secrets:** environment variables on the server; never in browser code or Git.
- **Current persistence status:** schema and connection foundation are in place; no database has been provisioned or connected yet. Chat history remains browser-local until the data-access and authentication phases are completed.

## Chat request flow

1. Browser posts a message history to `POST /api/chat`.
2. Express validates roles, message lengths, history size, and a basic per-IP request limit.
3. The provider adapter sends the request using server-side credentials.
4. The API returns the assistant response to the browser.

## Database connection

- Configure `DATABASE_URL` only in the backend host's secret environment settings.
- `GET /api/health` reports whether a database URL is configured, without exposing it.
- `GET /api/health/database` performs a small connectivity check and returns only a safe status.
- Production TLS certificate verification is enabled by default. Do not disable it for a public deployment.
- Apply `database/schema.sql` to a newly provisioned PostgreSQL database before adding account or chat persistence.

## Security and production gaps

- The current per-IP rate limiter is in-memory and resets on restart; replace it with a shared store for production.
- Add authentication, per-user quotas, CSRF/origin protections as appropriate, and durable conversation storage before public launch.
- Session and one-time-token tables store token hashes, not raw bearer tokens.
- Configure secrets in the deployment platform, not in the repository.
- Provider errors are sanitized before returning to the browser.
