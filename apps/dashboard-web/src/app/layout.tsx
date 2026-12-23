import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Eco Metrics Dashboard',
  description: 'Corporate device environmental monitoring dashboard',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[var(--eco-bg)] text-[var(--eco-text)] antialiased">
        {children}
      </body>
    </html>
  );
}
