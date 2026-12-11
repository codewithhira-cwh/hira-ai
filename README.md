# HIRA AI

**Your Personal AI Ecosystem** — built by CODEWITHHIRA.

HIRA AI is a modular AI workspace. The first milestone is a mobile-friendly chat app backed by a server-side, OpenAI-compatible provider adapter.

## Project structure

- `frontend/` — responsive browser chat UI
- `backend/server.js` — Express server and static frontend hosting
- `backend/routes/chat.js` — validated chat API and basic per-IP rate limit
- `backend/services/ai-provider.js` — server-side AI provider adapter
- `database/schema.sql` — initial relational schema
- `docs/` — architecture and roadmap

## Run locally

Requirements: Node.js 20 or newer.

```bash
npm install
cp .env.example .env
```

Set `AI_BASE_URL`, `AI_API_KEY`, and `AI_MODEL` in your local `.env`, then:

```bash
npm run dev
```

Open `http://localhost:3000`.

The adapter uses the OpenAI-compatible `/chat/completions` API shape. For another provider, use its compatible endpoint or add a dedicated adapter. Provider credentials must stay in server environment variables—never put them in frontend files or commit them.

## API

- `GET /api/health` — service health
- `POST /api/chat` — body: `{"messages":[{"role":"user","content":"Hello"}]}`

Chat requests accept user/assistant messages, retain only the latest 20 messages, and enforce message-size and basic rate limits. The in-memory rate limit is a starter safeguard, not production-grade abuse protection.

## Roadmap

See [docs/roadmap.md](docs/roadmap.md).


## Native Android app

A Java + XML Android client lives in `android/`. See [ANDROID_BUILD.md](ANDROID_BUILD.md) for local build instructions and backend URL configuration. GitHub Actions produces a debug APK artifact on Android source pushes.
