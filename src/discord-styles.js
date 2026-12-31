// Constructed stylesheets cannot cross Document boundaries (Document PiP).
// Keep normal Lit rendering intact; use literal shadow styles only in the adopted document.
const names = ['discord-messages', 'discord-message', 'discord-system-message', 'discord-author-info', 'discord-verified-author-tag', 'discord-mention'];
const prepared = new WeakSet();
function inlineStyles(element, root) {
  if (root.querySelector('style[data-mr-discord]')) return;
  const style = element.ownerDocument.createElement('style');
  style.dataset.mrDiscord = '';
  style.textContent = (element.constructor.elementStyles ?? []).map(value => value.cssText ?? [...value.cssRules].map(rule => rule.cssText).join('\n')).join('\n');
  root.adoptedStyleSheets = [];
  root.prepend(style);
}
export function prepareDiscordStyles() {
  for (const name of names) {
    const constructor = customElements.get(name);
    if (!constructor || prepared.has(constructor)) continue;
    prepared.add(constructor);
    const original = constructor.prototype.createRenderRoot;
    constructor.prototype.createRenderRoot = function () {
      const root = this.ownerDocument === document
        ? original.call(this)
        : this.shadowRoot ?? this.attachShadow(this.constructor.shadowRootOptions ?? { mode: 'open' });
      if (this.ownerDocument !== document) inlineStyles(this, root);
      // Skyra uses rem-sized icons inside mentions whose text inherits a smaller font.
      // Keep every icon type on the surrounding text's scale and baseline.
      if (name === 'discord-mention' && !root.querySelector('style[data-mr-mention]')) {
        const style = this.ownerDocument.createElement('style');
        style.dataset.mrMention = '';
        style.textContent = `
          :host(.mr-discord-component[data-active="true"]:not([type="role"][color])) { color:#fff; background-color:hsl(235 85.6% 64.7%); }
          :host(.mr-discord-component[data-navigate="false"]) { cursor:inherit; }
          svg.discord-mention-icon { width:1em; height:1em; margin-right:.2em; margin-bottom:0; vertical-align:-.15em; }
          :host(.mr-discord-component[type="role"][color]) { background-color:var(--mr-role-tint)!important; }
          :host(.mr-discord-component[type="role"][color]:hover), :host(.mr-discord-component[type="role"][color][data-active="true"]) { background-color:var(--mr-role-hover-tint)!important; }
        `;
        root.prepend(style);
      }
      if (name === 'discord-message' && !root.querySelector('style[data-mr-message]')) {
        const style = this.ownerDocument.createElement('style');
        style.dataset.mrMessage = '';
        style.textContent = `
          time.discord-message-body-only-indent { flex:0 0 56px; width:56px; box-sizing:border-box; white-space:nowrap; text-align:center; font-variant-numeric:tabular-nums; margin-left:0; display:flex; align-items:center; justify-content:center; height:1.44rem; line-height:1.44rem; font-size:11px; overflow:hidden; text-overflow:ellipsis; }
          :host time.discord-message-timestamp { color:var(--mr-chat-muted,#8e9297); }
          time.discord-message-timestamp-hover::before { content:attr(datetime); visibility:hidden; }
          :host(:hover) time.discord-message-timestamp-hover::before,
          :host([data-selected]) time.discord-message-timestamp-hover::before { visibility:visible; }
          div.discord-message-inner-center { align-items:flex-start; }
          div.discord-message-content { min-width:0; }
        `;
        root.prepend(style);
      }
      if (name === 'discord-system-message' && !root.querySelector('style[data-mr-event]')) {
        const style = this.ownerDocument.createElement('style');
        style.dataset.mrEvent = '';
        style.textContent = `
          :host(.mr-chat-event) { padding:0 var(--mr-chat-padding,.75rem)!important; margin:0; }
          div.discord-message-icon { flex:0 0 40px; min-width:40px; margin-right:16px; }
          div.discord-message-icon svg { color:var(--mr-event-color); }
          div.discord-message-icon svg path[fill]:not([fill="none"]) { fill:var(--mr-event-color); }
          div.discord-message-content { min-width:0; overflow-wrap:anywhere; }
        `;
        root.prepend(style);
      }
      this.renderOptions.renderBefore ??= root.firstChild;
      return root;
    };
  }
}
export function synchronizeDiscordStyles(root) {
  for (const element of root.querySelectorAll(names.join(','))) {
    if (!element.shadowRoot) continue;
    if (element.ownerDocument !== document) inlineStyles(element, element.shadowRoot);
    synchronizeDiscordStyles(element.shadowRoot);
  }
}
