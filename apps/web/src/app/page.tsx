import type { ReportListResponse, UserDTO } from '@framepin/shared';
import { ReportsDashboard } from '@/components/ReportsDashboard';
import { API_ORIGIN, serverApiFetch } from '@/lib/serverApi';

export const dynamic = 'force-dynamic';

function formatHandoffError(code?: string): string | null {
  if (!code) return null;
  if (code === 'expired' || code === 'missing') {
    return 'Your extension sign-in link expired. Click "Dashboard" inside the FramePin extension again.';
  }
  if (code === 'unreachable' || code === 'failed') {
    return `Could not reach Express API at ${API_ORIGIN} to complete extension sign-in.`;
  }
  if (code.startsWith('server_')) {
    const status = code.replace('server_', '');
    return `Express API returned ${status} during sign-in handoff (check JWT_SECRET on Render).`;
  }
  return 'Extension sign-in failed. Click "Dashboard" inside the FramePin extension again.';
}

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ handoffError?: string }>;
}) {
  const { handoffError } = await searchParams;
  const handoffMessage = formatHandoffError(handoffError);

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
        initialError={`Could not connect to Express API at ${API_ORIGIN}.`}
      />
    );
  }
}
