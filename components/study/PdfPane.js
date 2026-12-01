"use client";

// components/study/PdfPane.js
// Loads the PDF viewer in the browser only (the PDF library can't run on the server).

import dynamic from "next/dynamic";

const PdfViewer = dynamic(() => import("./PdfViewer.js"), {
  ssr: false,
  loading: () => (
    <section className="pdfPanel">
      <p className="loading">Loading the PDF viewer…</p>
    </section>
  ),
});

export default function PdfPane({ materialId, title }) {
  return <PdfViewer materialId={materialId} title={title} />;
}
