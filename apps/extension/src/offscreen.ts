let recorder: MediaRecorder | null = null;
let mediaStream: MediaStream | null = null;
let recordedChunks: Blob[] = [];
let recordedBlob: Blob | null = null;
let startedAtAbsMs = 0;

function pickMimeType(): string {
  const candidates = [
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
  ];
  return candidates.find((type) => MediaRecorder.isTypeSupported(type)) || 'video/webm';
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === 'OFFSCREEN_START') {
    (async () => {
      const streamId = msg.streamId as string;
      mediaStream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          // Chrome tabCapture streamId constraint
          mandatory: {
            chromeMediaSource: 'tab',
            chromeMediaSourceId: streamId,
          },
        } as unknown as MediaTrackConstraints,
      });

      recordedChunks = [];
      recordedBlob = null;
      const mimeType = pickMimeType();
      recorder = new MediaRecorder(mediaStream, { mimeType });

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          recordedChunks.push(event.data);
        }
      };

      recorder.onstart = () => {
        // Use performance.timeOrigin + performance.now() so the tab's MAIN world
        // shares the exact monotonic epoch despite separate JS execution contexts.
        startedAtAbsMs = performance.timeOrigin + performance.now();
        chrome.runtime
          .sendMessage({ type: 'FRAMEPIN_ANCHOR', t0AbsMs: startedAtAbsMs })
          .catch(() => undefined);
      };

      recorder.start(1000);
      sendResponse({ ok: true });
    })().catch((err) => {
      sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) });
    });
    return true;
  }

  if (msg?.type === 'OFFSCREEN_STOP') {
    (async () => {
      if (!recorder) throw new Error('No active MediaRecorder');
      const activeRecorder = recorder;

      await new Promise<void>((resolve) => {
        activeRecorder.onstop = () => {
          recordedBlob = new Blob(recordedChunks, {
            type: activeRecorder.mimeType || 'video/webm',
          });
          resolve();
        };
        activeRecorder.stop();
      });

      mediaStream?.getTracks().forEach((t) => t.stop());
      mediaStream = null;
      recorder = null;

      const durationMs = Math.max(
        0,
        Math.round(performance.timeOrigin + performance.now() - startedAtAbsMs),
      );
      sendResponse({ ok: true, durationMs });
    })().catch((err) => {
      sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) });
    });
    return true;
  }

  if (msg?.type === 'OFFSCREEN_UPLOAD_VIDEO') {
    (async () => {
      if (!recordedBlob) throw new Error('No recorded video blob available');
      const uploadUrl = msg.uploadUrl as string;
      const sessionToken =
        typeof msg.sessionToken === 'string' ? msg.sessionToken : '';

      const headers: Record<string, string> = {
        'Content-Type': recordedBlob.type || 'video/webm',
      };
      if (sessionToken) {
        headers.Authorization = `Bearer ${sessionToken}`;
      }

      const res = await fetch(uploadUrl, {
        method: 'PUT',
        headers,
        body: recordedBlob,
      });

      if (!res.ok) {
        sendResponse({
          ok: false,
          status: res.status,
          error: `Video PUT failed with status ${res.status}`,
        });
        return;
      }
      recordedBlob = null;
      recordedChunks = [];
      sendResponse({ ok: true });
    })().catch((err) => {
      sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) });
    });
    return true;
  }
});
