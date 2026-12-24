/**
 * Sanitizes announcement HTML. Server-only: every announcement passes through here on save
 * and on read, because this HTML is rendered in other users' browsers.
 */
import sanitizeHtml from 'sanitize-html';

/** Images may only come from our own announcement file route. */
const OWN_IMAGE_SRC = /^\/api\/announcements\/file\?key=[\w.%-]+$/;

const OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: ['p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'h2', 'h3', 'ul', 'ol', 'li', 'blockquote', 'code', 'pre', 'hr', 'a', 'img'],
  allowedAttributes: { a: ['href', 'target', 'rel'], img: ['src', 'alt'] },
  allowedSchemes: ['http', 'https', 'mailto'],
  allowedSchemesByTag: { img: [] },
  allowProtocolRelative: false,
  transformTags: {
    a: sanitizeHtml.simpleTransform('a', { target: '_blank', rel: 'noopener noreferrer' }),
  },
  exclusiveFilter: (frame) => frame.tag === 'img' && !OWN_IMAGE_SRC.test(frame.attribs.src || ''),
};

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Signed-link tokens are added per viewer when announcements are read; they are never stored. */
const IMAGE_LINK_TOKEN = /(\/api\/announcements\/file\?key=[\w.%-]+)(?:&amp;|&)t=[\w.%-]*/g;

export function sanitizeAnnouncementHtml(raw: string): string {
  raw = String(raw || '').replace(IMAGE_LINK_TOKEN, '$1');
  // Older announcements are plain text: keep their line breaks
  const html = /<[a-z][\s\S]*>/i.test(raw) ? raw : `<p>${escapeHtml(raw).replace(/\r?\n/g, '<br>')}</p>`;
  return sanitizeHtml(html, OPTIONS);
}

/** Readable text of sanitized HTML, for previews and "is this empty?" checks. */
export function announcementPlainText(html: string): string {
  const spaced = html.replace(/<(br|\/p|\/li|\/h[23]|\/blockquote)[^>]*>/gi, ' ');
  return sanitizeHtml(spaced, { allowedTags: [], allowedAttributes: {} })
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ').trim();
}

/**
 * Gives each embedded image of sanitized HTML a signed link for one viewer.
 * `link` builds the URL for a storage key.
 */
export function withSignedImageLinks(html: string, link: (key: string) => string): string {
  return html.replace(/(<img\b[^>]*\bsrc=")\/api\/announcements\/file\?key=([\w.%-]+)"/g,
    (_m, start, encodedKey) => `${start}${link(decodeURIComponent(encodedKey)).replace(/&/g, '&amp;')}"`);
}

/** Storage keys of images embedded in the message. */
export function embeddedImageKeys(html: string): string[] {
  return [...html.matchAll(/\/api\/announcements\/file\?key=([\w.%-]+)/g)].map(m => decodeURIComponent(m[1]));
}
