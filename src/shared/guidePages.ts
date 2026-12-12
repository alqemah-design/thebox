// The guide pages' addresses: how to play, one page per section, free play, harmony, the TV guide
// and «about». scripts/prerender.mjs builds each one as plain HTML (dist/<path>.html) from
// client/src/InfoPages.tsx and checks it against this list. Cloudflare serves the files directly;
// the Node server (src/server/index.ts) and the cache headers (client/public/_headers) list them too.
export const GUIDE_PATHS = [
  '/how-to-play',
  '/sections/general',
  '/sections/football',
  '/sections/artists',
  '/sections/cities',
  '/sections/cars',
  '/sections/brands',
  '/free-play',
  '/harmony',
  '/tv-guide',
  '/about',
] as const;
