import type { ReportListResponse, UserDTO } from '@framepin/shared';
import { ReportsDashboard } from '@/components/ReportsDashboard';
import { serverApiFetch } from '@/lib/serverApi';

export const dynamic = 'force-dynamic';

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ handoffError?: string }>;
}) {
  const { handoffError } = await searchParams;
  const handoffMessage = handoffError
    ? 'Your extension sign-in link expired. Click "Dashboard" inside the FramePin extension again.'
    : null;

  try {
    const [meRes, reportsRes] = await Promise.all([
      serverApiFetch('/api/auth/me'),
      serverApiFetch('/api/reports?limit=20'),
    ]);

    if (meRes.status === 401 || reportsRes.status === 401) {
      return (
        <ReportsDashboard
          authenticated={false}
          user={null}
          initialReports={[]}
          initialCursor={null}
          initialError={handoffMessage}
        />
      );
    }

    const meData = meRes.ok ? ((await meRes.json()) as { user: UserDTO }) : null;
    const reportsData = reportsRes.ok
      ? ((await reportsRes.json()) as ReportListResponse)
      : { reports: [], nextCursor: null };

    const error =
      handoffMessage ??
      (!reportsRes.ok ? `Express API returned ${reportsRes.status}` : null);

    return (
      <ReportsDashboard
        authenticated={Boolean(meData?.user)}
        user={meData?.user ?? null}
        initialReports={reportsData.reports}
        initialCursor={reportsData.nextCursor}
        initialError={error}
      />
    );
  } catch {
    return (
      <ReportsDashboard
        authenticated={false}
        user={null}
        initialReports={[]}
        initialCursor={null}
        initialError="Could not connect to Express API. Make sure the backend is running."
      />
    );
  }
}
