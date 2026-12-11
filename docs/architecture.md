# HIRA AI Architecture

## Current MVP

- **Frontend:** responsive HTML, CSS, browser JavaScript.
- **Backend:** Node.js 20+ and Express.
- **Provider adapter:** OpenAI-compatible Chat Completions endpoint, called only from the server.
- **Database:** PostgreSQL connection pool is optional and enabled with `DATABASE_URL`.
- **Schema:** users, hashed-token sessions, conversations, messages, password-reset tokens, and email-verification tokens.
- **Migrations:** ordered SQL files in `database/migrations/`, tracked in `schema_migrations` and protected by a PostgreSQL advisory lock.
- **Data access:** parameterized repository functions for users, sessions, conversations, and messages.
- **Authentication:** signup/login/logout/session lookup routes; scrypt password hashes; random opaque session tokens stored only as SHA-256 hashes; HttpOnly, SameSite=Lax cookies; production Secure flag; basic per-IP auth throttling.
- **Current persistence status:** database schema, migration runner, and repository layer are implemented. No database has been provisioned or connected yet, so no account or chat data is persisted remotely.

## Chat request flow

1. Browser posts a message history to `POST /api/chat`.
2. Express validates roles, message lengths, history size, and a basic per-IP request limit.
3. The provider adapter sends the request using server-side credentials.
4. The API returns the assistant response to the browser.

## Database setup

1. Provision a PostgreSQL database.
2. Set `DATABASE_URL` in the backend environment.
3. Run `npm run db:migrate` from the project root.
4. Check `GET /api/health/database` for connectivity.

The migration runner applies numbered SQL files once, in lexical order, records successful migrations, and serializes concurrent runs with an advisory lock. Each migration runs in its own transaction. Do not edit an already-applied migration; add a new numbered migration for future schema changes.

Repository methods use parameterized SQL. Conversation/message reads and deletes require the owning user ID. The messages table also has a composite foreign key tying each message to the same user who owns its conversation.

## Database connection

- Configure `DATABASE_URL` only in the backend host's secret environment settings.
- `GET /api/health` reports whether a database URL is configured, without exposing it.
- `GET /api/health/database` performs a small connectivity check and returns only a safe status.
- Production TLS certificate verification is enabled by default. Do not disable it for a public deployment.
- `database/schema.sql` is a readable schema reference; migrations in `database/migrations/` are the deployment source of truth.

## Security and production gaps

- The current per-IP rate limiter is in-memory and resets on restart; replace it with a shared store for production.
- Signup/login/logout routes and scrypt password hashing are implemented. Sessions use random tokens stored as SHA-256 hashes and HttpOnly SameSite cookies. Remaining: enforce authentication on chat/history routes, add CSRF token strategy, email verification/reset delivery, and stronger distributed abuse controls.
- Session and one-time-token tables store token hashes, not raw bearer tokens.
- Configure secrets in the deployment platform, not in the repository.
- Provider errors are sanitized before returning to the browser.
