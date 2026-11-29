<script lang="ts">
  import { onMount } from 'svelte';
  import { defaultKeymap, history, historyKeymap, redo } from '@codemirror/commands';
  import { bracketMatching } from '@codemirror/language';
  import { search, searchKeymap } from '@codemirror/search';
  import { Compartment, EditorState, Transaction } from '@codemirror/state';
  import { drawSelection, EditorView, keymap, lineNumbers, placeholder as emptyHint } from '@codemirror/view';
  import { vim } from '@replit/codemirror-vim';
  import { editorLayout } from '../../lib/editor/editor-layout.svelte';
  import { typstHighlighting, typstLanguage } from '../../lib/editor/typst-language';

  let { value = $bindable(''), label, placeholder, rows, autofocusSource = false }: {
    value?: string;
    label: string;
    placeholder: string;
    rows: number;
    autofocusSource?: boolean;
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
          keymap.of([{ key: 'Mod-Shift-z', run: redo }, ...searchKeymap, ...defaultKeymap, ...historyKeymap]),
          EditorView.updateListener.of(update => {
            if (update.docChanged) {
              const text = update.state.doc.toString();
              if (text !== value) value = text;
            }
          }),
        ],
      }),
    });
    view = instance;
    if (autofocusSource) instance.focus();
    return () => instance.destroy();
  });

  $effect(() => {
    const next = value ?? '';
    if (view && next !== view.state.doc.toString()) {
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

<style>
  .source {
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
  .source :global(.cm-editor .cm-selectionBackground) { background: color-mix(in srgb, var(--primary) 25%, var(--bg)); }
</style>
