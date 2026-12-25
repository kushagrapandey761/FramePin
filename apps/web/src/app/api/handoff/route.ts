import { NextResponse, type NextRequest } from 'next/server';
import { API_ORIGIN } from '@/lib/serverApi';

export async function GET(req: NextRequest) {
  const code = req.nextUrl.searchParams.get('code')?.trim();
  const returnTo = req.nextUrl.searchParams.get('returnTo');
  const redirectUrl =
    returnTo?.startsWith('/') &&
    !returnTo.startsWith('//') &&
    !returnTo.includes('\\')
      ? new URL(returnTo, req.nextUrl.origin)
      : new URL('/', req.url);

  if (!code) {
    return NextResponse.redirect(new URL('/?handoffError=missing', req.url));
  }

  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    const sessionToken = req.cookies.get('fp_session')?.value;
    if (sessionToken) {
      headers.Cookie = `fp_session=${sessionToken}`;
    }

    const res = await fetch(`${API_ORIGIN}/api/auth/handoff/exchange`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ code }),
      cache: 'no-store',
    });

    if (res.status === 401) {
      return NextResponse.redirect(new URL('/?handoffError=expired', req.url));
    }

    if (!res.ok) {
      return NextResponse.redirect(
        new URL(`/?handoffError=server_${res.status}`, req.url),
      );
    }

    const { jwtToken, reused } = (await res.json()) as {
      jwtToken?: string;
      reused: boolean;
    };
    const response = NextResponse.redirect(redirectUrl);
    if (reused) return response;
    if (!jwtToken) {
      return NextResponse.redirect(new URL('/?handoffError=failed', req.url));
    }

    const isHttps =
      req.nextUrl.protocol === 'https:' ||
      req.headers.get('x-forwarded-proto') === 'https';

    response.cookies.set('fp_session', jwtToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure: isHttps,
      path: '/',
      maxAge: 7 * 24 * 60 * 60,
    });

    return response;
  } catch {
    return NextResponse.redirect(new URL('/?handoffError=unreachable', req.url));
  }
}
