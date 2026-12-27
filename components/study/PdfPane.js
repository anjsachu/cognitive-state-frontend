"use client";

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
