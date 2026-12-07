// My Garage Log sync hook. Paste into Extensions > Apps Script on the My Garage Log sheet,
// set SECRET to the same value as Netlify's SHEET_SECRET, then Deploy > New deployment > Web app,
// Execute as: Me, Who has access: Anyone. Put the /exec URL in Netlify's SHEET_HOOK.
const SECRET = "PUT-THE-SAME-VALUE-AS-SHEET_SECRET";

function doPost(e) {
  try {
    const b = JSON.parse(e.postData.contents);
    if (!SECRET || b.secret !== SECRET) return out({ ok: false, error: "Not allowed." });
    const ss = b.spreadsheetId ? SpreadsheetApp.openById(b.spreadsheetId) : SpreadsheetApp.getActiveSpreadsheet();
    const m = String(b.range).match(/^(.+)!([A-Z]+)(\d+)(?::[A-Z]+\d+)?$/);
    if (!m) return out({ ok: false, error: "Bad range." });
    const sh = ss.getSheetByName(m[1]);
    const rows = b.values, width = rows.reduce((w, r) => Math.max(w, r.length), 0);
    const grid = rows.map(r => r.concat(Array(width - r.length).fill("")));
    sh.getRange(m[2] + m[3]).offset(0, 0, grid.length, width).setValues(grid);
    return out({ ok: true, updated: grid.length * width });
  } catch (err) {
    return out({ ok: false, error: String(err) });
  }
}

function out(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
