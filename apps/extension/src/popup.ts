import {
  API_BASE,
  EMAIL_STORAGE_KEY,
  LEGACY_TOKEN_STORAGE_KEY,
  SESSION_STORAGE_KEY,
  WEB_BASE,
} from "./config";
import { clearWebSessionCookie, setWebSessionCookie } from "./session";

const authView = document.getElementById("authView") as HTMLDivElement;
const recorderView = document.getElementById("recorderView") as HTMLDivElement;
const tabLogin = document.getElementById("tabLogin") as HTMLButtonElement;
const tabRegister = document.getElementById("tabRegister") as HTMLButtonElement;
const nameGroup = document.getElementById("nameGroup") as HTMLDivElement;
const authForm = document.getElementById("authForm") as HTMLFormElement;
const nameInput = document.getElementById("nameInput") as HTMLInputElement;
const emailInput = document.getElementById("emailInput") as HTMLInputElement;
const passwordInput = document.getElementById(
  "passwordInput",
) as HTMLInputElement;
const authSubmitBtn = document.getElementById(
  "authSubmitBtn",
) as HTMLButtonElement;

const userEmailLabel = document.getElementById(
  "userEmailLabel",
) as HTMLSpanElement;
const signOutBtn = document.getElementById("signOutBtn") as HTMLButtonElement;
const openDashBtn = document.getElementById("openDashBtn") as HTMLButtonElement;
const titleInput = document.getElementById("title") as HTMLInputElement;
const toggleBtn = document.getElementById("toggleBtn") as HTMLButtonElement;
const statusEl = document.getElementById("status") as HTMLDivElement;

let authMode: "login" | "register" = "login";
let isRecording = false;

function showAuthView(message: string) {
  authView.classList.remove("hidden");
  recorderView.classList.add("hidden");
  statusEl.textContent = message;
}

function showRecorderView(email?: string, statusText = "Ready to record.") {
  authView.classList.add("hidden");
  recorderView.classList.remove("hidden");
  userEmailLabel.textContent = email ? email : "Connected";
  statusEl.textContent = statusText;
}

function renderRecording(active: boolean, text: string) {
  isRecording = active;
  toggleBtn.textContent = active ? "Stop & Pin Bug Report" : "Start Recording";
  toggleBtn.classList.toggle("stop", active);
  statusEl.textContent = text;
}

function setAuthMode(mode: "login" | "register") {
  authMode = mode;
  tabLogin.classList.toggle("active", mode === "login");
  tabRegister.classList.toggle("active", mode === "register");
  nameGroup.classList.toggle("hidden", mode === "login");
  nameInput.required = mode === "register";
  passwordInput.minLength = mode === "register" ? 8 : 1;
  authSubmitBtn.textContent = mode === "login" ? "Sign In" : "Create Account";
}

tabLogin.addEventListener("click", () => setAuthMode("login"));
tabRegister.addEventListener("click", () => setAuthMode("register"));

openDashBtn.addEventListener("click", async () => {
  const items = await chrome.storage.local.get([SESSION_STORAGE_KEY]);
  const jwtToken = items[SESSION_STORAGE_KEY];

  if (typeof jwtToken !== "string" || !jwtToken.trim()) {
    chrome.tabs.create({ url: WEB_BASE });
    return;
  }

  openDashBtn.disabled = true;
  try {
    const res = await fetch(`${API_BASE}/api/auth/me`, {
      headers: { Authorization: `Bearer ${jwtToken.trim()}` },
    });

    if (res.status === 401) {
      await clearStoredAuth();
      showAuthView("Session revoked or expired. Please sign in again.");
      return;
    }

    if (!res.ok) {
      throw new Error(`Could not verify session (${res.status})`);
    }

    await setWebSessionCookie(jwtToken.trim());
    await chrome.tabs.create({ url: WEB_BASE });
  } catch (err) {
    statusEl.textContent =
      err instanceof Error ? err.message : "Could not open the dashboard.";
  } finally {
    openDashBtn.disabled = false;
  }
});

authForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  authSubmitBtn.disabled = true;
  statusEl.textContent =
    authMode === "login" ? "Signing in..." : "Creating account...";

  try {
    const endpoint =
      authMode === "login"
        ? `${API_BASE}/api/auth/extension-session-login`
        : `${API_BASE}/api/auth/extension-session-register`;

    const payload =
      authMode === "login"
        ? { email: emailInput.value.trim(), password: passwordInput.value }
        : {
            name: nameInput.value.trim(),
            email: emailInput.value.trim(),
            password: passwordInput.value,
          };

    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    const data = (await res.json().catch(() => ({}))) as {
      error?: string;
      jwtToken?: string;
      user?: { email?: string };
    };

    if (!res.ok || !data.jwtToken) {
      throw new Error(data.error || `Authentication failed (${res.status})`);
    }

    const email = data.user?.email || emailInput.value.trim();
    const oldItems = await chrome.storage.local.get([LEGACY_TOKEN_STORAGE_KEY]);
    const legacyToken = oldItems[LEGACY_TOKEN_STORAGE_KEY];
    passwordInput.value = "";
    await setWebSessionCookie(data.jwtToken);

    await chrome.storage.local.set({
      [SESSION_STORAGE_KEY]: data.jwtToken,
      [EMAIL_STORAGE_KEY]: email,
    });
    await chrome.storage.local.remove([LEGACY_TOKEN_STORAGE_KEY]);

    let statusText = "Connected! Ready to record.";
    if (typeof legacyToken === "string" && legacyToken.trim()) {
      try {
        const revokeRes = await fetch(`${API_BASE}/api/auth/extension-logout`, {
          method: "POST",
          headers: { Authorization: `Bearer ${legacyToken.trim()}` },
        });
        if (!revokeRes.ok && revokeRes.status !== 401) {
          statusText =
            "Connected, but the previous extension token could not be revoked. Revoke it from your dashboard.";
        }
      } catch {
        statusText =
          "Connected, but the previous extension token could not be revoked. Revoke it from your dashboard.";
      }
    }

    showRecorderView(email, statusText);
  } catch (err) {
    statusEl.textContent =
      err instanceof Error ? err.message : "Unable to sign in.";
  } finally {
    authSubmitBtn.disabled = false;
  }
});

signOutBtn.addEventListener("click", async () => {
  signOutBtn.disabled = true;
  let signOutWarning: string | undefined;
  try {
    const items = await chrome.storage.local.get([LEGACY_TOKEN_STORAGE_KEY]);
    const legacyToken = items[LEGACY_TOKEN_STORAGE_KEY];
    if (typeof legacyToken === "string" && legacyToken.trim()) {
      const res = await fetch(`${API_BASE}/api/auth/extension-logout`, {
        method: "POST",
        headers: { Authorization: `Bearer ${legacyToken.trim()}` },
      });
      if (!res.ok && res.status !== 401) {
        signOutWarning =
          " Could not revoke the previous extension token; revoke it from your dashboard.";
      }
    }
  } catch {
    signOutWarning =
      " Could not revoke the previous extension token; revoke it from your dashboard.";
  } finally {
    await clearStoredAuth();
    signOutBtn.disabled = false;
    showAuthView(
      `Signed out. Sign in to record bug reports.${signOutWarning || ""}`,
    );

    // Reload the dashboard so it immediately observes the cleared web session.
    const [activeTab] = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    });
    if (activeTab?.id && activeTab.url?.startsWith(WEB_BASE)) {
      chrome.tabs.reload(activeTab.id).catch(() => undefined);
    }
  }
});

async function clearStoredAuth(): Promise<void> {
  await chrome.storage.local.remove([
    SESSION_STORAGE_KEY,
    LEGACY_TOKEN_STORAGE_KEY,
    EMAIL_STORAGE_KEY,
  ]);
  await clearWebSessionCookie();
}

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (
    areaName === 'local' &&
    changes[SESSION_STORAGE_KEY] &&
    changes[SESSION_STORAGE_KEY].newValue === undefined
  ) {
    showAuthView('Signed out. Sign in to record bug reports.');
  }
});

toggleBtn.addEventListener("click", () => {
  toggleBtn.disabled = true;

  if (!isRecording) {
    chrome.runtime.sendMessage(
      { type: "FRAMEPIN_START", title: titleInput.value },
      (res) => {
        toggleBtn.disabled = false;
        if (chrome.runtime.lastError) {
          renderRecording(false, `Error: ${chrome.runtime.lastError.message}`);
          return;
        }
        if (res?.ok) {
          renderRecording(true, "Recording tab + network/console/clicks...");
        } else {
          if (res?.authExpired) {
            showAuthView("Session revoked or expired. Please sign in again.");
            return;
          }
          renderRecording(
            false,
            `Error: ${res?.error || "Could not start recording"}`,
          );
        }
      },
    );
  } else {
    statusEl.textContent = "Scrubbing & uploading to FramePin...";
    chrome.runtime.sendMessage({ type: "FRAMEPIN_STOP" }, (res) => {
      toggleBtn.disabled = false;
      if (chrome.runtime.lastError) {
        renderRecording(
          false,
          `Upload failed: ${chrome.runtime.lastError.message}`,
        );
        return;
      }
      if (res?.ok) {
        renderRecording(false, `Uploaded! Opened ${res.viewerUrl}`);
      } else {
        if (res?.authExpired) {
          showAuthView("Session expired. Please sign in again.");
          return;
        }
        renderRecording(
          false,
          `Upload failed: ${res?.error || "Unknown error"}`,
        );
      }
    });
  }
});

void (async () => {
  const items = await chrome.storage.local.get([
    SESSION_STORAGE_KEY,
    LEGACY_TOKEN_STORAGE_KEY,
    EMAIL_STORAGE_KEY,
  ]);
  const jwtToken = items[SESSION_STORAGE_KEY];
  const legacyToken = items[LEGACY_TOKEN_STORAGE_KEY];
  const email =
    typeof items[EMAIL_STORAGE_KEY] === "string"
      ? items[EMAIL_STORAGE_KEY]
      : undefined;

  if (typeof jwtToken !== "string" || !jwtToken.trim()) {
    showAuthView(
      typeof legacyToken === "string" && legacyToken.trim()
        ? "Please sign in again to upgrade this extension session."
        : "Sign in once to connect your FramePin account.",
    );
    return;
  }

  const sessionCookie = await chrome.cookies.get({
    url: WEB_BASE,
    name: 'fp_session',
  });
  if (sessionCookie?.value !== jwtToken.trim()) {
    await clearStoredAuth();
    showAuthView('Signed out. Sign in to record bug reports.');
    return;
  }

  showRecorderView(email, "Idle");
  chrome.runtime.sendMessage({ type: "FRAMEPIN_GET_STATE" }, (res) => {
    if (res?.active) {
      renderRecording(
        true,
        `Recording... (${res.eventCount} scrubbed events captured)`,
      );
    }
  });
})();
