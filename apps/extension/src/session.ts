import { WEB_BASE } from './config';

const SESSION_COOKIE_NAME = 'fp_session';
const SESSION_MAX_AGE_SECONDS = 7 * 24 * 60 * 60;

export async function setWebSessionCookie(jwtToken: string): Promise<void> {
  const cookie = await chrome.cookies.set({
    url: WEB_BASE,
    name: SESSION_COOKIE_NAME,
    value: jwtToken,
    path: '/',
    httpOnly: true,
    secure: new URL(WEB_BASE).protocol === 'https:',
    sameSite: 'lax',
    expirationDate: Date.now() / 1000 + SESSION_MAX_AGE_SECONDS,
  });

  if (!cookie) {
    throw new Error('Could not set the FramePin web session cookie.');
  }
}

export async function clearWebSessionCookie(): Promise<void> {
  await chrome.cookies.remove({
    url: WEB_BASE,
    name: SESSION_COOKIE_NAME,
  });
}
