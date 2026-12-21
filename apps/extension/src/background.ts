import type { TimelineEvent } from '@framepin/shared';

const API_BASE = "https://framepin-1.onrender.com";
const WEB_BASE = "https://frame-pin-g562-navy.vercel.app/";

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

      await chrome.runtime.sendMessage({
        type: 'OFFSCREEN_START',
        streamId,
      });

      sendResponse({ ok: true });
    })().catch((err) => {
      state.active = false;
      sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) });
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

      // 1. Initialize report in Express + MongoDB
      const initRes = await fetch(`${API_BASE}/api/reports/init`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: state.title,
          url: state.url,
          durationMs: stopRes.durationMs,
          viewport: state.viewport,
        }),
      });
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
      })) as { ok: boolean; error?: string };

      if (!uploadRes.ok) throw new Error(uploadRes.error || 'Video upload failed');

      // 3. Finalize report with scrubbed TimelineEvents
      const finRes = await fetch(`${API_BASE}${finalizeUrl}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          durationMs: stopRes.durationMs,
          events: state.events,
        }),
      });
      if (!finRes.ok) throw new Error(`Finalize failed (${finRes.status})`);
      const { viewerPath } = (await finRes.json()) as { viewerPath: string };

      const viewerUrl = `${WEB_BASE}${viewerPath}`;
      await chrome.tabs.create({ url: viewerUrl });

      sendResponse({ ok: true, reportId, viewerUrl });
    })().catch((err) => {
      sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) });
    });
    return true;
  }
});
