import Link from 'next/link';
import type { ReportDetailResponse } from '@framepin/shared';
import { ReplayWorkspace } from '@/components/ReplayWorkspace';

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';

async function fetchReport(id: string): Promise<ReportDetailResponse | null> {
  try {
    const res = await fetch(`${API_BASE}/api/reports/${encodeURIComponent(id)}`, {
      cache: 'no-store',
    });
    if (!res.ok) return null;
    return (await res.json()) as ReportDetailResponse;
  } catch {
    return null;
  }
}

export default async function WatchReportPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const data = await fetchReport(id);

  if (!data) {
    return (
      <main style={{ maxWidth: 640, margin: '80px auto', padding: 24 }}>
        <h1>Report not found</h1>
        <p style={{ color: 'var(--muted)', lineHeight: 1.6 }}>
          Could not load report <code>{id}</code> from <code>{API_BASE}</code>. Make sure the
          Express API and MongoDB are running, or inspect a local bundle from the home page.
        </p>
        <Link href="/" style={{ color: '#60a5fa', textDecoration: 'underline' }}>
          Back to FramePin Home
        </Link>
      </main>
    );
  }

  const videoSrc = `${API_BASE}${data.report.videoUrl}`;
  return (
    <ReplayWorkspace report={data.report} events={data.events} videoSrc={videoSrc} />
  );
}
