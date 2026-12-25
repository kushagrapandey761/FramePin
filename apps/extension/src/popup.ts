import {
  API_BASE,
  EMAIL_STORAGE_KEY,
  TOKEN_STORAGE_KEY,
  WEB_BASE,
} from './config';

const authView = document.getElementById('authView') as HTMLDivElement;
const recorderView = document.getElementById('recorderView') as HTMLDivElement;
const tabLogin = document.getElementById('tabLogin') as HTMLButtonElement;
const tabRegister = document.getElementById('tabRegister') as HTMLButtonElement;
const nameGroup = document.getElementById('nameGroup') as HTMLDivElement;
const authForm = document.getElementById('authForm') as HTMLFormElement;
const nameInput = document.getElementById('nameInput') as HTMLInputElement;
const emailInput = document.getElementById('emailInput') as HTMLInputElement;
const passwordInput = document.getElementById('passwordInput') as HTMLInputElement;
const authSubmitBtn = document.getElementById('authSubmitBtn') as HTMLButtonElement;

const userEmailLabel = document.getElementById('userEmailLabel') as HTMLSpanElement;
const signOutBtn = document.getElementById('signOutBtn') as HTMLButtonElement;
const openDashBtn = document.getElementById('openDashBtn') as HTMLButtonElement;
const titleInput = document.getElementById('title') as HTMLInputElement;
const toggleBtn = document.getElementById('toggleBtn') as HTMLButtonElement;
const statusEl = document.getElementById('status') as HTMLDivElement;

let authMode: 'login' | 'register' = 'login';
let isRecording = false;

function showAuthView(message: string) {
  authView.classList.remove('hidden');
  recorderView.classList.add('hidden');
  statusEl.textContent = message;
}

function showRecorderView(email?: string, statusText = 'Ready to record.') {
  authView.classList.add('hidden');
  recorderView.classList.remove('hidden');
  userEmailLabel.textContent = email ? email : 'Connected';
  statusEl.textContent = statusText;
}

function renderRecording(active: boolean, text: string) {
  isRecording = active;
  toggleBtn.textContent = active ? 'Stop & Pin Bug Report' : 'Start Recording';
  toggleBtn.classList.toggle('stop', active);
  statusEl.textContent = text;
}

function setAuthMode(mode: 'login' | 'register') {
  authMode = mode;
  tabLogin.classList.toggle('active', mode === 'login');
  tabRegister.classList.toggle('active', mode === 'register');
  nameGroup.classList.toggle('hidden', mode === 'login');
  nameInput.required = mode === 'register';
  passwordInput.minLength = mode === 'register' ? 8 : 1;
  authSubmitBtn.textContent = mode === 'login' ? 'Sign In' : 'Create Account';
}

tabLogin.addEventListener('click', () => setAuthMode('login'));
tabRegister.addEventListener('click', () => setAuthMode('register'));

openDashBtn.addEventListener('click', async () => {
  const items = await chrome.storage.local.get([TOKEN_STORAGE_KEY]);
  const token = items[TOKEN_STORAGE_KEY];

  if (typeof token !== 'string' || !token.trim()) {
    chrome.tabs.create({ url: WEB_BASE });
    return;
  }

  openDashBtn.disabled = true;
  try {
    const sessionCookie = await chrome.cookies.get({
      url: WEB_BASE,
      name: 'fp_session',
    });
    const res = await fetch(`${API_BASE}/api/auth/handoff`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token.trim()}`,
      },
      body: JSON.stringify({
        ...(sessionCookie?.value ? { sessionToken: sessionCookie.value } : {}),
      }),
    });

    if (res.status === 401) {
      await chrome.storage.local.remove([TOKEN_STORAGE_KEY, EMAIL_STORAGE_KEY]);
      showAuthView('Session revoked or expired. Please sign in again.');
      return;
    }

    if (!res.ok) {
      chrome.tabs.create({ url: WEB_BASE });
      return;
    }

    const handoff = (await res.json()) as {
      code?: string;
      reused: boolean;
    };
    if (handoff.reused) {
      chrome.tabs.create({ url: WEB_BASE });
    } else if (handoff.code) {
      chrome.tabs.create({
        url: `${WEB_BASE}/api/handoff?code=${encodeURIComponent(handoff.code)}`,
      });
    } else {
      throw new Error('Sign-in handoff returned neither a code nor a session.');
    }
  } catch {
    chrome.tabs.create({ url: WEB_BASE });
  } finally {
    openDashBtn.disabled = false;
  }
});

authForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  authSubmitBtn.disabled = true;
  statusEl.textContent =
    authMode === 'login' ? 'Signing in...' : 'Creating account...';

  try {
    const endpoint =
      authMode === 'login'
        ? `${API_BASE}/api/auth/extension-login`
        : `${API_BASE}/api/auth/extension-register`;

    const payload =
      authMode === 'login'
        ? { email: emailInput.value.trim(), password: passwordInput.value }
        : {
            name: nameInput.value.trim(),
            email: emailInput.value.trim(),
            password: passwordInput.value,
          };

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    const data = (await res.json().catch(() => ({}))) as {
      error?: string;
      rawToken?: string;
      user?: { email?: string };
    };

    if (!res.ok || !data.rawToken) {
      throw new Error(data.error || `Authentication failed (${res.status})`);
    }

    const email = data.user?.email || emailInput.value.trim();
    // Discard password from DOM immediately after exchanging for a revocable API token.
    passwordInput.value = '';

    await chrome.storage.local.set({
      [TOKEN_STORAGE_KEY]: data.rawToken,
      [EMAIL_STORAGE_KEY]: email,
    });

    showRecorderView(email, 'Connected! Ready to record.');
  } catch (err) {
    statusEl.textContent =
      err instanceof Error ? err.message : 'Unable to sign in.';
  } finally {
    authSubmitBtn.disabled = false;
  }
});

signOutBtn.addEventListener('click', async () => {
  signOutBtn.disabled = true;
  try {
    const items = await chrome.storage.local.get([TOKEN_STORAGE_KEY]);
    const token = items[TOKEN_STORAGE_KEY];
    if (typeof token === 'string' && token.trim()) {
      await fetch(`${API_BASE}/api/auth/extension-logout`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token.trim()}` },
      }).catch(() => undefined);
    }
  } finally {
    await chrome.storage.local.remove([TOKEN_STORAGE_KEY, EMAIL_STORAGE_KEY]);
    signOutBtn.disabled = false;
    showAuthView('Signed out. Sign in to record bug reports.');

    // If the user is currently looking at the FramePin web dashboard, reload it
    // so it immediately clears the view after token revocation.
    const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (activeTab?.id && activeTab.url?.startsWith(WEB_BASE)) {
      chrome.tabs.reload(activeTab.id).catch(() => undefined);
    }
  }
});

toggleBtn.addEventListener('click', () => {
  toggleBtn.disabled = true;

  if (!isRecording) {
    chrome.runtime.sendMessage(
      { type: 'FRAMEPIN_START', title: titleInput.value },
      (res) => {
        toggleBtn.disabled = false;
        if (chrome.runtime.lastError) {
          renderRecording(false, `Error: ${chrome.runtime.lastError.message}`);
          return;
        }
        if (res?.ok) {
          renderRecording(true, 'Recording tab + network/console/clicks...');
        } else {
          if (res?.authExpired) {
            showAuthView('Session revoked or expired. Please sign in again.');
            return;
          }
          renderRecording(false, `Error: ${res?.error || 'Could not start recording'}`);
        }
      },
    );
  } else {
    statusEl.textContent = 'Scrubbing & uploading to FramePin...';
    chrome.runtime.sendMessage({ type: 'FRAMEPIN_STOP' }, (res) => {
      toggleBtn.disabled = false;
      if (chrome.runtime.lastError) {
        renderRecording(false, `Upload failed: ${chrome.runtime.lastError.message}`);
        return;
      }
      if (res?.ok) {
        renderRecording(false, `Uploaded! Opened ${res.viewerUrl}`);
      } else {
        if (res?.authExpired) {
          showAuthView('Token revoked or expired. Please sign in again.');
          return;
        }
        renderRecording(false, `Upload failed: ${res?.error || 'Unknown error'}`);
      }
    });
  }
});

chrome.storage.local.get([TOKEN_STORAGE_KEY, EMAIL_STORAGE_KEY], (items) => {
  const token = items[TOKEN_STORAGE_KEY];
  const email = typeof items[EMAIL_STORAGE_KEY] === 'string' ? items[EMAIL_STORAGE_KEY] : undefined;

  if (typeof token !== 'string' || !token.trim()) {
    showAuthView('Sign in once to connect your FramePin account.');
    return;
  }

  showRecorderView(email, 'Idle');
  chrome.runtime.sendMessage({ type: 'FRAMEPIN_GET_STATE' }, (res) => {
    if (res?.active) {
      renderRecording(true, `Recording... (${res.eventCount} scrubbed events captured)`);
    }
  });
});
