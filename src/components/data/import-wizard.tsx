"use client";

import { useRef, useState } from "react";
import { BTN, BTN_PRIMARY, FIELD, Field } from "@/components/settings/ui";
import { parseCsv, writeCsv } from "@/lib/csv";
import { IMPORT_FIELDS, guessMapping, type ImportTarget, type Mapping } from "@/lib/csv-import-fields";
import { apiFetch } from "@/lib/client/api-client";

type Row = { line: number; status: "valid" | "invalid" | "duplicate" | "suppressed"; reasons: string[]; values: Record<string, string> };
type Analysis = { total: number; counts: Record<Row["status"], number>; preview: Row[]; rejected: Row[]; importable: number };
type Done = { inserted: number; failed: number; skipped: { invalid: number; duplicate: number; suppressed: number } };

const MAX_BYTES = 2_000_000;
const STATUS_LABEL: Record<Row["status"], string> = { valid: "Will import", invalid: "Invalid", duplicate: "Duplicate, skipped", suppressed: "Do not contact, skipped" };

// Steps: 1 template and file, 2 column mapping, 3 preview and checks, 4 explicit confirmation, 5 summary.
// Nothing is written until the confirm button in step 4; the server checks again and needs the same row count.
export default function ImportWizard() {
  const [target, setTarget] = useState<ImportTarget>("prospects");
  const [csv, setCsv] = useState("");
  const [fileName, setFileName] = useState("");
  const [headers, setHeaders] = useState<string[]>([]);
  const [mapping, setMapping] = useState<Mapping>({});
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [done, setDone] = useState<Done | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const fields = IMPORT_FIELDS[target];

  function reset(keepTarget = true) {
    setCsv(""); setFileName(""); setHeaders([]); setMapping({}); setAnalysis(null); setConfirmed(false); setDone(null); setError("");
    if (fileRef.current) fileRef.current.value = "";
    if (!keepTarget) setTarget("prospects");
  }

  async function check(m: Mapping, text = csv, t = target) {
    setBusy(true);
    setError("");
    setConfirmed(false);
    const res = await apiFetch<Analysis>("/api/import/preview", { method: "POST", body: { target: t, csv: text, mapping: m } });
    setBusy(false);
    if (!res.ok || !res.data) {
      setAnalysis(null);
      return setError(res.error);
    }
    setAnalysis(res.data);
  }

  async function onFile(file: File | undefined) {
    reset();
    if (!file) return;
    if (file.size > MAX_BYTES) return setError("The file is larger than 2 MB. Split it into smaller files.");
    if (!/\.csv$/i.test(file.name)) return setError("Choose a .csv file.");
    let text: string;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
    } catch {
      return setError("The file is not UTF-8 text. In your spreadsheet, save it as CSV UTF-8 and try again.");
    }
    let rows: string[][];
    try {
      rows = parseCsv(text);
    } catch (e) {
      return setError(e instanceof Error ? e.message : "The file could not be read.");
    }
    if (rows.length < 2) return setError("The file needs a header row and at least one data row.");
    const h = rows[0].map((c) => c.trim());
    const m = guessMapping(target, h);
    setCsv(text); setFileName(file.name); setHeaders(h); setMapping(m);
    await check(m, text);
  }

  async function confirm() {
    if (!analysis) return;
    setBusy(true);
    setError("");
    const res = await apiFetch<Done>("/api/import/commit", { method: "POST", body: { target, csv, mapping, confirm: true, expectedRows: analysis.importable } });
    setBusy(false);
    if (!res.ok || !res.data) return setError(res.error);
    setDone(res.data);
    setAnalysis(null);
  }

  function downloadRejected() {
    if (!analysis) return;
    const keys = fields.map((f) => f.key);
    const text = writeCsv([["line", "result", "reason", ...keys], ...analysis.rejected.map((r) => [r.line, r.status, r.reasons.join(" "), ...keys.map((k) => r.values[k] ?? "")])], { bom: true });
    const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `audit-desk-${target}-rows-not-imported.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const needsName = target === "prospects" ? mapping.businessName == null : mapping.businessName == null && mapping.contactName == null;
  const taken = (idx: number, key: string) => Object.entries(mapping).some(([k, v]) => k !== key && v === idx);

  return (
    <div className="space-y-6">
      <p id="import-status" role="status" aria-live="polite" className="sr-only">{busy ? "Working" : analysis ? `Checked ${analysis.total} rows. ${analysis.importable} can be imported.` : ""}</p>
      {error && <p role="alert" className="max-w-2xl border-2 border-fail p-3 font-semibold text-fail">{error}</p>}

      {done ? (
        <section aria-labelledby="imp-done-h" className="max-w-2xl border-2 border-ink p-3">
          <h3 id="imp-done-h" className="text-lg font-extrabold">Import finished</h3>
          <ul className="mt-2 list-disc pl-5">
            <li>{done.inserted} {target} imported.</li>
            <li>{done.skipped.invalid} invalid rows skipped.</li>
            <li>{done.skipped.duplicate} duplicates skipped.</li>
            <li>{done.skipped.suppressed} on the do-not-contact list skipped.</li>
            {done.failed > 0 && <li className="font-semibold text-fail">{done.failed} rows could not be saved. Import the file again to retry them, rows already saved are skipped as duplicates.</li>}
          </ul>
          <p className="mt-3 flex flex-wrap gap-2">
            <a className={BTN_PRIMARY} href={`/dashboard/${target}`}>Open {target}</a>
            <button type="button" className={BTN} onClick={() => reset()}>Import another file</button>
          </p>
        </section>
      ) : (
        <>
          <section aria-labelledby="imp-1-h" className="max-w-2xl space-y-3">
            <h3 id="imp-1-h" className="text-lg font-extrabold">Step 1. Template and file</h3>
            <Field id="imp-target" label="What are you importing?">
              <select id="imp-target" className={FIELD} value={target} onChange={(e) => { reset(); setTarget(e.target.value as ImportTarget); }}>
                <option value="prospects">Prospects</option>
                <option value="leads">Leads</option>
              </select>
            </Field>
            <p><a className="underline underline-offset-2" href={`/api/import/template?target=${target}`}>Download the {target} template (header row only)</a></p>
            <Field id="imp-file" label="CSV file (UTF-8, up to 2 MB and 1000 rows)" help="Nothing is saved when you choose a file. You will see a preview first.">
              <input ref={fileRef} id="imp-file" type="file" accept=".csv,text/csv" aria-describedby="imp-file-help" className={FIELD} onChange={(e) => void onFile(e.target.files?.[0])} />
            </Field>
            <p className="text-sm text-ink-soft">Cells that start with = + - or @ are refused because spreadsheets can run them as formulas. Phone numbers that start with + are accepted.</p>
          </section>

          {headers.length > 0 && (
            <section aria-labelledby="imp-2-h" className="max-w-2xl space-y-3">
              <h3 id="imp-2-h" className="text-lg font-extrabold">Step 2. Match your columns</h3>
              <p className="text-sm text-ink-soft">File: {fileName}. Columns were matched by their headings. Change any that are wrong, then update the preview.</p>
              <div className="grid gap-3 sm:grid-cols-2">
                {fields.map((f) => (
                  <Field key={f.key} id={`map-${f.key}`} label={f.label + (f.key === "businessName" && target === "prospects" ? " (required)" : "")}>
                    <select id={`map-${f.key}`} className={FIELD} value={mapping[f.key] ?? ""} onChange={(e) => setMapping({ ...mapping, [f.key]: e.target.value === "" ? null : Number(e.target.value) })}>
                      <option value="">Do not import</option>
                      {headers.map((h, i) => (
                        <option key={i} value={i} disabled={taken(i, f.key)}>{h || `Column ${i + 1}`}</option>
                      ))}
                    </select>
                  </Field>
                ))}
              </div>
              {needsName && <p role="alert" className="font-semibold text-fail">{target === "prospects" ? "Choose the Business name column." : "Choose the Business name or Contact name column."}</p>}
              <button type="button" className={BTN} disabled={busy || needsName} onClick={() => void check(mapping)}>Update preview</button>
            </section>
          )}

          {analysis && (
            <section aria-labelledby="imp-3-h" className="space-y-3">
              <h3 id="imp-3-h" className="text-lg font-extrabold">Step 3. Preview and checks</h3>
              <ul className="grid max-w-2xl grid-cols-2 gap-2 sm:grid-cols-4">
                {(["valid", "invalid", "duplicate", "suppressed"] as const).map((s) => (
                  <li key={s} className="border-2 border-ink p-2"><span className="block text-2xl font-extrabold">{analysis.counts[s]}</span><span className="text-sm">{STATUS_LABEL[s]}</span></li>
                ))}
              </ul>
              <div role="region" aria-label="Preview of the first 20 rows" tabIndex={0} className="overflow-x-auto border-2 border-ink">
                <table className="w-full min-w-[40rem] text-left text-sm">
                  <caption className="sr-only">First {analysis.preview.length} of {analysis.total} rows with the result of each check</caption>
                  <thead><tr className="border-b-2 border-ink"><th scope="col" className="p-2">Line</th><th scope="col" className="p-2">Result</th><th scope="col" className="p-2">Name</th><th scope="col" className="p-2">Contact</th><th scope="col" className="p-2">Why</th></tr></thead>
                  <tbody>
                    {analysis.preview.map((r) => (
                      <tr key={r.line} className="border-b border-ink/30 align-top">
                        <td className="p-2">{r.line}</td>
                        <td className="p-2 font-semibold">{STATUS_LABEL[r.status]}</td>
                        <td className="break-words p-2">{r.values.businessName || r.values.contactName || ""}</td>
                        <td className="break-all p-2">{r.values.email || r.values.phone || r.values.website || ""}</td>
                        <td className="p-2">{r.reasons.join(" ")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {analysis.rejected.length > 0 && (
                <p>{analysis.rejected.length} rows will not be imported. <button type="button" className="underline underline-offset-2" onClick={downloadRejected}>Download the report of these rows (CSV)</button></p>
              )}

              <div className="max-w-2xl space-y-3 border-2 border-ink p-3">
                <h3 className="text-lg font-extrabold">Step 4. Confirm</h3>
                {analysis.importable === 0 ? (
                  <p>No rows can be imported. Fix the file or the column match and check again.</p>
                ) : (
                  <>
                    <label className="flex items-start gap-2">
                      <input type="checkbox" className="mt-1 size-5" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
                      <span>I have reviewed the preview and want to add {analysis.importable} {target} to Audit Desk. Imported rows never trigger outreach.</span>
                    </label>
                    <button type="button" className={BTN_PRIMARY} disabled={!confirmed || busy} onClick={() => void confirm()}>{busy ? "Importing..." : `Import ${analysis.importable} ${target}`}</button>
                  </>
                )}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
