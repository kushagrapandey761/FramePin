import type { ReportListResponse } from '@framepin/shared';
import { ReportsDashboard } from '@/components/ReportsDashboard';

export const dynamic = 'force-dynamic';

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';

async function fetchInitialReports(): Promise<{
  data: ReportListResponse;
  error: string | null;
}> {
  try {
    const res = await fetch(`${API_BASE}/api/reports?limit=20`, {
      cache: 'no-store',
    });
    if (!res.ok) {
      return {
        data: { reports: [], nextCursor: null },
        error: `Express API returned ${res.status}`,
      };
    }
    return {
      data: (await res.json()) as ReportListResponse,
      error: null,
    };
  } catch {
    return {
      data: { reports: [], nextCursor: null },
      error: `Could not connect to Express API at ${API_BASE}. Make sure the backend is running.`,
    };
  }
}

export default async function HomePage() {
  const { data, error } = await fetchInitialReports();

  return (
    <ReportsDashboard
      initialReports={data.reports}
      initialCursor={data.nextCursor}
      initialError={error}
    />
  );
}
