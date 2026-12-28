import type { TimelineEvent } from '@framepin/shared';
import {
  API_BASE,
  EMAIL_STORAGE_KEY,
  LEGACY_TOKEN_STORAGE_KEY,
  SESSION_STORAGE_KEY,
  WEB_BASE,
} from './config';
import { clearWebSessionCookie, setWebSessionCookie } from './session';

class AuthExpiredError extends Error {
  constructor(message = 'Session revoked or expired. Please sign in again.') {
    super(message);
    this.name = 'AuthExpiredError';
  }
}

async function getSessionToken(): Promise<string> {
  const items = await chrome.storage.local.get([SESSION_STORAGE_KEY]);
  const jwtToken = items[SESSION_STORAGE_KEY];
  if (typeof jwtToken !== 'string' || !jwtToken.trim()) {
    throw new AuthExpiredError('Please sign in inside the FramePin extension first.');
  }
  return jwtToken.trim();
}

async function validateSessionToken(jwtToken: string): Promise<void> {
  const res = await fetch(`${API_BASE}/api/auth/me`, {
    headers: { Authorization: `Bearer ${jwtToken}` },
  });
  if (res.status === 401) {
    await clearStoredAuth();
    throw new AuthExpiredError();
  }
  if (!res.ok) {
    throw new Error(`Session verification failed (${res.status})`);
  }
}

async function clearStoredAuth(): Promise<void> {
  await chrome.storage.local.remove([
    SESSION_STORAGE_KEY,
    LEGACY_TOKEN_STORAGE_KEY,
    EMAIL_STORAGE_KEY,
  ]);
  await clearWebSessionCookie();
}

interface RecordingState {
  active: boolean;
  tabId: number | null;
  title: string;
  url: string;
  viewport: { width: number; height: number };
  t0AbsMs: number | null;
  events: TimelineEvent[];
}

const state: RecordingState = {
  active: false,
  tabId: null,
  title: 'Untitled Bug Report',
  url: 'http://localhost',
  viewport: { width: 1280, height: 720 },
  t0AbsMs: null,
  events: [],
};

chrome.cookies.onChanged.addListener(({ cookie, removed }) => {
  const webHost = new URL(WEB_BASE).hostname;
  const cookieHost = cookie.domain.replace(/^\./, '');
  if (
    !removed ||
    cookie.name !== 'fp_session' ||
    cookieHost !== webHost
  ) {
    return;
  }

  void (async () => {
    await new Promise((resolve) => setTimeout(resolve, 100));
    const currentCookie = await chrome.cookies.get({
      url: WEB_BASE,
      name: 'fp_session',
    });
    if (currentCookie) return;

    await chrome.storage.local.remove([
      SESSION_STORAGE_KEY,
      LEGACY_TOKEN_STORAGE_KEY,
      EMAIL_STORAGE_KEY,
    ]);
  })();
});

async function ensureOffscreenDocument(): Promise<void> {
  const existing = await chrome.offscreen.hasDocument();
  if (existing) return;

  await chrome.offscreen.createDocument({
    url: 'offscreen.html',
    reasons: [chrome.offscreen.Reason.USER_MEDIA],
    justification: 'Record active tab MediaStream into WebM using MediaRecorder.',
  });
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === 'FRAMEPIN_GET_STATE') {
    sendResponse({ active: state.active, eventCount: state.events.length });
    return;
  }

  if (msg?.type === 'FRAMEPIN_EVENT' && state.active) {
    state.events.push(msg.event as TimelineEvent);
    return;
  }

  if (msg?.type === 'FRAMEPIN_ANCHOR' && state.active && state.tabId !== null) {
    state.t0AbsMs = msg.t0AbsMs as number;
    chrome.tabs
      .sendMessage(state.tabId, {
        type: 'FRAMEPIN_SET_ANCHOR',
        t0AbsMs: state.t0AbsMs,
      })
      .catch(() => undefined);
    return;
  }

  if (msg?.type === 'FRAMEPIN_START') {
    (async () => {
      const sessionToken = await getSessionToken();
      await validateSessionToken(sessionToken);

      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id) throw new Error('No active tab found');

      state.active = true;
      state.tabId = tab.id;
      state.title = (msg.title as string)?.trim() || tab.title || 'Bug Report';
      state.url = tab.url || 'http://localhost';
      state.viewport = {
        width: tab.width || 1280,
        height: tab.height || 720,
      };
      state.t0AbsMs = null;
      state.events = [];

      // Inject MAIN world interceptor and ISOLATED content script on the target tab.
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        world: 'MAIN',
        files: ['interceptor.js'],
      });
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        world: 'ISOLATED',
        files: ['content.js'],
      });

      await ensureOffscreenDocument();

      const tabId = tab.id;
      const streamId = await new Promise<string>((resolve, reject) => {
        chrome.tabCapture.getMediaStreamId({ targetTabId: tabId }, (id) => {
          if (chrome.runtime.lastError || !id) {
            reject(
              new Error(
                chrome.runtime.lastError?.message || 'Failed to get tab media stream ID',
              ),
            );
            return;
          }
          resolve(id);
        });
      });

      const offscreenRes = (await chrome.runtime.sendMessage({
        type: 'OFFSCREEN_START',
        streamId,
      })) as { ok?: boolean; error?: string } | undefined;

      if (!offscreenRes?.ok) {
        throw new Error(offscreenRes?.error || 'Offscreen recorder failed to start');
      }

      sendResponse({ ok: true });
    })().catch((err) => {
      state.active = false;
      sendResponse({
        ok: false,
        authExpired: err instanceof AuthExpiredError,
        error: err instanceof Error ? err.message : String(err),
      });
    });
    return true;
  }

  if (msg?.type === 'FRAMEPIN_STOP') {
    (async () => {
      if (!state.active) throw new Error('No recording in progress');
      state.active = false;

      if (state.tabId !== null) {
        chrome.tabs
          .sendMessage(state.tabId, { type: 'FRAMEPIN_CLEAR_ANCHOR' })
          .catch(() => undefined);
      }

      // Ask offscreen document to stop MediaRecorder and report durationMs.
      const stopRes = (await chrome.runtime.sendMessage({
        type: 'OFFSCREEN_STOP',
      })) as { ok: boolean; durationMs: number; error?: string };

      if (!stopRes.ok) throw new Error(stopRes.error || 'Failed to stop recorder');

      const sessionToken = await getSessionToken();

      // 1. Initialize report in Express + MongoDB
      const initRes = await fetch(`${API_BASE}/api/reports/init`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({
          title: state.title,
          url: state.url,
          durationMs: stopRes.durationMs,
          viewport: state.viewport,
        }),
      });
      if (initRes.status === 401) {
        await clearStoredAuth();
        throw new AuthExpiredError();
      }
      if (!initRes.ok) throw new Error(`Init failed (${initRes.status})`);
      const { reportId, uploadVideoUrl, finalizeUrl } = (await initRes.json()) as {
        reportId: string;
        uploadVideoUrl: string;
        finalizeUrl: string;
      };

      // 2. Have offscreen document upload the WebM Blob directly (avoids huge IPC JSON).
      const uploadRes = (await chrome.runtime.sendMessage({
        type: 'OFFSCREEN_UPLOAD_VIDEO',
        uploadUrl: `${API_BASE}${uploadVideoUrl}`,
        sessionToken,
      })) as { ok: boolean; status?: number; error?: string };

      if (uploadRes.status === 401) {
        await clearStoredAuth();
        throw new AuthExpiredError();
      }
      if (!uploadRes.ok) throw new Error(uploadRes.error || 'Video upload failed');

      // 3. Finalize report with scrubbed TimelineEvents
      const finRes = await fetch(`${API_BASE}${finalizeUrl}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({
          durationMs: stopRes.durationMs,
          events: state.events,
        }),
      });
      if (finRes.status === 401) {
        await clearStoredAuth();
        throw new AuthExpiredError();
      }
      if (!finRes.ok) throw new Error(`Finalize failed (${finRes.status})`);
      const { viewerPath } = (await finRes.json()) as { viewerPath: string };

      const viewerUrl = `${WEB_BASE}${viewerPath}`;
      await setWebSessionCookie(sessionToken);
      await chrome.tabs.create({ url: viewerUrl });

      sendResponse({ ok: true, reportId, viewerUrl });
    })().catch((err) => {
      sendResponse({
        ok: false,
        authExpired: err instanceof AuthExpiredError,
        error: err instanceof Error ? err.message : String(err),
      });
    });
    return true;
  }
});
