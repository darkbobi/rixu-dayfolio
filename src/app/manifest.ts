import type { MetadataRoute } from 'next';

export const dynamic = 'force-static';

const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: '日序 · DAYFOLIO',
    short_name: '日序',
    description: '带实体卡片触感与生活温度的个人任务工作台',
    start_url: `${basePath}/`,
    display: 'standalone',
    background_color: '#f6f5ef',
    theme_color: '#f6f5ef',
    lang: 'zh-CN',
    icons: [
      {
        src: `${basePath}/icon.svg`,
        sizes: 'any',
        type: 'image/svg+xml',
        purpose: 'any',
      },
    ],
  };
}
