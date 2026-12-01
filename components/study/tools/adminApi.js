"use client";

// components/study/tools/adminApi.js
// Talking to the /api/admin routes with the admin token.
// The token is only kept in memory while a dialog needs it, never saved in the browser.

// Checks a token with the server. Returns null if it is accepted, or an error message.
export async function verifyToken(token) {
  const res = await fetch("/api/admin/settings", {
    headers: { "x-admin-token": token },
  }).catch(() => null);
  if (!res) return "The server can't be reached. Is npm run dev running?";
  if (res.ok) return null;
  const data = await res.json().catch(() => ({}));
  return (data.errors ?? [`Request failed (error ${res.status})`]).join(" ");
}

export class AdminError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

/**
 * @param token           the admin token
 * @param onUnauthorized  called when the server no longer accepts the token
 */
export function createAdminApi(token, onUnauthorized) {
  async function request(path, { method = "GET", body, form } = {}) {
    const headers = { "x-admin-token": token };
    let payload;
    if (form) {
      payload = form;
    } else if (body !== undefined) {
      headers["Content-Type"] = "application/json";
      payload = JSON.stringify(body);
    }

    const res = await fetch(path, { method, headers, body: payload });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) onUnauthorized?.();
      throw new AdminError(
        (data.errors ?? [`Request failed (error ${res.status})`]).join(" "),
        res.status,
      );
    }
    return res;
  }

  return {
    // A JSON request, e.g. api.json("/api/admin/sessions", { method: "DELETE" })
    async json(path, options) {
      const res = await request(path, options);
      return res.json();
    },

    // Downloads an export through fetch, so the token stays out of the address bar and history
    async download(params) {
      const res = await request(
        `/api/admin/export?${new URLSearchParams(params)}`,
      );
      const blob = await res.blob();
      const name =
        /filename="([^"]+)"/.exec(
          res.headers.get("Content-Disposition") ?? "",
        )?.[1] ?? "export.csv";
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = name;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      return name;
    },
  };
}
