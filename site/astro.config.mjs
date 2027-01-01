import starlight from '@astrojs/starlight';
import { defineConfig } from 'astro/config';

import { SECTIONS } from './scripts/pages.mjs';
import { SITE_URL, SOCIAL_IMAGE } from './scripts/social.mjs';

export default defineConfig({
  site: SITE_URL,
  trailingSlash: 'always',
  integrations: [
    starlight({
      title: 'Canary',
      disable404Route: true,
      favicon: '/favicon.png',
      customCss: ['./src/styles/tokens.css', './src/styles/docs.css'],
      components: {
        Header: './src/components/starlight/Header.astro',
        ThemeProvider: './src/components/starlight/ThemeProvider.astro',
        ThemeSelect: './src/components/starlight/ThemeSelect.astro',
      },
      head: [
        {
          tag: 'script',
          attrs: { defer: true, src: '/_vercel/insights/script.js' },
        },
        // Starlight writes the other Open Graph tags, but no picture.
        ...SOCIAL_IMAGE.map(([property, content]) => ({
          tag: 'meta',
          attrs: { property, content },
        })),
      ],
      expressiveCode: { themes: ['github-dark'] },
      // Each section shows its own part of this: see docs-sidebar.ts.
      sidebar: SECTIONS.map(({ title, groups }) => ({
        label: title,
        items: groups.map(({ label, pages }) => ({
          label,
          items: pages.map(({ slug, title: page, custom }) =>
            custom ? { link: `/${slug}/`, label: page } : { slug, label: page },
          ),
        })),
      })),
      routeMiddleware: './src/docs-sidebar.ts',
    }),
  ],
});
