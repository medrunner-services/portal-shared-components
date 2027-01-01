import posthog from "@posthog/rollup-plugin";

/** Upload the maps for this exact build, then remove them from the public artifact. */
export function portalSourcemaps(releaseName: string, releaseVersion: string, env = process.env) {
    if (!env.POSTHOG_API_KEY)
        return [];
    if (!env.POSTHOG_PROJECT_ID || !env.POSTHOG_HOST) {
        console.warn("PostHog source maps skipped: POSTHOG_PROJECT_ID and POSTHOG_HOST are required with POSTHOG_API_KEY.");
        return [];
    }
    return [posthog({
        personalApiKey: env.POSTHOG_API_KEY,
        projectId: env.POSTHOG_PROJECT_ID,
        host: env.POSTHOG_HOST,
        sourcemaps: { enabled: true, releaseName, releaseVersion, deleteAfterUpload: true, failOnError: true },
    })];
}
