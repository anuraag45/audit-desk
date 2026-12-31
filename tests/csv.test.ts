import { describe, expect, it } from "vitest";
import { CsvError, neutraliseCell, parseCsv, restoreCell, startsWithFormula, writeCsv } from "@/lib/csv";

describe("csv writer", () => {
  it("quotes commas, quotes and line breaks and uses CRLF", () => {
    const out = writeCsv([["a", 'say "hi"', "x,y", "line1\nline2"], [1, true, null, undefined]]);
    expect(out).toBe('a,"say ""hi""","x,y","line1\nline2"\r\n1,true,,\r\n');
  });
  it("adds a BOM only when asked", () => {
    expect(writeCsv([["a"]], { bom: true }).charCodeAt(0)).toBe(0xfeff);
    expect(writeCsv([["a"]]).charCodeAt(0)).toBe("a".charCodeAt(0));
  });
  it("neutralises every formula start character", () => {
    for (const c of ["=1+1", "+44 20", "-5", "@SUM(A1)", "\tx", "\rx"]) expect(neutraliseCell(c)).toBe(`'${c}`);
    expect(neutraliseCell("plain")).toBe("plain");
    expect(writeCsv([["=1+1"]])).toBe("'=1+1\r\n");
  });
});

describe("csv parser", () => {
  it("parses quotes, escaped quotes, embedded line breaks, CRLF, LF and CR", () => {
    expect(parseCsv('a,"b ""q"" c","l1\r\nl2"\r\nx,y,z\ru,v,w\n')).toEqual([["a", 'b "q" c', "l1\r\nl2"], ["x", "y", "z"], ["u", "v", "w"]]);
  });
  it("drops a BOM, keeps empty cells and skips blank lines, no final newline needed", () => {
    expect(parseCsv("\uFEFFa,,c\n\n1,2,3")).toEqual([["a", "", "c"], ["1", "2", "3"]]);
  });
  it("round trips awkward text and neutralised formulas", () => {
    const rows = [["name", "note"], ["A, B", 'He said "x"\nnew line'], ["+44 1", "=HYPERLINK(1)"]];
    const parsed = parseCsv(writeCsv(rows, { bom: true })).map((r) => r.map(restoreCell));
    expect(parsed).toEqual(rows);
  });
  it("restoreCell only removes an apostrophe that guards a formula character", () => {
    expect(restoreCell("'=x")).toBe("=x");
    expect(restoreCell("'hello")).toBe("'hello");
    expect(startsWithFormula("=x")).toBe(true);
    expect(startsWithFormula("x=")).toBe(false);
  });
  it("rejects malformed files with a line number", () => {
    expect(() => parseCsv('a,"b\nc')).toThrow(CsvError);
    expect(() => parseCsv('a,b"c')).toThrow(/quote appears/);
    expect(() => parseCsv('"a"x,b')).toThrow(/right after a closing quote/);
    expect(() => parseCsv("a,b\0")).toThrow(/binary/);
    try {
      parseCsv('a\nb,"c');
    } catch (e) {
      expect((e as CsvError).line).toBe(2);
    }
  });
  it("enforces size, row and column limits", () => {
    const limits = { maxBytes: 100, maxRows: 2, maxColumns: 3 };
    expect(() => parseCsv("a".repeat(101), limits)).toThrow(/larger/);
    expect(() => parseCsv("h\n1\n2\n3", limits)).toThrow(/data rows/);
    expect(parseCsv("h\n1\n2", limits)).toHaveLength(3);
    expect(() => parseCsv("a,b,c,d", limits)).toThrow(/columns/);
  });
});
