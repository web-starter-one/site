import { kitConfig } from "@/kit.config";
import { getSiteOrigin } from "@/lib/meta/capi";

// KIT-027 (J44, J45): the welcome email as a generic template. It goes to a
// buyer once, after the first order. The words are example copy; a site
// owner rewrites them. The site's name and contact address come from
// kit.config.ts, and the link goes to this site's own login page. It
// carries no picture.

// The kit's neutral look (app/globals.css :root).
const PAGE = "#e6e9ef";
const CARD = "#ffffff";
const INK = "#111827";
const ACCENT = "#2563eb";
const ACCENT_INK = "#ffffff";

const CTA_RADIUS = "10px";
const CARD_RADIUS = "12px";

const FONT =
  "-apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

export function welcomeEmailSubject(): string {
  return `Your ${kitConfig.siteName} order is ready`;
}

export function welcomeLoginUrl(email: string): string {
  return `${getSiteOrigin()}/login?email=${encodeURIComponent(email)}`;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const pStyle = `margin:0 0 18px 0;color:${INK};font-family:${FONT};font-size:17px;line-height:1.55;font-weight:400;`;

const LINES_BEFORE_BUTTON = [
  "Thank you for your order.",
  "Everything you ordered is in your members area.",
];

const BUTTON_LABEL = "Go to your members area";

const LINES_AFTER_BUTTON = [
  "Log in with the same email address you purchased with.",
];

export function renderWelcomeEmail(toEmail: string): {
  subject: string;
  html: string;
  text: string;
} {
  const subject = welcomeEmailSubject();
  const loginUrl = welcomeLoginUrl(toEmail);
  const safeLoginUrl = escapeHtml(loginUrl);
  const siteName = escapeHtml(kitConfig.siteName);
  const supportEmail = escapeHtml(kitConfig.supportEmail);
  const paragraphs = (lines: string[]) =>
    lines.map((line) => `<p style="${pStyle}">${escapeHtml(line)}</p>`).join("\n                    ");

  const html = `<!DOCTYPE html>
<html lang="en" style="margin:0;padding:0;">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="x-ua-compatible" content="ie=edge">
<title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;width:100%;background-color:${PAGE};color:${INK};font-family:${FONT};font-size:17px;line-height:1.55;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${PAGE}" style="margin:0;padding:0;width:100%;background-color:${PAGE};border-collapse:collapse;font-family:${FONT};">
    <tr>
      <td align="center" valign="top" style="padding:24px 12px;font-family:${FONT};">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${CARD}" style="width:100%;max-width:560px;background-color:${CARD};border-radius:${CARD_RADIUS};border-collapse:separate;">
          <tr>
            <td bgcolor="${CARD}" style="padding:32px;background-color:${CARD};border-radius:${CARD_RADIUS};font-family:${FONT};">
              <p style="margin:0 0 24px 0;color:${INK};font-family:${FONT};font-size:16px;font-weight:700;line-height:1.2;">${siteName}</p>
              ${paragraphs(LINES_BEFORE_BUTTON)}
              <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 26px 0;border-collapse:collapse;">
                <tr>
                  <td align="center" bgcolor="${ACCENT}" style="background-color:${ACCENT};border-radius:${CTA_RADIUS};mso-padding-alt:14px 28px;">
                    <a href="${safeLoginUrl}" target="_blank" style="display:inline-block;background-color:${ACCENT};color:${ACCENT_INK};font-family:${FONT};font-size:17px;font-weight:600;line-height:1.2;text-decoration:none;padding:14px 28px;border-radius:${CTA_RADIUS};">${escapeHtml(BUTTON_LABEL)}</a>
                  </td>
                </tr>
              </table>
              ${paragraphs(LINES_AFTER_BUTTON)}
              <p style="margin:0;color:${INK};font-family:${FONT};font-size:17px;line-height:1.55;font-weight:400;">If you have any questions, write to <a href="mailto:${supportEmail}" style="color:${ACCENT};">${supportEmail}</a>.</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = [
    ...LINES_BEFORE_BUTTON.flatMap((line) => [line, ""]),
    `${BUTTON_LABEL}:`,
    loginUrl,
    "",
    ...LINES_AFTER_BUTTON.flatMap((line) => [line, ""]),
    `If you have any questions, write to ${kitConfig.supportEmail}.`,
  ].join("\n");

  return { subject, html, text };
}
