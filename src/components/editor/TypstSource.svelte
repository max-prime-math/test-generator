<script lang="ts">
  import { onMount } from 'svelte';
  import { defaultKeymap, history, historyKeymap, isolateHistory, redo } from '@codemirror/commands';
  import { bracketMatching } from '@codemirror/language';
  import { search, searchKeymap } from '@codemirror/search';
  import { Compartment, EditorState, Transaction, type SelectionRange } from '@codemirror/state';
  import { drawSelection, EditorView, keymap, lineNumbers, placeholder as emptyHint } from '@codemirror/view';
  import { vim } from '@replit/codemirror-vim';
  import { bankWorkspaces } from '../../lib/bank-workspaces.svelte';
  import { createId } from '../../lib/id';
  import { imageStore, mimeFor } from '../../lib/image-store.svelte';
  import { editorLayout } from '../../lib/editor/editor-layout.svelte';
  import { imageMarkup } from '../../lib/editor/image-references';
  import { typstHighlighting, typstLanguage } from '../../lib/editor/typst-language';

  let { value = $bindable(''), label, placeholder, rows, autofocusSource = false, imageBankId }: {
    value?: string;
    label: string;
    placeholder: string;
    rows: number;
    autofocusSource?: boolean;
    imageBankId?: string;
  } = $props();

  let host: HTMLDivElement;
  let view = $state.raw<EditorView>();
  const vimMode = new Compartment();
  const highlighting = new Compartment();
  const field = new Compartment();
  const fieldExtensions = () => [
    EditorView.contentAttributes.of({ 'aria-label': label, spellcheck: 'false', autocapitalize: 'off' }),
    emptyHint(placeholder),
  ];
  const vimExtension = vim({ status: true });
  const imageExtensions = new Map([
    ['image/png', 'png'], ['image/jpeg', 'jpg'], ['image/svg+xml', 'svg'], ['image/webp', 'webp'], ['image/gif', 'gif'],
  ]);
  const pendingPastes = new Set<{ range: SelectionRange; selectionChanged: boolean }>();
  let pasteQueue = Promise.resolve();
  let pasteMessage = $state('');

  function pastePictures(event: ClipboardEvent, instance: EditorView): boolean {
    const clipboard = event.clipboardData;
    const files = Array.from(clipboard?.files ?? []);
    const images = (files.length ? files : Array.from(clipboard?.items ?? []).map(item => item.getAsFile()))
      .filter((file): file is File => Boolean(file?.type.startsWith('image/')));
    if (!images.length) return false;
    const pictures = images.flatMap(file => {
      const ext = imageExtensions.get(file.type);
      return ext ? [{ file, ext }] : [];
    });
    if (pictures.length !== images.length) {
      pasteMessage = 'Paste a PNG, JPEG, SVG, WebP, or GIF picture.';
      return true;
    }

    const activeBankId = bankWorkspaces.activeBankId;
    const targetBankId = imageBankId || activeBankId;
    const paste = { range: instance.state.selection.main, selectionChanged: false };
    pendingPastes.add(paste);
    pasteMessage = 'Pasting picture…';
    pasteQueue = pasteQueue.then(async () => {
      try {
        const names: string[] = [];
        for (const { file, ext } of pictures) {
          const bytes = new Uint8Array(await file.arrayBuffer());
          if (!pendingPastes.has(paste)) return;
          if (bankWorkspaces.switching || bankWorkspaces.activeBankId !== activeBankId) {
            throw new Error('The active bank changed. Paste the picture again.');
          }
          if (paste.selectionChanged) throw new Error('The text at the paste location changed. Paste the picture again.');
          const name = `clipboard-${createId()}`;
          if (targetBankId === activeBankId) await imageStore.put(name, bytes, ext);
          else await bankWorkspaces.putDormantImage(targetBankId, { name, bytes, ext, mime: mimeFor(ext), size: bytes.byteLength });
          names.push(name);
        }
        if (!pendingPastes.has(paste)) return;
        if (bankWorkspaces.switching || bankWorkspaces.activeBankId !== activeBankId) {
          throw new Error('The active bank changed. Paste the picture again.');
        }
        if (paste.selectionChanged) throw new Error('The text at the paste location changed. Paste the picture again.');
        const { from, to } = paste.range;
        const markup = `\n\n${names.map(name => imageMarkup(name)).join('\n\n')}\n\n`;
        const stillAtPaste = instance.hasFocus && instance.state.selection.main.eq(paste.range);
        instance.dispatch({
          changes: { from, to, insert: markup },
          selection: stillAtPaste ? { anchor: from + markup.length } : undefined,
          scrollIntoView: stillAtPaste,
          annotations: isolateHistory.of('full'),
          userEvent: 'input.paste',
        });
      } catch (error) {
        if (pendingPastes.has(paste)) pasteMessage = `Could not paste the picture. ${error instanceof Error ? error.message : String(error)}`;
      } finally {
        pendingPastes.delete(paste);
        if (!pendingPastes.size && pasteMessage === 'Pasting picture…') pasteMessage = '';
      }
    });
    return true;
  }

  onMount(() => {
    const text = value ?? '';
    const instance = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: text,
        selection: { anchor: editorLayout.vim ? 0 : text.length },
        extensions: [
          vimMode.of(editorLayout.vim ? vimExtension : []),
          highlighting.of(editorLayout.syntaxHighlighting ? typstHighlighting : []),
          field.of(fieldExtensions()),
          typstLanguage,
          history({
            // Keep commands such as commenting and inserting a graph distinct from typing.
            joinToEvent: (transaction, adjacent) => adjacent && Boolean(transaction.annotation(Transaction.userEvent)),
          }),
          drawSelection(), bracketMatching(), lineNumbers(), search(),
          EditorView.lineWrapping,
          EditorView.domEventHandlers({ paste: pastePictures }),
          keymap.of([{ key: 'Mod-Shift-z', run: redo }, ...searchKeymap, ...defaultKeymap, ...historyKeymap]),
          EditorView.updateListener.of(update => {
            if (update.docChanged) {
              for (const paste of pendingPastes) {
                if (!paste.range.empty && update.changes.touchesRange(paste.range.from, paste.range.to)) paste.selectionChanged = true;
                paste.range = paste.range.map(update.changes, 1);
              }
              const text = update.state.doc.toString();
              if (text !== value) value = text;
            }
          }),
        ],
      }),
    });
    view = instance;
    if (autofocusSource) instance.focus();
    return () => {
      pendingPastes.clear();
      instance.destroy();
    };
  });

  $effect(() => {
    const next = value ?? '';
    if (view && next !== view.state.doc.toString()) {
      for (const paste of pendingPastes) paste.selectionChanged = true;
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: next },
        annotations: Transaction.addToHistory.of(false),
      });
    }
  });

  $effect(() => {
    const mode = editorLayout.vim ? vimExtension : [];
    const style = editorLayout.syntaxHighlighting ? typstHighlighting : [];
    const attributes = fieldExtensions();
    view?.dispatch({ effects: [vimMode.reconfigure(mode), highlighting.reconfigure(style), field.reconfigure(attributes)] });
  });

  export function focusAt(line?: number, column = 1) {
    if (!view) return;
    if (line !== undefined) {
      const sourceLine = view.state.doc.line(Math.min(Math.max(1, line), view.state.doc.lines));
      view.dispatch({ selection: { anchor: Math.min(sourceLine.to, sourceLine.from + column - 1) }, scrollIntoView: true });
    }
    view.focus();
  }

  export function insert(text: string) {
    if (!view) return;
    view.dispatch(view.state.replaceSelection(text));
    view.focus();
  }
</script>

<div class="source" bind:this={host} style:--source-rows={rows}></div>
{#if pasteMessage}<p class="paste-status" role="status">{pasteMessage}</p>{/if}

<style>
  .source {
    /* Keep CodeMirror panels above the source text and inside the field's stacking context. */
    isolation: isolate;
    min-width: 0;
    min-height: calc(var(--source-rows) * 1.5em + 1rem);
    display: flex;
    overflow: auto;
    resize: vertical;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: var(--bg-input);
    color: var(--text);
    font: var(--editor-text-size, 14px)/1.5 ui-monospace, monospace;
  }
  .source:focus-within { border-color: var(--focus); }
  .paste-status { font-size: 12px; color: var(--text-2); }
  .source :global(.cm-editor) { flex: 1; min-width: 0; }
  .source :global(.cm-editor.cm-focused) { outline: none; }
  .source :global(.cm-scroller) { font-family: inherit; line-height: inherit; }
  .source :global(.cm-content) { padding-block: .5rem; caret-color: var(--text); }
  .source :global(.cm-line) { padding-inline: .55rem; }
  .source :global(.cm-gutters) { background: var(--bg-2); color: var(--text-2); border-color: var(--border); }
  .source :global(.cm-placeholder) { color: var(--text-2); }
  .source :global(.cm-panels) { background: var(--bg); color: var(--text); border-color: var(--border); }
  .source :global(.cm-button) { background: var(--bg-2); color: var(--text); border-color: var(--border); }
  .source :global(.cm-textfield) { background: var(--bg-input); color: var(--text); border-color: var(--border); }
  .source :global(.cm-editor .cm-fat-cursor) { background: var(--focus); color: var(--primary-text); }
  .source :global(.cm-editor:not(.cm-focused) .cm-fat-cursor) { visibility: hidden; }
  .source :global(.cm-editor .cm-selectionBackground) { background: color-mix(in srgb, var(--primary) 25%, var(--bg)); }
  .source :global(.cm-editor.cm-focused .cm-matchingBracket) {
    background-color: color-mix(in srgb, var(--primary) 24%, var(--bg));
    box-shadow: inset 0 -2px var(--primary);
  }
  .source :global(.cm-editor.cm-focused .cm-nonmatchingBracket) {
    background-color: color-mix(in srgb, var(--danger) 24%, var(--bg));
    text-decoration: underline wavy var(--danger);
    text-underline-offset: 0.18em;
  }
</style>
