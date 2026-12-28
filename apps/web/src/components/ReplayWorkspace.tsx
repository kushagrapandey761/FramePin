'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  findEventsInWindow,
  isFailureEvent,
  type ReportDTO,
  type TimelineEvent,
} from '@framepin/shared';

type FilterTab = 'all' | 'errors' | 'network' | 'console' | 'click';

interface ReplayWorkspaceProps {
  report: ReportDTO;
  events: TimelineEvent[];
  videoSrc: string;
}

function formatMs(ms: number): string {
  const totalSeconds = Math.max(0, ms / 1000);
  const mins = Math.floor(totalSeconds / 60);
  const secs = (totalSeconds % 60).toFixed(2).padStart(5, '0');
  return `${mins}:${secs}`;
}

function formatBodySnippet(body: string): string {
  try {
    return JSON.stringify(JSON.parse(body), null, 2);
  } catch {
    return body;
  }
}

export function ReplayWorkspace({ report, events, videoSrc }: ReplayWorkspaceProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const rowRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const [currentMs, setCurrentMs] = useState(0);
  const [durationMs, setDurationMs] = useState(Math.max(1, report.durationMs));
  const [filter, setFilter] = useState<FilterTab>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [copiedShare, setCopiedShare] = useState(false);

  const sortedEvents = useMemo(
    () => [...events].sort((a, b) => a.offsetMs - b.offsetMs),
    [events],
  );

  // Sync playhead smoothly at display refresh rate while playing.
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    let rafId = 0;
    const syncTime = () => {
      setCurrentMs(Math.round(video.currentTime * 1000));
      if (!video.paused && !video.ended) {
        rafId = requestAnimationFrame(syncTime);
      }
    };

    const onPlay = () => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(syncTime);
    };
    const onPauseOrSeek = () => {
      cancelAnimationFrame(rafId);
      setCurrentMs(Math.round(video.currentTime * 1000));
    };
    const onLoadedMetadata = () => {
      if (Number.isFinite(video.duration) && video.duration > 0) {
        setDurationMs(Math.round(video.duration * 1000));
      }
    };

    video.addEventListener('play', onPlay);
    video.addEventListener('pause', onPauseOrSeek);
    video.addEventListener('seeked', onPauseOrSeek);
    video.addEventListener('timeupdate', onPauseOrSeek);
    video.addEventListener('loadedmetadata', onLoadedMetadata);

    return () => {
      cancelAnimationFrame(rafId);
      video.removeEventListener('play', onPlay);
      video.removeEventListener('pause', onPauseOrSeek);
      video.removeEventListener('seeked', onPauseOrSeek);
      video.removeEventListener('timeupdate', onPauseOrSeek);
      video.removeEventListener('loadedmetadata', onLoadedMetadata);
    };
  }, []);

  // O(log n) window lookup for events occurring around the active video frame.
  const activeEventIds = useMemo(() => {
    const matches = findEventsInWindow(sortedEvents, currentMs, 450, 250);
    return new Set(matches.map((e) => e.id));
  }, [sortedEvents, currentMs]);

  const firstActiveId = useMemo(() => {
    for (const evt of sortedEvents) {
      if (activeEventIds.has(evt.id)) return evt.id;
    }
    return null;
  }, [sortedEvents, activeEventIds]);

  useEffect(() => {
    if (!firstActiveId) return;
    rowRefs.current[firstActiveId]?.scrollIntoView({
      block: 'nearest',
      behavior: 'smooth',
    });
  }, [firstActiveId]);

  const visibleEvents = useMemo(() => {
    return sortedEvents.filter((evt) => {
      if (filter === 'errors') return isFailureEvent(evt);
      if (filter === 'all') return true;
      return evt.type === filter;
    });
  }, [sortedEvents, filter]);

  const jumpToMs = (offsetMs: number, eventId?: string) => {
    const video = videoRef.current;
    if (video) {
      const clampedSec = Math.max(0, Math.min(durationMs / 1000, offsetMs / 1000));
      video.currentTime = clampedSec;
      video.pause();
    }
    setCurrentMs(offsetMs);
    if (eventId) {
      setSelectedId((prev) => (prev === eventId ? null : eventId));
    }
  };

  const handleScrubberClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    jumpToMs(Math.round(ratio * durationMs));
  };

  const progressPct = Math.min(100, (currentMs / Math.max(1, durationMs)) * 100);
  const errorCount = useMemo(
    () => sortedEvents.filter((e) => isFailureEvent(e)).length,
    [sortedEvents],
  );

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <header className="fp-header">
        <div className="fp-brand">
          <Link href="/" style={{ color: 'var(--muted)', fontSize: 13, fontWeight: 500 }}>
            ← Reports
          </Link>
          <span>FramePin</span>
          <span className="fp-badge">{report.title}</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 12, color: 'var(--muted)' }}>
          {report.shareToken && (
            <button
              type="button"
              className="fp-tab"
              onClick={() => {
                const shareUrl = `${window.location.origin}/watch/${report.id}?share=${report.shareToken}`;
                void navigator.clipboard.writeText(shareUrl);
                setCopiedShare(true);
                setTimeout(() => setCopiedShare(false), 2000);
              }}
            >
              {copiedShare ? 'Share Link Copied!' : 'Copy Share Link'}
            </button>
          )}
          <span>{formatMs(currentMs)} / {formatMs(durationMs)}</span>
          <span>
            {report.viewport.width}×{report.viewport.height}
          </span>
        </div>
      </header>

      <main className="fp-workspace">
        <section className="fp-card fp-video-wrap">
          <video
            ref={videoRef}
            className="fp-video"
            src={videoSrc}
            crossOrigin="use-credentials"
            controls
            playsInline
          />

          <div
            className="fp-scrubber"
            onClick={handleScrubberClick}
            title="Click anywhere on the timeline to jump to that frame"
          >
            <div className="fp-scrubber-fill" style={{ width: `${progressPct}%` }} />
            {sortedEvents.map((evt) => {
              const leftPct = Math.min(99.5, (evt.offsetMs / Math.max(1, durationMs)) * 100);
              const pinClass = isFailureEvent(evt)
                ? 'fp-pin-error'
                : evt.type === 'console'
                  ? 'fp-pin-warn'
                  : evt.type === 'click'
                    ? 'fp-pin-click'
                    : 'fp-pin-ok';
              return (
                <button
                  key={evt.id}
                  type="button"
                  className={`fp-pin ${pinClass}`}
                  style={{ left: `${leftPct}%` }}
                  title={`${formatMs(evt.offsetMs)} • ${evt.type}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    jumpToMs(evt.offsetMs, evt.id);
                  }}
                />
              );
            })}
            <div className="fp-playhead" style={{ left: `${progressPct}%` }} />
          </div>

          <div style={{ fontSize: 12, color: 'var(--muted)', wordBreak: 'break-all' }}>
            Page URL: <span className="fp-mono">{report.url}</span>
          </div>
        </section>

        <section className="fp-card">
          <div className="fp-toolbar">
            {(
              [
                ['all', `All (${sortedEvents.length})`],
                ['errors', `Failures (${errorCount})`],
                ['network', 'Network'],
                ['console', 'Console'],
                ['click', 'Clicks'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={`fp-tab ${filter === key ? 'active' : ''}`}
                onClick={() => setFilter(key)}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="fp-events">
            {visibleEvents.length === 0 ? (
              <p style={{ color: 'var(--muted)', fontSize: 13, padding: 12 }}>
                No timeline events match this filter.
              </p>
            ) : (
              visibleEvents.map((evt) => {
                const isActive = activeEventIds.has(evt.id);
                const isErr = isFailureEvent(evt);
                const isExpanded = selectedId === evt.id;

                return (
                  <button
                    key={evt.id}
                    ref={(el) => {
                      rowRefs.current[evt.id] = el;
                    }}
                    type="button"
                    className={`fp-event-row ${isActive ? 'active' : ''} ${isErr ? 'error' : ''}`}
                    onClick={() => jumpToMs(evt.offsetMs, evt.id)}
                  >
                    <div className="fp-event-meta">
                      <span style={{ textTransform: 'uppercase', fontWeight: 600 }}>
                        {evt.type}
                        {evt.type === 'network' ? ` • ${evt.status || 'ERR'}` : ''}
                      </span>
                      <span className="fp-mono">{formatMs(evt.offsetMs)}</span>
                    </div>

                    <div className="fp-mono">
                      {evt.type === 'network' && (
                        <>
                          <strong>{evt.method}</strong> {evt.url}
                        </>
                      )}
                      {evt.type === 'console' && (
                        <>
                          <strong>[{evt.level}]</strong> {evt.message}
                        </>
                      )}
                      {evt.type === 'click' && (
                        <>
                          <strong>Click</strong> &lt;{evt.tagName.toLowerCase()}&gt; {evt.selector}
                          {evt.text ? ` — "${evt.text}"` : ''}
                        </>
                      )}
                    </div>

                    {isExpanded && evt.type === 'network' && (
                      <>
                        <pre className="fp-pre">
                          {JSON.stringify(
                            {
                              durationMs: evt.durationMs,
                              reqHeaders: evt.reqHeaders,
                              resHeaders: evt.resHeaders,
                              errorMessage: evt.errorMessage,
                            },
                            null,
                            2,
                          )}
                        </pre>
                        {evt.reqBodySnippet && (
                          <>
                            <div className="fp-event-meta">Request payload</div>
                            <pre className="fp-pre">
                              {formatBodySnippet(evt.reqBodySnippet)}
                            </pre>
                          </>
                        )}
                        {evt.resBodySnippet && (
                          <>
                            <div className="fp-event-meta">Response body</div>
                            <pre className="fp-pre">
                              {formatBodySnippet(evt.resBodySnippet)}
                            </pre>
                          </>
                        )}
                      </>
                    )}

                    {isExpanded && evt.type === 'console' && evt.stack && (
                      <pre className="fp-pre">{evt.stack}</pre>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
