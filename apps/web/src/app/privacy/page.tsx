import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'Privacy Policy | FramePin',
  description: 'How FramePin collects, uses, stores, and deletes data.',
};

export default function PrivacyPolicyPage() {
  return (
    <main
      style={{
        maxWidth: 860,
        margin: '0 auto',
        padding: '48px 24px 80px',
        lineHeight: 1.7,
      }}
    >
      <Link
        href="/"
        style={{
          color: '#93c5fd',
          textDecoration: 'underline',
        }}
      >
        Back to FramePin
      </Link>

      <h1 style={{ marginBottom: 8 }}>Privacy Policy</h1>
      <p style={{ color: 'var(--muted)', marginTop: 0 }}>
        Effective date: December 23, 2026
      </p>

      <p>
        FramePin is a Chrome extension and web dashboard for recording browser
        activity and creating synchronized bug reports. This policy explains
        what information FramePin handles, how it is used, and how you can
        control or delete it.
      </p>

      <h2>Information we collect</h2>
      <h3>Account information</h3>
      <p>
        When you register, FramePin collects your name and email address and
        stores a password hash. It does not store your password in plain text.
        The extension stores a signed session JWT and email address in Chrome
        local storage so that you remain signed in. It also sets the same
        session as the first-party <code>fp_session</code> cookie for the
        FramePin web dashboard and sends the JWT as a bearer credential to the
        FramePin API.
      </p>

      <h3>Recording and report data</h3>
      <p>
        FramePin captures data only after you explicitly start a recording:
      </p>
      <ul>
        <li>The active tab&apos;s title and page URL.</li>
        <li>The browser tab&apos;s recorded video.</li>
        <li>Its recording duration and viewport dimensions.</li>
        <li>
          Timestamped network requests, console warnings or errors, and click
          events.
        </li>
      </ul>
      <p>
        Network events may include request and response URLs, headers, and
        request or response body snippets. Video recordings may contain anything
        visibly displayed on the tab. The timeline scrubber removes known
        tokens, passwords, authorization headers, cookies, and other recognized
        sensitive values before server upload, but it cannot guarantee that
        every sensitive or personally identifiable value in a page or video
        will be removed.
      </p>

      <h2>How we use information</h2>
      <p>FramePin uses this information only to:</p>
      <ul>
        <li>Create and authenticate your account.</li>
        <li>Upload and store reports belonging to your account.</li>
        <li>Let you view, replay, share, and delete your reports.</li>
        <li>Provide report history and synchronized timeline events.</li>
        <li>Prevent unauthorized access and authenticate extension sessions.</li>
      </ul>
      <p>
        FramePin does not sell user data or use recorded data for advertising,
        lending decisions, creditworthiness decisions, or unrelated purposes.
      </p>

      <h2>Storage and sharing</h2>
      <p>
        Account details, report metadata, timeline events, and videos are stored
        in MongoDB. Videos are stored in MongoDB GridFS. FramePin uses Render
        to host the API and Vercel to host the web dashboard.
      </p>
      <p>
        Reports belong to the account that created them. Report viewing and
        management require account authentication, unless an owner creates a
        share link. A report&apos;s share link allows access to that report to
        anyone who possesses the link, so it should be shared carefully.
      </p>

      <h2>Retention and deletion</h2>
      <p>
        Your account and reports remain stored until you delete them or request
        account deletion. You can delete individual reports from the FramePin
        dashboard. Report deletion removes report metadata, timeline events,
        and the associated video from GridFS.
      </p>
      <p>
        Extension sessions expire after seven days. Signing out removes the
        extension&apos;s stored session and clears the FramePin web session
        cookie. Separately created API tokens can be revoked from the
        dashboard. Revoking a token does not automatically delete existing
        reports.
      </p>

      <h2>Security</h2>
      <p>
        Passwords are stored as hashes, authentication uses signed sessions or
        explicitly generated revocable API tokens, and report operations
        validate account ownership.
        No online system can be guaranteed completely secure. Do not record
        passwords, confidential information, or sensitive content that you do
        not intend to upload.
      </p>

      <h2>Extensions permissions</h2>
      <p>
        The extension requests access to the active tab, page scripting,
        offscreen media recording, tab capture, local storage, and FramePin
        cookies. Cookie access is used to set or clear only the
        <code>fp_session</code> cookie on the FramePin web app so the dashboard
        and reports use the signed-in account. These permissions support the
        recording workflow, report upload, and signed-in session.
      </p>

      <h2>Children&apos;s privacy</h2>
      <p>
        FramePin is designed for developers and is not directed to children.
        We do not knowingly collect personal information from children.
      </p>

      <h2>Changes to this policy</h2>
      <p>
        We may update this policy when FramePin&apos;s data practices change.
        The effective date at the top will indicate the latest revision.
      </p>

      <h2>Contact</h2>
      <p>
        For privacy questions or requests, open an issue at{' '}
        <a
          href="https://github.com/kushagrapandey761/FramePin/issues"
          style={{ color: '#93c5fd', textDecoration: 'underline' }}
        >
          GitHub Issues
        </a>
        .
      </p>
    </main>
  );
}
