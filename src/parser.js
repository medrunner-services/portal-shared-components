import MarkdownIt from 'markdown-it';

const native = /^<(?:@(!?)([1-9]\d{0,19})|@&([1-9]\d{0,19})|#([1-9]\d{0,19}))>/;
const legacy = /^@([1-9]\d{0,19})(?!\d)/;
export const referenceKey = reference => `${reference.kind}:${reference.guildId ?? ''}:${reference.id}`;

/** Parse before HTML sanitization, respecting Markdown code, escapes and link destinations. */
export function parseContent(text, options = {}) {
  const references = [];
  const md = new MarkdownIt({ html: false, breaks: true, linkify: true });
  md.inline.ruler.before('autolink', 'discord_reference', (state, silent) => {
    const input = state.src.slice(state.pos);
    const match = input.match(native);
    const bare = !match && options.legacy && (state.pos === 0 || !/[\w@<]/.test(state.src[state.pos - 1])) ? input.match(legacy) : null;
    if (!match && !bare) return false;
    if (silent) return false;
    const reference = match ? { kind: match[3] ? 'role' : match[4] ? 'channel' : 'user', id: match[3] ?? match[4] ?? match[2] } : { kind: 'user', id: bare[1] };
    const token = state.push('discord_reference', '', 0);
    token.meta = reference;
    state.pos += (match ?? bare)[0].length;
    return true;
  });
  md.inline.ruler.before('autolink', 'discord_time', (state, silent) => {
    const match = state.src.slice(state.pos).match(/^<t:(\d+)(?::([tTdDfFR]))?>/);
    if (!match || silent) return false;
    const token = state.push('discord_time', '', 0);
    token.meta = { seconds: Number(match[1]), format: match[2] ?? 'f' };
    state.pos += match[0].length;
    return true;
  });
  md.renderer.rules.discord_reference = (tokens, index) => {
    const reference = tokens[index].meta;
    const i = references.push(reference) - 1;
    return `<span data-discord-reference="${i}"></span>`;
  };
  md.renderer.rules.discord_time = (tokens, index) => {
    const { seconds, format } = tokens[index].meta;
    const date = new Date(seconds * 1000);
    if (!Number.isFinite(date.getTime())) return '';
    const display = options.timestamp?.(seconds, format) ?? { label: date.toLocaleString(), title: date.toISOString() };
    return `<span${format === 'R' ? ` data-discord-timestamp="${seconds}"` : ''} class="cursor-help underline decoration-dotted" title="${md.utils.escapeHtml(display.title)}">${md.utils.escapeHtml(display.label)}</span>`;
  };
  const originalLink = md.renderer.rules.link_open ?? ((tokens, index, config, env, self) => self.renderToken(tokens, index, config));
  md.renderer.rules.link_open = (tokens, index, config, env, self) => {
    tokens[index].attrSet('target', '_blank');
    tokens[index].attrSet('rel', 'noopener noreferrer');
    return originalLink(tokens, index, config, env, self);
  };
  const tokens = md.parse((text ?? '').replace(/\\n/g, '\n'), {});
  return { html: md.renderer.render(tokens, md.options, {}), references };
}

/** Plain text uses cached names and existing RSI substitutions without scheduling requests. */
export function plainText(text, lookup, substitutions = {}, options = {}) {
  const parsed = parseContent(text, { ...options, legacy: true });
  return parsed.html.replace(/<span data-discord-reference="(\d+)"><\/span>/g, (_, index) => {
    const reference = parsed.references[Number(index)];
    const result = lookup(reference);
    const name = reference.kind === 'user' ? substitutions[reference.id] ?? result?.name : result?.name;
    return `${reference.kind === 'channel' ? '#' : '@'}${escapeText(name ?? reference.id)}`;
  }).replace(/<[^>]*>/g, '').replace(/&(?:amp|lt|gt|quot|#39);/g, entity => ({ '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" })[entity]).trim();
}
function escapeText(value) { return String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]); }

export function channelPresentation(type) {
  return ({ 0: 'channel', 2: 'voice', 4: 'channel', 5: 'channel', 10: 'thread', 11: 'thread', 12: 'thread', 13: 'voice', 15: 'forum', 16: 'forum' })[type] ?? 'channel';
}
export function safeAvatar(url) {
  try { const parsed = new URL(url); return parsed.protocol === 'https:' && ['cdn.discordapp.com', 'media.discordapp.net'].includes(parsed.hostname) ? parsed.href : undefined; } catch { return undefined; }
}
export function defaultAvatar(id) {
  try { return `https://cdn.discordapp.com/embed/avatars/${(BigInt(id) >> 22n) % 6n}.png`; } catch { return 'https://cdn.discordapp.com/embed/avatars/0.png'; }
}

export function mentionsUser(text, id) {
  return Boolean(id) && parseContent(text, { legacy: true }).references.some(reference => reference.kind === 'user' && reference.id === id);
}

const roleTintAlpha = 26;
const rgbColor = color => [1, 3, 5].map(offset => Number.parseInt(color.slice(offset, offset + 2), 16));
const luminance = values => values.map(value => value / 255).map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4).reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);

/** Shared role-chip tint; the same alpha is used by the contrast calculation. */
export function roleTint(color) {
  return /^#[\da-f]{6}$/i.test(color ?? '') ? color + roleTintAlpha.toString(16) : undefined;
}

/** Preserve readable identity colours; adjust every other colour towards the theme's foreground. */
export function roleColor(color, light) {
  if (!/^#[\da-f]{6}$/i.test(color ?? '')) return undefined;
  // Conservative surfaces include selected light options and hovered dark options.
  const surface = light ? [229, 231, 235] : [75, 85, 99];
  const alpha = roleTintAlpha / 255;
  let rgb = rgbColor(color);
  const contrast = () => {
    const foreground = luminance(rgb);
    const background = luminance(surface.map((value, index) => value * (1 - alpha) + rgb[index] * alpha));
    return (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05);
  };
  if (contrast() >= 4.5) return color;
  while (contrast() < 4.5) rgb = rgb.map(value => light ? Math.floor(value * 0.9) : Math.ceil(value + (255 - value) * 0.1));
  return '#' + rgb.map(value => value.toString(16).padStart(2, '0')).join('');
}

/** Compatibility for old HTML callers; active rich content uses reference tokens. */
export function legacyHtmlMentions(message, senderId, user, substitutions = {}) {
  const escapePattern = value => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  let result = message ?? '';
  if (user.rsiHandle) {
    const highlighted = `<span class=" p-1 font-medium ${senderId === user.id ? 'bg-white/30' : 'bg-gray-500/20 dark:bg-gray-400/20'} rounded-lg">@${escapeText(user.rsiHandle)}</span>`;
    result = result.replace(new RegExp('@' + escapePattern(user.rsiHandle), 'g'), () => highlighted);
    if (user.discordId) result = result.replace(new RegExp('@' + escapePattern(user.discordId), 'g'), () => highlighted);
  }
  return result.replace(/@(\d+)/g, (match, id) => substitutions[id] ? '@' + escapeText(substitutions[id]) : match);
}
