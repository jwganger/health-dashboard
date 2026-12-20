# app/backend/ — TypeScript API

Talks to the SQLite database (path from `config/.env` → `DATA_DIR`/`DB_FILE`) and
serves the frontend on `PORT`, reachable over Tailscale. TypeScript end-to-end
(BUILD_SPEC §2.1).

First built at the skeleton slice (§8.4 #2): create the empty SQLite DB in
`data/live/` and serve an empty frontend. **Gate:** the page loads on PC + iPhone.

Owns: DB connection + schema (the five shapes from `app/shared/`), per-module
routes, and the seed loader (`data/seed/`). Status: stub.
