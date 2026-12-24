// Shared rendering for every email: one HTML layout and a matching plain-text body.
// Every value interpolated into HTML goes through `escapeHtml`, because names are user input.

export interface RenderedEmail {
  subject: string;
  text: string;
  html: string;
}

/** A block of an email body: a paragraph, or a call-to-action button with its URL. */
export type EmailBlock = { paragraph: string } | { action: string; url: string };

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

const TEAL = "#57b3ac";
const INK = "#10201f";

/** Renders a subject, greeting and blocks into the CarDealer email layout (HTML and plain text). */
export function renderEmail({ subject, greeting, blocks }: { subject: string; greeting: string; blocks: EmailBlock[] }): RenderedEmail {
  const text = [
    greeting,
    ...blocks.map((block) => ("paragraph" in block ? block.paragraph : `${block.action}: ${block.url}`)),
    "— CarDealer",
  ].join("\n\n");

  const htmlBlocks = blocks
    .map((block) =>
      "paragraph" in block
        ? `<p style="margin:0 0 16px">${escapeHtml(block.paragraph)}</p>`
        : `<p style="margin:0 0 16px"><a href="${escapeHtml(block.url)}" style="display:inline-block;padding:12px 20px;border-radius:8px;background:${TEAL};color:#06201e;font-weight:600;text-decoration:none">${escapeHtml(block.action)}</a></p>` +
          `<p style="margin:0 0 16px;font-size:13px;color:#5b6b6a">Or paste this link into your browser:<br><span style="word-break:break-all">${escapeHtml(block.url)}</span></p>`,
    )
    .join("");

  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:24px;background:#eef7f6;font-family:Poppins,Arial,sans-serif;color:${INK};font-size:15px;line-height:1.5">
<div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:12px;padding:32px">
<p style="margin:0 0 24px;font-size:20px;font-weight:700">Car<span style="color:#2b7a73">Dealer</span></p>
<p style="margin:0 0 16px">${escapeHtml(greeting)}</p>
${htmlBlocks}
<p style="margin:24px 0 0;font-size:13px;color:#5b6b6a">CarDealer · Timed car auctions across Ghana</p>
</div></body></html>`;

  return { subject, text, html };
}
