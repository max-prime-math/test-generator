import { HighlightStyle, StreamLanguage, syntaxHighlighting } from '@codemirror/language';
import { tags } from '@lezer/highlight';

interface TypstState {
  comments: number;
  math: boolean;
  rawFence: string;
}

const language = StreamLanguage.define<TypstState>({
  name: 'Typst',
  startState: () => ({ comments: 0, math: false, rawFence: '' }),
  languageData: { commentTokens: { line: '//', block: { open: '/*', close: '*/' } } },
  token(stream, state) {
    if (state.rawFence) {
      if (stream.match(/`+/)) {
        if (stream.current() === state.rawFence) state.rawFence = '';
      } else {
        stream.eatWhile(/[^`]/);
      }
      return 'monospace';
    }
    if (state.comments || stream.match('/*')) {
      if (!state.comments) state.comments = 1;
      while (state.comments && !stream.eol()) {
        if (stream.match('/*')) state.comments++;
        else if (stream.match('*/')) state.comments--;
        else stream.next();
      }
      return 'comment';
    }
    if (stream.match(/https?:\/\/[^\s\]<>]+/)) return 'link';
    if (stream.match('//')) {
      stream.skipToEnd();
      return 'comment';
    }
    if (stream.match(/\\./)) return 'escape';
    if (stream.match(/`+/)) {
      state.rawFence = stream.current();
      return 'monospace';
    }
    if (stream.eat('$')) {
      state.math = !state.math;
      return 'atom';
    }
    if (stream.match(/"(?:[^"\\]|\\.)*"/)) return 'string';
    if (stream.match(/#[\p{L}_][\p{L}\p{N}_.-]*/u)) return 'keyword';
    if (!state.math && stream.sol() && stream.match(/\s*=+\s+/)) {
      stream.skipToEnd();
      return 'heading';
    }
    if (!stream.eatWhile(/[^$\/h\\`"#]/)) stream.next();
    return state.math ? 'atom' : null;
  },
});

export const typstLanguage = language;
export const typstHighlighting = syntaxHighlighting(HighlightStyle.define([
  { tag: tags.atom, color: 'color-mix(in srgb, var(--primary) 75%, var(--text))' },
  { tag: [tags.keyword, tags.heading], color: 'color-mix(in srgb, var(--primary) 70%, var(--text))', fontWeight: '600' },
  { tag: tags.comment, color: 'var(--text-2)', fontStyle: 'italic' },
  { tag: [tags.string, tags.monospace, tags.escape], color: 'color-mix(in srgb, var(--danger) 65%, var(--text))' },
  { tag: tags.link, textDecoration: 'underline' },
]));
