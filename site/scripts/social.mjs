// The picture a shared link shows. The product pages and the docs build their
// heads in different places, so both read it from here.
export const SITE_URL = 'https://meet-canary.vercel.app';

/** Open Graph tags for the picture, as [property, content]. */
export const SOCIAL_IMAGE = [
  ['og:image', `${SITE_URL}/social-preview.jpg`],
  ['og:image:width', '1280'],
  ['og:image:height', '640'],
  [
    'og:image:alt',
    'Canary: a test automation agent for Claude Code and the command line.',
  ],
];
