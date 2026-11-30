// app/admin/page.js
// Start page for researchers: http://localhost:3000/admin

import Link from "next/link";

export const metadata = { title: "Admin" };

const card = {
  display: "block",
  border: "1px solid #ddd",
  borderRadius: 8,
  padding: 16,
  color: "inherit",
  textDecoration: "none",
};

export default function AdminHome() {
  return (
    <main
      style={{
        maxWidth: 700,
        margin: "32px auto",
        padding: "0 16px",
        fontFamily: "system-ui, sans-serif",
      }}
    >
      <h1 style={{ fontSize: 24 }}>Researcher pages</h1>
      <div style={{ display: "grid", gap: 12 }}>
        <Link href="/admin/materials" style={card}>
          <strong>Study materials</strong>
          <div style={{ color: "#555" }}>
            Upload lecture PDFs and see the text found on each page.
          </div>
        </Link>
        <Link href="/admin/export" style={card}>
          <strong>Sessions and export</strong>
          <div style={{ color: "#555" }}>
            See every session, check its data, download CSV files for Python.
          </div>
        </Link>
        <Link href="/study" style={card}>
          <strong>Study page</strong>
          <div style={{ color: "#555" }}>What participants see.</div>
        </Link>
      </div>
    </main>
  );
}
