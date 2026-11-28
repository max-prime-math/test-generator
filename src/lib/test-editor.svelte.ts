import { testLibrary } from './test-library.svelte';
import { defaultTestConfig, type Question, type TestConfig, type TestType } from './types';
import { bank } from './bank.svelte';
import { narratives } from './narratives.svelte';
import { bankWorkspaces } from './bank-workspaces.svelte';
import { workspaceCatalog } from './workspace-catalog.svelte';
import { firstById, snapshotTest } from './workspace-format';
import { readTestAssets } from './test-assets';
import { imageStore } from './image-store.svelte';
import { activeHistoryGroup, JsonHistory } from './document-history.svelte';
import { createId } from './id';
import { questionPartsPointTotal } from './question-format';

const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value));

export interface TestEditorSession {
  config: TestConfig;
  testId: string | null;
  scopeId?: string;
  savedConfig: string | null;
  unnamedDraft?: TestConfig;
}

/** One editing session, shared by Build and the workspace's bank-switch actions. */
class TestEditor {
  config = $state<TestConfig>(copy(testLibrary.draft ?? defaultTestConfig()));
  testId = $state<string | null>(testLibrary.draftContext.testId);
  scopeId = testLibrary.draftContext.scopeId;
  saving = $state(false);
  transitioning = $state(false);
  error = $state('');
  recoveryError = $state('');
  unnamedDraft = $state<TestConfig | undefined>(testLibrary.draftContext.unnamedDraft);
  private baseline = $state<string | null>(testLibrary.draftContext.savedConfig);
  private bankId = bankWorkspaces.activeBankId;
  private initialized = false;
  private lastCheckpoint = '';
  private timer: ReturnType<typeof setTimeout> | undefined;
  private operation: Promise<boolean> | null = null;
  private history = new JsonHistory(100, 12 * 1024 * 1024);
  /** The optional tab workspace mirrors recovery state after each checkpoint. */
  onSessionCheckpoint: ((session: TestEditorSession) => void) | null = null;
  /** A bank switch replaces the entire editor workspace. */
  onSessionReset: (() => void) | null = null;

  /** Follow a bank switch: the incoming bank's recovery draft replaces this session. testLibrary has already switched. */
  enterBank(bankId: string) {
    clearTimeout(this.timer);
    this.bankId = bankId;
    this.config = copy(testLibrary.draft ?? this.defaults ?? defaultTestConfig());
    this.testId = testLibrary.draftContext.testId;
    this.scopeId = testLibrary.draftContext.scopeId;
    this.unnamedDraft = testLibrary.draftContext.unnamedDraft;
    this.baseline = testLibrary.draftContext.savedConfig;
    this.error = '';
    this.recoveryError = '';
    this.lastCheckpoint = '';
    const defaults = this.defaults;
    this.initialized = false;
    if (defaults) this.initialize(copy(defaults));
    else this.history.reset(JSON.stringify(this.config));
    this.onSessionReset?.();
  }
  private defaults: TestConfig | undefined;

  initialize(defaults: TestConfig) {
    this.defaults ??= copy(defaults);
    if (this.initialized) return;
    this.initialized = true;
    if (!testLibrary.draft) this.config = defaults;
    const entry = this.testId ? testLibrary.get(this.testId) : undefined;
    if (entry) {
      const saved = JSON.stringify(entry.config);
      // A clean recovered session should follow a newer library version. A
      // pending session keeps its own edits and checks for conflicts on save.
      if (JSON.stringify(this.config) === this.baseline) this.config = copy(entry.config);
      if (!this.baseline || JSON.stringify(this.config) === saved) this.baseline = saved;
    } else if (this.testId) {
      this.testId = null;
      this.baseline = null;
      this.error = 'The original test is unavailable. Your draft was recovered; use Save As to keep it.';
    }
    this.history.reset(JSON.stringify(this.config));
  }

  serializedConfig = $derived(JSON.stringify(this.config));
  get dirty() { return this.testId !== null && this.serializedConfig !== this.baseline; }

  /** The open test with edits not yet in the library, if any. */
  get editingTestId(): string | null { return this.testId && (this.dirty || this.saving) ? this.testId : null; }

  /** The library has a newer version of a test from the folder: show it if it is open and unedited here. */
  followLibrary(id: string): void {
    const entry = testLibrary.get(id);
    if (this.testId !== id || !entry || this.dirty || this.saving) return;
    this.config = copy(entry.config);
    this.baseline = JSON.stringify(entry.config);
    this.error = '';
    this.history.reset(JSON.stringify(this.config));
    this.checkpoint();
  }

  /** The open test was deleted on another computer (and not edited here): close it. */
  closeRemoved(id: string): boolean {
    if (this.testId !== id || this.dirty || this.saving) return false;
    this.testId = null;
    this.scopeId = undefined;
    this.baseline = null;
    this.config = copy(this.unnamedDraft ?? this.defaults ?? defaultTestConfig());
    this.unnamedDraft = undefined;
    this.history.reset(JSON.stringify(this.config));
    this.checkpoint();
    return true;
  }
  get status() {
    if (this.recoveryError || this.error) return 'Not saved';
    if (this.saving || this.dirty) return 'Saving…';
    return this.testId ? 'Saved locally' : 'Draft saved locally';
  }
  get canUndo(): boolean { return this.history.canUndo; }
  get canRedo(): boolean { return this.history.canRedo; }
  undo(): boolean {
    const restored = this.history.undo(JSON.stringify(this.config));
    if (!restored) return false;
    this.config = JSON.parse(restored) as TestConfig;
    this.checkpoint();
    return true;
  }
  redo(): boolean {
    const restored = this.history.redo(JSON.stringify(this.config));
    if (!restored) return false;
    this.config = JSON.parse(restored) as TestConfig;
    this.checkpoint();
    return true;
  }

  exportSession(): TestEditorSession {
    return copy({ config: this.config, testId: this.testId, scopeId: this.scopeId, savedConfig: this.baseline, unnamedDraft: this.unnamedDraft });
  }

  private applySession(value: TestEditorSession): void {
    const session = copy(value);
    const entry = session.testId ? testLibrary.get(session.testId) : undefined;
    if (session.testId && !entry) {
      session.testId = null;
      session.savedConfig = null;
      this.error = 'The original test is unavailable. This tab was recovered as an unsaved test.';
    } else {
      this.error = '';
      // A clean background tab follows a newer library copy when activated.
      if (entry && JSON.stringify(session.config) === session.savedConfig) {
        session.config = copy(entry.config);
        session.savedConfig = JSON.stringify(entry.config);
      }
    }
    clearTimeout(this.timer);
    this.config = session.config;
    this.testId = session.testId;
    this.scopeId = session.scopeId;
    this.baseline = session.savedConfig;
    this.unnamedDraft = session.unnamedDraft;
    this.recoveryError = '';
    this.lastCheckpoint = '';
    this.history.reset(JSON.stringify(this.config));
  }

  /** Initial tab recovery happens before the editor is interactive and needs no outgoing flush. */
  restoreSession(value: TestEditorSession): void {
    this.applySession(value);
  }

  /** Flush this tab and replace it with another complete editing session. */
  async swapSession(value: TestEditorSession): Promise<TestEditorSession | null> {
    if (this.transitioning) return null;
    this.transitioning = true;
    try {
      if (!await this.flush()) return null;
      const previous = this.exportSession();
      await testLibrary.activate(value.testId);
      this.applySession(value);
      return previous;
    } catch (error) {
      this.error = error instanceof Error ? error.message : String(error);
      return null;
    } finally { this.transitioning = false; }
  }

  private inOriginalBank() {
    return bankWorkspaces.activeBankId === this.bankId;
  }

  /** Identify an unnamed test while an Editor draft is open, including across reloads. */
  identifyScope(): string {
    if (!this.scopeId) {
      this.scopeId = createId('test-scope');
      this.checkpoint();
    }
    return this.scopeId;
  }

  /** Synchronous recovery write on every edit, without waiting for image I/O. */
  checkpoint() {
    if (!this.inOriginalBank()) return;
    const context = { testId: this.testId, scopeId: this.scopeId, savedConfig: this.baseline, unnamedDraft: this.unnamedDraft };
    const configJson = this.serializedConfig;
    this.history.observe(configJson, activeHistoryGroup());
    const serialized = `[${configJson},${JSON.stringify(context)}]`;
    try {
      if (serialized !== this.lastCheckpoint) {
        testLibrary.saveDraft(this.config, context);
        this.lastCheckpoint = serialized;
        this.onSessionCheckpoint?.(this.exportSession());
      }
      this.recoveryError = '';
    } catch {
      this.recoveryError = 'Your latest changes could not be stored in this browser. Keep this page open and free storage, then retry saving.';
    }
    clearTimeout(this.timer);
    if (this.dirty && !this.error) this.timer = setTimeout(() => void this.flush(), 500);
  }

  private assertUnchanged(id: string, expected: string | null) {
    const entry = testLibrary.get(id);
    if (!entry) throw new Error('This test was deleted. Use Save As to keep your changes in a new test.');
    if (JSON.stringify(entry.config) !== expected) {
      throw new Error('This test changed elsewhere. Your edits are kept in the recovery draft. Use Save As to keep a separate copy.');
    }
  }

  private async capture(config: TestConfig, sourceId: string | null, name: string) {
    const source = sourceId ? await testLibrary.read(sourceId) : undefined;
    // Capture the content BEFORE yielding: navigation or bank edits must not
    // change which questions an in-flight save freezes. The test's own copies
    // (generated, or edited for this test) come first.
    const previous = source ?? (testLibrary.activeContent?.id === sourceId ? testLibrary.activeContent.content : undefined);
    const questionPool = firstById([...(config.ownQuestions ?? []), ...(previous?.questionSnapshots ?? []), ...workspaceCatalog.questions, ...bank.questions]);
    const questions = copy(config.selectedIds.flatMap(id => questionPool.get(id) ?? []));
    const narrativeIds = new Set(questions.map(question => question.narrativeId));
    const narrativeContent = copy([...firstById([...(previous?.narrativeSnapshots ?? []), ...narratives.narratives]).values()]
      .filter(narrative => narrativeIds.has(narrative.id)));
    const images = await readTestAssets(questions, narrativeContent, config);
    const captured = snapshotTest({ ...source, id: sourceId ?? 'draft', name, config,
      classId: source?.classId ?? null, unitId: source?.unitId ?? null, testType: source?.testType ?? null,
      createdAt: source?.createdAt ?? Date.now(), updatedAt: Date.now(),
      questionSnapshots: undefined, narrativeSnapshots: undefined,
    }, { questions, narratives: narrativeContent, images, customClasses: [], savedTests: [] });
    if (!this.inOriginalBank()) throw new Error('The bank changed before the test finished saving. Reopen the original bank to recover your edits.');
    for (const image of captured.images) {
      // Content-addressed snapshots already in the image store are immutable.
      if (!imageStore.has(image.name)) await imageStore.put(image.name, image.bytes, image.ext);
    }
    // Narrative pictures live in config, rather than in questionSnapshots. Keep
    // the immutable names in both the saved config and the matching live text so
    // folder sync sees the same content, and later bank-image edits cannot change it.
    const originals = new Map((config.customNarratives ?? []).map(n => [n.id, n]));
    const changedNarratives = new Map((captured.test.config.customNarratives ?? [])
      .filter(n => n.body !== originals.get(n.id)?.body).map(n => [n.id, n]));
    if (changedNarratives.size) {
      config.customNarratives = captured.test.config.customNarratives;
      this.config.customNarratives = this.config.customNarratives?.map(n => {
        const frozen = changedNarratives.get(n.id);
        return frozen && n.body === originals.get(n.id)?.body ? { ...n, body: frozen.body } : n;
      });
    }
    return { questionSnapshots: captured.test.questionSnapshots, narrativeSnapshots: captured.test.narrativeSnapshots };
  }

  /** Serialize saves; never let an older image snapshot overwrite newer edits. */
  async flush(): Promise<boolean> {
    this.checkpoint();
    clearTimeout(this.timer);
    if (this.operation) return this.operation;
    if (!this.inOriginalBank()) return false;
    this.operation = this.savePending();
    try { return await this.operation; }
    finally { this.operation = null; }
  }

  private async savePending(): Promise<boolean> {
    this.saving = true;
    try {
      while (this.dirty) {
        const id = this.testId!;
        const expected = this.baseline;
        if (JSON.stringify(testLibrary.get(id)?.config) === JSON.stringify(this.config)) {
          this.baseline = JSON.stringify(this.config);
          this.checkpoint();
          continue;
        }
        this.assertUnchanged(id, expected);
        const config = copy(this.config);
        const content = await this.capture(config, id, testLibrary.get(id)!.name);
        if (!this.inOriginalBank()) return false;
        this.assertUnchanged(id, expected);
        await testLibrary.updateWithContent(id, config, content, expected);
        this.baseline = JSON.stringify(config);
        this.checkpoint();
        clearTimeout(this.timer);
      }
      this.error = '';
      return !this.recoveryError;
    } catch (error) {
      this.error = error instanceof Error ? error.message : String(error);
      return false;
    } finally { this.saving = false; }
  }

  async open(id: string): Promise<boolean> {
    if (this.transitioning) return false;
    this.transitioning = true;
    try {
      if (!await this.flush()) return false;
      const config = testLibrary.load(id);
      if (!config) return false;
      await testLibrary.activate(id);
      if (!this.testId) this.unnamedDraft = copy(this.config);
      this.config = config;
      this.testId = id;
      this.scopeId = undefined;
      this.baseline = JSON.stringify(config);
      this.error = '';
      this.history.reset(JSON.stringify(this.config));
      this.checkpoint();
      return !this.recoveryError;
    } catch (error) {
      this.error = error instanceof Error ? error.message : String(error);
      return false;
    } finally { this.transitioning = false; }
  }

  async newTest(defaults: TestConfig, resume = false): Promise<boolean> {
    if (this.transitioning) return false;
    this.transitioning = true;
    try {
      if (!await this.flush()) return false;
      // Keep the unnamed working test while editing named tests. Starting over
      // is the one explicit action that discards it, with a UI confirmation.
      this.config = copy(resume && this.unnamedDraft ? this.unnamedDraft : defaults);
      this.testId = null;
      this.scopeId = undefined;
      this.baseline = null;
      this.unnamedDraft = undefined;
      this.error = '';
      this.history.reset(JSON.stringify(this.config));
      this.checkpoint();
      return !this.recoveryError;
    } finally { this.transitioning = false; }
  }

  async saveAs(input: { name: string; classId: string | null; unitId: string | null; testType: TestType | null }): Promise<boolean> {
    if (this.transitioning) return false;
    this.transitioning = true;
    try {
      // Save As is also the escape hatch for a conflicted/deleted original.
      if (this.operation) await this.operation;
      const config = copy(this.config);
      const content = await this.capture(config, this.testId, input.name);
      if (!this.inOriginalBank()) return false;
      const entry = await testLibrary.saveAsWithContent(input.name, input.classId, input.unitId, input.testType, config, content);
      if (!this.testId) this.unnamedDraft = undefined;
      this.testId = entry.id;
      this.baseline = JSON.stringify(config);
      this.error = '';
      this.checkpoint();
      return !this.recoveryError;
    } catch (error) {
      this.error = error instanceof Error ? error.message : String(error);
      return false;
    } finally { this.transitioning = false; }
  }

  /** Bank question ids as the Test Builder lists them: workspace catalog copies of the active bank when a folder is connected. */
  testIdsFor(questionIds: string[]): string[] {
    const ids = this.activeBankCatalogIds;
    return questionIds.map(id => ids.get(id) ?? id);
  }

  private activeBankCatalogIds = $derived.by(() => {
    const bankId = bankWorkspaces.activeBankId;
    return new Map(Object.entries(workspaceCatalog.sources)
      .filter(([, source]) => source.bankId === bankId)
      .map(([id, source]) => [source.questionId, id]));
  });

  /** Match existing bank copies to the picker without changing their saved IDs. */
  selectedIdsBySource = $derived.by(() => {
    const groups = new Map<string, string[]>();
    for (const id of this.config.selectedIds) {
      const source = this.activeBankCatalogIds.get(id) ?? id;
      const selected = groups.get(source);
      if (selected) selected.push(id);
      else groups.set(source, [id]);
    }
    return groups;
  });

  /**
   * Append bank questions to the current test, skipping ones it already has. `own` are
   * questions that belong to the test alone (from Generate); their ids are in `questionIds`.
   */
  addQuestions(questionIds: string[], own: Question[] = []): { added: number; existing: number } | null {
    if (this.transitioning || !this.inOriginalBank()) return null;
    const present = new Set(this.selectedIdsBySource.keys());
    const ids = [...new Set(questionIds)];
    const ownIds = new Set(own.map(question => question.id));
    const added: string[] = [];
    for (const id of ids) {
      const source = this.activeBankCatalogIds.get(id) ?? id;
      if (present.has(source)) continue;
      present.add(source);
      added.push(ownIds.has(id) ? id : source);
    }
    if (added.length) this.config.selectedIds = [...this.config.selectedIds, ...added];
    if (own.length) this.config.ownQuestions = TestEditor.ownFor(this.config.selectedIds, [...(this.config.ownQuestions ?? []), ...own]);
    this.checkpoint();
    return { added: added.length, existing: ids.length - added.length };
  }

  /** The test's own questions still in use, one copy of each. */
  private static ownFor(selectedIds: string[], own: Question[]): Question[] | undefined {
    const used = new Set(selectedIds);
    const kept = [...firstById(copy(own)).values()].filter(q => used.has(q.id));
    return kept.length ? kept : undefined;
  }

  /** Whether an unnamed working test holds anything a fresh default does not. */
  static hasContent(config: TestConfig | undefined, defaults: TestConfig) {
    // A session Build never opened still holds the plain default, without the class title.
    const plain = (c: TestConfig, keepTitle = true) => JSON.stringify({ ...c, date: '', title: keepTitle ? c.title : '' });
    return !!config && plain(config) !== plain(defaults) && plain(config, false) !== plain(defaultTestConfig(), false);
  }

  /**
   * Start an unnamed test holding these bank questions. Nothing is discarded:
   * a named test is flushed first, and an unnamed working test with content
   * (current or stashed) is kept in the library under `keepName`.
   */
  async startNewTestWith(questionIds: string[], defaults: TestConfig, keepName: string, own: Question[] = []): Promise<{ kept: string | null } | null> {
    if (this.transitioning) return null;
    this.transitioning = true;
    try {
      if (!await this.flush()) return null;
      const unnamed = this.testId ? this.unnamedDraft : this.config;
      let kept: string | null = null;
      if (TestEditor.hasContent(unnamed, defaults)) {
        const config = copy(unnamed!);
        const content = await this.capture(config, null, keepName);
        if (!this.inOriginalBank()) throw new Error('The bank changed before the new test was started.');
        kept = (await testLibrary.saveAsWithContent(keepName, null, null, null, config, content)).name;
      }
      const selectedIds = [...new Set(this.testIdsFor(questionIds))];
      this.config = { ...copy(defaults), selectedIds, ownQuestions: TestEditor.ownFor(selectedIds, own) };
      this.testId = null;
      this.scopeId = undefined;
      this.baseline = null;
      this.unnamedDraft = undefined;
      this.error = '';
      this.history.reset(JSON.stringify(this.config));
      this.checkpoint();
      return this.recoveryError ? null : { kept };
    } catch (error) {
      this.error = error instanceof Error ? error.message : String(error);
      return null;
    } finally { this.transitioning = false; }
  }

  /** Whether `testId` (null for the unsaved test) is open and holds this question. */
  holds(testId: string | null, questionId: string): boolean {
    return this.testId === testId && this.config.selectedIds.includes(questionId);
  }

  /**
   * Give the test its own copy of a question (edited for this test only). The copy keeps the
   * question's id, so it takes the place of the bank's version in this test alone.
   */
  setOwnQuestion(question: Question, keepChoiceOrder = false): boolean {
    if (this.transitioning || !this.config.selectedIds.includes(question.id)) return false;
    // A shuffled order holds the old choice text and solution.
    if (!keepChoiceOrder && this.config.choiceOverrides[question.id]) {
      const { [question.id]: _, ...rest } = this.config.choiceOverrides;
      this.config.choiceOverrides = rest;
    }
    this.config.ownQuestions = TestEditor.ownFor(this.config.selectedIds, [question, ...(this.config.ownQuestions ?? [])]);
    this.checkpoint();
    return true;
  }

  /** Score the test's copy without changing its shuffled choices or the bank question. */
  setQuestionPoints(question: Question, points: number, path: readonly number[] = []): boolean {
    if (!Number.isFinite(points) || points < 0 || this.transitioning || !this.config.selectedIds.includes(question.id)) return false;
    const changed = copy(question);
    if (path.length) {
      if (changed.parts?.pointsMode !== 'parts') return false;
      let parts = changed.parts;
      for (const [depth, index] of path.entries()) {
        const part = parts.items[index];
        if (!part || part.hidden) return false;
        if (depth === path.length - 1) {
          if (part.points === points) return true;
          part.points = points;
        } else {
          if (!part.parts) return false;
          parts = part.parts;
        }
      }
      changed.points = questionPartsPointTotal(changed.parts);
    } else {
      if (changed.parts?.pointsMode === 'parts') return false;
      if (changed.points === points) return true;
      changed.points = points;
    }
    changed.updatedAt = Date.now();
    return this.setOwnQuestion(changed, true);
  }

  /**
   * Change what one question is worth in a saved test (from the Gradebook). The test gets its
   * own copy of the question, as with Save for this test. Returns the problem, or '' when done.
   */
  async setSavedTestQuestionPoints(testId: string, questionId: string, points: number): Promise<string> {
    const entry = await testLibrary.read(testId);
    if (!entry) return 'The saved test no longer exists, so only the Gradebook was changed.';
    const open = this.testId === testId;
    const config = open ? this.config : entry.config;
    const question = [...(config.ownQuestions ?? []), ...(entry.questionSnapshots ?? [])].find(q => q.id === questionId);
    if (!question || !config.selectedIds.includes(questionId)) return 'The saved test no longer has this question, so only the Gradebook was changed.';
    const changed = { ...copy(question), points, updatedAt: Date.now() };
    if (open) return this.setOwnQuestion(changed, true) ? '' : 'Build is busy saving the test, so only the Gradebook was changed.';
    const next = { ...copy(entry.config), ownQuestions: TestEditor.ownFor(entry.config.selectedIds, [changed, ...(entry.config.ownQuestions ?? [])]) };
    await testLibrary.updateWithContent(testId, next, {
      questionSnapshots: entry.questionSnapshots?.map(q => (q.id === questionId ? changed : q)),
      narrativeSnapshots: entry.narrativeSnapshots,
    }, JSON.stringify(entry.config));
    return '';
  }

  /**
   * Put generated questions (or, with `bankIds`, bank questions) in place of one question, keeping
   * its position, bonus mark, answer space and layout. Questions the test already has are not added twice.
   */
  replaceQuestion(questionId: string, questions: Question[], bankIds: string[] = []): boolean {
    const index = this.config.selectedIds.indexOf(questionId);
    if (this.transitioning || index === -1 || (!questions.length && !bankIds.length)) return false;
    // Replacements take the replaced question's place in its lettered group.
    const group = this.config.ownQuestions?.find(q => q.id === questionId)?.taskGroup;
    if (group) questions = questions.map(q => (q.taskGroup ? q : { ...q, taskGroup: { ...group } }));
    const others = new Set(this.config.selectedIds.filter(id => id !== questionId));
    const ids = [...new Set([...questions.map(q => q.id), ...bankIds])].filter(id => !others.has(id));
    if (!ids.length) return false;
    const c = this.config;
    const selectedIds = [...c.selectedIds.slice(0, index), ...ids, ...c.selectedIds.slice(index + 1)];
    const move = <T>(record: Record<string, T>, to: string | undefined) => {
      const { [questionId]: value, ...rest } = record;
      return value === undefined || !to ? rest : { ...rest, [to]: value };
    };
    c.answerSpaceOverrides = move(c.answerSpaceOverrides, ids[0]);
    c.pageBreakAfter = move(c.pageBreakAfter, ids.at(-1));
    if (c.mcqChoiceColumnOverrides) c.mcqChoiceColumnOverrides = move(c.mcqChoiceColumnOverrides, ids[0]);
    if (c.equationLayoutOverrides) c.equationLayoutOverrides = move(c.equationLayoutOverrides, ids[0]);
    if (c.solutionEquationLayoutOverrides) c.solutionEquationLayoutOverrides = move(c.solutionEquationLayoutOverrides, ids[0]);
    const { [questionId]: _, ...choiceOverrides } = c.choiceOverrides;
    c.choiceOverrides = choiceOverrides;
    c.bonusQuestionIds = c.bonusQuestionIds.flatMap(id => id === questionId ? ids.slice(0, 1) : [id]);
    c.ownQuestions = TestEditor.ownFor(selectedIds, [...questions, ...(c.ownQuestions ?? [])]);
    c.selectedIds = selectedIds;
    this.checkpoint();
    return true;
  }

  /** Swap questions for others, each keeping its place: [question in the test, replacement]. */
  swapQuestions(pairs: [string, string][]): number {
    let swapped = 0;
    for (const [questionId, replacementId] of pairs) if (this.replaceQuestion(questionId, [], [replacementId])) swapped++;
    return swapped;
  }

  renameImageReferences(rewrite: <T>(value: T) => T) {
    this.config = rewrite(this.config);
    if (this.baseline) this.baseline = JSON.stringify(rewrite(JSON.parse(this.baseline)));
    if (this.unnamedDraft) this.unnamedDraft = rewrite(this.unnamedDraft);
    this.checkpoint();
  }

  delete(id: string) {
    testLibrary.delete(id);
    if (id === this.testId) {
      this.testId = null;
      this.baseline = null;
      this.error = '';
      this.checkpoint();
    }
  }
}

export const testEditor = new TestEditor();
bankWorkspaces.participate({
  async beforeLeave() {
    if (!await testEditor.flush()) throw new Error(testEditor.recoveryError || testEditor.error || 'The test could not be saved.');
  },
  apply: (bankId) => testEditor.enterBank(bankId),
});
