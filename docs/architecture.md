# HIRA AI Architecture

## Initial shape

- **Frontend:** responsive HTML, CSS, and browser JavaScript.
- **Backend:** Node.js + Express API. Provider calls remain server-side.
- **Database:** relational schema outline in `database/schema.sql`; production provider to be selected later.
- **Deployment:** frontend and API can be deployed together initially; split only when needed.

## Request flow

1. Browser sends a request to the HIRA AI API.
2. API validates the request and user/session.
3. A provider adapter calls the selected AI service using server-side secrets.
4. API returns the response and persists conversation history.

## Security boundaries

- Never put provider API keys in frontend JavaScript.
- Validate input size and request shape.
- Add authentication, rate limits, and ownership checks before storing real user data.
- Keep secrets in local environment variables or deployment secret storage.
