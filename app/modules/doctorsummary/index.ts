// Doctor-visit summary: everything a clinician typically asks for, assembled from
// what the dashboard already knows. Rendered as a clean printable page (the backend
// serves it at /print/summary) so it can be saved as a PDF or printed.
import { type DB } from "../../shared/db.ts";
import { weightStats } from "../goals/index.ts";
import { bodyLatest } from "../body/index.ts";
import { summary as bpSummary } from "../bloodpressure/index.ts";
import { listDraws, getDraw, type DrawMarkerView } from "../bloodwork/index.ts";
import { current as currentMeds } from "../meds-supplements/index.ts";
import { status as smokingStatus } from "../smoking/index.ts";
import { labTargets } from "../labtargets/index.ts";
import { todayLocal } from "../../shared/dates.ts";

export interface DoctorSummary {
  generated: string;
  weight: { current: number | null; goal: number | null; lost: number | null; days: number | null; perDay: number | null };
  bodyComp: Array<{ name: string; value: number; unit: string; measured_at: string }>;
  bp: { systolic: number; diastolic: number; count: number; label: string } | null;
  bpRecent: Array<{ date: string; period: string; systolic: number; diastolic: number; pulse: number | null }>;
  labs: { date: string; source: string; markers: DrawMarkerView[] } | null;
  meds: Array<{ name: string; kind: string; dose: string; start_date: string }>;
  smokeFreeDays: number | null;
  /** Present only when the smoke-free tracker is paused. The dashboard hides the
   *  tracker on request; this summary is written FOR a physician, so current
   *  smoking status stays on it — stated as a fact, with no commentary. */
  smokingStatus: string | null;
  dietTargets: Array<{ label: string; direction: string; target: number; unit: string; because: string[] }>;
}

export function doctorSummary(db: DB, asOf?: string): DoctorSummary {
  const date = asOf ?? todayLocal();
  const ws = weightStats(db);
  const bc = bodyLatest(db);
  const bps = bpSummary(db, date);
  const draws = listDraws(db);
  const latest = draws.length ? getDraw(db, draws[0].id) : undefined;
  const meds = currentMeds(db, date) as Array<{ name: string; kind: string; dose: string; start_date: string }>;
  const smoke = smokingStatus(db, date);
  const lt = labTargets(db, date);

  return {
    generated: date,
    weight: { current: ws.current, goal: goalOf(db), lost: ws.lost, days: ws.days, perDay: ws.perDay },
    bodyComp: bc.metrics.map(m => ({ name: m.name, value: m.value, unit: m.unit, measured_at: m.measured_at })),
    bp: bps.avg7 && bps.avg7Category
      ? { systolic: bps.avg7.systolic, diastolic: bps.avg7.diastolic, count: bps.avg7.count, label: bps.avg7Category.label }
      : null,
    bpRecent: bps.readings.slice(0, 6).map(r => ({ date: r.measured_at.slice(0, 10), period: r.period, systolic: r.systolic, diastolic: r.diastolic, pulse: r.pulse })),
    labs: latest ? { date: latest.date, source: latest.source, markers: latest.markers } : null,
    meds,
    smokeFreeDays: smoke.daysSmokeFree,
    smokingStatus: smoke.paused
      ? `Currently smoking${smoke.pausedSince ? ` (since ${smoke.pausedSince})` : ""}${smoke.attempts.length ? `; previous quit lasted ${smoke.attempts[0].days} days` : ""}`
      : null,
    dietTargets: lt.targets.map(t => ({ label: t.label, direction: t.direction, target: t.target, unit: t.unit, because: t.because })),
  };
}

function goalOf(db: DB): number | null {
  const r = db.prepare(
    `SELECT t.target_value AS g FROM targets t JOIN definitions d ON d.id=t.definition_id
     WHERE t.kind='body' AND d.key='weight' AND t.target_value IS NOT NULL ORDER BY t.id DESC LIMIT 1`
  ).get() as { g: number } | undefined;
  return r?.g ?? null;
}

/* ------------------------------- printable HTML ------------------------------- */
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c] as string));

export function doctorSummaryHtml(s: DoctorSummary): string {
  const row = (a: string, b: string) => `<tr><td>${a}</td><td>${b}</td></tr>`;
  const flagTxt = (m: DrawMarkerView) =>
    m.flag === "in_range" || m.flag === "unknown" ? "" : ` <b class="flag">${esc(m.flag.toUpperCase())}</b>`;
  const deltaTxt = (m: DrawMarkerView) =>
    m.delta == null ? "" : ` <span class="muted">(${m.delta > 0 ? "+" : ""}${m.delta} since last)</span>`;

  const labsBlock = s.labs
    ? `<h2>Bloodwork — ${esc(s.labs.date)} (${esc(s.labs.source)})</h2>
       <table>${s.labs.markers.map(m =>
        `<tr><td>${esc(m.name)}</td><td>${esc(m.value)} ${esc(m.unit)}${flagTxt(m)}${deltaTxt(m)}</td>
             <td class="muted">ref ${m.ref_low ?? ""}–${m.ref_high ?? ""}</td></tr>`).join("")}</table>`
    : `<h2>Bloodwork</h2><p class="muted">No results recorded.</p>`;

  const medsBlock = s.meds.length
    ? `<table>${s.meds.map(m => `<tr><td>${esc(m.name)}</td><td>${esc(m.dose)}</td><td class="muted">${esc(m.kind)}, since ${esc(m.start_date)}</td></tr>`).join("")}</table>`
    : `<p class="muted">None recorded.</p>`;

  const bodyBlock = s.bodyComp.length
    ? `<table>${s.bodyComp.map(m => row(esc(m.name), `${esc(m.value)}${m.unit === "%" ? "%" : " " + esc(m.unit)}`)).join("")}</table>`
    : `<p class="muted">No scale data.</p>`;

  const bpBlock = s.bp
    ? `<table>${row("7-day average", `${s.bp.systolic}/${s.bp.diastolic} (${esc(s.bp.label)}, ${s.bp.count} readings)`)}
        ${s.bpRecent.map(r => row(`${esc(r.date)} ${esc(r.period)}`, `${r.systolic}/${r.diastolic}${r.pulse != null ? ` · ${r.pulse} bpm` : ""}`)).join("")}</table>`
    : `<p class="muted">No readings recorded.</p>`;

  const dietBlock = s.dietTargets.length
    ? `<table>${s.dietTargets.map(t => row(esc(t.label), `${t.direction === "max" ? "under" : "at least"} ${t.target} ${esc(t.unit)} <span class="muted">— ${esc(t.because.join("; "))}</span>`)).join("")}</table>`
    : "";

  return `<!doctype html><html><head><meta charset="utf-8"><title>Health summary — ${esc(s.generated)}</title>
<style>
  body{font:14px/1.5 -apple-system,Segoe UI,Roboto,sans-serif;color:#111;max-width:750px;margin:24px auto;padding:0 16px}
  h1{font-size:20px;margin:0 0 2px} h2{font-size:15px;margin:20px 0 6px;border-bottom:1px solid #ccc;padding-bottom:3px}
  table{width:100%;border-collapse:collapse} td{padding:3px 6px 3px 0;vertical-align:top}
  td:first-child{width:38%} .muted{color:#666;font-size:12px} .flag{color:#b00}
  .sub{color:#666;font-size:12px;margin-bottom:4px}
  button{margin:14px 0;padding:8px 14px;font-size:14px;cursor:pointer}
  @media print{button{display:none} body{margin:0}}
</style></head><body>
<h1>Health summary</h1>
<div class="sub">Generated ${esc(s.generated)} from a personal health dashboard. Self-reported unless noted.</div>
<button onclick="window.print()">Print / Save as PDF</button>

<h2>Vitals</h2>
<table>
  ${row("Weight", s.weight.current != null ? `${s.weight.current} lb${s.weight.goal != null ? ` (goal ${s.weight.goal})` : ""}` : "—")}
  ${s.weight.lost != null ? row("Weight change", `${s.weight.lost} lb lost${s.weight.days != null ? ` over ${s.weight.days} days` : ""}${s.weight.perDay != null ? ` (${s.weight.perDay} lb/day)` : ""}`) : ""}
  ${s.smokeFreeDays != null ? row("Smoke-free", `${s.smokeFreeDays} days`) : ""}
  ${s.smokingStatus ? row("Smoking", s.smokingStatus) : ""}
</table>

<h2>Body composition</h2>${bodyBlock}
<h2>Blood pressure</h2>${bpBlock}
${labsBlock}
<h2>Medications &amp; supplements</h2>${medsBlock}
${dietBlock ? `<h2>Diet targets in use</h2>${dietBlock}` : ""}
</body></html>`;
}
