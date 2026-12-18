import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'FramePin — Interactive Bug Replay Timeline',
  description: 'Bi-directional video, network, console, and click replay for debugging.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
