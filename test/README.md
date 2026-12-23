Run the Node regression suite from the shared-component package:

```sh
node --test test/*.test.mjs
```

For checks that need real layout, start Vite from either portal workspace:

```sh
pnpm exec vite ref/portal-shared-components --host 127.0.0.1 --port 5187
```

Open <http://127.0.0.1:5187/test/chat-scroll.html> and click **Run checks**. The page checks
new messages, prepended history, edits and removals, delayed image loading, long-message
expansion, pinned previews, resizing, short conversations, context jumps, document relocation,
event refresh continuity, and fractional scrolling. Each case mounts a fresh feed, so the suite can be rerun at different
zoom levels. The visible scrollbar also supports checking dragging, wheel and keyboard input.
Document relocation uses a same-origin frame and does not require native Document PiP support.
