# HIRA AI

**Your Personal AI Ecosystem** — built by CODEWITHHIRA.

HIRA AI is a modular AI workspace. The first milestone is a mobile-friendly chat app backed by a server-side, OpenAI-compatible provider adapter.

<p align="center">
  <img src="docs/assets/hira-ai-roadmap-3d.svg" alt="HIRA AI 3D isometric development roadmap" width="100%" />
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Implemented-107-brightgreen?style=for-the-badge" alt="107 implemented tasks" />
  <img src="https://img.shields.io/badge/Pending-35-red?style=for-the-badge" alt="35 pending tasks" />
  <a href="docs/roadmap.md"><img src="https://img.shields.io/badge/OPEN-FULL%20ROADMAP-blue?style=for-the-badge" alt="Open full roadmap" /></a>
</p>

> **Roadmap status:** 107 of 142 checklist items are marked implemented in the repository. This is implementation tracking, not a claim that production deployment, live provider tests, automated test suites, or physical-device verification are complete. See the [full colour-coded roadmap](docs/roadmap.md).



## Project structure

- `frontend/` — responsive browser chat UI and account sign-in/registration screens
- `frontend/js/auth.js` — browser client for signup, login, session lookup, and logout
- `backend/server.js` — Express server and static frontend hosting
- `backend/routes/chat.js` — validated AI generation API and basic per-IP rate limit
- `backend/routes/conversations.js` — authenticated, owner-scoped cloud conversation and message API
- `backend/routes/provider-credentials.js` — authenticated per-user encrypted provider credential vault API
- `backend/routes/memory.js` — authenticated, owner-scoped user memory management API
- `backend/routes/files.js` — authenticated private file upload and metadata API
- `backend/services/file-storage.js` — private storage and file-content validation
- `backend/services/provider-vault.js` — versioned AES-256-GCM credential encryption/decryption
- `backend/db/rotate-provider-keys.js` — transactional re-encryption of saved provider credentials
- `backend/middleware/require-auth.js` — database-backed session verification and same-origin mutation guard
- `backend/services/ai-provider.js` — server-side AI provider adapter
- `backend/db/` — PostgreSQL pool, migration runner, and parameterized repositories
- `database/schema.sql` — readable relational schema reference
- `database/migrations/` — ordered SQL migrations applied by the migration runner
- `android/` — native Java + XML Android chat client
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

The adapter uses the OpenAI-compatible `/chat/completions` API shape. Provider credentials must stay in server environment variables—never put them in frontend files, Android code, or commits.

## PostgreSQL setup

The PostgreSQL layer is optional until a database is provisioned.

1. Create a PostgreSQL database.
2. Set `DATABASE_URL` in your local environment or backend host secret settings.
3. Install dependencies with `npm install`.
4. Run `npm run db:migrate` from the repository root.
5. Check `/api/health/database` for connection status.

Migrations are numbered SQL files under `database/migrations/`. Applied migrations are recorded in `schema_migrations`; do not edit an applied migration—add the next numbered file instead. The migration runner uses an advisory lock and applies each migration transactionally.

Repository functions are in `backend/db/repositories.js`. They use parameterized SQL and require the owning user ID for conversation/message operations. Authenticated conversation endpoints are available under `/api/conversations`; each request verifies the HttpOnly session and scopes all data operations to the signed-in user. The stateless AI generation endpoint remains separate and does not save chat history by itself.

Never paste database URLs, passwords, provider API keys, or vault encryption keys into ChatGPT, issues, or GitHub commits. Any paid hosting or account setup should be handled with a parent/guardian.

### Provider vault key rotation

The provider vault supports a versioned keyring through `USER_PROVIDER_VAULT_KEYS_JSON` (a JSON object mapping positive key versions to 32-byte keys encoded as 64 hex characters or base64) and `USER_PROVIDER_VAULT_CURRENT_VERSION`. Keep every old key version available while records still use it. Add the new key under a new version, set the current version to it, apply database migrations, then run `npm run vault:rotate-keys` in the secured backend environment. The utility re-encrypts all saved credentials in one database transaction and reports only the number changed. Verify the deployment and keep a protected backup before removing old keys. The legacy `USER_PROVIDER_VAULT_KEY` remains supported as version 1 for existing installations. Never commit or share any real vault key.

## Deploy backend

A Render Blueprint is included in `render.yaml`. Open the [Render Blueprint dashboard](https://dashboard.render.com/blueprints), connect this GitHub repository, select the `main` branch, and apply the Blueprint. Render will create a Node web service and deploy it from this repository.

After deployment, open the service's `/api/health` URL. It should return JSON with `ok: true`. The backend can be online before an AI provider is configured; `providerConfigured: false` means chat is not yet connected.

To enable AI chat, configure `AI_BASE_URL`, `AI_API_KEY`, and `AI_MODEL` in the hosting service's Environment settings. Keep the API key in the host's secret settings only. Never send it in ChatGPT or commit it to GitHub. Any paid provider account or billing setup should be handled with a parent/guardian.

## API

- `GET /api/health` — service health and provider/database configuration status
- `GET /api/health/database` — PostgreSQL connectivity status
- `POST /api/auth/signup` — create an account (database required)
- `POST /api/auth/login` — sign in and receive an HttpOnly session cookie
- `GET /api/auth/me` — get the signed-in account
- `POST /api/auth/logout` — revoke the current session

The web UI includes Login and Create account screens and checks the current session on page load. Signed-in users see cloud conversations from the protected API, can open saved messages, append new user/assistant messages, and delete conversations. Guests continue using browser-local history. Cloud history requires PostgreSQL to be provisioned, migrated, and connected; until then the UI reports that cloud persistence is unavailable.
- `GET /api/conversations` — list the signed-in user's conversations (limit/offset pagination and optional q search)
- `POST /api/conversations` — create a conversation
- `GET /api/conversations/:id/messages` — read messages from an owned conversation (cursor pagination with before + beforeId)
- `POST /api/conversations/:id/messages` — save a user/assistant message to an owned conversation
- `PATCH /api/conversations/:id` — rename an owned conversation
- `DELETE /api/conversations/:id` — delete an owned conversation and its messages
- `POST /api/chat` — body: `{"messages":[{"role":"user","content":"Hello"}]}`

Chat requests accept user/assistant messages, retain only the latest 20 messages, and enforce message-size and basic rate limits. The in-memory rate limit is a starter safeguard, not production-grade abuse protection.

## Native Android app

See [ANDROID_BUILD.md](ANDROID_BUILD.md). Set a GitHub Actions repository variable named `HIRA_API_BASE_URL` to the deployed HTTPS service origin (for example, the origin only, without `/api/chat`). Then run the **Build HIRA AI Android APK** workflow to create an APK configured for that backend.

## Open source

HIRA AI is released under the [MIT License](LICENSE). Contributions are welcome through GitHub issues and pull requests.

Before opening a pull request:
1. Explain the change and its purpose.
2. Test the affected frontend, backend, or Android build.
3. Do not commit API keys, passwords, tokens, private user data, or local `.env` files.
4. Update documentation when setup or behavior changes.

Please review the license before reusing or distributing the project. Third-party libraries and services remain subject to their own licenses and terms.

## 3D roadmap and project progress

The isometric roadmap graphic above is a visual overview of the build phases. GitHub README files are static, so this graphic is a 3D-style visual rather than a live interactive 3D scene. The detailed checklist is maintained separately and updated as work is verified.

**[Open the complete colour-coded roadmap →](docs/roadmap.md)**


### Conversation management
Signed-in users can search cloud conversations by title or message text and rename them from the sidebar. Guest users can search and rename their browser-local conversations. Cloud search is owner-scoped by the authenticated session.


### Conversation pagination
The sidebar loads cloud conversations in pages of 50 and offers **Load older chats** when another page exists. Opening a cloud conversation loads its latest 50 messages; **Load older messages** retrieves earlier messages using a stable timestamp + message-ID cursor. Guest history remains browser-local.


### User-controlled memory

Memory is disabled by default. HIRA AI does not silently collect or infer saved memories: users add each item themselves in account settings, where they can edit, pause/resume, or delete it. Only active items are included in chat context, and only when the account-level memory setting is enabled. Guests and other accounts cannot access the records. Limits are 20 items, 500 characters per item, and 4,000 active characters per account. Apply migration 004 after configuring PostgreSQL before using persistent memory.


Project memories are scoped by an explicit project name. Chats include general preferences plus only the selected project's active memories; when no project is selected, project-specific memory is excluded. Migration 005 adds this scope field. Existing project memories are placed in "General project" so users can rename them.


### Private file storage

Apply migration 006 before using the file manager. The account panel supports private PDF, DOCX, and TXT uploads, up to 10 MB each and 25 files per account. The API checks the declared type and file content, stores files outside the public frontend directory, and keeps owner-scoped metadata plus a SHA-256 checksum. Uploaded files are not yet extracted, downloadable, or attached to AI prompts. Configure `FILE_STORAGE_DIR` to a private persistent volume in production; some hosting filesystems are ephemeral and can lose uploads during redeploys or restarts. Do not store user uploads in the public static directory.


### Document text extraction

Apply migration 007 to enable the authenticated `POST /api/files/:id/extract` endpoint. PDF files are limited to 100 pages per extraction; extracted output is capped at 200,000 characters per file. DOCX and UTF-8 TXT are supported. The API returns a short preview while keeping the full extracted text private in PostgreSQL. Scanned-image PDF OCR and sending document content to AI chat are not included yet. Treat extracted document content as untrusted data when later attaching it to AI prompts.
