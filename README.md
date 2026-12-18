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
