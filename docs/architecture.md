# HIRA AI Architecture

## Current MVP

- **Frontend:** responsive HTML, CSS, browser JavaScript.
- **Backend:** Node.js 20+ and Express.
- **Provider adapter:** OpenAI-compatible Chat Completions endpoint, called only from the server.
- **Secrets:** environment variables on the server; never in browser code or Git.
- **Persistence:** conversation schema is planned; chat history currently lives in the browser session only.

## Chat request flow

1. Browser posts a message history to `POST /api/chat`.
2. Express validates roles, message lengths, history size, and a basic per-IP request limit.
3. The provider adapter sends the request using server-side credentials.
4. The API returns the assistant response to the browser.

## Security and production gaps

- The current per-IP rate limiter is in-memory and resets on restart; replace it with a shared store for production.
- Add authentication, per-user quotas, CSRF/origin protections as appropriate, and durable conversation storage before public launch.
- Configure secrets in the deployment platform, not in the repository.
- Provider errors are sanitized before returning to the browser.
