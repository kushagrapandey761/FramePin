import {
  scrubTimelineEvent,
  TimelineEventSchema,
  type TimelineEvent,
} from '@framepin/shared';

let recordingT0AbsMs: number | null = null;

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === 'FRAMEPIN_SET_ANCHOR') {
    recordingT0AbsMs = typeof msg.t0AbsMs === 'number' ? msg.t0AbsMs : null;
    sendResponse({ ok: true });
  } else if (msg?.type === 'FRAMEPIN_CLEAR_ANCHOR') {
    recordingT0AbsMs = null;
    sendResponse({ ok: true });
  }
});

window.addEventListener('message', (event) => {
  if (event.source !== window) return;
  if (event.data?.source !== 'framepin-main') return;
  if (recordingT0AbsMs === null) return;

  const raw = event.data.payload as Record<string, unknown>;
  const absTimeMs = typeof raw.absTimeMs === 'number' ? raw.absTimeMs : 0;
  const offsetMs = Math.max(0, Math.round(absTimeMs - recordingT0AbsMs));

  const candidate = { ...raw, offsetMs };
  delete (candidate as Record<string, unknown>).absTimeMs;

  const parsed = TimelineEventSchema.safeParse(candidate);
  if (!parsed.success) return;

  // Privacy-First Packaging: scrub tokens, cookies, and passwords on-device BEFORE IPC/upload.
  const scrubbed: TimelineEvent = scrubTimelineEvent(parsed.data);
  chrome.runtime.sendMessage({ type: 'FRAMEPIN_EVENT', event: scrubbed }).catch(() => {
    // Ignore if recording stopped while event was in flight
  });
});
