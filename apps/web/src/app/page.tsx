'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  FinalizeReportSchema,
  type ReportDTO,
  type TimelineEvent,
} from '@framepin/shared';
import { ReplayWorkspace } from '@/components/ReplayWorkspace';

interface LocalSession {
  report: ReportDTO;
  events: TimelineEvent[];
  videoUrl: string;
}

export default function HomePage() {
  const router = useRouter();
  const [reportId, setReportId] = useState('');
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [eventsFile, setEventsFile] = useState<File | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [localSession, setLocalSession] = useState<LocalSession | null>(null);

  const openRemoteReport = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = reportId.trim();
    if (!trimmed) return;
    router.push(`/watch/${encodeURIComponent(trimmed)}`);
  };

  const loadLocalBundle = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    if (!videoFile || !eventsFile) {
      setLocalError('Select both a .webm video file and a timeline .json file.');
      return;
    }

    try {
      const rawJson = JSON.parse(await eventsFile.text());
      const parsed = FinalizeReportSchema.parse(rawJson);
      const objectUrl = URL.createObjectURL(videoFile);

      setLocalSession({
        report: {
          id: 'local',
          title: videoFile.name,
          url: 'local://bundle',
          durationMs: parsed.durationMs,
          viewport: { width: 1280, height: 720 },
          status: 'ready',
          videoUrl: objectUrl,
          createdAt: new Date().toISOString(),
        },
        events: parsed.events,
        videoUrl: objectUrl,
      });
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : 'Invalid timeline JSON bundle.',
      );
    }
  };

  if (localSession) {
    return (
      <ReplayWorkspace
        report={localSession.report}
        events={localSession.events}
        videoSrc={localSession.videoUrl}
      />
    );
  }

  return (
    <main style={{ maxWidth: 720, margin: '64px auto', padding: '0 20px' }}>
      <h1 style={{ fontSize: 32, marginBottom: 8 }}>FramePin</h1>
      <p style={{ color: 'var(--muted)', marginBottom: 32, lineHeight: 1.6 }}>
        Turn screen recordings into interactive, bi-directional debugging timelines.
      </p>

      <section className="fp-card" style={{ padding: 20, marginBottom: 20 }}>
        <h2 style={{ marginTop: 0, fontSize: 18 }}>Open Saved Report (Express + MongoDB)</h2>
        <form onSubmit={openRemoteReport} style={{ display: 'flex', gap: 10 }}>
          <input
            type="text"
            placeholder="Paste MongoDB Report ID..."
            value={reportId}
            onChange={(e) => setReportId(e.target.value)}
            style={{
              flex: 1,
              padding: '10px 12px',
              borderRadius: 8,
              border: '1px solid var(--border)',
              background: 'var(--panel-alt)',
              color: 'var(--text)',
            }}
          />
          <button type="submit" className="fp-tab active" style={{ padding: '10px 16px' }}>
            Open Timeline
          </button>
        </form>
      </section>

      <section className="fp-card" style={{ padding: 20 }}>
        <h2 style={{ marginTop: 0, fontSize: 18 }}>Or Inspect a Local Recording Bundle</h2>
        <p style={{ color: 'var(--muted)', fontSize: 13, marginTop: 0 }}>
          Test bi-directional scrubbing offline with an exported <code>.webm</code> and{' '}
          <code>.json</code> file.
        </p>
        <form
          onSubmit={loadLocalBundle}
          style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
        >
          <label style={{ fontSize: 13 }}>
            Video (.webm):{' '}
            <input
              type="file"
              accept="video/webm,video/*"
              onChange={(e) => setVideoFile(e.target.files?.[0] ?? null)}
            />
          </label>
          <label style={{ fontSize: 13 }}>
            Timeline (.json):{' '}
            <input
              type="file"
              accept="application/json,.json"
              onChange={(e) => setEventsFile(e.target.files?.[0] ?? null)}
            />
          </label>
          {localError && (
            <div style={{ color: 'var(--danger)', fontSize: 13 }}>{localError}</div>
          )}
          <div>
            <button type="submit" className="fp-tab active" style={{ padding: '10px 16px' }}>
              Load Local Replay
            </button>
          </div>
        </form>
      </section>
    </main>
  );
}
