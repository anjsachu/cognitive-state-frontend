import { Icon } from "./ui.js";

export default function WorkspacePreview() {
  return (
    <div className="workspace" aria-hidden="true" inert>
      <div className="sessionBar">
        <div className="sessionIdentity">
          <span className="eyebrow">Note-taking study</span>
          <b>Not started</b>
        </div>
        <div className="saveState waiting">
          <span className="saveDot" /> Complete setup to begin
        </div>
      </div>
      <div className="workArea">
        <section className="emptyPanel">
          <div className="panelToolbar">
            <div>
              <Icon name="file" />
              <b>Lecture</b>
            </div>
          </div>
        </section>
        <div className="writingColumn">
          <section className="emptyPanel">
            <div className="panelTitle">
              <div>
                <Icon name="note" />
                <h2>Your notes</h2>
              </div>
            </div>
          </section>
          <section className="emptyPanel">
            <div className="panelTitle">
              <div>
                <span className="aiStar">✦</span>
                <h2>Ask the AI</h2>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
