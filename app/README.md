# app/ — THE REUSABLE SYSTEM

Everything here is **identical for every person** and copies verbatim to build a
second install (BUILD_SPEC §8.2). No per-person data or config lives here.

- `backend/` — TypeScript API. Talks to the SQLite DB (path from `config/.env`),
  serves the frontend. Stack is TypeScript end-to-end (§2.1).
- `frontend/` — TypeScript web UI for PC + iPhone, reached over Tailscale. Exact
  frontend approach within TypeScript is an OPEN decision (§10), settled at the
  skeleton slice (§8.4 #2).
- `shared/` — shared TypeScript types/contracts used by both backend and
  frontend. The five data-model shapes (§2.2) are defined here so both sides agree.
- `modules/` — self-contained, independently testable feature modules. Each has
  its own README stating purpose, data-model mapping, and gating test:
  `bloodwork/`, `wearable/`, `nutrition/`, `meds-supplements/`, `goals/`,
  `genome/` (parked).

Status: scaffold only. Build order and gates: BUILD_SPEC §8.4.
