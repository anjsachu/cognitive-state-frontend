// app/admin/materials/page.js
// Researcher page for uploading lecture PDFs: http://localhost:3000/admin/materials
// The page itself is public, but every action needs the ADMIN_TOKEN from .env.local.

import MaterialsAdmin from "../../../components/admin/MaterialsAdmin.js";

export const metadata = { title: "Materials (admin)" };

export default function MaterialsAdminPage() {
  return (
    <main
      style={{
        maxWidth: 900,
        margin: "32px auto",
        padding: "0 16px",
        fontFamily: "system-ui, sans-serif",
      }}
    >
      <MaterialsAdmin />
    </main>
  );
}
