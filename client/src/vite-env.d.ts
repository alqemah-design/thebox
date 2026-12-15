/// <reference types="vite/client" />

/** App version baked in at build time (see scripts/gen-version.mjs). */
declare const __APP_VERSION__: string;

/** The release number shown in the footer ("version" in package.json). */
declare const __APP_RELEASE__: string;

/** Counts for the public pages, from content/ at build time (see src/shared/siteStats.ts). */
declare const __SITE_STATS__: import('../../src/shared/siteStats').SiteStats;
