// Canonical list of every event this app records, in one place. Add a
// new event name here first if a future feature needs to track
// something else.
export type EventName =
  | "page_view"
  | "pixel_status"
  | "checkout_gate_viewed"
  | "checkout_viewed"
  | "bump_viewed"
  | "bump_added"
  | "bump_removed"
  | "upsell_viewed"
  | "upsell_accepted"
  | "upsell_declined"
  | "purchase_completed"
  | "subscription_payment_failed"
  | "vsl_unmuted"
  | "vsl_milestone"
  | "vsl_muted_milestone"
  | "vsl_completed"
  | "vsl_cta_shown"
  | "vsl_cta_clicked"
  | "section_viewed"
  | "buy_clicked"
  | "comments_opened"
  | "comments_scrolled"
  | "comments_sorted"
  | "comment_input_focused"
  | "comment_posted"
  | "comment_reaction"
  | "comments_closed"
  | "session_started"
  | "page_left"
  | "page_error"
  | "sales_video_played"
  | "sales_video_paused"
  | "sales_sticky_bar_shown"
  | "sales_sticky_video_closed"
  | "sales_landscape_entered"
  | "sales_landscape_exited"
  | "order_offer_revealed"
  | "order_sticky_bar_shown"
  | "order_charge_failed"
  | "order_video_played"
  | "order_video_paused"
  | "checkout_signin_method"
  | "checkout_account_created"
  | "checkout_signin_failed"
  | "checkout_payment_attempted"
  | "checkout_payment_failed"
  | "thankyou_members_clicked"
  | "members_product_opened"
  | "members_video_played"
  | "members_video_paused"
  | "members_video_unmuted"
  | "members_video_milestone"
  | "members_video_muted_milestone"
  | "members_video_completed"
  | "members_download_clicked"
  | "members_bonus_opened"
  | "members_buy_sheet_opened"
  | "members_buy_completed"
  | "members_buy_failed"
  | "members_fire_sheet_opened"
  | "members_fire_subscribed"
  | "members_nav_opened"
  | "login_viewed"
  | "login_attempted"
  | "login_succeeded"
  | "login_failed"
  | "account_password_changed"
  | "account_reset_requested"
  | "account_reset_completed"
  | "account_portal_opened"
  | "account_signed_out"
  | "email_sent"
  | "email_failed";

// Everything except purchase_completed, email_sent,
// and email_failed can be reported by the browser (via /api/track).
// Those are deliberately excluded here — they're only ever recorded
// server-side, once the underlying row (a purchase) or
// email send actually happened. A browser claiming "I just bought this"
// is never trusted as evidence either thing
// happened.
export const CLIENT_TRACKABLE_EVENT_NAMES: ReadonlySet<EventName> = new Set([
  "page_view",
  "pixel_status",
  "checkout_gate_viewed",
  "checkout_viewed",
  "bump_viewed",
  "bump_added",
  "bump_removed",
  "upsell_viewed",
  "upsell_accepted",
  "upsell_declined",
  "vsl_unmuted",
  "vsl_milestone",
  "vsl_muted_milestone",
  "vsl_completed",
  "vsl_cta_shown",
  "vsl_cta_clicked",
  "section_viewed",
  "buy_clicked",
  "comments_opened",
  "comments_scrolled",
  "comments_sorted",
  "comment_input_focused",
  "comment_posted",
  "comment_reaction",
  "comments_closed",
  "session_started",
  "page_left",
  "page_error",
  "sales_video_played",
  "sales_video_paused",
  "sales_sticky_bar_shown",
  "sales_sticky_video_closed",
  "sales_landscape_entered",
  "sales_landscape_exited",
  "order_offer_revealed",
  "order_sticky_bar_shown",
  "order_video_played",
  "order_video_paused",
  "checkout_signin_method",
  "checkout_account_created",
  "checkout_signin_failed",
  "checkout_payment_attempted",
  "checkout_payment_failed",
  "thankyou_members_clicked",
  "members_product_opened",
  "members_video_played",
  "members_video_paused",
  "members_video_unmuted",
  "members_video_milestone",
  "members_video_muted_milestone",
  "members_video_completed",
  "members_download_clicked",
  "members_bonus_opened",
  "members_buy_sheet_opened",
  "members_buy_completed",
  "members_buy_failed",
  "members_fire_sheet_opened",
  "members_fire_subscribed",
  "members_nav_opened",
  "login_viewed",
  "login_attempted",
  "login_succeeded",
  "login_failed",
  "account_password_changed",
  "account_reset_requested",
  "account_reset_completed",
  "account_portal_opened",
  "account_signed_out",
]);
