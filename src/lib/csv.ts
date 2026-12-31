// Small CSV reader and writer, RFC 4180 (https://www.rfc-editor.org/rfc/rfc4180) plus the usual real-world
// leniencies: a UTF-8 byte order mark is dropped, LF and CR line endings are accepted as well as CRLF, and a
// missing final line break is fine. Pure functions, no I/O, no dependencies, safe to import in the browser.
//
// Formula injection: a spreadsheet may run a cell that starts with = + - @ tab or CR. On export such a cell gets a
// leading apostrophe (`neutraliseCell`). On import `restoreCell` removes that apostrophe again, and
// `startsWithFormula` lets the importer reject any other cell that still looks like a formula.

export class CsvError extends Error {
  constructor(
    message: string,
    readonly line: number,
  ) {
    super(message);
    this.name = "CsvError";
  }
}

export type CsvLimits = { maxBytes: number; maxRows: number; maxColumns: number };
export const DEFAULT_LIMITS: CsvLimits = { maxBytes: 2_000_000, maxRows: 1000, maxColumns: 50 };

const FORMULA_START = /^[=+\-@\t\r]/;
export const startsWithFormula = (cell: string) => FORMULA_START.test(cell);

/** Export side: a cell that a spreadsheet could run as a formula is prefixed with an apostrophe so it stays text. */
export const neutraliseCell = (cell: string) => (FORMULA_START.test(cell) ? `'${cell}` : cell);

/** Import side: undo `neutraliseCell`. An apostrophe in front of anything else is real text and is kept. */
export const restoreCell = (cell: string) => (cell.startsWith("'") && FORMULA_START.test(cell.slice(1)) ? cell.slice(1) : cell);

const needsQuotes = /[",\r\n]/;
const quote = (s: string) => (needsQuotes.test(s) ? `"${s.replace(/"/g, '""')}"` : s);

/** One CSV line per row, CRLF separated, every text cell neutralised. Numbers and booleans are written as they are. */
export function writeCsv(rows: (string | number | boolean | null | undefined)[][], opts: { bom?: boolean } = {}): string {
  const lines = rows.map((r) =>
    r
      .map((c) => {
        if (c === null || c === undefined) return "";
        if (typeof c === "number") return Number.isFinite(c) ? String(c) : "";
        if (typeof c === "boolean") return c ? "true" : "false";
        return quote(neutraliseCell(c));
      })
      .join(","),
  );
  return (opts.bom ? "\uFEFF" : "") + lines.join("\r\n") + (lines.length ? "\r\n" : "");
}

/**
 * Parses CSV text into rows of strings. Throws CsvError (with the 1-based line) for: too many bytes, too many rows
 * or columns, an unterminated quote, a quote in the middle of an unquoted cell, text after a closing quote, and
 * NUL characters. Completely empty lines are skipped. Does not interpret the cells (no trimming, no formula rule).
 */
export function parseCsv(input: string, limits: CsvLimits = DEFAULT_LIMITS): string[][] {
  if (input.length > limits.maxBytes || new TextEncoder().encode(input).length > limits.maxBytes) throw new CsvError(`The file is larger than ${Math.round(limits.maxBytes / 1_000_000)} MB.`, 0);
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  if (text.includes("\0")) throw new CsvError("The file contains binary data, not CSV text.", 1);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let line = 1;
  let i = 0;
  const n = text.length;
  const endRow = () => {
    row.push(cell);
    cell = "";
    if (!(row.length === 1 && row[0] === "")) {
      if (row.length > limits.maxColumns) throw new CsvError(`More than ${limits.maxColumns} columns.`, line);
      rows.push(row);
      if (rows.length > limits.maxRows + 1) throw new CsvError(`More than ${limits.maxRows} data rows.`, line);
    }
    row = [];
  };
  while (i < n) {
    const ch = text[i];
    if (ch === '"' && cell === "") {
      // Quoted cell: runs to the closing quote; "" inside is one quote; line breaks inside are kept.
      const startLine = line;
      i++;
      let closed = false;
      while (i < n) {
        const c = text[i];
        if (c === '"') {
          if (text[i + 1] === '"') {
            cell += '"';
            i += 2;
            continue;
          }
          closed = true;
          i++;
          break;
        }
        if (c === "\n") line++;
        cell += c;
        i++;
      }
      if (!closed) throw new CsvError("A quoted cell is never closed.", startLine);
      const next = text[i];
      if (i < n && next !== "," && next !== "\n" && next !== "\r") throw new CsvError("Text found right after a closing quote.", line);
      continue;
    }
    if (ch === ",") {
      row.push(cell);
      cell = "";
      i++;
      continue;
    }
    if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      endRow();
      line++;
      i++;
      continue;
    }
    if (ch === '"') throw new CsvError("A quote appears inside an unquoted cell.", line);
    cell += ch;
    i++;
  }
  if (cell !== "" || row.length > 0) endRow();
  return rows;
}
