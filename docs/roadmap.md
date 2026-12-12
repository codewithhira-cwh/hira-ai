# HIRA AI — Master Development Roadmap

![Implemented](https://img.shields.io/badge/Implemented-107-brightgreen?style=for-the-badge&logo=github)
![Pending](https://img.shields.io/badge/Pending-35-red?style=for-the-badge)
![Roadmap](https://img.shields.io/badge/Roadmap-Phase%200%20%E2%86%92%208-blue?style=for-the-badge)

> **Tracking rule:** `[x]` means the implementation exists in this repository. It does not automatically mean production deployment, live-provider testing, automated tests passing, or physical-device verification. Those remain unchecked until actually verified.

> **Colour key:** 🟢 fully complete section · 🔴 work remains. Individual checked tasks are green; unchecked tasks are red.


## Phase 0 — Repository foundation
![ COMPLETE ](https://img.shields.io/badge/Phase-0-Repository-foundation-COMPLETE-brightgreen?style=flat-square)

- 🟢 [x] Create the public GitHub repository and project structure
- 🟢 [x] Add MIT license, README, contribution and security guidance
- 🟢 [x] Add Express backend, static frontend, and health endpoint
- 🟢 [x] Add Android native Java/XML project and GitHub Actions debug-APK workflow


## Phase 1 — AI Core and real chat
![ IN PROGRESS ](https://img.shields.io/badge/Phase-1-AI-Core-and-real-chat-IN-PROGRESS-red?style=flat-square)
- 🟢 [x] Add OpenAI-compatible server-side provider adapter
- 🟢 [x] Validate chat roles, message size, history length, and request rate
- 🟢 [x] Bound incoming history size and rate-limit tracking memory; return Retry-After on throttling
- 🟢 [x] Add non-streaming chat endpoint
- 🟢 [x] Add NDJSON streaming endpoint and browser stream reader
- 🟢 [x] Add stop-generation and client-disconnect cancellation
- 🟢 [x] Enforce provider request/stream timeouts
- 🟢 [x] Handle provider connection, authentication, rate-limit, empty-response, and malformed-response errors
- 🟢 [x] Add automated provider-adapter tests with mocked upstream responses (not yet run in the current development pass)
- 🔴 [ ] Configure a provider securely on a hosted backend (guardian assistance required for any account or billing setup)
- 🔴 [ ] Run end-to-end tests with a configured provider
- 🔴 [ ] Add persistent conversation storage integration to the chat API


## Phase 2 — ChatGPT-style web experience
![ IN PROGRESS ](https://img.shields.io/badge/Phase-2-ChatGPT-style-web-experience-IN-PROGRESS-red?style=flat-square)
- 🟢 [x] Build responsive chat layout, sidebar, welcome prompts, and composer
- 🟢 [x] Render safe basic Markdown and fenced code blocks
- 🟢 [x] Add syntax highlighting and copy-code action
- 🟢 [x] Add copy response, edit user message, and regenerate response actions
- 🟢 [x] Add stop generation, retry/error states, and streaming display
- 🟢 [x] Save, restore, and delete up to 30 conversations in local browser storage
- 🟢 [x] Add conversation sharing through device share sheet or clipboard
- 🟢 [x] Add dark/light themes and persistent appearance preference
- 🟢 [x] Add settings panel and Enter-to-send preference
- 🟢 [x] Add responsive mobile layout, keyboard shortcuts, focus handling, and reduced-motion support
- 🔴 [ ] Add public share links after server-side conversation storage is available
- 🔴 [ ] Add attachment UI and upload flow (file-system phase)
- 🔴 [ ] Add functional model picker (multi-model phase)


## Phase 3 — Database and authentication
![ IN PROGRESS ](https://img.shields.io/badge/Phase-3-Database-and-authentication-IN-PROGRESS-red?style=flat-square)
- 🟢 [x] Design PostgreSQL schema for users, sessions, conversations, messages, and one-time tokens
- 🟢 [x] Add optional PostgreSQL connection pool and safe health checks
- 🟢 [x] Add numbered SQL migration runner with advisory lock and per-migration transaction
- 🟢 [x] Add parameterized user, session, conversation, and message repository methods
- 🔴 [ ] Provision and connect a PostgreSQL database
- 🟢 [x] Add signup, login, logout, password hashing, and opaque database-backed sessions
- 🟢 [x] Add HttpOnly SameSite session cookies, production Secure flag, and basic authentication throttling
- 🟢 [x] Protect conversation API routes with authenticated database-backed sessions and same-origin mutation checks
- 🟢 [x] Add frontend signup/login UI and connect it to the session APIs
- 🟢 [x] Connect signed-in frontend conversation list, message loading, append, edit, retry/regeneration, search, rename, pagination, and deletion to the protected API (database provisioning still pending)
- 🟢 [x] Add configurable database-backed authentication requirement for regular and streaming AI generation (`CHAT_AUTH_REQUIRED=true`; guest mode remains default)
- 🟢 [x] Add one-time email verification and password-reset API flows with hashed tokens and expiry
- 🟢 [x] Revoke all sessions after a successful password reset
- 🟢 [x] Add optional SMTP delivery adapter; deployment configuration and UI remain pending
- 🟢 [x] Add authenticated profile display-name editing
- 🟢 [x] Add authenticated password change with current-password verification and revocation of other sessions
- 🔴 [ ] Add email change workflow
- 🟢 [x] Add authenticated JSON account-data export
- 🟢 [x] Add password-confirmed permanent account deletion with typed confirmation and cascading cloud-data removal
- 🟢 [x] Store, list, rename, paginate, and delete conversations/messages through owner-scoped authenticated API routes
- 🟢 [x] Add native Android cloud conversation list, create, load, owner-scoped message persistence, and delete with confirmation (requires configured PostgreSQL)
- 🟢 [x] Serialize Android cloud conversation switching; keep history and active conversation changes on the UI thread and lock the composer/navigation during create, open, and delete operations
- 🔴 [ ] Add account-level conversation deletion/export controls and complete cloud sync after database provisioning


## Phase 4 — Multi-model provider hub
![ IN PROGRESS ](https://img.shields.io/badge/Phase-4-Multi-model-provider-hub-IN-PROGRESS-red?style=flat-square)
- 🟢 [x] Design server-side provider and model registry with secret references
- 🟢 [x] Add provider/model discovery endpoint and functional model picker
- 🟢 [x] Add native Gemini and Claude request and streaming protocol adapters
- 🟢 [x] Add configured provider fallback order and safe streaming fallback before output begins
- 🟢 [x] Return the actual provider/model used after fallback
- 🟢 [x] Add OpenAI-compatible, Gemini, and Claude provider adapters
- 🟢 [x] Support DeepSeek through an OpenAI-compatible registry entry
- 🟢 [x] Add administrator-configured custom OpenAI-compatible provider support with server-side secrets and URL validation
- 🔴 [ ] Add model selection and provider status UI
- 🟢 [x] Add side-by-side comparison for up to three configured models
- 🟢 [x] Add authenticated owner-scoped per-user credential vault API with AES-256-GCM encryption at rest
- 🟢 [x] Allow authenticated chat and streaming requests to use a saved account credential for a server-registered provider (no automatic fallback)
- 🟢 [x] Add encryption, account-binding, tamper-detection, and invalid-key tests (not yet run)
- 🟢 [x] Add account settings UI to save, list, and delete encrypted per-user provider credentials
- 🟢 [x] Add a personal-credential mode toggle for normal chat and streaming
- 🟢 [x] Add authenticated account-specific provider/model availability discovery and status labels
- 🟢 [x] Add versioned AES-256-GCM keyring with legacy version-1 compatibility
- 🟢 [x] Add transactional provider credential re-encryption utility and key-version migration
- 🟢 [x] Add key rotation compatibility tests (not yet run)
- 🔴 [ ] Complete security review


## Phase 5 — Memory and file system
![ IN PROGRESS ](https://img.shields.io/badge/Phase-5-Memory-and-file-system-IN-PROGRESS-red?style=flat-square)
- 🟢 [x] Add user-authored memory CRUD with authenticated owner-scoped API and view, edit, pause, and delete controls
- 🟢 [x] Add explicit opt-in memory setting (disabled by default) and include only active, owner-approved memories in regular and streaming chat context
- 🟢 [x] Enforce per-account memory limits (20 items, 500 characters each, 4,000 active characters) and include memory in account export
- 🟢 [x] Add named project scopes for project memories and exact-match context selection, isolated by authenticated account
- 🟢 [x] Add authenticated private upload API for PDF, DOCX, and TXT with signature checks, per-upload size validation, checksums, and owner-scoped metadata
- 🟢 [x] Store uploads outside the public frontend path using random storage names
- 🟢 [x] Add account UI to list and delete uploaded files
- 🔴 [ ] Add durable object-storage adapter and production retention/backup policy
- 🟢 [x] Extract text from PDF, DOCX, and TXT files with 100-page PDF and 200,000-character output limits; keep full extracted text private per account
- 🟢 [x] Attach up to three owner-scoped extracted documents to regular and streaming chat with a 20,000-character context limit and untrusted-document boundaries
- 🔴 [ ] Complete image understanding: authenticated chat API now validates bounded JPEG/PNG/WebP attachments and maps image parts to OpenAI-compatible, Gemini, and Claude vision request formats; frontend image picker and preview are implemented; explicit per-model vision capability metadata and frontend text-only safeguards are implemented; deployment configuration must mark only verified vision models with `vision: true`. Live vision-provider tests and native Android gallery picker and bounded imageAttachments request payload are implemented; authenticated Android sign-in and vision-model selection are still prerequisites before image analysis can work end-to-end.
- 🟢 [x] Add deterministic overlapping document chunking with a 200-chunk bound and authenticated owner-scoped chunk storage (migration 008; tests added, not run)
- 🟢 [x] Add local keyword relevance ranking with bounded retrieved context and document/chunk source labels (tests added, not run)
- 🟢 [x] Add optional local Ollama embeddings, stored per private chunk, with cosine-similarity retrieval and lexical fallback (migration 009; tests added, not run)
- 🔴 [ ] Add hosted/managed embedding options only after a safe cost and privacy design
- 🟢 [x] Render inline `[SOURCE n]` references as accessible citation markers in assistant messages
- 🟢 [x] Add reusable retrieval evaluation metrics: Precision@K, Recall@K, F1@K, MRR, and HitRate@K (tests added, not run)
- 🟢 [x] Add structured source cards with filenames, chunk metadata, and bounded passage previews (page numbers unavailable for current extraction pipeline)
- 🟢 [x] Add authenticated, owner-scoped paginated extracted-text preview and open-full-document navigation from chat source cards
- 🟢 [x] Add authenticated owner-scoped file rename with original extension preservation
- 🟢 [x] Add owner-scoped bulk file deletion and multi-select UI
- 🟢 [x] Add owner-scoped knowledge-base collections, file assignment, and safe collection deletion


## Phase 6 — Voice and AI agents
![ IN PROGRESS ](https://img.shields.io/badge/Phase-6-Voice-and-AI-agents-IN-PROGRESS-red?style=flat-square)
- 🔴 [ ] Add speech-to-text input
- 🔴 [ ] Add text-to-speech output and voice selection
- 🔴 [ ] Add read-aloud and conversation voice controls
- 🔴 [ ] Design permissioned agent/tool execution
- 🔴 [ ] Add research and coding workflows with user confirmation for external actions
- 🔴 [ ] Add task progress, cancellation, and action history


## Phase 7 — Native Android application
![ IN PROGRESS ](https://img.shields.io/badge/Phase-7-Native-Android-application-IN-PROGRESS-red?style=flat-square)
- 🟢 [x] Create native Java/XML Android project
- 🟢 [x] Add chat screen foundation and backend API client
- 🟢 [x] Add automated debug-APK build workflow
- 🔴 [ ] Complete ChatGPT-style Android UI and navigation
- 🟢 [x] Add native Android email/password login, session check/logout, and account-aware model catalog selection
- 🟢 [x] Persist the opaque HttpOnly session token encrypted with AES-GCM using an Android Keystore key; restore cookie on app launch and clear it on logout/session expiry
- 🟢 [x] Add native Android provider/model selector and vision-capability-aware image attachment gating
- 🔴 [ ] Add Android files and voice features
- 🔴 [ ] Add app icon, splash screen, accessibility, and offline/error states
- 🔴 [ ] Verify on supported Android devices
- 🔴 [ ] Configure signing and produce a release APK


## Phase 8 — Security, administration, and launch
![ IN PROGRESS ](https://img.shields.io/badge/Phase-8-Security-administration-and-launch-IN-PROGRESS-red?style=flat-square)
- 🟢 [x] Add configurable CORS allowlist, same-origin handling, and baseline HTTP security headers
- 🟢 [x] Add HttpOnly session verification and exact-Origin checks for authenticated conversation mutations
- 🔴 [ ] Add session management/revocation UI and security review
- 🔴 [ ] Add robust abuse protection, quotas, and request-cost controls
- 🔴 [ ] Add secrets management, encryption, and key rotation
- 🔴 [ ] Add privacy policy, terms, and data-retention documentation
- 🔴 [ ] Add admin authentication and role-based access
- 🔴 [ ] Add user, model, usage, token, and cost dashboards
- 🔴 [ ] Add structured logs, monitoring, and alerting
- 🔴 [ ] Deploy backend and frontend to production with HTTPS
- 🔴 [ ] Complete security review, regression tests, and launch checklist
- 🔴 [ ] Publish project documentation and contribution guide


### Knowledge-base file discovery
![ COMPLETE ](https://img.shields.io/badge/Knowledge-base-file-discovery-COMPLETE-brightgreen?style=flat-square)
- 🟢 [x] Search private files by filename in the file manager.
- 🟢 [x] Filter files by collection or Unsorted.
- 🟢 [x] Keep file selection and bulk actions scoped to the currently visible filtered results.
- 🟢 [x] Add server-side PostgreSQL full-text search and cursor pagination for large libraries (migration 011).

- 🟢 [x] Rename knowledge-base collections with account-scoped updates and duplicate-name handling.
- 🟢 [x] Add account-scoped exact-content duplicate detection for uploaded documents.
- 🟢 [x] Keep private file version history, replacement uploads, and restore previous versions.
- 🟢 [x] Preserve extracted text with each historical version and invalidate stale chunks on replacement.
- 🟢 [x] Remove the arbitrary per-account file-count cap while retaining per-upload validation.

- 🟢 [x] Compare extracted text between historical and current document versions with owner-scoped API and side-by-side change preview (tests added, not run).
- 🟢 [x] Add owner-scoped paginated extracted-text preview for every historical document version (tests pending).
- 🟢 [x] Add account-owned version labels and notes with validation, timeline display, and editable metadata (migration 013; tests pending).
- 🟢 [x] Pin and unpin important document versions; show pinned entries first in the owner-scoped version timeline (migration 014; tests pending).
- 🟢 [x] Add account-owned document tags, tag chips, tag editing, and combined full-text/collection/tag filters (migration 015; tests pending).
- 🟢 [x] Add expiring, revocable, read-only document text share links with hashed tokens, owner controls, and a noindex public viewer (migration 016; tests pending).
- 🟢 [x] Add optional scrypt-protected document text shares, public password unlock, timing-safe verification, and throttled password attempts (migration 017; tests pending).
- 🟢 [x] Add per-link text-view or metadata-only access and independent filename visibility controls (migration 018; tests pending).

- 🟢 [x] Track successful public document-share opens and last access without collecting visitor identity (migration 019; owner UI analytics).
- 🟢 [x] Add owner-scoped bulk revocation for all active share links belonging to one document, with confirmation in the file manager.
