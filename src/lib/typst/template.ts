import type { EquationLayout, Narrative, Question, TestConfig } from '../types.ts';
import { documentFontRules } from './document-fonts.ts';
import { formatBody, formatQuestionParts, questionPointValue, stemOf } from '../question-format.ts';
import { resolveQuestionNarrative } from '../narrative-utils.ts';
import { autoImports } from './auto-imports.ts';
import { narrativeBreaks, testContentItems } from '../test-narratives.ts';
import { repairFrozenImageReferences } from '../frozen-image-references.ts';
import { previewQuestionHref } from './preview-links.ts';

/** Escape plain-text config values for use in Typst markup mode. */
function esc(s: string): string {
  return s
    .replace(/\\/g, '\\\\')
    .replace(/#/g, '\\#')
    .replace(/\$/g, '\\$')
    .replace(/@/g, '\\@');
}

interface BodySegment {
  text: string;
  kind: 'markup' | 'code' | 'math';
}

/** Keywords that put Typst into code mode without an immediate bracket. */
const CODE_KEYWORDS = [
  'let', 'set', 'show', 'import', 'include',
  'if', 'else', 'for', 'while', 'context', 'return',
];

const KEYWORD_MARKER = new RegExp(`^#(?:${CODE_KEYWORDS.join('|')})(?![A-Za-z0-9_-])`);

/**
 * Find multiline Typst code and math so only markup receives automatic line breaks.
 */
function splitBodySegments(text: string): BodySegment[] {
  const segments: BodySegment[] = [];
  let markupStart = 0;
  let index = 0;

  while (index < text.length) {
    const marker = text[index];
    if (marker === '\\') { index += 2; continue; }
    if (marker !== '#' && marker !== '$') { index += 1; continue; }

    const kind = marker === '$' ? 'math' : 'code';
    let end = -1;
    if (kind === 'math') {
      end = scanEquation(text, index);
    } else if (KEYWORD_MARKER.test(text.slice(index))) {
      // A keyword statement can continue past its first bracket, as in `#let f(x) = …`.
      end = scanCodeStatement(text, index);
    } else {
      let open: '{' | '(' = '{';
      let bodyStart = -1;
      if (text[index + 1] === '{') {
        open = '{';
        bodyStart = index + 2;
      } else {
        const call = /^#[A-Za-z_][A-Za-z0-9_.-]*\(/.exec(text.slice(index));
        if (call) {
          open = '(';
          bodyStart = index + call[0].length;
        }
      }
      if (bodyStart < 0) { index += 1; continue; }
      end = scanCodeRegion(text, bodyStart, open);
    }
    if (end < 0) { index += 1; continue; }
    // Only regions that actually span lines need protecting; keeping the rest
    // as markup preserves the original line-break behaviour exactly.
    if (!text.slice(index, end).includes('\n')) { index = end; continue; }

    if (markupStart < index) segments.push({ text: text.slice(markupStart, index), kind: 'markup' });
    segments.push({ text: text.slice(index, end), kind });
    markupStart = end;
    index = end;
  }

  if (markupStart < text.length) segments.push({ text: text.slice(markupStart), kind: 'markup' });
  return segments;
}

/** Find the closing dollar while skipping escapes, quoted math text, and comments. */
function scanEquation(text: string, start: number): number {
  const tokens = /\\[\s\S]|"(?:\\[\s\S]|[^"\\])*"|\/\/[^\n]*|\/\*[\s\S]*?\*\/|\$/g;
  tokens.lastIndex = start + 1;
  for (let token = tokens.exec(text); token; token = tokens.exec(text)) {
    if (token[0] === '$') return tokens.lastIndex;
  }
  return -1;
}

const CLOSING_BRACKET: Record<string, string> = { '{': '}', '(': ')', '[': ']' };

/**
 * Index just past the bracket closing a code region opened at `start`, or -1
 * when the brackets never balance. Strings and comments are skipped whole.
 */
function scanCodeRegion(text: string, start: number, open: '{' | '('): number {
  const expected = [CLOSING_BRACKET[open]];
  let index = start;

  while (index < text.length && expected.length > 0) {
    const char = text[index];

    if (char === '"') {
      index += 1;
      while (index < text.length && text[index] !== '"') index += text[index] === '\\' ? 2 : 1;
      index += 1;
    } else if (char === '/' && text[index + 1] === '/') {
      const newline = text.indexOf('\n', index);
      index = newline < 0 ? text.length : newline;
    } else if (char === '/' && text[index + 1] === '*') {
      const closing = text.indexOf('*/', index + 2);
      index = closing < 0 ? text.length : closing + 2;
    } else if (CLOSING_BRACKET[char]) {
      expected.push(CLOSING_BRACKET[char]);
      index += 1;
    } else if (char === '}' || char === ')' || char === ']') {
      if (expected.at(-1) !== char) return -1;
      expected.pop();
      index += 1;
    } else {
      index += 1;
    }
  }

  return expected.length === 0 ? index : -1;
}

/**
 * Index just past a keyword statement starting at `start`. The statement ends
 * at the first line break reached outside any bracket, so a binding whose value
 * spans lines — `#let f(..) = grid(\n … \n)` — is kept whole. The terminating
 * newline is consumed so no line break is emitted against the statement.
 */
function scanCodeStatement(text: string, start: number): number {
  const stack: string[] = [];
  let index = start;

  while (index < text.length) {
    const char = text[index];

    if (char === '"') {
      index += 1;
      while (index < text.length && text[index] !== '"') index += text[index] === '\\' ? 2 : 1;
      index += 1;
    } else if (char === '/' && text[index + 1] === '/') {
      const newline = text.indexOf('\n', index);
      if (newline < 0) return text.length;
      index = newline;
    } else if (char === '/' && text[index + 1] === '*') {
      const closing = text.indexOf('*/', index + 2);
      index = closing < 0 ? text.length : closing + 2;
    } else if (CLOSING_BRACKET[char]) {
      stack.push(CLOSING_BRACKET[char]);
      index += 1;
    } else if (char === '}' || char === ')' || char === ']') {
      if (stack.at(-1) !== char) return -1;
      stack.pop();
      index += 1;
    } else if (char === '\n' && stack.length === 0) {
      return index + 1;
    } else {
      index += 1;
    }
  }

  return stack.length === 0 ? text.length : -1;
}

/** Turn authored single newlines into explicit Typst line breaks. */
function breakMarkupLines(markup: string): string {
  return markup
    .split(/\n{2,}/)
    .map((para) => para.replace(/\n/g, '\\\n'))
    .join('\n\n');
}

function processBody(body: string): string {
  const text = body.trim().replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const segments = splitBodySegments(text);

  return segments
    .map((segment, position) => {
      if (segment.kind !== 'markup') return segment.text;
      let markup = breakMarkupLines(segment.text);
      // A line break directly against a code block would render as a stray
      // blank line, and `\` is invalid immediately before code.
      if (segments[position + 1]?.kind === 'code') markup = markup.replace(/\\\n$/, '\n');
      return markup;
    })
    .join('')
    .trim();
}

function shouldAppendGraphTypst(body: string, graphTypst?: string): boolean {
  const graph = graphTypst?.trim();
  if (!graph) return false;
  return !(/Recovered graph/i.test(graph) && /Recovered graph/i.test(body));
}

function normalizeParts(parts?: Question['parts']): Question['parts'] | undefined {
  if (!parts) return undefined;
  return {
    stem: processBody(parts.stem),
    pointsMode: parts.pointsMode,
    layout: parts.layout,
    columns: parts.columns,
    items: parts.items.map((part) => ({
      label: part.label,
      body: processBody(part.body),
      hidden: part.hidden,
      points: part.points,
      parts: part.parts ? normalizeParts(part.parts) : undefined,
    })),
  };
}

/**
 * The correct answer letter for a question, respecting choice scrambling.
 * Falls back to legacy behaviour where q.solution held a bare letter.
 */
function effectiveAnswer(q: Question, config: TestConfig): string {
  const override = config.choiceOverrides?.[q.id]?.solution;
  if (override) return override;
  if (q.answer) return q.answer;
  // Backward compat: old questions stored the letter directly in solution
  if (q.solution && /^[A-Ea-e]$/.test(q.solution.trim())) return q.solution.trim().toUpperCase();
  return '';
}

function isMCQ(q: Question, config: TestConfig): boolean {
  return (q.choices != null && Object.keys(q.choices).length >= 2) || !!effectiveAnswer(q, config);
}

export function hasMcqAnswers(questions: Question[], config: TestConfig): boolean {
  return questions.some(question => Boolean(effectiveAnswer(question, config)));
}

/** Where a multiple-choice question landed in the compiled test, read back for the answer key. */
export interface McqPosition { num: string; ans: string; page: number; y: number }
export const MCQ_POSITION_SELECTOR = '<tg-mcq-pos>';
const MCQ_POSITIONS_QUERY = 'query(<tg-mcq-pos>).map(m => m.value)';

function typstStr(s: string): string {
  return `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

function previewQuestionLink(content: string, id: string, scope: EquationScope, label: string, enabled: boolean): string {
  return enabled ? `#link(${typstStr(previewQuestionHref(id, scope, label))})[${content}]` : content;
}

/**
 * Each MCQ records its page and height, so the key can give one row per page and
 * the answer strip can sit each answer level with its question.
 */
const MCQ_MARK_DEFS = `#let tg-mark(num, ans) = context [#metadata((num: num, ans: ans, page: here().page(), y: here().position().y / 1pt))<tg-mcq-pos>]
#let tg-box = context box(width: 2.25em, height: 2.25em, stroke: 0.6pt + text.fill)
#let tg-box-space = box(width: 2.25em)`;

function mcqMark(label: string, q: Question, config: TestConfig): string {
  const answer = isMCQ(q, config) ? effectiveAnswer(q, config) : '';
  return answer ? `#tg-mark(${typstStr(label)}, ${typstStr(answer.toUpperCase())})` : '';
}

/** One row per test page when positions are known, otherwise rows of eight. */
const MCQ_KEY_DEFS = `#let tg-mcq-key(items, max-columns: none, links: (:)) = {
  let paged = items.len() > 0 and items.all(i => "page" in i)
  let rows = if paged { items.map(i => i.page).dedup().map(p => items.filter(i => i.page == p)) } else { items.chunks(8) }
  if max-columns != none { rows = rows.fold((), (all, row) => all + row.chunks(max-columns)) }
  let cols = calc.max(1, ..rows.map(r => r.len()))
  let col = if cols > 9 { 1fr } else { auto }
  let cells = rows.map(r => {
    let lead = if paged { (text(size: 0.8em, fill: gray)[p.#r.at(0).page],) } else { () }
    lead + r.map(i => {
      let answer = [*#i.num.* #i.ans]
      let url = links.at(i.num, default: none)
      if url == none { answer } else { link(url, answer) }
    }) + ([],) * (cols - r.len())
  }).flatten()
  grid(columns: (if paged { (auto,) } else { () }) + (col,) * cols, column-gutter: if max-columns == none { 1.5em } else { 0.75em }, row-gutter: 0.4em, ..cells)
}
#let tg-answer-strip(items, margin-left, margin-top) = {
  let pages = items.map(i => i.page).dedup()
  let column = 0.75in
  align(right, text(size: 0.8em, fill: gray)[Answer strip: hold behind the test with column p.~N showing beside page N.])
  for (k, p) in pages.enumerate() {
    let dx = 0.2in - margin-left + k * column
    place(top + left, dx: dx, dy: 0.15in - margin-top, text(size: 0.8em, fill: gray)[p.#p])
    for i in items.filter(i => i.page == p) {
      place(top + left, dx: dx, dy: i.y * 1pt - margin-top, [*#i.num.* #i.ans])
    }
  }
  place(top + left, dx: 0.2in - margin-left + pages.len() * column - 0.15in, dy: -margin-top,
    line(length: page.height, angle: 90deg, stroke: (paint: gray, thickness: 0.4pt, dash: "dashed")))
}
#let tg-answer-strips(groups, margin-left, margin-top) = context {
  let total-columns = calc.max(1, groups.fold(0, (total, group) => total + group.items.map(i => i.page).dedup().len()))
  let column = calc.min(0.75in, (page.width - 0.4in) / total-columns)
  align(right, text(size: 0.8em, fill: gray)[Answer strips: hold behind the matching test version.])
  for (group-index, group) in groups.enumerate() {
    let pages = group.items.map(i => i.page).dedup()
    let preceding-columns = groups.slice(0, group-index).fold(0, (total, prior) => total + prior.items.map(i => i.page).dedup().len())
    let offset = preceding-columns * column
    place(top + left, dx: 0.2in - margin-left + offset, dy: 0.05in - margin-top,
      [#metadata((label: group.label, column: preceding-columns))<tg-answer-strip-version>#text(size: 0.72em)[*Version #group.label*]])
    for (k, p) in pages.enumerate() {
      let dx = 0.2in - margin-left + offset + k * column
      place(top + left, dx: dx, dy: 0.28in - margin-top, text(size: 0.72em, fill: gray)[p.#p])
      for i in group.items.filter(i => i.page == p) {
        place(top + left, dx: dx, dy: i.y * 1pt - margin-top, text(size: 0.85em)[*#i.num.* #i.ans])
      }
    }
    place(top + left, dx: 0.2in - margin-left + offset + pages.len() * column - 0.15in, dy: -margin-top,
      line(length: page.height, angle: 90deg, stroke: (paint: gray, thickness: 0.4pt, dash: "dashed")))
  }
}`;

function mcqPositionsLiteral(positions: McqPosition[]): string {
  const items = positions.map((p) => `(num: ${typstStr(p.num)}, ans: ${typstStr(p.ans)}, page: ${Math.trunc(p.page)}, y: ${Number(p.y) || 0})`);
  return `(${items.join(', ')}${items.length === 1 ? ',' : ''})`;
}

function isBonusQuestion(q: Question, config: TestConfig): boolean {
  return config.bonusQuestionIds?.includes(q.id) ?? false;
}

/** Mark value of a test: bonus questions are extra credit, so they are excluded. */
export function pointsTotal(questions: Question[], config: TestConfig): number {
  return questions
    .filter((q) => !isBonusQuestion(q, config))
    .reduce((sum, q) => sum + questionPointValue(q), 0);
}

function formatPoints(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Math.round(value * 100) / 100);
}

/**
 * The printed total, with `{total}` replaced by the number. Text without the
 * token gets the number appended, and no text at all prints the number alone.
 */
function combineTotal(text: string, number: string): string {
  if (!text) return number;
  return text.includes('{total}') ? text.replaceAll('{total}', number) : `${text} ${number}`;
}

function pointsTotalLabel(config: TestConfig, total: number): string {
  return combineTotal(esc(config.pointsTotalText?.trim() ?? ''), formatPoints(total));
}

/** The same label as plain text, for showing the wording in the builder. */
export function pointsTotalPreview(config: TestConfig, total: number): string {
  return combineTotal(config.pointsTotalText?.trim() ?? '', formatPoints(total));
}

function pointLabel(q: Question, config: TestConfig): string {
  const points = questionPointValue(q);
  const base = `${formatPoints(points)} ${points === 1 ? 'pt' : 'pts'}`;
  return isBonusQuestion(q, config) ? `Bonus, out of ${base}` : base;
}

/** A numbered item on the test: one question, or questions sharing a lead, lettered a), b), …. */
export interface TestItem {
  number: number;
  questions: Question[];
  /** The shared instruction or narrative (Typst markup), printed once; set when two or more questions share it. */
  lead?: string;
}

/** The text a question shares with its neighbours: its Generate instruction, or else its narrative. */
export function questionLead(q: Question, narrativeList: Narrative[] = []): string | null {
  const instructions = q.taskGroup?.instructions.trim();
  if (instructions) return instructions;
  return resolveQuestionNarrative(q, narrativeList)?.body.trim() || null;
}

/**
 * Consecutive questions with the same instruction or narrative form one numbered item, which
 * states it once and letters the questions — whatever the questions are or where they came from
 * (e.g. Easy, Medium, and Hard sections of one outcome). A question on its own prints as usual.
 */
export function groupTestItems(questions: Question[], narrativeList: Narrative[] = [], start = 1, breakAfter: ReadonlySet<string> = new Set()): TestItem[] {
  const runs: Array<{ key: string | null; lead: string | null; questions: Question[] }> = [];
  for (const q of questions) {
    const lead = questionLead(q, narrativeList);
    const key = lead ? lead.replace(/\s+/g, ' ') : null;
    const last = runs.at(-1);
    if (key && last?.key === key && !breakAfter.has(last.questions.at(-1)!.id)) last.questions.push(q);
    else runs.push({ key, lead, questions: [q] });
  }
  return runs.map((run, i) => ({
    number: start + i,
    questions: run.questions,
    ...(run.lead && run.questions.length > 1 ? { lead: run.lead } : {}),
  }));
}

/** a, b, …, z, aa, ab, … */
export function taskLetter(index: number): string {
  let n = index + 1;
  let out = '';
  while (n > 0) { n -= 1; out = String.fromCharCode(97 + (n % 26)) + out; n = Math.floor(n / 26); }
  return out;
}

/** Printed labels by question id, e.g. "3" or "4b", in test order. */
export function questionLabels(questions: Question[], config: TestConfig, narrativeList: Narrative[] = []): Map<string, string> {
  const labels = new Map<string, string>();
  for (const item of groupTestItems(sortQuestions(questions, config, narrativeList), narrativeList, config.startNumber ?? 1, narrativeBreaks(config))) {
    item.questions.forEach((q, i) => labels.set(q.id, item.lead ? `${item.number}${taskLetter(i)}` : String(item.number)));
  }
  return labels;
}

/**
 * What prints after a grouped question's letter: its body without the group's shared
 * lead-in, and without the full stop after a lone expression ("a) 6³", not "a) 6³.").
 */
export function taskItemBody(body: string, strip?: string, stripEnd?: string): string {
  const trimmed = body.trim();
  const start = strip ?? '';
  const end = stripEnd?.trim() ? stripEnd.trimEnd() : '';
  if ((!start && !end) || !trimmed.startsWith(start) || !trimmed.endsWith(end) || trimmed.length < start.length + end.length) return body;
  return trimmed.slice(start.length, trimmed.length - end.length).trim().replace(/^(\$[^$]+\$)\.$/, '$1');
}

/** A lettered question without the lead its item states once. */
function taskItemQuestion(q: Question): Question {
  return q.taskGroup ? { ...q, body: taskItemBody(q.body, q.taskGroup.strip, q.taskGroup.stripEnd) } : q;
}

/** Questions per row: a Generate section's setting, otherwise one. */
function taskColumns(q: Question, config: TestConfig): number {
  const pageMaximum = (config.pageColumns ?? 1) === 2 ? 2 : 4;
  return q.taskGroup ? Math.max(1, Math.min(pageMaximum, Math.round(q.taskGroup.columns) || 1)) : 1;
}

/**
 * Stable-sort: MCQs first, then FRQs, preserving relative order within each group.
 * Questions sharing a lead move as a unit, which counts as multiple choice when all its questions are.
 * Only applied when config.mcqFirst is true.
 */
export function sortQuestions(qs: Question[], config: TestConfig, narrativeList: Narrative[] = []): Question[] {
  if (!config.mcqFirst) return qs;
  const units = groupTestItems(qs, narrativeList, 1, narrativeBreaks(config)).map((item) => item.questions);
  const unitIsMcq = (unit: Question[]) => unit.every((q) => isMCQ(q, config));
  return [...units.filter(unitIsMcq), ...units.filter((unit) => !unitIsMcq(unit))].flat();
}

/** Render the full Typst body for a question, applying choice overrides if set. */
function renderBody(
  q: Question,
  config: TestConfig,
  options: { narratives?: Narrative[]; includeNarrative?: boolean } = {},
): string {
  const override = config.choiceOverrides?.[q.id];
  const choices  = override?.choices ?? q.choices;
  const parts = q.parts;
  const resolvedNarrative = resolveQuestionNarrative(q, options.narratives ?? []);
  const hasNarrative = Boolean(resolvedNarrative?.body.trim());
  let content = '';
  if (parts?.items.length) {
    const normalized = normalizeParts(parts);
    if (normalized) content = formatQuestionParts({ body: q.body, parts: normalized }, !hasNarrative, { showPoints: config.showPoints });
  } else {
    content = processBody(q.body);
  }

  if (options.includeNarrative !== false && resolvedNarrative?.body.trim()) {
    const narrative = processBody(resolvedNarrative.body);
    content = content ? `${narrative}\n\n${content}` : narrative;
  }

  const graphTypst = q.graphTypst?.trim();
  if (shouldAppendGraphTypst(content, graphTypst)) {
    content = content ? `${content}\n\n${graphTypst}` : graphTypst ?? '';
  }

  if (!choices || Object.keys(choices).length < 2) return content;
  // q.choices present means body is stem-only; absent means body may have an embedded grid.
  const stem = q.choices != null ? content : processBody(stemOf(content));
  const columns = config.mcqChoiceColumnOverrides?.[q.id] ?? config.mcqChoiceColumns;
  return formatBody(stem, choices, {
    maxColumns: columns === 'auto' ? undefined : columns,
  });
}

/** Written explanation for a question (never a bare letter). */
function verboseSolution(q: Question): string {
  const s = q.solution?.trim() ?? '';
  // Single-letter solutions are legacy answer storage — not an explanation
  return /^[A-Ea-e]$/.test(s) ? '' : s;
}

/**
 * The page setting for page numbers at the bottom of each page. Outside is the right on odd
 * (front) pages and the left on even (back) pages, as in a double-sided booklet; inside is the reverse.
 */
export function pageNumberFooter(config: Pick<TestConfig, 'pageNumbers'>): string {
  const placement = config.pageNumbers ?? 'none';
  if (placement === 'none') return '';
  if (placement === 'centre') return '\n  footer: context align(center, counter(page).display("1")),';
  const [odd, even] = placement === 'outside' ? ['right', 'left'] : ['left', 'right'];
  return `\n  footer: context align(if calc.odd(here().page()) { ${odd} } else { ${even} }, counter(page).display("1")),`;
}

/** Optional Typst page arguments controlled by the physical test layout. */
function pageLayoutArguments(config: Pick<TestConfig, 'orientation' | 'pageColumns' | 'columnRule' | 'marginIn'>): string {
  const orientation = config.orientation === 'landscape' ? '\n  flipped: true,' : '';
  const divider = (config.pageColumns ?? 1) === 2 && config.columnRule === true
    ? `\n  background: context layout(size => align(center + horizon, line(length: size.height - ${config.marginIn * 2}in, angle: 90deg, stroke: 0.5pt + luma(180)))),`
    : '';
  return `${orientation}${divider}`;
}

/** Keep the fleqn indent on wide text, with a small inset inside narrow columns. */
const DISPLAY_MATH_INSET = 'if size.width < 5in { 0.5em } else { 1in }';
const DISPLAY_MATH_ALIGN = '#show math.equation.where(block: true): set align(left)\n';
export function displayMathRules(config: Pick<TestConfig, 'flushLeftMath'>): string {
  if (config.flushLeftMath === false) return '';
  return `${DISPLAY_MATH_ALIGN}#show math.equation.where(block: true): it => layout(size => pad(left: ${DISPLAY_MATH_INSET}, it))
`;
}

export const EQUATION_LAYOUT_SELECTOR = '<tg-equation-layout>';
export const SMALL_EQUATION_SCALE_PERCENT = 60;
export type EquationScope = 'question' | 'solution';
export interface EquationLayoutTarget { id: string; scope: EquationScope }
export interface EquationLayoutMeasurement extends EquationLayoutTarget { scale: number | null }

interface DisplayMathLayout {
  flushLeft: boolean;
  checkOverflow: boolean;
}

/** Runs in the equation's container, including inside nested question grids. */
const EQUATION_LAYOUT_DEFINITION = `#let tg-display-equation(it, indent: false, shrink: false, report: none) = context layout(size => {
  let inset = if indent { (${DISPLAY_MATH_INSET}).to-absolute() } else { 0pt }
  let available = size.width - inset
  let width = measure(box(it)).width
  let overflowing = width > available + 0.1pt
  let fit = if shrink and overflowing and available > 0pt { available / width } else { 1 }
  if overflowing and report != none { report(if fit < 1 { fit } else { none }) }
  pad(left: inset, if fit < 1 { scale(x: fit * 100%, y: fit * 100%, reflow: true, it) } else { it })
})
`;

function usesEquationRules(overrides: Record<string, EquationLayout> | undefined, checkOverflow: boolean) {
  return checkOverflow || Object.values(overrides ?? {}).some(mode => mode === 'reclaim-indent' || mode === 'shrink');
}

function scopedDisplayMath(body: string, id: string, scope: EquationScope, mode: EquationLayout | undefined, math?: DisplayMathLayout): string {
  if (!math) return body;
  const align = math.flushLeft ? DISPLAY_MATH_ALIGN : '';
  if (!math.checkOverflow && mode !== 'shrink') {
    return (mode === 'reclaim-indent' ? align : displayMathRules({ flushLeftMath: math.flushLeft })) + body;
  }
  const indent = math.flushLeft && mode !== 'reclaim-indent';
  const report = math.checkOverflow
    ? `, report: fit => [#metadata((id: ${typstStr(id)}, scope: "${scope}", scale: fit))${EQUATION_LAYOUT_SELECTOR}]`
    : '';
  return `${align}#show math.equation.where(block: true): it => tg-display-equation(it, indent: ${indent}, shrink: ${mode === 'shrink'}${report})
${body}`;
}

interface ColumnRun { fullWidth: boolean; parts: string[] }

function appendColumnPart(runs: ColumnRun[], part: string, fullWidth = false) {
  const run = runs.at(-1);
  if (run?.fullWidth === fullWidth) run.parts.push(part);
  else runs.push({ fullWidth, parts: [part] });
}

function renderColumnRuns(runs: ColumnRun[], twoColumns: boolean, gutter: string) {
  return runs.map(({ fullWidth, parts }) => {
    const body = parts.join('\n\n');
    return twoColumns && !fullWidth ? `#columns(2, gutter: ${gutter})[\n${body}\n]` : body;
  }).join('\n\n');
}

export function generatePreamble(config: TestConfig, total: number | null = null): string {
  const title        = esc(config.title || 'Math Test');
  const subtitle     = config.subtitle ? esc(config.subtitle) : '';
  const instructions = esc(config.instructions);
  const margin       = `${config.marginIn}in`;

  const showTotal = config.showPointsTotal && total !== null;
  const totalLabel = showTotal ? pointsTotalLabel(config, total) : '';
  const headerTotal = showTotal && config.pointsTotalPlacement === 'header' ? ` #h(1em) ${totalLabel}` : '';
  const instructionsTotal = showTotal && config.pointsTotalPlacement === 'instructions'
    ? `\n\n${totalLabel}`
    : '';

  const leftText = (subtitle ? `${title}: ${subtitle}` : title) + headerTotal;
  const nameLine = config.showDate
    ? `${leftText} #h(1fr) Name: #underline[#h(2in)] #h(1em) Date: #underline[#h(1.5in)]`
    : `${leftText} #h(1fr) Name: #underline[#h(2in)]`;
  const header = `${nameLine}
#context line(length: 100%, stroke: 0.5pt + text.fill)
${instructions}${instructionsTotal}`;
  const visibleHeader = (config.pageColumns ?? 1) === 2 && config.columnRule === true
    ? `#context block(width: 100%, fill: if page.fill == none or page.fill == auto { white } else { page.fill }, inset: 0pt)[
${header}
]`
    : header;

  return `#set page(
  paper: "${config.paper}",
  margin: (top: ${margin}, bottom: ${margin}, left: ${margin}, right: ${margin}),${pageLayoutArguments(config)}${pageNumberFooter(config)}
)
${documentFontRules(config.documentFont, config.fontSize)}
#set par(justify: false)
${displayMathRules(config)}
${visibleHeader}`;
}

export function fillsAnswerSpace(config: TestConfig, id: string): boolean {
  return config.pageBreakAfter[id]?.vfill === true
    || (config.answerSpaceFill === true && config.answerSpaceOverrides[id] === undefined);
}

export function defaultAnswerSpace(config: TestConfig): number {
  return config.answerSpaceFill ? config.answerSpaceFillMinimum ?? 0 : config.answerSpace;
}

export function questionAnswerSpace(config: TestConfig, id: string): number {
  return config.answerSpaceOverrides[id] ?? defaultAnswerSpace(config);
}

function fixedAnswerSpace(config: TestConfig, id: string): string {
  const space = questionAnswerSpace(config, id);
  return space === 0 && fillsAnswerSpace(config, id) ? '' : `\n  #v(${space}cm)`;
}

function questionBlock(config: TestConfig): string {
  return config.keepQuestionsTogether ? '#tg-keep-question' : '#block(width: 100%)';
}

// Layout supplies the full region dimensions, even when we're partway down
// a column. Leave oversized questions breakable so their content stays visible.
function questionLayoutDefinition(config: TestConfig): string {
  return config.keepQuestionsTogether ? `
#let tg-keep-question(body) = context layout(size => {
  let height = measure(block(width: size.width, body)).height
  block(width: 100%, breakable: height > size.height, body)
})` : '';
}

export function generateIndividual(config: TestConfig, questions: Question[], narrativeList: Narrative[] = []): string[] {
  questions = questions.map(repairFrozenImageReferences);
  const individualConfig = { ...config, pageColumns: 1 as const, columnRule: false };
  const preamble = config.customPreamble !== undefined
    ? config.customPreamble
    : generatePreamble(individualConfig, pointsTotal(questions, config));

  return questions.map((q, i) => {
    const num     = (config.startNumber ?? 1) + i;
    const body    = renderBody(q, individualConfig, { narratives: narrativeList });
    const label   = pointLabel(q, config);
    const ptsText = config.showPoints
      ? (config.pointsBold ? `*(${label})* ` : `(${label}) `)
      : '';

    return `${preamble}${questionLayoutDefinition(config)}

#v(0.8em)

${questionBlock(config)}[
  #grid(
    columns: (auto, 1fr),
    column-gutter: 0.5em,
    align: top,
    [*${num}.*], [${ptsText}${body}],
  )${fixedAnswerSpace(config, q.id)}
]${fillsAnswerSpace(config, q.id) ? '\n#v(1fr)' : ''}`;
  });
}

/**
 * `questions` are in test order. `positions` is Typst code for the MCQ positions:
 * a live query when the test is in the same document, or values read back from
 * the compiled test. Without positions the key falls back to rows of eight.
 */
function answerKeyItems(questions: Question[], config: TestConfig, narrativeList: Narrative[]) {
  const labels = questionLabels(questions, { ...config, mcqFirst: false }, narrativeList);
  return questions.map((q, i) => ({
    id: q.id,
    num: labels.get(q.id) ?? String(i + 1),
    mc: isMCQ(q, config),
    answer: effectiveAnswer(q, config),
    explanation: verboseSolution(q),
  }));
}

function buildAnswerKeyBody(questions: Question[], config: TestConfig, narrativeList: Narrative[] = [], positions: string | null = null, math?: DisplayMathLayout, linkQuestions = false): string {
  const items = answerKeyItems(questions, config, narrativeList);

  const mcItems = items.filter(item => item.mc && item.answer);
  const runs: ColumnRun[] = [];

  // Compact MCQ grid — only question number + correct letter, one row per test page
  if (mcItems.length) {
    const items = positions ?? `(${mcItems.map(item => `(num: ${typstStr(item.num)}, ans: ${typstStr(item.answer.toUpperCase())})`).join(', ')},)`;
    const links = linkQuestions
      ? `, links: (${mcItems.map(({ id, num }) => `${typstStr(num)}: ${typstStr(previewQuestionHref(id, 'solution', num))}`).join(', ')},)`
      : '';
    appendColumnPart(runs, `*Multiple Choice Key*\n#v(0.3em)\n#context tg-mcq-key(${items}${config.answerKeyColumns === 2 ? ", max-columns: 3" : ""}${links})`);
  }

  // Verbose solutions — FRQs always; MCQs only if mcqFullSolutions is on
  appendSolutions(runs, items, config, math, linkQuestions);
  if (!runs.length) return '';
  const strip = config.answerStrip && mcItems.length && positions
    ? `\n\n#pagebreak()\n#context tg-answer-strip(${positions}, ${config.marginIn}in, ${config.marginIn}in)`
    : '';
  return `${MCQ_KEY_DEFS}${solutionLayoutDefinition(config)}\n\n${renderColumnRuns(runs, config.answerKeyColumns === 2, '1.5em')}${strip}`;
}

function appendSolutions(runs: ColumnRun[], items: ReturnType<typeof answerKeyItems>, config: TestConfig, math?: DisplayMathLayout, linkQuestions = false) {
  const solutions = items.filter(item => item.explanation && (!item.mc || config.mcqFullSolutions));
  for (const [index, item] of solutions.entries()) {
    const mode = config.solutionEquationLayoutOverrides?.[item.id];
    const fullWidth = config.answerKeyColumns === 2 && mode === 'full-width';
    const content = scopedDisplayMath(`*${item.num}.* ${item.explanation}`, item.id, 'solution', mode, math);
    // Contain each solution's show rules even when keep-together is off.
    const solution = config.keepSolutionsTogether ? `#tg-solution[${content}]` : math ? `#[${content}]` : content;
    const heading = index === 0 ? `${runs.length ? '#v(0.6em)\n\n' : ''}*Solutions*\n#v(0.3em)\n` : '';
    appendColumnPart(runs, heading + previewQuestionLink(solution, item.id, 'solution', item.num, linkQuestions), fullWidth);
  }
}

function solutionMathLayout(config: TestConfig, checkOverflow = false, flushLeft = config.flushLeftMath !== false): DisplayMathLayout | undefined {
  return config.answerKeyColumns === 2 && usesEquationRules(config.solutionEquationLayoutOverrides, checkOverflow)
    ? { flushLeft, checkOverflow }
    : undefined;
}

function solutionLayoutDefinition(config: TestConfig): string {
  // Measure at the actual column width; oversized solutions must remain breakable.
  return config.keepSolutionsTogether ? `
#let tg-solution(body) = context layout(size => {
  let height = measure(block(width: size.width, body)).height
  let oversized = if page.height == auto { true } else { height > page.height - ${config.marginIn * 2}in }
  block(width: 100%, breakable: oversized, body)
})` : '';
}

function answerKeyHeader(config: TestConfig, heading?: string): string {
  const testName = [config.title?.trim() || 'Math Test', config.subtitle?.trim()].filter(Boolean).join(': ');
  return `#strong(${typstStr(heading ?? `${testName} — Answer Key`)})\n#v(0.3em)\n#context line(length: 100%, stroke: 0.5pt + text.fill)\n#v(0.6em)`;
}

/**
 * The answer key as its own document. It cannot see the test's pages, so `positions`
 * (read back from the compiled test) supply the per-page key rows and the answer strip.
 */
export function generateAnswerKeyPage(
  config: TestConfig,
  questions: Question[],
  narrativeList: Narrative[] = [],
  positions: McqPosition[] | null = null,
  options: { heading?: string } = {},
): string | null {
  questions = questions.map(repairFrozenImageReferences);
  const math = solutionMathLayout(config);
  const body = buildAnswerKeyBody(sortQuestions(questions, config, narrativeList), config, narrativeList,
    positions?.length ? mcqPositionsLiteral(positions) : null, math);
  if (!body) return null;

  const margin = `${config.marginIn}in`;
  const header = answerKeyHeader(config, options.heading);

  return `#set page(
  paper: "${config.paper}",
  margin: (top: ${margin}, bottom: ${margin}, left: ${margin}, right: ${margin}),${pageLayoutArguments({ ...config, pageColumns: 1, columnRule: false })}${pageNumberFooter(config)}
)
${documentFontRules(config.documentFont, config.fontSize)}
#set par(justify: false)
${math ? EQUATION_LAYOUT_DEFINITION : displayMathRules(config)}
${header}

${body}`;
}

export interface AnswerKeyVersion {
  label: string;
  config: TestConfig;
  positions?: McqPosition[] | null;
}

/** One class-set key: a labeled MCQ list per version, shared solutions, and one page of strips. */
export function generateVersionedAnswerKeyPage(
  versions: AnswerKeyVersion[],
  questions: Question[],
  narrativeList: Narrative[] = [],
  includeKey = true,
): string | null {
  if (!versions.length) return null;
  if (includeKey) questions = questions.map(repairFrozenImageReferences);
  const baseConfig = versions[0].config;
  const keySections: string[] = [];
  const stripGroups: string[] = [];

  for (const version of versions) {
    const positions = version.positions?.length ? mcqPositionsLiteral(version.positions) : null;
    if (baseConfig.answerStrip && positions) stripGroups.push(`(label: ${typstStr(version.label)}, items: ${positions})`);
    if (!includeKey) continue;
    const sorted = sortQuestions(questions, version.config, narrativeList);
    const items = answerKeyItems(sorted, version.config, narrativeList);
    const mcItems = items.filter(item => item.mc && item.answer);
    if (mcItems.length) {
      const keyItems = positions ?? `(${mcItems.map(item => `(num: ${typstStr(item.num)}, ans: ${typstStr(item.answer.toUpperCase())})`).join(', ')},)`;
      keySections.push(`*Version ${esc(version.label)}*\n#v(0.25em)\n#context tg-mcq-key(${keyItems}${baseConfig.answerKeyColumns === 2 ? ', max-columns: 3' : ''})`);
    }
  }

  const sharedItems = includeKey ? answerKeyItems(sortQuestions(questions, baseConfig, narrativeList), baseConfig, narrativeList) : [];
  const math = solutionMathLayout(baseConfig);
  const runs: ColumnRun[] = [];
  if (keySections.length) {
    appendColumnPart(runs, `*Multiple Choice Keys*\n#v(0.35em)\n${keySections.join('\n\n#v(0.55em)\n\n')}`);
  }
  appendSolutions(runs, sharedItems, baseConfig, math);
  if (!runs.length && !stripGroups.length) return null;
  const body = renderColumnRuns(runs, baseConfig.answerKeyColumns === 2, '1.5em');
  const strips = stripGroups.length
    ? `${body ? '\n\n#pagebreak()\n' : ''}#context tg-answer-strips((${stripGroups.join(', ')},), ${baseConfig.marginIn}in, ${baseConfig.marginIn}in)`
    : '';
  const margin = `${baseConfig.marginIn}in`;
  const header = body ? answerKeyHeader(baseConfig) : '';

  return `#set page(
  paper: "${baseConfig.paper}",
  margin: (top: ${margin}, bottom: ${margin}, left: ${margin}, right: ${margin}),${pageLayoutArguments({ ...baseConfig, pageColumns: 1, columnRule: false })}${pageNumberFooter(baseConfig)}
)
${documentFontRules(baseConfig.documentFont, baseConfig.fontSize)}
#set par(justify: false)
${math ? EQUATION_LAYOUT_DEFINITION : displayMathRules(baseConfig)}
${header}

${MCQ_KEY_DEFS}${solutionLayoutDefinition(baseConfig)}

${body}${strips}`;
}

/** A physical blank page inherits the paper size and orientation from the test. */
export const DUPLEX_BLANK_PAGE = '#pagebreak()\n#page(margin: 0pt, header: none, footer: none, background: none, foreground: none, numbering: none, fill: none)[]';

function generateAnswerKey(config: TestConfig, questions: Question[], narrativeList: Narrative[], padForDuplex: boolean, math?: DisplayMathLayout, restoreRules = '', linkQuestions = false): string {
  const body = buildAnswerKeyBody(questions, config, narrativeList, MCQ_POSITIONS_QUERY, math, linkQuestions);
  if (!body) return '';

  return `${padForDuplex ? DUPLEX_BLANK_PAGE : '#pagebreak()'}
#set page(background: none)
${restoreRules}${answerKeyHeader(config)}

${body}`;
}

/**
 * Questions sharing a lead: the number and the lead once, then each question lettered and
 * placed across its columns, row by row. Questions from Generate sections with different
 * column settings each get their own rows, lettering on from one to the next. Each question keeps its own answer
 * space; the item's points print once, as a total.
 */
function renderTaskGroup(
  item: TestItem,
  config: TestConfig,
  narrativeList: Narrative[],
  pointsText: (label: string) => string,
  boxes = false,
  math?: DisplayMathLayout,
  linkQuestions = false,
): string {
  const total = item.questions.reduce((sum, q) => sum + questionPointValue(q), 0);
  const rows: Array<{ columns: number; cells: string[] }> = [];
  item.questions.forEach((q, i) => {
    const body = renderBody(taskItemQuestion(q), config, { narratives: narrativeList, includeNarrative: false });
    const bonus = isBonusQuestion(q, config) ? '_(Bonus)_ ' : '';
    const label = `${item.number}${taskLetter(i)}`;
    const mark = mcqMark(label, q, config);
    const box = boxes && isMCQ(q, config) ? '[#tg-box], ' : '';
    const mode = config.equationLayoutOverrides?.[q.id];
    const content = scopedDisplayMath(bonus + body, q.id, 'question', mode, math);
    const cellBody = `#grid(columns: (${box ? 'auto, ' : ''}auto, 1fr), column-gutter: 0.4em, align: top, ${box}[${mark}${taskLetter(i)})], [${content}])${fixedAnswerSpace(config, q.id)}`;
    const cell = `  [${previewQuestionLink(cellBody, q.id, 'question', label, linkQuestions)}]`;
    const columns = config.pageColumns === 2 && mode === 'full-width' ? 1 : taskColumns(q, config);
    const last = rows.at(-1);
    // Questions flow on in one grid; a change in columns starts the next.
    if (last && last.columns === columns) last.cells.push(cell);
    else rows.push({ columns, cells: [cell] });
  });
  const grids = rows.map(({ columns, cells }) => `  #pad(left: 1.2em)[#grid(
    columns: (${Array(columns).fill('1fr').join(', ')}${columns === 1 ? ',' : ''}),
    column-gutter: 1.2em,
    row-gutter: 0.7em,
    align: top,
${cells.join(',\n')},
  )]`).join('\n  #v(0.7em)\n');
  const lead = item.questions[0];
  const leadContent = pointsText(`${formatPoints(total)} ${total === 1 ? 'pt' : 'pts'}`) + processBody(item.lead ?? '');
  const heading = `#grid(
    columns: (${boxes ? 'auto, ' : ''}auto, 1fr),
    column-gutter: 0.5em,
    align: top,
    ${boxes ? '[#tg-box-space], ' : ''}[*${item.number}.*], [${scopedDisplayMath(leadContent, lead.id, 'question', config.equationLayoutOverrides?.[lead.id], math)}],
  )`;
  return `${questionBlock(config)}[
  ${previewQuestionLink(heading, lead.id, 'question', `${item.number}a`, linkQuestions)}
  #v(0.35em)
${grids}
]`;
}

function bodyTextForAnalysis(q: Question): string {
  return formatQuestionParts(q);
}

export function generateTypst(
  config: TestConfig,
  questions: Question[],
  narrativeList: Narrative[] = [],
  options: { versionLabel?: string; padBeforeAnswerKey?: boolean; checkEquationOverflow?: boolean; linkQuestions?: boolean } = {},
): string {
  questions = questions.map(repairFrozenImageReferences);
  const allBodies = questions.map((q) => {
    const narrative = resolveQuestionNarrative(q, narrativeList)?.body ?? '';
    return `${narrative} ${q.taskGroup?.instructions ?? ''} ${bodyTextForAnalysis(q)} ${q.graphTypst ?? ''} ${q.solution ?? ''} ${Object.values(q.choices ?? {}).join(' ')}`;
  }).join(' ');
  const packageImports = autoImports(`${allBodies} ${(config.customNarratives ?? []).map(n => n.body).join(' ')}`);

  const total = pointsTotal(questions, config);
  let preamble = config.customPreamble !== undefined
    ? config.customPreamble
    : packageImports + generatePreamble(config, total);

  const ordered = sortQuestions(questions, config, narrativeList);
  const twoColumns = config.pageColumns === 2;
  const standardMath = displayMathRules({});
  const flushLeft = preamble.includes(standardMath);
  const useScopedMath = config.customPreamble === undefined || flushLeft;
  const checkOverflow = options.checkEquationOverflow === true;
  const linkQuestions = options.linkQuestions === true;
  const math = useScopedMath && twoColumns && usesEquationRules(config.equationLayoutOverrides, checkOverflow)
    ? { flushLeft, checkOverflow }
    : undefined;
  const keyMath = useScopedMath && config.showAnswerKey ? solutionMathLayout(config, checkOverflow, flushLeft) : undefined;
  const moveMathRules = flushLeft && (math || keyMath);
  if (moveMathRules) preamble = preamble.replace(standardMath, '');
  // Answer boxes, with matching space before other questions so numbers stay aligned.
  const boxes = !!config.mcqAnswerBoxes && ordered.some((q) => isMCQ(q, config));

  const runs: ColumnRun[] = [];
  const pointsText = (label: string) => (config.showPoints ? (config.pointsBold ? `*(${label})* ` : `(${label}) `) : '');
  const grouped = new Map(groupTestItems(ordered, narrativeList, config.startNumber ?? 1, narrativeBreaks(config))
    .map(item => [item.questions[0].id, item]));
  for (const content of testContentItems(ordered, config)) {
    if (content.kind === 'narrative') {
      if (content.narrative.body.trim()) appendColumnPart(runs, `#block(width: 100%, breakable: true)[\n${math && moveMathRules ? standardMath : ''}${content.narrative.body}\n]`);
      continue;
    }
    const item = grouped.get(content.id);
    if (!item) continue;
    const num = item.number;
    const fullWidth = twoColumns && item.questions.some(q => config.equationLayoutOverrides?.[q.id] === 'full-width');
    let question: string;
    if (item.lead) {
      question = renderTaskGroup(item, config, narrativeList, pointsText, boxes, math, linkQuestions);
    } else {
      const q = item.questions[0];
      const body = renderBody(q, config, { narratives: narrativeList });
      const ptsText = pointsText(pointLabel(q, config));
      const box = boxes ? (isMCQ(q, config) ? '[#tg-box], ' : '[#tg-box-space], ') : '';

      const content = scopedDisplayMath(ptsText + body, q.id, 'question', config.equationLayoutOverrides?.[q.id], math);
      question = `${questionBlock(config)}[
  #grid(
    columns: (${box ? 'auto, ' : ''}auto, 1fr),
    column-gutter: 0.5em,
    align: top,
    ${box}[${mcqMark(String(num), q, config)}*${num}.*], [${content}],
  )${fixedAnswerSpace(config, q.id)}
]`;
      question = previewQuestionLink(question, q.id, 'question', String(num), linkQuestions);
    }
    if (fullWidth && config.columnRule) {
      // The column divider lives in the page background, behind the question.
      question = `#context block(width: 100%, fill: if page.fill == none or page.fill == auto { white } else { page.fill }, inset: 0pt)[
${question}
]`;
    }
    appendColumnPart(runs, question, fullWidth);
    // A numbered group shares one flexible answer area after its lettered parts.
    const layout = config.pageBreakAfter[item.questions.at(-1)!.id];
    if (item.questions.some(q => fillsAnswerSpace(config, q.id))) appendColumnPart(runs, '#v(1fr)', fullWidth);
    if (layout?.pagebreak) appendColumnPart(runs, twoColumns && !fullWidth ? '#colbreak()' : '#pagebreak()', fullWidth);
  }

  const restoreKeyMath = moveMathRules && !keyMath ? standardMath : '';
  const answerKey = config.showAnswerKey
    ? generateAnswerKey(config, ordered, narrativeList, options.padBeforeAnswerKey === true, keyMath, restoreKeyMath, linkQuestions)
    : '';
  const endTotal = config.showPointsTotal && config.pointsTotalPlacement === 'end' && ordered.length > 0
    ? `#v(0.6em)\n#align(right)[${pointsTotalLabel(config, total)}]\n`
    : '';
  if (!runs.length) appendColumnPart(runs, '_(No questions selected.)_');
  if (endTotal) appendColumnPart(runs, endTotal, runs.at(-1)?.fullWidth);
  const body = renderColumnRuns(runs, twoColumns, '0.35in');
  const laidOutBody = moveMathRules && !math ? `#[${standardMath}${body}]` : body;

  const versionLabel = options.versionLabel
    ? `\n#align(right)[*${esc(options.versionLabel)}*]\n#v(0.35em)`
    : '';

  return `${preamble}${versionLabel}
${MCQ_MARK_DEFS}${questionLayoutDefinition(config)}
${math || keyMath ? EQUATION_LAYOUT_DEFINITION : ''}

#v(0.8em)

${laidOutBody}
${answerKey}
`;
}

function escMeta(s: string): string {
  return esc(s)
    .replace(/\[/g, '\\[')
    .replace(/\]/g, '\\]')
    .replace(/\*/g, '\\*');
}

function tagValue(tags: string[], prefix: string): string {
  const match = tags.find((tag) => tag.toLowerCase().startsWith(`${prefix.toLowerCase()}:`));
  return match?.slice(match.indexOf(':') + 1).trim() ?? '';
}

function reviewTopicTags(q: Question): string[] {
  const tags = q.tags ?? [];
  const systemValues = new Set([
    'examview',
    q.classId,
    q.unitId,
    q.sectionId,
  ].filter((value): value is string => Boolean(value)).map((value) => value.toLowerCase()));

  return tags
    .map((tag) => tag.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .filter((tag) => !systemValues.has(tag.toLowerCase()))
    .filter((tag) => !/^(?:difficulty|reference):/i.test(tag))
    .filter((tag) => !/^ans=/i.test(tag));
}

function bankReviewMetadata(q: Question, config: TestConfig): string {
  const answer = effectiveAnswer(q, config) || verboseSolution(q);
  const difficulty = tagValue(q.tags ?? [], 'difficulty');
  const reference = tagValue(q.tags ?? [], 'reference');
  const topics = reviewTopicTags(q);
  const topic = topics.slice(-2).join(' | ');
  const type = q.questionType ?? '';

  const items = [
    ['ANS', answer],
    ['DIF', difficulty],
    ['REF', reference],
    ['TOP', topic],
    ['TYPE', type],
  ].filter(([, value]) => value);

  if (!items.length) return '';
  const line = items
    .map(([label, value]) => `*${label}:* ${escMeta(value)}`)
    .join(' #h(1em) ');
  return `#text(size: 8pt)[${line}]`;
}

export function generateBankReviewTypst(config: TestConfig, questions: Question[], narrativeList: Narrative[] = []): string {
  questions = questions.map(repairFrozenImageReferences);
  const allBodies = questions
    .map((q) => {
      const narrative = resolveQuestionNarrative(q, narrativeList)?.body ?? '';
      return `${narrative} ${bodyTextForAnalysis(q)} ${q.graphTypst ?? ''} ${q.solution ?? ''} ${Object.values(q.choices ?? {}).join(' ')}`;
    })
    .join(' ');
  const packageImports = autoImports(allBodies);
  const title = escMeta(config.title || 'Question Bank');
  const paper = config.paper || 'us-letter';
  const margin = `${config.marginIn}in`;
  const reviewConfig: TestConfig = {
    ...config,
    pageColumns: 1,
    columnRule: false,
    mcqFirst: false,
    showPoints: false,
    answerSpace: 0,
    showAnswerKey: false,
  };

  const questionBlocks = questions.map((q, i) => {
    const body = renderBody(q, reviewConfig, { narratives: narrativeList });
    const metadata = bankReviewMetadata(q, reviewConfig);
    const metadataBlock = metadata ? `\n  #v(0.15em)\n  #pad(left: 1.6em)[${metadata}]` : '';

    return `#block(width: 100%)[
  #grid(
    columns: (auto, 1fr),
    column-gutter: 0.45em,
    align: top,
    [*${i + 1}.*], [${body}],
  )${metadataBlock}
]`;
  }).join('\n\n#v(0.45em)\n\n');

  return `${packageImports}#set page(
  paper: "${paper}",
  margin: (top: ${margin}, bottom: ${margin}, left: ${margin}, right: ${margin}),${pageLayoutArguments({ ...config, pageColumns: 1, columnRule: false })}
)
${documentFontRules(config.documentFont, config.fontSize)}
#set par(justify: false, leading: 0.55em)
${displayMathRules(config)}
= ${title}
#v(0.35em)
#context line(length: 100%, stroke: 0.5pt + text.fill)
#v(0.55em)

${questionBlocks || '_(No questions selected.)_'}
`;
}
