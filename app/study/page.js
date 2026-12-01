// app/study/page.js
// The study: http://localhost:3000/study
// Everything (start a session, researcher tools) happens on this one page.
// study.css is a normal CSS file: its class names are used as they are,
// e.g. className="workspace" uses .workspace from study.css.

import "@fontsource-variable/dm-sans";
import "@fontsource-variable/newsreader";
import "../../components/study/study.css";
import StudyApp from "../../components/study/StudyApp.js";

export const metadata = { title: "Note-taking study" };

export default function StudyPage() {
  // colorScheme "light": the rest of the site is dark, but the study page is light
  return (
    <div className="root" style={{ colorScheme: "light" }}>
      <StudyApp />
    </div>
  );
}
