import type { Metadata, Viewport } from 'next';
import { Noto_Serif_SC } from 'next/font/google';
import { ServiceWorkerRegister } from '@/components/ServiceWorkerRegister';
import '@/styles/tokens.css';
import '@/styles/cards.css';
import '@/styles/editions.css';
import '@/styles/workspace.css';

const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

const brandSerif = Noto_Serif_SC({
  weight: ['500', '600'],
  variable: '--font-noto-serif-sc',
  preload: false,
  display: 'swap',
  adjustFontFallback: false,
});

export const metadata: Metadata = {
  title: '日序 · 任务卡工作台',
  description: '带实体卡片触感与生活温度的个人任务工作台',
  icons: {
    icon: `${basePath}/icon.svg`,
    apple: `${basePath}/icon.svg`,
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: '日序',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#f7f7f2',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN" className={brandSerif.variable}>
      <body>
        <ServiceWorkerRegister />
        {children}
      </body>
    </html>
  );
}
