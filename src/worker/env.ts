// Bindings and variables available to the Worker and the GameRoom Durable Object (see wrangler.jsonc).
export interface Env {
  ROOMS: DurableObjectNamespace;
  DB: D1Database;
  ASSETS: Fetcher;
  /** Cloudflare Workers AI (football tab's AI helper, free daily allowance). Only on Cloudflare: in
   *  `wrangler dev --local` it is there but its calls fail. */
  AI?: import('./footballAi').WorkersAi;
  /** Admin panel password (set with `wrangler secret put ADMIN_PASSWORD`). Empty = panel off. */
  ADMIN_PASSWORD?: string;
  /** Starting values for the admin settings (only until the panel saves settings). */
  REQUIRE_ACCOUNT?: string;
  FREE_GAMES?: string;
  PAYMENT_URL?: string;
  /** Rooms one IP may create per 10 minutes (default 20). */
  ROOMS_PER_IP?: string;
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
  /** Tests only (with ALLOW_TEST_HOOKS=1): "mock" answers the AI helper with canned players. */
  TEST_AI?: string;
  /** Tests only (with ALLOW_TEST_HOOKS=1): send Claude API calls to a local stand-in. */
  ANTHROPIC_API_BASE?: string;
  TEST_MYSTERY_ITEM?: string;
}
