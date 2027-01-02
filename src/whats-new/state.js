const seenInMemory = new Map();

/** Remember the latest seen release locally; the caller scopes storageKey to a portal and account. */
export function createWhatsNewState(storageKey) {
  return {
    hasSeen(id) {
      if (seenInMemory.get(storageKey) === id) return true;
      try { return window.localStorage.getItem(storageKey) === id; }
      catch { return false; }
    },
    markSeen(id) {
      seenInMemory.set(storageKey, id);
      try { window.localStorage.setItem(storageKey, id); }
      catch { /* The running portal can still remember the seen release. */ }
    },
  };
}

const dayMs = 86_400_000;

function resolveBuildEndpoint(reviewedVersion, buildVersion) {
  const release = /^(\d+\.\d+\.\d+)(?:-([a-z]+)\.(\d+))?$/i;
  const built = release.exec((buildVersion ?? '').replace(/^v/, '').split('+')[0]);
  if (reviewedVersion === 'current') return built ? 'v' + built[0] : undefined;
  const reviewed = release.exec(reviewedVersion.replace(/^v/, ''));
  if (!reviewed || !built || reviewed[1] !== built[1]) return undefined;
  if (!built[2] || (built[2] === reviewed[2] && Number(built[3]) >= Number(reviewed[3]))) {
    return 'v' + built[0];
  }
  return undefined;
}

/** Let CI name the active range; legacy versioned endpoints stay on their reviewed release line. */
export function resolveRecapEndpoint(reviewedVersion, buildVersion) {
  return resolveBuildEndpoint(reviewedVersion, buildVersion) ?? reviewedVersion;
}

/** Resolve display metadata only; callers supply build metadata for the active range. */
export function resolveRecapVersions({ from, to, dates }, buildVersion, buildDate) {
  const built = resolveBuildEndpoint(to, buildVersion);
  const version = built ?? to;
  return [
    ...(from ? [{ version: from, date: dates[from] }] : []),
    ...(to === 'current' && !built ? [] : [{
      version,
      date: to === 'current' ? buildDate : dates[version] ?? (built ? buildDate : undefined),
    }]),
  ];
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
