import type { Metadata, Viewport } from 'next';
import './globals.css';
export const metadata: Metadata = {
  title: 'PepUp · Team Operations',
  description: 'Your team’s shared workspace for availability and labeling.',
  appleWebApp: { capable: true, statusBarStyle: 'default', title: 'PepUp' },
  icons: { apple: '/icon-192.png' },
};
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#173f36',
  viewportFit: 'cover',
};
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
