'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  FinalizeReportSchema,
  type ApiTokenDTO,
  type ReportDTO,
  type ReportListResponse,
  type TimelineEvent,
  type UserDTO,
} from '@framepin/shared';
import { ReplayWorkspace } from '@/components/ReplayWorkspace';

interface ReportsDashboardProps {
  authenticated: boolean;
  user: UserDTO | null;
  initialReports: ReportDTO[];
  initialCursor: string | null;
  initialError?: string | null;
}

interface LocalSession {
  report: ReportDTO;
  events: TimelineEvent[];
  videoUrl: string;
}

function formatDuration(ms: number): string {
  const totalSec = Math.max(0, ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = Math.floor(totalSec % 60)
    .toString()
    .padStart(2, '0');
  return `${mins}:${secs}`;
}

function formatBytes(bytes?: number): string | null {
  if (!bytes || bytes <= 0) return null;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatRelativeDate(iso: string): string {
  const date = new Date(iso);
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function ReportsDashboard({
  authenticated,
  user,
  initialReports,
  initialCursor,
  initialError = null,
}: ReportsDashboardProps) {
  const [reports, setReports] = useState<ReportDTO[]>(initialReports);
  const [nextCursor, setNextCursor] = useState<string | null>(initialCursor);
  const [query, setQuery] = useState('');
  const [failuresOnly, setFailuresOnly] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(initialError);

  const [showTokens, setShowTokens] = useState(false);
  const [tokens, setTokens] = useState<ApiTokenDTO[]>([]);
  const [tokenLabel, setTokenLabel] = useState('');
  const [newRawToken, setNewRawToken] = useState<string | null>(null);
  const [tokenLoading, setTokenLoading] = useState(false);

  const [showLocalLoader, setShowLocalLoader] = useState(false);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [eventsFile, setEventsFile] = useState<File | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [localSession, setLocalSession] = useState<LocalSession | null>(null);

  const fetchReports = useCallback(
    async (opts?: { cursor?: string | null; append?: boolean }) => {
      const append = Boolean(opts?.append);
      if (append) setLoadingMore(true);
      else setLoading(true);
      setError(null);

      try {
        const params = new URLSearchParams({ limit: '20' });
        if (query.trim()) params.set('q', query.trim());
        if (failuresOnly) params.set('failuresOnly', 'true');
        if (opts?.cursor) params.set('cursor', opts.cursor);

        const res = await fetch(`/api/proxy/reports?${params.toString()}`, {
          credentials: 'include',
          cache: 'no-store',
        });
        if (res.status === 401) {
          window.location.href = '/';
          return;
        }
        if (!res.ok) {
          throw new Error(`Failed to fetch reports (${res.status})`);
        }

        const data = (await res.json()) as ReportListResponse;
        setReports((prev) => (append ? [...prev, ...data.reports] : data.reports));
        setNextCursor(data.nextCursor);
      } catch (err) {
        setError(
          err instanceof Error ? err.message : 'Unable to reach Express API.',
        );
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [query, failuresOnly],
  );

  const fetchTokens = useCallback(async () => {
    setTokenLoading(true);
    try {
      const res = await fetch('/api/proxy/auth/tokens', {
        credentials: 'include',
        cache: 'no-store',
      });
      if (res.ok) {
        const data = (await res.json()) as { tokens: ApiTokenDTO[] };
        setTokens(data.tokens);
      }
    } finally {
      setTokenLoading(false);
    }
  }, []);

  useEffect(() => {
    if (showTokens) {
      void fetchTokens();
    }
  }, [showTokens, fetchTokens]);

  const [hasInteracted, setHasInteracted] = useState(false);
  useEffect(() => {
    if (!hasInteracted) return;
    void fetchReports();
  }, [failuresOnly, hasInteracted, fetchReports]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setHasInteracted(true);
    void fetchReports();
  };

  const handleCreateToken = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tokenLabel.trim()) return;
    setTokenLoading(true);
    setNewRawToken(null);
    try {
      const res = await fetch('/api/proxy/auth/tokens', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ label: tokenLabel.trim() }),
      });
      if (res.ok) {
        const data = (await res.json()) as { token: ApiTokenDTO; rawToken: string };
        setTokens((prev) => [data.token, ...prev]);
        setNewRawToken(data.rawToken);
        setTokenLabel('');
      }
    } finally {
      setTokenLoading(false);
    }
  };

  const handleRevokeToken = async (id: string) => {
    const res = await fetch(`/api/proxy/auth/tokens/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      credentials: 'include',
    });
    if (res.ok) {
      setTokens((prev) => prev.filter((t) => t.id !== id));
    }
  };

  const handleLogout = async () => {
    await fetch('/api/proxy/auth/logout', {
      method: 'POST',
      credentials: 'include',
    });
    window.location.href = '/';
  };

  const handleDelete = async (id: string, title: string) => {
    const confirmed = window.confirm(
      `Delete "${title}"? This removes the recording, GridFS video, and all timeline events.`,
    );
    if (!confirmed) return;

    setDeletingId(id);
    setError(null);
    try {
      const res = await fetch(`/api/proxy/reports/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (!res.ok) {
        throw new Error(`Delete failed (${res.status})`);
      }
      setReports((prev) => prev.filter((r) => r.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete report.');
    } finally {
      setDeletingId(null);
    }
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

  const summary = useMemo(() => {
    const withFailures = reports.filter((r) => (r.failureCount ?? 0) > 0).length;
    const totalFailures = reports.reduce((acc, r) => acc + (r.failureCount ?? 0), 0);
    return {
      total: reports.length,
      withFailures,
      totalFailures,
    };
  }, [reports]);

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
    <div style={{ minHeight: '100vh' }}>
      <header className="fp-header">
        <div className="fp-brand">
          <span>FramePin</span>
          <span className="fp-badge">Reports Dashboard</span>
          {user && (
            <span style={{ fontSize: 12, fontWeight: 400, color: 'var(--muted)' }}>
              {user.email}
            </span>
          )}
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {authenticated && (
            <button
              type="button"
              className={`fp-tab ${showTokens ? 'active' : ''}`}
              onClick={() => setShowTokens((v) => !v)}
            >
              Connected Devices
            </button>
          )}
          <button
            type="button"
            className={`fp-tab ${showLocalLoader ? 'active' : ''}`}
            onClick={() => setShowLocalLoader((v) => !v)}
          >
            {showLocalLoader ? 'Hide Local Bundle' : 'Local Bundle'}
          </button>
          {authenticated && (
            <>
              <button
                type="button"
                className="fp-tab"
                onClick={() => {
                  setHasInteracted(true);
                  void fetchReports();
                }}
                disabled={loading}
              >
                {loading ? 'Refreshing...' : 'Refresh'}
              </button>
              <button type="button" className="fp-tab" onClick={() => void handleLogout()}>
                Sign Out
              </button>
            </>
          )}
        </div>
      </header>

      <main className="fp-dashboard">
        {!authenticated ? (
          <>
            {error && (
              <div
                className="fp-card"
                style={{
                  padding: 12,
                  marginBottom: 14,
                  borderColor: 'rgba(239, 68, 68, 0.45)',
                  color: '#fca5a5',
                  fontSize: 13,
                }}
              >
                {error}
              </div>
            )}

            <section className="fp-card" style={{ padding: 24, marginBottom: 18 }}>
              <h1 style={{ margin: '0 0 8px', fontSize: 24 }}>
                Connect via FramePin Extension
              </h1>
              <p style={{ margin: '0 0 14px', color: 'var(--muted)', fontSize: 14, lineHeight: 1.6 }}>
                Your bug recordings stay private to your account without a separate web login screen.
              </p>
              <ol style={{ margin: 0, paddingLeft: 18, color: 'var(--text)', fontSize: 13, lineHeight: 1.8 }}>
                <li>Open the <strong>FramePin</strong> Chrome Extension and sign in once.</li>
                <li>Click <strong>Dashboard</strong> in the extension header to open your private reports here automatically.</li>
                <li>Or open any teammate&apos;s <code>/watch/&lt;id&gt;?share=...</code> link directly.</li>
              </ol>
            </section>

            <section className="fp-card" style={{ padding: 18 }}>
              <h2 style={{ margin: '0 0 6px', fontSize: 16 }}>
                Or Inspect a Local Recording Bundle
              </h2>
              <p style={{ color: 'var(--muted)', fontSize: 12, marginTop: 0 }}>
                Load an exported <code>.webm</code> and <code>.json</code> file offline.
              </p>
              <form
                onSubmit={loadLocalBundle}
                style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}
              >
                <label style={{ fontSize: 12 }}>
                  Video:{' '}
                  <input
                    type="file"
                    accept="video/webm,video/*"
                    onChange={(e) => setVideoFile(e.target.files?.[0] ?? null)}
                  />
                </label>
                <label style={{ fontSize: 12 }}>
                  Timeline:{' '}
                  <input
                    type="file"
                    accept="application/json,.json"
                    onChange={(e) => setEventsFile(e.target.files?.[0] ?? null)}
                  />
                </label>
                <button type="submit" className="fp-tab active">
                  Load Local Replay
                </button>
              </form>
              {localError && (
                <div style={{ color: 'var(--danger)', fontSize: 12, marginTop: 8 }}>
                  {localError}
                </div>
              )}
            </section>
          </>
        ) : (
          <>
        <div className="fp-dash-top">
          <div>
            <h1 style={{ margin: '0 0 6px', fontSize: 26 }}>Bug Recordings</h1>
            <p style={{ margin: 0, fontSize: 13, color: 'var(--muted)' }}>
              Synchronized screen captures, scrubbed API logs, console errors, and clicks.
            </p>
          </div>
          <div style={{ display: 'flex', gap: 10, fontSize: 12 }}>
            <span className="fp-badge">{summary.total} loaded</span>
            <span className={summary.totalFailures > 0 ? 'fp-pill-danger' : 'fp-pill-ok'}>
              {summary.totalFailures} failures across {summary.withFailures} reports
            </span>
          </div>
        </div>

        {showTokens && (
          <section className="fp-card" style={{ padding: 16, marginBottom: 18 }}>
            <h2 style={{ margin: '0 0 6px', fontSize: 16 }}>API Tokens</h2>
            <p style={{ color: 'var(--muted)', fontSize: 12, marginTop: 0 }}>
              Generate revocable tokens for direct API integrations. The Chrome
              extension signs in with your account session and does not need a
              separate token.
            </p>

            <form
              onSubmit={handleCreateToken}
              style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}
            >
              <input
                type="text"
                className="fp-input"
                style={{ flex: 1, minWidth: 200 }}
                placeholder="Token label (e.g. Work Chrome)"
                value={tokenLabel}
                onChange={(e) => setTokenLabel(e.target.value)}
                required
              />
              <button type="submit" className="fp-tab active" disabled={tokenLoading}>
                Generate Token
              </button>
            </form>

            {newRawToken && (
              <div
                style={{
                  padding: 10,
                  marginBottom: 12,
                  borderRadius: 8,
                  border: '1px solid rgba(16, 185, 129, 0.4)',
                  background: 'rgba(16, 185, 129, 0.1)',
                  fontSize: 12,
                }}
              >
                <div style={{ marginBottom: 6 }}>
                  Copy this token now (it will never be shown again):
                </div>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <code className="fp-mono" style={{ flex: 1 }}>
                    {newRawToken}
                  </code>
                  <button
                    type="button"
                    className="fp-tab active"
                    onClick={() => void navigator.clipboard.writeText(newRawToken)}
                  >
                    Copy
                  </button>
                </div>
              </div>
            )}

            {tokens.length === 0 ? (
              <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                {tokenLoading ? 'Loading tokens...' : 'No API tokens created yet.'}
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {tokens.map((t) => (
                  <div
                    key={t.id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '8px 10px',
                      borderRadius: 8,
                      background: 'var(--panel-alt)',
                      border: '1px solid var(--border)',
                      fontSize: 12,
                    }}
                  >
                    <div>
                      <strong>{t.label}</strong>{' '}
                      <code style={{ color: 'var(--muted)', marginLeft: 8 }}>{t.prefix}</code>
                      <span style={{ color: 'var(--muted)', marginLeft: 10 }}>
                        {t.lastUsedAt
                          ? `Last used ${formatRelativeDate(t.lastUsedAt)}`
                          : 'Never used'}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="fp-btn-danger"
                      onClick={() => void handleRevokeToken(t.id)}
                    >
                      Revoke
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {showLocalLoader && (
          <section className="fp-card" style={{ padding: 16, marginBottom: 18 }}>
            <h2 style={{ margin: '0 0 6px', fontSize: 16 }}>Inspect Local Recording Bundle</h2>
            <p style={{ color: 'var(--muted)', fontSize: 12, marginTop: 0 }}>
              Load an exported <code>.webm</code> and <code>.json</code> file offline.
            </p>
            <form
              onSubmit={loadLocalBundle}
              style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}
            >
              <label style={{ fontSize: 12 }}>
                Video:{' '}
                <input
                  type="file"
                  accept="video/webm,video/*"
                  onChange={(e) => setVideoFile(e.target.files?.[0] ?? null)}
                />
              </label>
              <label style={{ fontSize: 12 }}>
                Timeline:{' '}
                <input
                  type="file"
                  accept="application/json,.json"
                  onChange={(e) => setEventsFile(e.target.files?.[0] ?? null)}
                />
              </label>
              <button type="submit" className="fp-tab active">
                Load Local Replay
              </button>
            </form>
            {localError && (
              <div style={{ color: 'var(--danger)', fontSize: 12, marginTop: 8 }}>
                {localError}
              </div>
            )}
          </section>
        )}

        <form onSubmit={handleSearchSubmit} className="fp-dash-controls">
          <input
            type="search"
            className="fp-input"
            style={{ flex: 1, minWidth: 220 }}
            placeholder="Search by bug title or page URL..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button type="submit" className="fp-tab active" style={{ padding: '9px 14px' }}>
            Search
          </button>
          <button
            type="button"
            className={`fp-tab ${failuresOnly ? 'active' : ''}`}
            style={{ padding: '9px 14px' }}
            onClick={() => {
              setHasInteracted(true);
              setFailuresOnly((v) => !v);
            }}
          >
            {failuresOnly ? 'Showing: Failures Only' : 'Filter: Failures Only'}
          </button>
        </form>

        {error && (
          <div
            className="fp-card"
            style={{
              padding: 12,
              marginBottom: 14,
              borderColor: 'rgba(239, 68, 68, 0.45)',
              color: '#fca5a5',
              fontSize: 13,
            }}
          >
            {error}
          </div>
        )}

        {reports.length === 0 && !loading ? (
          <div className="fp-card" style={{ padding: 28, textAlign: 'center' }}>
            <p style={{ margin: '0 0 6px', fontWeight: 600 }}>No bug reports found</p>
            <p style={{ margin: 0, fontSize: 13, color: 'var(--muted)' }}>
              Generate an Extension Token above, paste it in the FramePin extension, and record a tab.
            </p>
          </div>
        ) : (
          <div className="fp-report-list">
            {reports.map((report) => {
              const failures = report.failureCount ?? 0;
              const events = report.eventCount ?? 0;
              const sizeLabel = formatBytes(report.videoSizeBytes);

              return (
                <article key={report.id} className="fp-report-row">
                  <div className="fp-report-main">
                    <Link href={`/watch/${report.id}`} className="fp-report-title">
                      <span>{report.title}</span>
                      {failures > 0 ? (
                        <span className="fp-pill-danger">
                          {failures} {failures === 1 ? 'failure' : 'failures'}
                        </span>
                      ) : (
                        <span className="fp-pill-ok">0 failures</span>
                      )}
                    </Link>

                    <div
                      className="fp-mono"
                      style={{
                        color: 'var(--muted)',
                        fontSize: 12,
                        marginTop: 4,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {report.url}
                    </div>

                    <div className="fp-report-meta">
                      <span>{formatRelativeDate(report.createdAt)}</span>
                      <span>Duration: {formatDuration(report.durationMs)}</span>
                      <span>Events: {events}</span>
                      <span>
                        {report.viewport.width}×{report.viewport.height}
                      </span>
                      {sizeLabel && <span>Video: {sizeLabel}</span>}
                    </div>
                  </div>

                  <div className="fp-report-actions">
                    <Link
                      href={`/watch/${report.id}`}
                      className="fp-tab active"
                      style={{ padding: '7px 12px' }}
                    >
                      Open Timeline
                    </Link>
                    <button
                      type="button"
                      className="fp-btn-danger"
                      disabled={deletingId === report.id}
                      onClick={() => void handleDelete(report.id, report.title)}
                    >
                      {deletingId === report.id ? 'Deleting...' : 'Delete'}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {nextCursor && (
          <div style={{ marginTop: 18, textAlign: 'center' }}>
            <button
              type="button"
              className="fp-tab"
              style={{ padding: '9px 18px' }}
              disabled={loadingMore}
              onClick={() => void fetchReports({ cursor: nextCursor, append: true })}
            >
              {loadingMore ? 'Loading...' : 'Load Older Reports'}
            </button>
          </div>
        )}
          </>
        )}
      </main>
    </div>
  );
}
