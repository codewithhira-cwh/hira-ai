# CODEWITHHIRA Role Notebooks

Each role has an individual Markdown notebook. Entries are chronological and date-stamped.

## Rules
- Add a new dated entry for every report or handover actually made by that role.
- Never overwrite or silently edit an earlier report; corrections must be a new dated correction entry.
- Include task ID, date/time with timezone, report summary, evidence, pending work, next action, and receiver.
- If a role did not perform work or submit a report, do not create a fictional entry.
- Link related GitHub Issues, commits, pull requests, and CI runs.
- Founder decisions belong in the task Issue and may be cross-linked where appropriate.
- These notebooks are records, not proof of separate deployed agents or human employees.

## Individual notebooks
- [Helper](./helper.md) — `CWH-HLP-001` / `CWH-SYS-001`
- [Line Leader](./line-leader.md) — `CWH-LLD-002` / `CWH-SYS-002`
- [Supervisor](./supervisor.md) — `CWH-SUP-003` / `CWH-SYS-003`
- [Manager](./manager.md) — `CWH-MGR-004` / `CWH-SYS-004`
- [Project Head](./project-head.md) — `CWH-PHD-005` / `CWH-SYS-005`
- [CTO-Level](./cto-level.md) — `CWH-CTO-006` / `CWH-SYS-006`
- [CEO-Level](./ceo-level.md) — `CWH-CEO-007` / `CWH-SYS-007`

## Entry format
Copy this block at the bottom of the relevant role notebook for each new report:

```markdown
## YYYY-MM-DD — Report title
- **Time / timezone:**
- **Task ID / Issue:**
- **Role / Role ID:**
- **Receiver role / Role ID:**
- **What I actually did or reported:**
- **Evidence (commit / PR / CI / link):**
- **Checks and exact result:**
- **Pending / blockers:**
- **Next action:**
- **Status:** IN_PROGRESS / BLOCKED / READY_FOR_REVIEW / COMPLETED / REJECTED
```
