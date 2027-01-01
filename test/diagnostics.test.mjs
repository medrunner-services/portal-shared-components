import assert from 'node:assert/strict';
import test from 'node:test';
import { createSSRApp } from 'vue';
import { configureFrontendDiagnostics, diagnosticException, frontendDiagnosticRecords, installDiagnosticHandling, isPortalRuntimeFailure, presentFailure, runtimeFailure } from '../src/diagnostics.ts';

const appUrl = 'https://portal.example/assets/index-123.js';
function failure(source, name = 'Error') {
    const error = new Error('private-message-marker');
    error.name = name;
    error.stack = `${name}: private-message-marker\n    at connect (${source})\n    at run (https://portal.example/assets/index-123.js:20:4)`;
    return error;
}
function setup() {
    configureFrontendDiagnostics({ portal: 'client', version: 'test', applicationUrl: appUrl });
    runtimeFailure.value = undefined;
    const listeners = new Map();
    globalThis.window = { addEventListener: (name, callback) => listeners.set(name, callback) };
    const app = createSSRApp({ render: () => null });
    installDiagnosticHandling(app, () => 'An error occurred');
    return { listeners, app };
}

test('only portal script failures may trigger the global popup', () => {
    const { listeners } = setup();
    for (const source of [
        'chrome-extension://wallet/inpage.js:9:5362',
        'moz-extension://wallet/inpage.js:9:5362',
        'safari-web-extension://wallet/inpage.js:9:5362',
        'https://external.example/inpage.js:9:5362',
        'https://portal.example/inpage.js:9:5362',
        'blob:https://portal.example/wallet:9:5362',
    ]) {
        let prevented = false;
        const reason = failure(source);
        listeners.get('unhandledrejection')({ reason, preventDefault() { prevented = true; } });
        assert.equal(runtimeFailure.value, undefined, source);
        assert.equal(prevented, false, source);
        listeners.get('error')({ error: reason, filename: source, preventDefault() { prevented = true; } });
        assert.equal(runtimeFailure.value, undefined, source);
        assert.equal(prevented, false, source);
    }
    let prevented = false;
    listeners.get('unhandledrejection')({ reason: 'Failed to connect to MetaMask', preventDefault() { prevented = true; } });
    assert.equal(runtimeFailure.value, undefined);
    assert.equal(prevented, false);
    listeners.get('unhandledrejection')({ reason: failure('https://portal.example/assets/chat-234.js:10:2'), preventDefault() { prevented = true; } });
    assert.equal(runtimeFailure.value.message, 'An error occurred');
    assert.equal(prevented, true);
});

test('browser frame formats, misleading messages and script error fallback', () => {
    setup();
    const extension = failure('chrome-extension://wallet/inpage.js:9:2');
    extension.stack = 'connect@moz-extension://wallet/inpage.js:9:2\nrun@https://portal.example/assets/index-123.js:20:4';
    assert.equal(isPortalRuntimeFailure(extension), false);
    extension.stack = 'Error: https://portal.example/assets/index-123.js:1:2\n    at connect (chrome-extension://wallet/inpage.js:9:2)';
    assert.equal(isPortalRuntimeFailure(extension), false);
    const firefox = failure('unused');
    firefox.stack = 'run@https://portal.example/assets/chat-234.js:10:2';
    assert.equal(isPortalRuntimeFailure(firefox), true);
    assert.equal(isPortalRuntimeFailure(undefined, 'https://portal.example/assets/index-123.js'), true);
    assert.equal(isPortalRuntimeFailure(undefined, 'chrome-extension://wallet/inpage.js'), false);
    assert.equal(isPortalRuntimeFailure(new Error('no provenance')), false);
    assert.equal(isPortalRuntimeFailure(failure('https://portal.example/assets-lookalike/inpage.js:1:2')), false);
    assert.equal(isPortalRuntimeFailure(failure('https://portal.example.attacker/assets/index-123.js:1:2')), false);
});

test('Vue catches and explicit catches keep portal failures visible', () => {
    const { app } = setup();
    app.config.errorHandler({ name: 'Error', message: 'render failed' }, { $parent: {} }, 'render');
    assert.ok(runtimeFailure.value?.diagnostic?.id);
    runtimeFailure.value = undefined;
    app.config.errorHandler(failure('chrome-extension://wallet/inpage.js:9:2'), { $parent: {} }, 'render');
    assert.equal(runtimeFailure.value, undefined);
    assert.equal(presentFailure(new Error('caught by our code'), 'Friendly').diagnostic.kind, 'frontend');
});

test('diagnostics retain bounded throw locations and cause types, with no free text or URL secrets', () => {
    setup();
    const error = failure('https://user:password@portal.example/assets/chat.js?token=secret#oauth:10:2', 'TypeError');
    error.cause = failure('https://portal.example/assets/socket.js:20:3', 'NetworkError');
    error.cause.cause = error;
    const shown = presentFailure(error, 'Friendly');
    const entry = frontendDiagnosticRecords().at(-1);
    assert.equal(entry.id, shown.diagnostic.id);
    assert.equal(entry.exception.name, 'TypeError');
    assert.equal(entry.exception.frames[0], 'https://portal.example/assets/chat.js:10:2');
    assert.equal(entry.exception.cause.name, 'NetworkError');
    assert.equal(entry.exception.cause.cause.cause, undefined);
    assert.doesNotMatch(JSON.stringify(entry), /private-message-marker|password|token|secret|oauth/);
    const exception = diagnosticException(entry);
    assert.equal(exception.name, 'TypeError');
    assert.match(exception.stack, /chat.js:10:2/);
    assert.equal(exception.cause.name, 'NetworkError');
    entry.exception.frames.push('tampered');
    assert.doesNotMatch(JSON.stringify(frontendDiagnosticRecords().at(-1)), /tampered/);
});
