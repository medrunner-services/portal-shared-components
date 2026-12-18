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
      if (this.ownerDocument === document) return original.call(this);
      const root = this.shadowRoot ?? this.attachShadow(this.constructor.shadowRootOptions ?? { mode: 'open' });
      inlineStyles(this, root);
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
