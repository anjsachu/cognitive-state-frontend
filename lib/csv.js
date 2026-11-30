// lib/csv.js
// Writes CSV files that pandas (and Excel) read correctly:
// - commas, quotes and line breaks inside a value are quoted the standard way
// - empty cell = missing value, true/false for yes/no, dates as ISO text
// - starts with a UTF-8 marker, so Excel shows ä, ö, ü and emoji correctly
// Values are written exactly as stored (nothing is changed), so the notes can be
// rebuilt from the export. Open the files with Python or Excel's "From Text/CSV" import.

const NEEDS_QUOTES = /[",\r\n]/;

export function csvValue(value) {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "object") value = JSON.stringify(value);
  const text = String(value);
  return NEEDS_QUOTES.test(text) || text !== text.trim()
    ? `"${text.replace(/"/g, '""')}"`
    : text;
}

export function csvLine(values) {
  return values.map(csvValue).join(",") + "\r\n";
}

const LINES_PER_CHUNK = 500;

/**
 * A download response that writes the rows one chunk at a time,
 * so even very large exports never sit in memory all at once.
 * @param filename  e.g. "events-2026-11-30.csv"
 * @param header    the column names
 * @param rows      an async iterable of arrays (one array per row, same order as header)
 */
export function csvResponse(filename, header, rows) {
  const encoder = new TextEncoder();
  const iterator = rows[Symbol.asyncIterator]();

  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode("\uFEFF" + csvLine(header)));
    },
    async pull(controller) {
      try {
        let chunk = "";
        for (let i = 0; i < LINES_PER_CHUNK; i++) {
          const { value, done } = await iterator.next();
          if (done) {
            if (chunk) controller.enqueue(encoder.encode(chunk));
            controller.close();
            return;
          }
          chunk += csvLine(value);
        }
        controller.enqueue(encoder.encode(chunk));
      } catch (err) {
        console.error(`[export] ${filename} stopped:`, err);
        controller.error(err);
      }
    },
    async cancel() {
      await iterator.return?.();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
