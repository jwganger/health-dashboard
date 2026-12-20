// Genome module (BUILD_SPEC §7) — PARKED. Reserved slot, format TBD until the
// product tier is chosen. No interpretation here — overclaiming is the central risk.
export function status() {
  return {
    parked: true,
    note: "Intentionally parked: no data, no interpretation. Format depends on the " +
          "product the owner buys. When data arrives: surface only well-established, " +
          "sourced associations — never deterministic verdicts (§7).",
  };
}
