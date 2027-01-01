import type { App } from "vue";
import { shallowRef, toRaw } from "vue";

export interface DiagnosticReference {
    kind: "request" | "frontend";
    id: string;
}

export interface PortalError {
    message: string;
    diagnostic?: DiagnosticReference;
}

/** Strings are reserved for ordinary local validation and existing informational messages. */
export type ErrorPresentation = string | PortalError;

export interface FrontendDiagnosticRecord {
    id: string;
    classification: string;
    portal: string;
    version: string;
    timestamp: string;
    exception?: DiagnosticException;
}

/** No exception messages, response bodies, user content or URL parameters. */
export interface DiagnosticException {
    name: string;
    frames: string[];
    cause?: DiagnosticException;
}

interface DiagnosticOptions {
    portal: string;
    version: string;
    applicationUrl?: string;
    development?: boolean;
    canReport?: () => boolean;
    report?: (record: Readonly<FrontendDiagnosticRecord>) => void;
}

let options: DiagnosticOptions = { portal: "portal", version: "unknown" };
const occurrences = new WeakMap<object, DiagnosticReference>();
const records: FrontendDiagnosticRecord[] = [];
export const runtimeFailure = shallowRef<PortalError>();

export function configureFrontendDiagnostics(configuration: DiagnosticOptions): void {
    options = configuration;
}

export function frontendDiagnosticRecords(): ReadonlyArray<Readonly<FrontendDiagnosticRecord>> {
    return structuredClone(records);
}

function record(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null;
}

/** Read stack locations, never the message/header (which may contain arbitrary text). */
function stackFrames(error: unknown): Array<string | undefined> {
    if (!record(error) || typeof error.stack !== "string")
        return [];
    return error.stack.split("\n").filter(line => /^\s*at\s|^[^@:\n]*@/.test(line)).slice(0, 20).map((line) => {
        return line.match(/(?:https?:\/\/|(?:chrome|moz|safari-web)-extension:\/\/|file:\/\/|blob:)[^\s)]+/)?.[0];
    });
}

function stackLocations(error: unknown): string[] {
    return stackFrames(error).filter((location): location is string => !!location);
}

function portalScript(location: string): boolean {
    try {
        const app = new URL(options.applicationUrl ?? window.location.href);
        const script = new URL(location.replace(/:\d+(?::\d+)?$/, ""));
        if (script.origin !== app.origin || !/^https?:$/.test(script.protocol))
            return false;
        const base = app.pathname.includes("/assets/") ? app.pathname.slice(0, app.pathname.lastIndexOf("/assets/") + 8) : "/assets/";
        return (script.pathname.startsWith(base) && /\.m?js$/.test(script.pathname))
            || (options.development === true && /^\/(?:src\/|ref\/portal-shared-components\/src\/|node_modules\/\.vite\/)/.test(script.pathname));
    }
    catch { return false; }
}

/** Unknown/global errors are not evidence of a portal failure. Explicit portal catches still work. */
export function isPortalRuntimeFailure(error: unknown, filename?: string): boolean {
    const frames = stackFrames(error);
    const source = frames.length ? frames[0] : filename;
    return !!source && portalScript(source);
}

function exceptionDetails(error: unknown, depth = 0): DiagnosticException | undefined {
    if (!record(error) || depth >= 3)
        return undefined;
    const name = typeof error.name === "string" && /^[\w.$-]{1,80}$/.test(error.name) ? error.name : "Error";
    const frames = stackLocations(error).slice(0, 12).flatMap((location) => {
        try {
            const position = location.match(/:\d+(?::\d+)?$/)?.[0] ?? "";
            const url = new URL(position ? location.slice(0, -position.length) : location);
            // File paths, extension IDs, credentials, query strings and fragments are not telemetry.
            if (!portalScript(location))
                return [];
            return [`${url.origin}${url.pathname}${position}`.slice(0, 512)];
        }
        catch { return []; }
    });
    const cause = exceptionDetails(error.cause, depth + 1);
    return { name, frames, ...(cause ? { cause } : {}) };
}

/** Keep the original error type, throw locations and cause chain without exporting free-form text. */
export function diagnosticException(record: Readonly<FrontendDiagnosticRecord>): Error {
    const restore = (details?: DiagnosticException): Error => {
        const error = new Error(details?.name ?? `${record.classification} failure`, details?.cause ? { cause: restore(details.cause) } : undefined);
        error.name = details?.name ?? "Error";
        error.stack = `${error.name}: ${error.message}\n${details?.frames.map(frame => `    at ${frame}`).join("\n") ?? ""}`;
        return error;
    };
    return restore(record.exception);
}

function identifier(value: unknown): string | undefined {
    return typeof value === "string" && /^[\x21-\x2B\x2D-\x7E]{1,256}$/.test(value) ? value : undefined;
}

function uuid(): string {
    if (globalThis.crypto?.randomUUID)
        return globalThis.crypto.randomUUID();
    const bytes = new Uint8Array(16);
    if (globalThis.crypto?.getRandomValues) {
        globalThis.crypto.getRandomValues(bytes);
    }
    else {
        bytes.forEach((_, index) => {
            bytes[index] = Math.floor(Math.random() * 256);
        });
    }
    bytes[6] = ((bytes[6] ?? 0) & 0x0F) | 0x40;
    bytes[8] = ((bytes[8] ?? 0) & 0x3F) | 0x80;
    const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function isExpectedCancellation(error: unknown): boolean {
    return record(error) && (error.kind === "cancelled" || error.name === "AbortError" || error.code === "ERR_CANCELED" || error.__v_isNavigationFailure === true);
}

/** One identity per occurrence; a custom message never changes the failure's identity. */
export function presentFailure(error: unknown, message: string): ErrorPresentation {
    if (isExpectedCancellation(error))
        return "";
    const raw = record(error) ? toRaw(error) : undefined;
    if (raw && typeof raw.message === "string" && record(raw.diagnostic)
        && (raw.diagnostic.kind === "request" || raw.diagnostic.kind === "frontend") && identifier(raw.diagnostic.id)) {
        return { message, diagnostic: { kind: raw.diagnostic.kind, id: String(raw.diagnostic.id) } };
    }
    const problem = raw && record(raw.problemDetails) ? raw.problemDetails : undefined;
    const serverId = identifier(raw?.requestId) ?? identifier(problem?.requestId);
    if (serverId)
        return { message, diagnostic: { kind: "request", id: serverId } };
    const previous = raw ? occurrences.get(raw) : undefined;
    if (previous)
        return { message, diagnostic: previous };

    const diagnostic: DiagnosticReference = { kind: "frontend", id: uuid() };
    if (raw)
        occurrences.set(raw, diagnostic);
    const classification = raw?.kind === "transport"
        ? "transport"
        : raw?.kind === "contract" || raw?.name === "ContractError"
            ? "contract"
            : raw?.kind === "http" ? "http" : "frontend";
    const entry: FrontendDiagnosticRecord = {
        id: diagnostic.id,
        classification,
        portal: options.portal,
        version: options.version,
        timestamp: new Date().toISOString(),
        exception: exceptionDetails(raw),
    };
    records.push(Object.freeze(entry));
    if (records.length > 100)
        records.shift();
    try {
        console.warn("Frontend diagnostic", entry);
    }
    catch { /* Reporting must never cause another failure. */ }
    try {
        if (options.canReport?.())
            options.report?.(entry);
    }
    catch { /* Offline/disabled reporting never removes local diagnostics. */ }
    return { message, diagnostic };
}

export function errorPresentationText(error: ErrorPresentation): string {
    return typeof error === "string" ? error : error.message;
}

export async function copyDiagnosticId(id: string): Promise<boolean> {
    try {
        await navigator.clipboard.writeText(id);
        return true;
    }
    catch { return false; }
}

/** Registers the sole runtime error boundary before async initialization. */
export function installDiagnosticHandling(app: App, message: () => string, fatal?: (error: unknown) => void, recover?: (error: unknown) => boolean): void {
    const capture = (error: unknown) => {
        if (recover?.(error))
            return;
        const presentation = presentFailure(error, message());
        if (presentation)
            runtimeFailure.value = typeof presentation === "string" ? { message: presentation } : presentation;
    };
    app.config.errorHandler = (error, instance) => {
        const source = stackFrames(error)[0];
        if (source && !portalScript(source))
            return;
        if (recover?.(error))
            return;
        capture(error);
        if (!instance || instance.$parent === null)
            fatal?.(error);
    };
    window.addEventListener("error", (event) => {
        if (!isPortalRuntimeFailure(event.error, event.filename))
            return;
        capture(event.error ?? event);
        event.preventDefault();
    });
    window.addEventListener("unhandledrejection", (event) => {
        if (!isPortalRuntimeFailure(event.reason))
            return;
        capture(event.reason);
        event.preventDefault();
    });
}

/** A Vue-independent fallback when initialization cannot mount the regular error surface. */
export function showBootstrapFailure(error: unknown, message: string, labels: { request: string; frontend: string; copy: string; copied: string; failed: string }): void {
    const presentation = presentFailure(error, message);
    if (!presentation || typeof presentation === "string")
        return;
    runtimeFailure.value = presentation;
    document.getElementById("bootstrap-diagnostic-error")?.remove();
    const container = document.createElement("div");
    container.id = "bootstrap-diagnostic-error";
    container.setAttribute("role", "alert");
    container.style.cssText = "position:fixed;inset:1rem 1rem auto;z-index:9999;padding:1rem;background:#fff1f2;color:#9f1239;border:1px solid #fda4af;border-radius:.5rem";
    const text = document.createElement("p");
    text.textContent = presentation.message;
    container.append(text);
    if (presentation.diagnostic) {
        const diagnostic = presentation.diagnostic;
        const label = diagnostic.kind === "request" ? labels.request : labels.frontend;
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = "\u2398";
        button.title = `${label}: ${diagnostic.id}`;
        button.setAttribute("aria-label", `${labels.copy} - ${label}: ${diagnostic.id}`);
        button.style.cssText = "padding:.5rem;cursor:pointer;border:1px solid currentColor;border-radius:.25rem";
        const status = document.createElement("span");
        status.setAttribute("role", "status");
        button.addEventListener("click", async () => {
            if (await copyDiagnosticId(diagnostic.id)) {
                status.textContent = labels.copied;
            }
            else {
                status.textContent = `${labels.failed} ${label}: ${diagnostic.id}`;
                status.style.userSelect = "text";
            }
        });
        container.append(button, status);
    }
    document.body.append(container);
}
