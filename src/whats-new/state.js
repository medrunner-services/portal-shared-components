const dismissedInMemory = new Map();

/** Remember the last dismissed release for this portal in the current browser session. */
export function createWhatsNewSession(storageKey) {
  return {
    hasDismissed(id) {
      if (dismissedInMemory.get(storageKey) === id) return true;
      try { return window.sessionStorage.getItem(storageKey) === id; }
      catch { return false; }
    },
    dismiss(id) {
      dismissedInMemory.set(storageKey, id);
      try { window.sessionStorage.setItem(storageKey, id); }
      catch { /* The running portal can still remember the dismissal. */ }
    },
  };
}

const dayMs = 86_400_000;

/** Let CI name the active range within the same release line as its reviewed evidence. */
export function resolveRecapEndpoint(reviewedVersion, buildVersion) {
  const release = /^(\d+\.\d+\.\d+)(?:-([a-z]+)\.(\d+))?$/i;
  const reviewed = release.exec(reviewedVersion.replace(/^v/, ''));
  const built = release.exec((buildVersion ?? '').replace(/^v/, '').split('+')[0]);
  if (!reviewed || !built || reviewed[1] !== built[1]) return reviewedVersion;
  if (!built[2] || (built[2] === reviewed[2] && Number(built[3]) >= Number(reviewed[3]))) {
    return 'v' + built[0];
  }
  return reviewedVersion;
}

/** Compare the release's calendar date with today in the reader's time zone. */
export function createReleaseDateFormatter(locale, now) {
  const absolute = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' });
  const relative = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return date => {
    if (!date) return undefined;
    const published = new Date(date);
    if (!Number.isFinite(published.getTime())) return undefined;
    const days = (published.getTime() - today) / dayMs;
    const distance = Math.abs(days);
    const [unit, divisor] = distance >= 365 ? ['year', 365]
      : distance >= 60 ? ['month', 30]
      : distance >= 14 ? ['week', 7]
      : ['day', 1];
    return { absolute: absolute.format(published), relative: relative.format(Math.trunc(days / divisor), unit) };
  };
}
