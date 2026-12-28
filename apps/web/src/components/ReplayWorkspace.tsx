'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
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
  const [copyFeedback, setCopyFeedback] = useState<{
    eventId: string;
    bodyType: 'request' | 'response';
    status: 'copied' | 'failed';
  } | null>(null);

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

  const handleCopyBody = async (
    event: MouseEvent<HTMLButtonElement>,
    eventId: string,
    bodyType: 'request' | 'response',
    body: string,
  ) => {
    event.stopPropagation();
    try {
      await navigator.clipboard.writeText(formatBodySnippet(body));
      setCopyFeedback({ eventId, bodyType, status: 'copied' });
    } catch {
      setCopyFeedback({ eventId, bodyType, status: 'failed' });
    }
  };

  const renderBodyHeading = (
    eventId: string,
    bodyType: 'request' | 'response',
    label: string,
    body: string,
  ) => {
    const feedback =
      copyFeedback?.eventId === eventId && copyFeedback.bodyType === bodyType
        ? copyFeedback.status
        : null;

    return (
      <div className="fp-payload-heading">
        <strong>{label}</strong>
        <span className="fp-copy-action">
          {feedback && (
            <span className="fp-copy-feedback" role="status">
              {feedback === 'copied' ? 'Copied' : 'Copy failed'}
            </span>
          )}
          <button
            type="button"
            className="fp-copy-button"
            aria-label={`Copy ${label.toLowerCase()}`}
            title={`Copy ${label.toLowerCase()}`}
            onClick={(event) => void handleCopyBody(event, eventId, bodyType, body)}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <rect x="8" y="8" width="12" height="13" rx="2" />
              <path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3" />
            </svg>
          </button>
        </span>
      </div>
    );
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
                  <div
                    key={evt.id}
                    className={`fp-event-row ${isActive ? 'active' : ''} ${isErr ? 'error' : ''}`}
                  >
                    <button
                      ref={(el) => {
                        rowRefs.current[evt.id] = el;
                      }}
                      type="button"
                      className="fp-event-trigger"
                      aria-expanded={isExpanded}
                      onClick={() => jumpToMs(evt.offsetMs, evt.id)}
                    >
                      <span className="fp-event-meta">
                        <span style={{ textTransform: 'uppercase', fontWeight: 600 }}>
                          {evt.type}
                          {evt.type === 'network' ? ` • ${evt.status || 'ERR'}` : ''}
                        </span>
                        <span className="fp-mono">{formatMs(evt.offsetMs)}</span>
                      </span>

                      <span className="fp-mono fp-event-summary">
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
                      </span>
                    </button>

                    {isExpanded && evt.type === 'network' && (
                      <>
                        <div className="fp-payload-heading">
                          <strong>Request/response details</strong>
                        </div>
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
                            {renderBodyHeading(
                              evt.id,
                              'request',
                              'Request payload',
                              evt.reqBodySnippet,
                            )}
                            <pre className="fp-pre">
                              {formatBodySnippet(evt.reqBodySnippet)}
                            </pre>
                          </>
                        )}
                        {evt.resBodySnippet && (
                          <>
                            {renderBodyHeading(
                              evt.id,
                              'response',
                              'Response body',
                              evt.resBodySnippet,
                            )}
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
                  </div>
                );
              })
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
