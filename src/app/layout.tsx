import type { Metadata, Viewport } from 'next';
import type { CSSProperties } from 'react';
import { JetBrains_Mono, Plus_Jakarta_Sans } from 'next/font/google';
import './globals.css';
import { PwaRegister } from '@/components/layout/PwaRegister';
import { ThemeProvider } from '@/components/theme/ThemeProvider';
import { getActiveThemeConfigSafe } from '@/modules/theme-settings/server';

const jakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  variable: '--font-sans',
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  variable: '--font-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'BizmaticX — Studio & Client Operating System',
  description: 'Centralized Digital Marketing Agency Operations, Billing, Automation & Client Portal',
  manifest: '/manifest.webmanifest',
  icons: {
    icon: '/icon-192.png',
    apple: '/icon-192.png',
  },
};

export const viewport: Viewport = {
  themeColor: '#E9EEF6',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const initialTheme = await getActiveThemeConfigSafe();
  const scheme = initialTheme.computed.diagnostics.isDarkCanvas ? 'dark' : 'light';
  const htmlStyle = initialTheme.computed.cssVars as unknown as CSSProperties;

  return (
    <html
      lang="en"
      data-scroll-behavior="smooth"
      data-theme-scheme={scheme}
      style={htmlStyle}
      className={`${jakarta.variable} ${jetbrainsMono.variable}`}
    >
      <body className="min-h-screen antialiased">
        <ThemeProvider initialTheme={initialTheme}>
          <PwaRegister />
          {children}
        </ThemeProvider>
      </body>
    </html>
  );
}
