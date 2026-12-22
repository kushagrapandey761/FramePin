import Link from 'next/link';
import type { ReportDetailResponse } from '@framepin/shared';
import { ReplayWorkspace } from '@/components/ReplayWorkspace';
import { API_ORIGIN, serverApiFetch } from '@/lib/serverApi';

export const dynamic = 'force-dynamic';

async function fetchReport(
  id: string,
  share?: string,
): Promise<{ status: number; data: ReportDetailResponse | null }> {
  try {
    const query = share ? `?share=${encodeURIComponent(share)}` : '';
    const res = await serverApiFetch(
      `/api/reports/${encodeURIComponent(id)}${query}`,
    );
    if (!res.ok) return { status: res.status, data: null };
    return { status: res.status, data: (await res.json()) as ReportDetailResponse };
  } catch {
    return { status: 0, data: null };
  }
}

export default async function WatchReportPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ share?: string }>;
}) {
  const { id } = await params;
  const { share } = await searchParams;
  const { status, data } = await fetchReport(id, share);

  if (!data) {
    const isAuthError = status === 401 || status === 403;
    return (
      <main style={{ maxWidth: 640, margin: '80px auto', padding: 24 }}>
        <h1>{isAuthError ? 'Private Bug Report' : 'Report not found'}</h1>
        <p style={{ color: 'var(--muted)', lineHeight: 1.6 }}>
          {isAuthError
            ? 'This bug report is private. Open "Dashboard" from the FramePin Chrome Extension while signed in, or ask your teammate for a ?share=... link.'
            : `Could not load report ${id}. Make sure the Express API and MongoDB are running.`}
        </p>
        <Link href="/" style={{ color: '#60a5fa', textDecoration: 'underline' }}>
          Back to FramePin Home
        </Link>
      </main>
    );
  }

  const videoSrc = `${API_ORIGIN}${data.report.videoUrl}`;
  return (
    <ReplayWorkspace report={data.report} events={data.events} videoSrc={videoSrc} />
  );
}
