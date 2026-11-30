// app/study/page.js
// The study page: http://localhost:3000/study

import StudyApp from "../../components/study/StudyApp.js";

export const metadata = { title: "Study session" };

export default function StudyPage() {
  return (
    <main
      style={{
        maxWidth: 1400,
        margin: "24px auto",
        padding: "0 16px",
        fontFamily: "system-ui, sans-serif",
      }}
    >
      <StudyApp />
    </main>
  );
}
