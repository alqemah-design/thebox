// Bindings and variables available to the Worker and the GameRoom Durable Object (see wrangler.jsonc).
export interface Env {
  ROOMS: DurableObjectNamespace;
  DB: D1Database;
  ASSETS: Fetcher;
  /** Admin panel password (set with `wrangler secret put ADMIN_PASSWORD`). Empty = panel off. */
  ADMIN_PASSWORD?: string;
  /** Starting values for the admin settings (only until the panel saves settings). */
  REQUIRE_ACCOUNT?: string;
  FREE_GAMES?: string;
  PAYMENT_URL?: string;
  /** Rooms one IP may create per 10 minutes (default 20). */
  ROOMS_PER_IP?: string;
  /**
   * "1" on the staging copy (staging.albox.fun): every reply carries «X-Robots-Tag: noindex» and
   * robots.txt disallows everything, so search engines never list it. Set in wrangler.jsonc → env.staging.
   */
  NOINDEX?: string;
  /** Extra origins allowed to open game sockets, comma separated. */
  ALLOWED_ORIGINS?: string;
  /** How login codes are sent: "resend" (real email) or "console" (Worker log only, for testing). */
  MAILER?: string;
  /** Resend API key (secret: `wrangler secret put RESEND_API_KEY`), used when MAILER=resend. */
  RESEND_API_KEY?: string;
  /** Sender, e.g. "الصندوق <no-reply@albox.fun>" (the domain must be verified in Resend). */
  MAIL_FROM?: string;
  /** Tests only (with ALLOW_TEST_HOOKS=1): send GitHub API calls to a local stand-in. */
  UPDATE_API_BASE?: string;
  /** Tests only: send payment API calls to a local stand-in. */
  PAYMENT_API_BASE?: string;
  /** Tests only: both needed to put a known item in the challenge box. */
  ALLOW_TEST_HOOKS?: string;
  /** Tests only (with ALLOW_TEST_HOOKS=1): send Wikidata API calls to a local stand-in. */
  WIKIDATA_API_BASE?: string;
  /** Tests only (with ALLOW_TEST_HOOKS=1): send Claude API calls to a local stand-in. */
  ANTHROPIC_API_BASE?: string;
  TEST_MYSTERY_ITEM?: string;
  /* ---- The phone app (see docs/IOS.md) ---- */
  /** Apple Team ID (10 characters, developer account → Membership): invite links open the iPhone app. */
  APPLE_TEAM_ID?: string;
  /** SHA-256 of the Android app's signing certificate (Play Console → App signing), comma separated. */
  ANDROID_CERT_SHA256?: string;
  /** The value RevenueCat sends in its webhook's Authorization header (secret: `wrangler secret put`). */
  REVENUECAT_WEBHOOK_SECRET?: string;
  /** RevenueCat secret API key (v1), for «استعادة المشتريات» and deleting a customer (secret). */
  REVENUECAT_API_KEY?: string;
  /**
   * The App Review team's account: "email:code" (secret). That email signs in with that fixed 6-digit code
   * and no email is sent; every other account still needs its emailed code. Remove it after review.
   */
  REVIEW_LOGIN?: string;
  /** Tests only (with ALLOW_TEST_HOOKS=1): send RevenueCat API calls to a local stand-in. */
  REVENUECAT_API_BASE?: string;
}
