import "@fontsource-variable/dm-sans";
import "@fontsource-variable/newsreader";
import "../../components/study/study.css";
import StudyApp from "../../components/study/StudyApp.js";

export const metadata = { title: "Note-taking study" };

export default function StudyPage() {
  return (
    <div className="root" style={{ colorScheme: "light" }}>
      <StudyApp />
    </div>
  );
}
