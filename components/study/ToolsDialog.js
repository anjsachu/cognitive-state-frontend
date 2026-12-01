"use client";

// components/study/ToolsDialog.js
// Researcher tools, opened from the home dialog after the admin token was checked.
// Three tabs: Lectures, Sessions and data, Settings.

import { useEffect, useMemo, useState } from "react";
import { createAdminApi } from "./tools/adminApi.js";
import LecturesTab from "./tools/LecturesTab.js";
import SessionsTab from "./tools/SessionsTab.js";
import SettingsTab from "./tools/SettingsTab.js";
import { Icon, cx, useEscape } from "./ui.js";

const TABS = [
  { id: "lectures", label: "Lectures", icon: "file" },
  { id: "sessions", label: "Sessions and data", icon: "download" },
  { id: "settings", label: "Settings", icon: "settings" },
];

export default function ToolsDialog({ adminToken, onClose }) {
  const [tab, setTab] = useState("lectures");
  const [settings, setSettings] = useState(null);
  useEscape(onClose);

  // If the server stops accepting the token (e.g. it was changed), go back home
  const api = useMemo(
    () => createAdminApi(adminToken, onClose),
    [adminToken, onClose],
  );

  useEffect(() => {
    api
      .json("/api/admin/settings")
      .then((data) => setSettings(data.settings))
      .catch(() => {});
  }, [api]);

  return (
    <div className="dialogBackdrop">
      <div
        className="toolsDialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="tools-title"
      >
        <div className="toolsHeading">
          <div>
            <span className="dialogIcon">
              <Icon name="settings" />
            </span>
            <div>
              <span className="modalStep">Researcher tools</span>
              <h2 id="tools-title">Study management</h2>
            </div>
          </div>
          <button
            type="button"
            className="dialogClose"
            onClick={onClose}
            aria-label="Close researcher tools"
          >
            <Icon name="x" />
          </button>
        </div>

        <div className="toolsTabs" role="tablist" aria-label="Researcher tools">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              className={cx(tab === t.id && "active")}
              onClick={() => setTab(t.id)}
            >
              <Icon name={t.icon} /> {t.label}
            </button>
          ))}
        </div>

        <div className="toolsContent" role="tabpanel">
          {settings?.showTestTools && tab !== "settings" && (
            <div className="reminder">
              <span>
                <Icon name="warning" />
              </span>
              <p>
                The testing strip is shown on the study page. Turn it off before
                real participants.
              </p>
              <button type="button" onClick={() => setTab("settings")}>
                Open settings <Icon name="arrow" size={15} />
              </button>
            </div>
          )}
          {tab === "lectures" && <LecturesTab api={api} />}
          {tab === "sessions" && <SessionsTab api={api} />}
          {tab === "settings" && (
            <SettingsTab api={api} settings={settings} onSaved={setSettings} />
          )}
        </div>
      </div>
    </div>
  );
}
