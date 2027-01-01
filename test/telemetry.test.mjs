import assert from 'node:assert/strict';
import test from 'node:test';
import { reactive } from 'vue';
import { configureFrontendDiagnostics, presentFailure } from '../src/diagnostics.ts';
import { installPortalTelemetry } from '../src/telemetry.ts';

function fixture(overrides = {}) {
    const calls = [];
    const transport = Object.fromEntries(['init', 'reset', 'identify', 'opt_in_capturing', 'opt_out_capturing', 'captureException'].map(method => [method, (...args) => calls.push({ method, args })]));
    const session = reactive({ authenticated: false, consent: false, userId: 'internal-id' });
    const stop = installPortalTelemetry({ portal: 'client', version: 'test', applicationUrl: 'https://portal.example/assets/index.js', development: false,
        token: 'public-project-token', apiHost: 'https://eu.i.posthog.com', session: () => session, ...overrides }, transport);
    return { calls, session, stop };
}

test('no initialization or reporting without both authentication and consent; revocation resets identity', () => {
    const { calls, session, stop } = fixture();
    presentFailure(new Error('private'), 'Friendly');
    assert.equal(calls.length, 0);
    session.authenticated = true;
    assert.equal(calls.length, 0);
    session.consent = true;
    assert.equal(calls.filter(call => call.method === 'init').length, 1);
    const config = calls.find(call => call.method === 'init').args[1];
    assert.equal(config.capture_exceptions, false);
    assert.equal(config.autocapture, false);
    assert.equal(config.disable_session_recording, true);
    assert.equal(config.capture_pageview, false);
    assert.equal(config.api_host, 'https://eu.i.posthog.com');
    assert.equal(calls.find(call => call.method === 'identify').args[0], 'internal-id');
    const error = new Error('private-token-marker');
    error.stack = 'Error: private-token-marker\n    at render (https://portal.example/assets/page.js:12:8)';
    const shown = presentFailure(error, 'Friendly');
    presentFailure(error, 'Same occurrence');
    const reports = calls.filter(call => call.method === 'captureException');
    assert.equal(reports.length, 1);
    assert.equal(reports[0].args[1].frontend_diagnostic_id, shown.diagnostic.id);
    assert.match(reports[0].args[0].stack, /page.js:12:8/);
    assert.doesNotMatch(reports[0].args[0].stack, /private-token-marker/);
    const event = { event: '$exception', properties: { $current_url: 'https://portal.example/auth?code=secret', $referrer: 'secret', $title: 'user name', $session_entry_url: 'private-auth-marker', future_sdk_url: 'private-auth-marker', $set: { email: 'secret' }, frontend_diagnostic_id: shown.diagnostic.id }, $set: { email: 'secret' } };
    const sanitized = config.before_send(event);
    assert.doesNotMatch(JSON.stringify(sanitized), /secret|user name|private-auth-marker/);
    session.consent = false;
    assert.equal(config.before_send({ event: '$exception', properties: {} }), null);
    assert.ok(calls.some(call => call.method === 'opt_out_capturing'));
    assert.equal(calls.at(-1).method, 'reset');
    presentFailure(new Error('after opt-out'), 'Friendly');
    assert.equal(calls.filter(call => call.method === 'captureException').length, 1);
    stop();
});

test('missing config and failed SDK initialization do not break portal diagnostics', () => {
    const { calls, session, stop } = fixture({ token: undefined });
    session.authenticated = true; session.consent = true;
    assert.equal(presentFailure(new Error('private'), 'Friendly').diagnostic.kind, 'frontend');
    assert.equal(calls.length, 0); stop();
    let attempted = false;
    const transport = { init() { attempted = true; throw new Error('blocked'); } };
    const dispose = installPortalTelemetry({ portal: 'staff', version: 'test', applicationUrl: 'https://portal.example/assets/index.js', development: false,
        token: 'public', apiHost: 'https://eu.i.posthog.com', session: () => ({ authenticated: true, consent: true, userId: 'internal-id' }) }, transport);
    assert.equal(presentFailure(new Error('private'), 'Friendly').diagnostic.kind, 'frontend');
    assert.equal(attempted, true);
    dispose();
    configureFrontendDiagnostics({ portal: 'test', version: 'test' });
});
