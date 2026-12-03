import type { Metadata, Viewport } from 'next';
import '@fontsource-variable/noto-serif-sc';
import { ServiceWorkerRegister } from '@/components/ServiceWorkerRegister';
import '@/styles/tokens.css';
import '@/styles/cards.css';
import '@/styles/editions.css';
import '@/styles/workspace.css';

const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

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
  themeColor: '#f6f5ef',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN">
      <body>
        <ServiceWorkerRegister />
        {children}
      </body>
    </html>
  );
}
