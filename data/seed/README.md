# data/seed/ — shared seed data

Standard data loaded into a fresh DB at setup. **Seeds are shared** across
installs (safe to reuse), unlike `data/live/` and `config/` (BUILD_SPEC §8.1).

Primary contents (built at slice 4): **standard panel DEFINITIONs** — lipid,
metabolic, CBC, etc. — so bloodwork entry starts with the usual markers
pre-loaded; the user adds anything unusual (§3).

Remember the model rule (§2.2): a DEFINITION carries name + unit (+ optional
default range), but the **authoritative reference range is stored per-READING**,
not baked into the seed — a lab changing its range must never corrupt history.

Status: empty (seeds added at slice 4).
