const surfaces = { light: '#F9FAFB', dark: '#1D2735' };
const tintAlphas = [0.12, 0.26];
const valid = color => /^#[\da-f]{6}$/i.test(color ?? '');
const rgb = color => color.slice(1).match(/../g).map(value => parseInt(value, 16) / 255);
const hex = values => '#' + values.map(value => Math.round(Math.max(0, Math.min(1, value)) * 255).toString(16).padStart(2, '0')).join('');
const linear = value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
const gamma = value => value <= 0.0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - 0.055;
const luminance = values => values.map(linear).reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
const contrast = (a, b) => (Math.max(luminance(a), luminance(b)) + 0.05) / (Math.min(luminance(a), luminance(b)) + 0.05);

function toLch(values) {
  const [r, g, b] = values.map(linear);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bAxis = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, Math.hypot(a, bAxis), Math.atan2(bAxis, a)];
}

function fromLch(lightness, chroma, hue) {
  const a = chroma * Math.cos(hue), b = chroma * Math.sin(hue);
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
}

// Keep hue fixed; reduce chroma only when the requested lightness falls outside sRGB.
function inGamut(lightness, chroma, hue) {
  const fits = values => values.every(value => value >= -1e-7 && value <= 1 + 1e-7);
  let values = fromLch(lightness, chroma, hue);
  if (!fits(values)) {
    let lo = 0, hi = chroma;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      if (fits(fromLch(lightness, mid, hue))) lo = mid;
      else hi = mid;
    }
    values = fromLch(lightness, lo, hue);
  }
  return hex(values.map(gamma));
}

/** Fixed chip surfaces make contrast independent of the element underneath the reference. */
export function roleTint(color, light = false, hover = false) {
  if (!valid(color)) return undefined;
  const source = rgb(color), surface = rgb(surfaces[light ? 'light' : 'dark']);
  const alpha = tintAlphas[hover ? 1 : 0];
  return hex(surface.map((value, index) => value * (1 - alpha) + source[index] * alpha));
}

/** Smallest OKLCH lightness adjustment that passes 4.5:1 in normal and hover states. */
export function roleColor(color, light) {
  if (!valid(color)) return undefined;
  const backgrounds = [false, true].map(hover => rgb(roleTint(color, light, hover)));
  const passes = candidate => backgrounds.every(background => contrast(rgb(candidate), background) >= 4.5);
  if (passes(color)) return color;
  const [lightness, chroma, hue] = toLch(rgb(color)), end = light ? 0 : 1;
  let lo = 0, hi = 1, result = inGamut(end, chroma, hue);
  for (let i = 0; i < 32; i++) {
    const mid = (lo + hi) / 2, candidate = inGamut(lightness + (end - lightness) * mid, chroma, hue);
    if (passes(candidate)) { hi = mid; result = candidate; }
    else lo = mid;
  }
  return result;
}
