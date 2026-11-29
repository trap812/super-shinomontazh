declare namespace Cloudflare {
  interface Env {
    DB?: D1Database;
    BUCKET?: R2Bucket;
    ADMIN_TOKEN?: string;
    RESEND_API_KEY?: string;
    MAIL_FROM?: string;
    BOOKING_NOTIFICATION_EMAIL?: string;
    PUBLIC_SITE_ORIGIN?: string;
  }
}
