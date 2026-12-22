import { cookies } from 'next/headers';

export const API_ORIGIN = (
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000'
).replace(/\/+$/, '');

export async function serverApiFetch(path: string): Promise<Response> {
  const cookieStore = await cookies();
  const session = cookieStore.get('fp_session');
  const headers: Record<string, string> = {};

  if (session?.value) {
    headers.Cookie = `fp_session=${session.value}`;
  }

  return fetch(`${API_ORIGIN}${path}`, {
    headers,
    cache: 'no-store',
  });
}
