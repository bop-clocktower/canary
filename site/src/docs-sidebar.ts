import { defineRouteMiddleware } from '@astrojs/starlight/route-data';

/** Shows each section only its own pages: Docs in Docs, Guides in Guides. */
export const onRequest = defineRouteMiddleware((context) => {
  const route = context.locals.starlightRoute;
  const section = context.url.pathname.split('/')[1];
  const own = route.sidebar.find(
    (entry) => entry.type === 'group' && entry.label.toLowerCase() === section,
  );
  if (own?.type === 'group') route.sidebar = own.entries;
});
