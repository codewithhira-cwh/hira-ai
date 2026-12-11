# HIRA AI

**Your Personal AI Ecosystem** — built by CODEWITHHIRA.

HIRA AI is a modular AI workspace. Development starts with a reliable chat foundation and expands into model integrations, memory, voice, agents, and document knowledge.

## Structure

```text
hira-ai/
├── frontend/              # Browser UI
│   ├── index.html
│   ├── css/
│   └── js/
├── backend/               # API server
│   ├── routes/
│   ├── services/
│   └── config/
├── database/              # SQL schema and migrations
├── docs/                  # Architecture and roadmap
├── .env.example
├── .gitignore
├── package.json
└── README.md
```

## Planned modules

1. AI Chat
2. Multi-model provider hub
3. Conversation memory
4. Voice interface
5. Task agents
6. PDF and knowledge base (RAG)
7. Coding and research tools
8. Admin and usage dashboard

## Security principles

- Provider API keys stay on the server; never expose secrets in frontend code.
- Never commit real credentials or local environment files.
- Build and test one module at a time.

## Local development

Requirements: Node.js 20 or newer.

```bash
npm install
cp .env.example .env
npm run dev
```

Configure environment variables in `.env` before enabling provider calls.

## Current status

**Phase 0 — Repository scaffold.** First milestone: a working, secure, mobile-friendly AI chat MVP.
