# FramePin

Synchronized screen recordings + privacy-scrubbed network, console, and click timelines with bi-directional replay.

## Monorepo Layout

- `packages/shared` (`@framepin/shared`) — Zod contracts, on-device privacy scrubber, and $O(\log n)$ timeline lookup.
- `apps/api` (`@framepin/api`) — Node.js + Express + MongoDB (Mongoose + GridFS with HTTP `206` Range streaming).
- `apps/web` (`@framepin/web`) — Next.js App Router bi-directional replay viewer (`/watch/[id]` and local bundle dropzone).
- `apps/extension` (`@framepin/extension`) — Chrome Manifest V3 extension (`MAIN` world interceptor + `ISOLATED` scrubber + Offscreen `MediaRecorder`).

## Local Setup

1. Install dependencies & build shared + extension bundles:
   ```powershell
   npm install
   npm run build:shared
   npm run build:extension
   ```
2. Configure `apps/api/.env` (copy `apps/api/.env.example`) and make sure MongoDB is running on `mongodb://127.0.0.1:27017/framepin`.
3. Start the Express API and Next.js viewer in two terminals:
   ```powershell
   npm run dev:api
   npm run dev:web
   ```
4. Load the Chrome extension: open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select `d:\FramePin\apps\extension\dist`.
5. To use the extension in a private window, open its **Details** page and enable **Allow in incognito**. The extension uses a separate incognito context so its web session cookie is stored in the private window's cookie store.

For a Chrome Web Store release, run `npm run build:extension:production` and package the contents of `apps/extension/dist-production`. The local and production bundles use separate output folders.

Popup button
   ↓
FRAMEPIN_START
   ↓
Background worker
   ├── Inject page interception scripts
   ├── Get tab capture stream ID
   └── OFFSCREEN_START
             ↓
       MediaRecorder captures WebM

Page activity
   ↓
interceptor.ts
   ↓ window.postMessage
content.ts
   ↓ scrub and validate
FRAMEPIN_EVENT
   ↓
Background state.events[]

User presses stop
   ↓
FRAMEPIN_STOP
   ↓
OFFSCREEN_STOP
   ↓
recordedChunks → recordedBlob

Background worker
   ↓ POST /api/reports/init
Express creates MongoDB report
   ↓ receives reportId + URLs
OFFSCREEN_UPLOAD_VIDEO
   ↓
PUT /api/reports/<id>/video
   ↓
Video bytes streamed into MongoDB GridFS
   ↓
POST /api/reports/<id>/finalize
   ↓
Timeline events saved; status = ready
   ↓
Open http://localhost:3000/watch/<id>