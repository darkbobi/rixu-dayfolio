import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: '日序 · DAYFOLIO',
    short_name: '日序',
    description: '带实体卡片触感与生活温度的个人任务工作台',
    start_url: '/',
    display: 'standalone',
    background_color: '#f7f7f2',
    theme_color: '#f7f7f2',
    lang: 'zh-CN',
    icons: [
      {
        src: '/icon.svg',
        sizes: 'any',
        type: 'image/svg+xml',
        purpose: 'any',
      },
    ],
  };
}
