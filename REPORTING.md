# CODEWITHHIRA — Official Reporting System

This repository uses GitHub Issues as the official project reporting record. Email is not required for recording reports.

## Reporting chain

1. Helper — `CWH-HLP-001` — Task Execution System (`CWH-SYS-001`)
2. Line Leader — `CWH-LLD-002` — Workflow Coordination System (`CWH-SYS-002`)
3. Supervisor — `CWH-SUP-003` — Quality Assurance System (`CWH-SYS-003`)
4. Manager — `CWH-MGR-004` — Operations Management System (`CWH-SYS-004`)
5. Project Head — `CWH-PHD-005` — Project Intelligence System (`CWH-SYS-005`)
6. CTO-Level — `CWH-CTO-006` — Technology & Architecture System (`CWH-SYS-006`)
7. CEO-Level — `CWH-CEO-007` — Strategic Intelligence System (`CWH-SYS-007`)
8. Founder — final decision-maker.

These are organizational reporting roles. They do not imply separate deployed agents or independent human employees. A report must identify who/what actually performed the work; never fabricate a role's activity.

## One task = one GitHub Issue

- Create one Issue for each meaningful task.
- Use the Role Report issue template.
- Add reports as chronological comments in the same Issue, in the order shown above.
- Link commits, pull requests, CI runs, screenshots, or other evidence.
- Keep unresolved work open. Close only when the task is genuinely complete or explicitly cancelled.
- Founder approval must be recorded as an explicit Founder comment. A completed report is not automatic approval.
- Record failures and blockers honestly. Never claim a test passed unless its result was checked.
- Do not perform destructive or production-impacting changes without required approval.

## Required report fields

- Task ID
- Task title and objective
- Sender role and Role ID
- Receiver role and Role ID
- Work actually completed
- Evidence (commit / PR / CI / file links)
- Checks performed and exact result
- Pending issues / blockers
- Next action and responsible role
- Status: `IN_PROGRESS`, `BLOCKED`, `READY_FOR_REVIEW`, `COMPLETED`, or `REJECTED`

## Founder visibility

GitHub Issue activity is the durable record. To receive external push alerts, the Founder must enable GitHub repository/issue notifications in GitHub settings and watch this repository. Notification delivery depends on the Founder's GitHub account settings; this file does not configure or guarantee notifications.

## Report integrity

- No fake work, test results, approvals, or identities.
- Distinguish source-level checks from automated tests and CI.
- Cite exact commit SHAs and CI run URLs.
- Preserve the full handover trail; do not silently rewrite earlier reports.
- Founder: Hiralal Kumar — final authority.
