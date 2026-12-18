const titleInput = document.getElementById('title') as HTMLInputElement;
const toggleBtn = document.getElementById('toggleBtn') as HTMLButtonElement;
const statusEl = document.getElementById('status') as HTMLDivElement;

let isRecording = false;

function render(active: boolean, text: string) {
  isRecording = active;
  toggleBtn.textContent = active ? 'Stop & Pin Bug Report' : 'Start Recording';
  toggleBtn.classList.toggle('stop', active);
  statusEl.textContent = text;
}

chrome.runtime.sendMessage({ type: 'FRAMEPIN_GET_STATE' }, (res) => {
  if (res?.active) {
    render(true, `Recording... (${res.eventCount} scrubbed events captured)`);
  }
});

toggleBtn.addEventListener('click', () => {
  toggleBtn.disabled = true;

  if (!isRecording) {
    chrome.runtime.sendMessage(
      { type: 'FRAMEPIN_START', title: titleInput.value },
      (res) => {
        toggleBtn.disabled = false;
        if (res?.ok) {
          render(true, 'Recording tab + network/console/clicks...');
        } else {
          render(false, `Error: ${res?.error || 'Could not start recording'}`);
        }
      },
    );
  } else {
    statusEl.textContent = 'Scrubbing & uploading to FramePin...';
    chrome.runtime.sendMessage({ type: 'FRAMEPIN_STOP' }, (res) => {
      toggleBtn.disabled = false;
      if (res?.ok) {
        render(false, `Uploaded! Opened ${res.viewerUrl}`);
      } else {
        render(false, `Upload failed: ${res?.error || 'Unknown error'}`);
      }
    });
  }
});
