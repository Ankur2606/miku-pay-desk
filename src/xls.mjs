// Reads an .xls or .xlsx bank export (ICICI and others) and returns CSV text for statementToLedger.
import * as XLSX from "xlsx";
export function xlsToCsv(buffer) {
  const wb = XLSX.read(buffer, { type: "buffer", cellDates: false });
  const sh = wb.Sheets[wb.SheetNames[0]];
  if (!sh) throw new Error("This spreadsheet has no sheets.");
  return XLSX.utils.sheet_to_csv(sh, { FS: ",", blankrows: false, raw: false });
}
