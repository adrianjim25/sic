// Invented opinion PDFs for the tests that fetch opinions from a stand-in
// (issues #24 and #71). Each is as small as a PDF can be and still end as a
// whole PDF ends: its last "startxref" gives where its last cross-reference
// section begins, then "%%EOF". They are written by hand here, never by the
// tool, so a test can also cut one short or add a revision.

/** A PDF of one revision whose comment line says `about`. */
export function inventedPdf(about: string): Buffer {
  const head = `%PDF-1.4\n% ${about}\n`;
  return Buffer.from(`${head}xref\n0 1\n0000000000 65535 f \ntrailer\n<< /Size 1 >>\nstartxref\n${Buffer.byteLength(head, "latin1")}\n%%EOF\n`, "latin1");
}

/**
 * The PDF with one more revision appended, as an incremental update adds it:
 * with a cross-reference table, or with a cross-reference stream, whose
 * section begins with an object header.
 */
export function withRevision(pdf: Buffer, section: "table" | "stream"): Buffer {
  const object = "1 0 obj\n<< /Revisada true >>\nendobj\n";
  const at = pdf.length + Buffer.byteLength(object, "latin1");
  const tail =
    section === "table"
      ? `xref\n0 1\n0000000000 65535 f \ntrailer\n<< /Size 2 >>\nstartxref\n${at}\n%%EOF\n`
      : `2 0 obj\n<< /Type /XRef /Size 3 /Length 0 >>\nstream\n\nendstream\nendobj\nstartxref\n${at}\n%%EOF\n`;
  return Buffer.concat([pdf, Buffer.from(`${object}${tail}`, "latin1")]);
}
