import type { CaptureResult, PostHog } from "posthog-js";
import posthog from "posthog-js";
import { watch } from "vue";
import { configureFrontendDiagnostics, diagnosticException } from "./diagnostics.ts";

interface PortalTelemetryOptions {
    portal: string;
    version: string;
    applicationUrl: string;
    development: boolean;
    token?: string;
    apiHost?: string;
    session: () => { authenticated: boolean; consent: boolean; userId?: string | null };
}

const diagnosticProperties = new Set([
    "frontend_diagnostic_id",
    "portal",
    "portal_version",
    "classification",
    "occurred_at",
    "$exception_list",
    "$exception_level",
    "$exception_fingerprint",
    "$exception_source",
    "distinct_id",
    "$device_id",
    "$user_id",
    "$anon_distinct_id",
    "$session_id",
    "$window_id",
    "$is_identified",
    "$process_person_profile",
    "token",
    "$lib",
    "$lib_version",
    "$os",
    "$os_version",
    "$browser",
    "$browser_version",
    "$device_type",
    "$timezone",
    "$timezone_offset",
    "$browser_language",
    "$browser_language_prefix",
]);

/** A single, consent-gated error pipeline. PostHog autocapture must not bypass provenance checks. */
type TelemetryClient = Pick<PostHog, "init" | "captureException" | "identify" | "reset" | "opt_in_capturing" | "opt_out_capturing">;

export function installPortalTelemetry(options: PortalTelemetryOptions, client: TelemetryClient = posthog): () => void {
    let initialized = false;
    let identity: string | undefined;
    const reportingSession = (): { kind: "enabled"; userId: string } | { kind: "disabled" } => {
        const session = options.session();
        return session.authenticated && session.consent && session.userId
            ? { kind: "enabled", userId: session.userId }
            : { kind: "disabled" };
    };
    const permitted = () => reportingSession().kind === "enabled";
    const beforeSend = (event: CaptureResult | null): CaptureResult | null => {
        if (!event || !permitted())
            return null;
        // Allow diagnostic/SDK fields explicitly: new SDK URL or person properties must not leak.
        const sanitized = { ...event, properties: Object.fromEntries(Object.entries(event.properties).filter(([key]) => diagnosticProperties.has(key))) };
        delete sanitized.$set;
        delete sanitized.$set_once;
        return sanitized;
    };
    configureFrontendDiagnostics({
        ...options,
        canReport: () => initialized && permitted(),
        report: record => client.captureException(diagnosticException(record), {
            frontend_diagnostic_id: record.id,
            portal: record.portal,
            portal_version: record.version,
            classification: record.classification,
            occurred_at: record.timestamp,
        }),
    });
    if (!options.token || !options.apiHost) {
        if (options.development)
            console.error("VITE_POSTHOG_TOKEN and VITE_POSTHOG_HOST are required for PostHog error reports; missing configuration disables reporting.");
        return () => {};
    }
    const stop = watch(reportingSession, (session) => {
        try {
            if (session.kind === "disabled") {
                if (initialized) {
                    client.opt_out_capturing();
                    client.reset();
                    identity = undefined;
                }
                return;
            }
            const userId = session.userId;
            if (!initialized) {
                client.init(options.token!, {
                    api_host: options.apiHost!,
                    defaults: "2026-08-30",
                    persistence: "memory",
                    bootstrap: { distinctID: userId, isIdentifiedID: true },
                    opt_out_capturing_by_default: true,
                    capture_exceptions: false,
                    autocapture: false,
                    capture_pageview: false,
                    capture_pageleave: false,
                    capture_dead_clicks: false,
                    capture_performance: false,
                    disable_session_recording: true,
                    disable_surveys: true,
                    advanced_disable_flags: true,
                    before_send: beforeSend,
                });
                initialized = true;
            }
            else if (identity !== userId) {
                client.reset();
            }
            client.opt_in_capturing({ captureEventName: false });
            if (identity !== userId)
                client.identify(userId);
            identity = userId;
        }
        catch { /* Analytics must never interrupt portal work. */ }
    }, { immediate: true, flush: "sync" });
    return () => {
        stop();
        if (initialized) {
            initialized = false;
            client.opt_out_capturing();
            client.reset();
        }
    };
}
