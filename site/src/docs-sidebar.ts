import { defineRouteMiddleware } from '@astrojs/starlight/route-data';

/** Shows the Docs pages in Docs and the Guides pages in Guides. */
export const onRequest = defineRouteMiddleware((context) => {
  const route = context.locals.starlightRoute;
  const section = context.url.pathname.split('/')[1];
  const own = route.sidebar.find(
    (entry) => entry.type === 'group' && entry.label.toLowerCase() === section,
  );
  if (own?.type === 'group') route.sidebar = own.entries;
});
