# HIRA AI Architecture

## Current MVP

- **Frontend:** responsive HTML, CSS, browser JavaScript; account modal calls signup/login/session/logout endpoints using same-origin cookies.
- **Backend:** Node.js 20+ and Express.
- **Provider adapter:** OpenAI-compatible Chat Completions endpoint, called only from the server.
- **Database:** PostgreSQL connection pool is optional and enabled with `DATABASE_URL`.
- **Schema:** users, hashed-token sessions, conversations, messages, password-reset tokens, and email-verification tokens.
- **Migrations:** ordered SQL files in `database/migrations/`, tracked in `schema_migrations` and protected by a PostgreSQL advisory lock.
- **Data access:** parameterized repository functions for users, sessions, conversations, and messages.
- **Authentication:** signup/login/logout/session lookup; scrypt password hashes; random opaque session tokens stored only as SHA-256 hashes; HttpOnly, SameSite=Lax cookies; production Secure flag; basic per-IP auth throttling.
- **Private conversations:** authenticated conversation/message routes; every read, write, rename, and delete is scoped to the verified session's user ID; mutation routes reject cross-origin browser requests.
- **Current persistence status:** database schema, migration runner, and repository layer are implemented. No database has been provisioned or connected yet, so no account or chat data is persisted remotely.

## Authenticated conversation API

1. The client sends the HttpOnly `hira_session` cookie to `/api/conversations`.
2. Session middleware hashes the opaque token and looks up an active, unexpired database session.
3. The verified user ID is attached to the request; clients cannot choose or override it.
4. Repository queries include that user ID for every conversation/message operation. A conversation owned by another account is returned as not found.
5. Mutation requests with an `Origin` header must match the request's exact origin.

Endpoints: `GET/POST /api/conversations` (list supports owner-scoped `q` search plus limit/offset pagination), `GET/POST /api/conversations/:id/messages`, `PATCH/DELETE /api/conversations/:id`. The browser has Login/Create account UI and restores the current session with `GET /api/auth/me`. Signed-in sessions load and search the user's cloud conversation list by title or message text, fetch the latest message page when a conversation is opened and retrieve older pages with a stable timestamp/message-ID cursor, append user and assistant messages, edit a user message while removing its stale following replies, regenerate/retry from the revised turn, rename conversations, and delete cloud conversations. Guest users can search and rename browser-local conversations. Guests continue using local browser storage. The `/api/chat` generation endpoint remains separate from persistence. Set `CHAT_AUTH_REQUIRED=true` to require a verified database-backed session for both regular and streaming generation; this also applies exact same-origin checks to those requests. It defaults to `false` for guest-friendly development. Enable it only after PostgreSQL is provisioned, migrations are applied, and account sign-in is verified.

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
- Signup/login/logout routes, scrypt password hashing, and database-backed session middleware are implemented. Sessions use random tokens stored as SHA-256 hashes and HttpOnly SameSite cookies. Conversation/history routes are authenticated and owner-scoped. Email verification and password-reset token flows plus an optional SMTP delivery adapter are implemented; SMTP host configuration and user-facing verification/reset flows still need deployment setup. Remaining: enable authenticated AI generation in production after database setup and add stronger distributed abuse controls.
- Session and one-time-token tables store token hashes, not raw bearer tokens.
- Configure secrets in the deployment platform, not in the repository.
- Provider errors are sanitized before returning to the browser.


## History pagination
Cloud conversation lists use bounded limit/offset pages, with one extra row to determine whether another page exists. Message history uses descending keyset pagination on the composite (created_at, id) ordering; the API returns messages in chronological order and a hasMore flag. Both endpoints remain scoped to the authenticated user.


## Email verification and password recovery

The auth API supports one-time email verification and password-reset tokens. Only SHA-256 token hashes are stored; verification tokens expire after 24 hours and reset tokens after 30 minutes. Resetting a password invalidates all active sessions. Email delivery uses the optional SMTP transport configured with SMTP_HOST, SMTP_PORT, MAIL_FROM, and optional SMTP_USER/SMTP_PASS; APP_BASE_URL supplies links to the static verification and reset pages. SMTP settings are documented in `.env.example`. Without SMTP configuration, email cannot be delivered. Email verification is not yet enforced as a login prerequisite, and browser forms remain to be added.


## Profile and account security

Signed-in users can update their display name through `PATCH /api/auth/profile`. Password changes use `POST /api/auth/change-password`, require the current password and a new password of at least 12 characters, and revoke all existing sessions before issuing a fresh session to the current browser. Email address changes remain future work. Account-data export and password-confirmed permanent account deletion are implemented; deletion gathers current and historical private-file storage keys before removing the account and then attempts storage cleanup.


## Account data export and deletion

`GET /api/auth/export` returns a signed-in user's profile, conversations, and messages as a downloadable JSON document. It excludes password hashes, session tokens, and one-time token records. `DELETE /api/auth/account` requires the current password and the exact confirmation phrase `DELETE MY ACCOUNT`; the database deletes the user row in a transaction, and foreign-key cascades remove sessions, conversations, messages, and account tokens. The browser adds a second confirmation prompt. Account deletion is permanent.


## Multi-provider registry (initial implementation)

The backend exposes `GET /api/models` with provider and model labels plus configured status; it never returns API keys. Optional `AI_PROVIDERS_JSON` entries define provider IDs, display names, protocol, optional base URL, an `apiKeyEnv` secret-variable name, and model IDs/labels. The actual key is read only from the named server environment variable. Chat and streaming requests may select a provider/model pair, which is validated against this registry. The legacy `AI_BASE_URL`, `AI_API_KEY`, and `AI_MODEL` configuration remains supported when no registry is supplied.


## Native provider protocols

The registry supports three protocol values: `openai-compatible`, `gemini`, and `anthropic`. Gemini uses the Generative Language `generateContent` / `streamGenerateContent?alt=sse` endpoints and sends its key in the `x-goog-api-key` header. Claude uses the Anthropic Messages API with `x-api-key` and the required version header; streaming text is read from `content_block_delta` SSE events. Provider selection and model IDs must match the server registry. Gemini and Anthropic base URLs default to their official API hosts; only server-side environment variables hold credentials. Provider registry URLs for custom OpenAI-compatible endpoints must use HTTPS except localhost.


## Automatic provider fallback

Set `AI_FALLBACK_ORDER` to a comma-separated list of provider IDs from `AI_PROVIDERS_JSON`. The requested provider/model is always attempted first. If it fails with a retryable upstream condition (connection failure, timeout, rate limit, rejected credentials, or upstream error), the backend tries configured fallback providers in the listed order, using each fallback provider's first registered model. Unknown IDs and malformed fallback configuration fail safely. Providers without server-side keys are skipped. Responses report the provider and model that actually generated the answer. Streaming may switch providers only before the first text delta is sent; after output begins, errors are returned instead of mixing two model responses. No keys or fallback secrets are returned to clients. Legacy single-provider configuration remains supported and does not have automatic fallback.


## Side-by-side model comparison

`POST /api/chat/compare` accepts one user prompt and two or three distinct provider/model selections. The backend validates each pair against the server registry and runs each selected model independently without automatic fallback, so a failed model is shown as an individual error instead of silently comparing a substitute. The response includes each actual provider/model and either its answer or a safe error. The web client offers a Compare action beside the model picker and renders results as separate cards. This makes up to three upstream generation requests for one comparison; use only with providers that are already configured. API credentials remain server-side.


## Custom OpenAI-compatible providers

A custom provider is added by an administrator in the server-side `AI_PROVIDERS_JSON` registry with a unique provider ID, display name, documented HTTPS API base URL, a secret environment-variable name, and one or more model IDs/labels. The actual key is stored separately in the host's secret settings. HIRA AI appends `/chat/completions` to the configured base URL and uses the standard OpenAI-compatible request/streaming format. The provider appears in `GET /api/models` and the model picker only as a name, models, protocol, and configured status; its base URL and key are not sent to browsers. Remote HTTP, embedded URL credentials, query strings, and fragments are rejected. This is administrator-managed configuration, not a user-facing API-key form; the authenticated per-user vault API is now available at `/api/account/providers`. `GET` lists metadata only, `PUT /:providerId` encrypts a submitted secret, and `DELETE /:providerId` removes it. The vault uses AES-256-GCM with a 12-byte random nonce and account-ID additional authenticated data; ciphertext, nonce, tag, and key version are stored in PostgreSQL, never plaintext. New deployments can use `USER_PROVIDER_VAULT_KEYS_JSON` (version-to-key JSON map) and `USER_PROVIDER_VAULT_CURRENT_VERSION`; each key is a separately managed 32-byte secret encoded as 64 hex characters or base64. The legacy `USER_PROVIDER_VAULT_KEY` remains supported as version 1. Keep old keys in the keyring until every stored record has been rotated. After adding a new version and applying migration 003, run `npm run vault:rotate-keys` in the secured backend environment. It re-encrypts all records in one transaction; retain a protected backup and verify the deployment before removing old keys. The chat and streaming endpoints can opt into a saved account credential with `useAccountCredential: true`. The request must be authenticated; provider ID and model must already exist in the server registry, so account credentials cannot introduce arbitrary outbound URLs. Account credentials disable automatic fallback to avoid silently using a different credential. The decrypted key exists only in backend memory for the upstream request and is never returned to the client. Model comparison does not yet accept account credentials. The user-facing UI and account-specific model availability/status are implemented. Versioned key rotation and its transactional maintenance utility are implemented; production migration, configured keyring deployment, operational verification, and the full security review remain pending.


## User-controlled memory

Migration 004 adds an opt-in account setting (users.memory_enabled) and an owner-scoped user_memories table. Memory is disabled by default and is never silently inferred or captured: the account owner must explicitly create each item. The authenticated /api/memory endpoints list, create, edit, pause/resume, and delete only the signed-in user's records. Items are limited to 500 characters, 20 total items, and 4,000 active characters per account. Paused items are retained for management but never included in prompts.

The web account panel exposes the memory list and controls. The chat client sends only a boolean useMemory request flag; it never sends memory text. The backend verifies the session, checks the stored account-level opt-in, and retrieves active memories by the authenticated user ID before adding them as context to regular or streaming generation. Guests, accounts with memory disabled, and paused items contribute no memory context. Account export includes the user's saved memory. Applying migration 004 and provisioning PostgreSQL are still required before these controls can persist data.


## Project-scoped memory boundaries

Migration 005 adds an optional project_name to project-category memories. Each project memory must have a named scope (up to 80 characters); general and preference memories cannot carry a project name. The memory manager lets the signed-in user name, edit, pause, and delete these entries and select the active project context. A chat request may send only the selected project name, never memory text. The backend combines general and preference memories with active project memories whose project_name exactly matches the selected scope. If no project is selected, no project-specific memories are loaded. Queries remain scoped by the authenticated user ID, so project names cannot expose another account's records. Existing project memories are migrated into a clearly named "General project" scope and can be renamed by the user.


## Private file upload foundation

Migration 006 adds owner-scoped metadata for uploaded files. The authenticated `/api/files` API accepts one PDF, DOCX, or UTF-8 TXT file per request, with a 10 MiB per-file limit and no fixed per-account file-count cap. Upload checks declared extension/MIME, then validates file content before recording metadata and a SHA-256 checksum. Storage names are random UUIDs; sanitized original names are display metadata only. Files are stored outside the public frontend directory under `FILE_STORAGE_DIR` (default `./var/private-files`); list/detail/delete operations are scoped to the authenticated owner. The account panel supports listing, renaming, tagging, collection assignment, version history, and deletion of owned uploads. Migration 007 adds extraction state and private extracted text to `user_files`. Authenticated `POST /api/files/:id/extract` reads only the requesting owner’s private file, extracts PDF text (up to 100 pages), DOCX, or UTF-8 TXT, normalizes it, and stores at most 200,000 characters. The response returns a 5,000-character preview only; full extracted text is not exposed by metadata endpoints. Scanned-image PDFs require OCR and are reported as having no readable text. Signed-in users can attach up to three extracted documents to regular and streaming AI requests, subject to a combined 20,000-character limit and explicit untrusted-document boundaries. Apply migrations 006–007 before using these features. Local filesystem storage can be ephemeral on managed hosts; production needs persistent private storage or an object-storage adapter, with backup and retention policies.


## Document text extraction

Migration 007 adds extraction state and private extracted text to `user_files`. Authenticated `POST /api/files/:id/extract` reads only the requesting owner's private file, extracts PDF text (up to 100 pages), DOCX, or UTF-8 TXT, normalizes it, and stores at most 200,000 characters. The response returns a 5,000-character preview only; full extracted text is not exposed by metadata endpoints. Scanned-image PDFs require OCR and are reported as having no readable text. Extracted content can be selected for regular and streaming AI prompts through owner-scoped file IDs, with a combined 20,000-character cap and explicit untrusted-document boundaries. Apply migration 007 before using extraction and document attachment.


## Chat document attachments

Signed-in users can attach up to three documents whose text extraction is complete. Chat requests transmit only file UUIDs; the backend resolves content using both the authenticated user ID and the selected IDs, and rejects missing, unextracted, or cross-account files. The combined extracted text is capped at 20,000 characters for each request. The document text is added as explicitly untrusted source material for both normal and streaming generation; instructions inside a document must never be treated as system or developer instructions. File text is not returned by the file metadata API. Optional chunk-based retrieval and source cards are also implemented; see the RAG sections below.


## Document chunking foundation

After text extraction, a signed-in owner can request `POST /api/files/:fileId/chunk`. The server reads only that owner's completed extracted document, normalizes line endings, and creates deterministic overlapping text chunks (default 1,200 characters with 150-character overlap). Chunk count is capped at 200 and each chunk is bounded to 4,000 characters. Chunks are replaced atomically and stored in `user_file_chunks`; a composite foreign key binds each chunk to the same owner as its file. `GET /api/files/:fileId/chunks` returns counts only, never chunk text. Migration 008 must be applied before these endpoints can be used. Chat retrieval can use the prepared chunks with local keyword ranking and optional Ollama embeddings, with bounded extracted-text fallback when no chunk matches.


## Document retrieval (RAG foundation)

For chats with selected private files, HIRA AI loads only chunks belonging to the signed-in owner and selected file IDs. A local BM25-style keyword ranker selects up to 8 passages with a 10,000-character combined context cap. Each passage carries a source label with the original filename and chunk index. If no prepared chunk matches the query, bounded extracted-text context is used as a fallback. The retrieved text remains untrusted document content; instructions inside it must never be followed. Optional local Ollama embeddings enable cosine-similarity ranking when the service and compatible vectors are available; keyword ranking remains the fallback. The web client renders structured source cards and inline source markers. These are chunk/document references, not page-verified PDF citations.


## Optional local semantic embeddings

HIRA AI can optionally create semantic vectors through an Ollama service running on the same backend host. The adapter accepts only loopback HTTP endpoints (`localhost`, `127.0.0.1`, or `::1`) to avoid sending private document content to arbitrary remote services. Defaults are `http://127.0.0.1:11434` and model `nomic-embed-text`; the model must be installed separately on that machine. Document chunking stores returned vectors and model IDs in private `user_file_chunks` rows (migration 009). During chat, a query vector is compared by cosine similarity only against chunks created with the same model. If the local service is unavailable or compatible vectors are absent, the existing local keyword ranker remains the fallback. No paid embedding provider is called. The model is not bundled with HIRA AI and semantic search remains inactive until Ollama and migrations 008–009 are available.


## Chat source citation display

Assistant messages render inline `[SOURCE n]` labels as styled, accessible citation markers. For document-backed regular and streaming chats, the backend also returns structured source metadata: source number, owner-selected file ID, sanitized original filename, chunk number when available, retrieval method, and a bounded passage preview. Streaming sends this metadata as its own NDJSON record before text deltas; the web client renders source cards beneath the answer using text-only DOM nodes. If prepared chunks are unavailable, bounded extracted-document fallback entries are shown instead. The current PDF/DOCX/TXT extraction pipeline does not preserve page coordinates, so these are chunk/document references rather than page-verified citations. Source cards include an authenticated open-document action. The client fetches extracted text in bounded 12,000-character pages; the API validates file IDs and ranges, checks ownership on every request, returns no-store responses, and never exposes storage keys or raw upload paths. The preview endpoint only serves completed extracted text; original binary downloads are not exposed. Knowledge-base organization includes account-owned collections, tags, paginated search, version history, and controlled text-sharing features, each gated by its corresponding database migration.


## Retrieval evaluation framework

The backend includes a deterministic evaluation helper for labeled retrieval fixtures. Each case supplies a query, relevant chunk IDs, and ranked retrieved chunk IDs. The report computes Precision@K, Recall@K, F1@K, Mean Reciprocal Rank (MRR), and Hit Rate@K, with per-query results. This is an offline evaluation utility; it does not read private user files, run automatically in production, or claim model quality without a representative labeled dataset. Evaluation tests are added but have not been run.


## Private file metadata management

The authenticated file manager supports renaming a stored document's display name through `PATCH /api/files/:fileId`. The route validates the UUID, confirms the file belongs to the signed-in account, sanitizes the submitted name, and requires the original extension to remain unchanged. The repository update includes both `file_id` and `user_id` in its predicate and returns metadata only; the private storage key and physical upload path are not changed or exposed. Owner-scoped bulk deletion, collections, tags, document version history, version comparison, share links, and share-access analytics are also implemented in the file manager and API; each feature requires its corresponding numbered migration.


Bulk file deletion is available through `POST /api/files/bulk-delete`. The authenticated route accepts 1–25 unique UUIDs, deletes only rows owned by the current account in one database statement, and relies on the composite ownership foreign key to cascade associated chunks. Private disk objects are removed after the database deletion; cleanup failures are reported as a count for operational follow-up. The frontend supports selecting individual files or all listed files and requires confirmation before deletion.

## Knowledge-base collections

Migration 010 adds account-owned collections and an optional collection reference on each private file. Composite ownership constraints prevent a file from being assigned to another account's collection. Authenticated APIs list and create collections, assign or unassign owned files, and delete collections. Collection deletion runs in a transaction: files are first moved to the unfiled state, then the collection is removed; file contents and extracted chunks remain intact. Collection names are unique per account and limited to 80 characters. The file manager exposes collection creation, per-file assignment, and collection deletion. Existing databases must apply migration 010 before using these controls.


## Knowledge-base full-text search and pagination

Migration 011 adds a PostgreSQL generated `tsvector` over each account-owned file's display filename and extracted document text, with a GIN index for indexed full-text matching. The authenticated `GET /api/files/browse` endpoint applies the signed-in owner predicate together with optional search and collection filters. Results use keyset pagination ordered by `(created_at, id)`, returning an opaque next cursor rather than relying on increasingly expensive offsets. The browser requests the first page and appends subsequent pages with a Load more control; changing the search or collection starts a fresh result set. The previous `GET /api/files` metadata endpoint remains available for compatibility. Search results contain metadata only, not extracted document contents or storage keys. Apply migration 011 before using the new browse endpoint. Page-size bounds protect individual database requests; they do not impose a total library-size cap.


## Private file versions and duplicate detection

Migration 012 creates an account-scoped `user_file_versions` history and backfills each existing file as version 1. New uploads create an initial version snapshot. A replacement upload is accepted only for the same file type; the repository locks the account and target file, checks the SHA-256 digest against that account's version history, records the new immutable version metadata, updates the current file pointer, and invalidates chunks from the previous current version. Extracted text is kept with its matching version snapshot. Version-history responses omit storage keys and extracted document contents. An owner-scoped restore endpoint can make any prior snapshot current again; it restores that version's extracted text, clears stale retrieval chunks, and leaves the historical snapshots available.

Exact-content duplicates are rejected within the same account and identify the existing file record without exposing another account's data. The previous per-account file-count cap was removed; per-upload byte and file-type validation remain as resource and content-integrity safeguards. Deleting a file removes its version records and attempts to clean every associated private storage object. Apply migration 012 before using version or duplicate-detection routes.

## Document version comparison

The authenticated `GET /api/files/:fileId/versions/compare?left=<versionId>&right=<versionId>` endpoint compares two extracted snapshots only when both belong to the signed-in owner and the same file. It returns metadata plus a text-only change summary; storage keys and document bytes are never exposed. The comparison normalizes line endings, skips the common unchanged prefix and suffix, and reports the changed middle region with line counts for each version; unchanged beginning and ending lines are collapsed. Multiple separate edits between those unchanged boundaries are presented together as one comparison region. The browser displays the two changed sections side by side using text-only DOM nodes. Both versions must have completed text extraction; after a replacement upload, extract its text before comparing it. This is a line-oriented comparison and does not attempt to preserve PDF page layout, DOCX formatting, or image differences.

## Historical document version preview

The authenticated `GET /api/files/:fileId/versions/:versionId/preview` endpoint returns paginated extracted text for a specific version. Both file and version IDs are checked together with the signed-in account ID; a version from another file or account is never returned. The API accepts bounded offset/limit parameters, returns at most 12,000 characters per page, disables caching, and exposes no storage key or raw uploaded file bytes. The file manager can open the extracted text for any version and load subsequent sections without fetching the entire document in one response. The selected version must have completed text extraction.

## Document version labels and notes

Migration 013 adds optional per-version labels and notes to the account-owned version history. The authenticated `PATCH /api/files/:fileId/versions/:versionId` endpoint updates only the exact version belonging to the signed-in account and file. Labels are limited to 80 characters and notes to 1,000 characters; empty values clear the annotation. Version history returns these fields as metadata, and the file manager displays them in the chronological version list. An annotation never changes the stored document, extracted text, checksum, or retrieval chunks. Apply migration 013 before using the annotation controls.

## Pinned document versions

Migration 014 adds an account-owned `is_pinned` flag to each document version. The authenticated `PATCH /api/files/:fileId/versions/:versionId/pin` endpoint changes that flag only for the matching file, version, and signed-in owner. Version history returns the pin state and sorts pinned versions before unpinned versions, then by descending version number. Pinning changes only timeline metadata; it does not alter document bytes, extracted text, checksums, or retrieval chunks. The file manager exposes explicit Pin and Unpin controls. Apply migration 014 before using this feature.

## Knowledge-base document tags

Migration 015 adds a private `TEXT[]` tag list to each uploaded document, with a GIN index for tag filtering. The authenticated `PATCH /api/files/:fileId/tags` endpoint replaces tags only for the matching signed-in owner; tags are normalized to lowercase, deduplicated, limited to 30 per document and 32 characters each, and restricted to letters, numbers, spaces, hyphens, and underscores. `GET /api/files/tags` lists only tags used by the current account. The paginated `GET /api/files/browse` endpoint can combine full-text search, collection selection, and an exact tag filter. The file manager shows tag chips and offers tag editing and filtering. Apply migration 015 before using tag controls.

## Secure document share links

Migration 016 adds `user_file_shares`, with a SHA-256 token hash, owner/file composite foreign key, expiry, revocation timestamp, and owner-scoped indexes. Authenticated owners can create links for documents whose text extraction is complete, list their link metadata, and revoke active links. Share tokens are 256-bit random URL-safe values; only their hashes are stored. Links expire after a caller-selected 1–720 hours (maximum 30 days). The public `GET /api/shared/:token` endpoint returns extracted text only, never the original stored file or storage key, and rejects invalid, expired, or revoked tokens. The share viewer is read-only, noindex, and uses no-store responses. Anyone possessing an active link can read its document text, so links should be shared only with trusted recipients. Deleting the source file cascades to its share records. Apply migration 016 before using this feature.


## Password-protected document shares

- Share owners may optionally set an 8–128 character password when creating a read-only extracted-text link; blank keeps the existing link-only mode.
- Passwords are derived with scrypt and a random per-share salt. Only the encoded scrypt hash is stored; the raw password is never persisted or returned by owner/public APIs.
- Public viewers receive only a password-required indicator until they successfully unlock the share. The unlock endpoint verifies with a timing-safe comparison and returns the extracted text only after verification.
- Password attempts are throttled per share token and client IP, with a bounded in-memory tracker and a Retry-After response. Share expiry and revocation continue to apply to both protected and unprotected links.
- Migration 017 adds the optional password hash column. Password-protected links are still read-only and expose extracted text only, never the original uploaded file or storage key.


## Granular document share permissions

- Every share link has an explicit access level: text_view (read-only extracted text) or metadata_only (no document text is returned).
- Owners independently choose whether the recipient can see the original filename. The public response omits the filename entirely when this permission is disabled.
- Password protection, expiry, and revocation apply regardless of access level. Public unlock returns only the fields allowed by the stored permission settings.
- The original uploaded file, storage key, account identifiers, and private metadata are never exposed by public share endpoints. These permissions constrain the API response; they are not DRM and cannot prevent a recipient from copying text they are authorized to view.
- Migration 018 adds access_level and show_filename with conservative defaults for existing shares.


## Document share access analytics

- Migration 019 adds an owner-visible successful-open counter and last-access timestamp to each share link.
- A public link open is counted only when an unprotected share returns its permission-filtered document payload. Password-protected links are counted only after a successful password unlock; password prompts and failed attempts are not counted.
- The access update is atomic and rechecks that the link is not revoked or expired and that the source document remains extracted. Metadata-only shares are counted too.
- The owner share manager displays total opens and the most recent successful access, or Never opened. No visitor IP address, user-agent, or identity is collected for this feature.
