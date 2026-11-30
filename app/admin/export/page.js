// app/admin/export/page.js
// Researcher page: see all sessions, check them, download CSV files.
// http://localhost:3000/admin/export   (every action needs the ADMIN_TOKEN)

import ExportAdmin from "../../../components/admin/ExportAdmin.js";

export const metadata = { title: "Sessions and export (admin)" };

export default function ExportAdminPage() {
  return (
    <main
      style={{
        maxWidth: 1100,
        margin: "32px auto",
        padding: "0 16px",
        fontFamily: "system-ui, sans-serif",
      }}
    >
      <ExportAdmin />
    </main>
  );
}
