<script lang="ts">
  import { scrambleOrder } from '../lib/question-order';
  import { slide } from 'svelte/transition';
  import { tick, untrack } from 'svelte';
  import { bank } from '../lib/bank.svelte';
  import { narratives } from '../lib/narratives.svelte';
  import { CLASSES, DEMO_CLASSES, findSection } from '../lib/curriculum';
  import { customClasses } from '../lib/custom-classes.svelte';
  import { type EquationLayout, type GradebookSection, type McqChoiceColumns, type Question, type PageNumberPlacement, type SavedTest, type TestType } from '../lib/types';
  import { defaultAnswerSpace, displayMathRules, fillsAnswerSpace, generateTypst, generatePreamble, generateAnswerKeyPage, groupTestItems, hasMcqAnswers, pointsTotalPreview, questionAnswerSpace, questionLabels, sortQuestions, EQUATION_LAYOUT_SELECTOR, MCQ_POSITION_SELECTOR, SMALL_EQUATION_SCALE_PERCENT, type EquationLayoutMeasurement, type EquationLayoutTarget, type EquationScope, type McqPosition } from '../lib/typst/template';
  import { queryValues } from '../lib/typst/compiler';
  import { appState } from '../lib/app-state.svelte';
  import { fuzzyScoreMultiLower, narrativeIndex, narrativeSearchText, questionSearchText } from '../lib/search-index';
  import { perf } from '../lib/perf-diagnostics';
  import { editor, openInEditor } from '../lib/editor/editor-state.svelte';
  import { sameTestChoices, testQuestionEditor } from '../lib/editor/test-question-edit.svelte';
  import { testNarrativeEditor } from '../lib/editor/test-narrative-edit.svelte';
  import { narrativeBreaks, testContentItems } from '../lib/test-narratives';
  import { createId } from '../lib/id';
  import { testLibrary } from '../lib/test-library.svelte';
  import { testEditor } from '../lib/test-editor.svelte';
  import { testTabs } from '../lib/test-tabs.svelte';
  import { gradebook } from '../lib/gradebook.svelte';
  import { savedTestFitsSection } from '../lib/gradebook-model';
  import { saveDialogStore } from '../lib/save-dialog-store.svelte';
  import Preview from './Preview.svelte';
  import QuestionSnippet from './QuestionSnippet.svelte';
  import QuestionPointsControl from './QuestionPointsControl.svelte';
  import ShareZipModal from './ShareZipModal.svelte';
  import ScopeSelect from './ScopeSelect.svelte';
  import CurricularOutcomeFilter, { UNTAGGED } from './CurricularOutcomeFilter.svelte';
  import QuestionTypeFilter, { type QuestionTypeSelection } from './QuestionTypeFilter.svelte';
  import TestUsageFilter from './TestUsageFilter.svelte';
  import { exportBaseName } from '../lib/export-filename';
  import { cancelPreview, compileSvg, previewConsumer } from '../lib/typst/compiler';
  import { scanImageRefs } from '../lib/typst/image-shadow';
  import { isolatedSvg } from '../lib/typst/isolated-svg';
  import { formatBody, formatQuestionParts, questionPointValue } from '../lib/question-format';
  import { getThemeColors } from '../lib/theme-colors';
  import { appSettings } from '../lib/app-settings.svelte';
  import { resolveQuestionNarrative } from '../lib/narrative-utils';
  import { workspaceCatalog } from '../lib/workspace-catalog.svelte';
  import { mergeWorkspaceClasses, firstById } from '../lib/workspace-format';
  import { bankWorkspaces } from '../lib/bank-workspaces.svelte';
  import { bankView } from '../lib/bank-switch-view.svelte';
  import { IMAGE_RENAMED_EVENT } from '../lib/editor/image-library';
  import { rewriteImageReferences } from '../lib/editor/image-references';
  import { imageStore } from '../lib/image-store.svelte';
  import { portal } from '../lib/portal';
  import { autoImports } from '../lib/typst/auto-imports';
  import { sectionLabel, unitLabel } from '../lib/curriculum-labels';
  import { indicatorLabel, swapMatches, type SwapMatch } from '../lib/achievement-indicators';
  import { indicatorCatalog } from '../lib/indicator-catalog.svelte';
  import {
    activeTestUsageRecords,
    emptyTestUsageSelection,
    questionIdsUsedBy,
    testUsageSelectionCount,
  } from '../lib/test-usage-filter';
  import {
    choicesForQuestion,
    generateClassSet,
    type ClassSetPrintRequest,
  } from '../lib/class-set-print';
  import { DEFAULT_DOCUMENT_FONT, DOCUMENT_FONTS, type DocumentFontGroup } from '../lib/typst/document-fonts';
  import DisplayModeButton from './DisplayModeButton.svelte';
  import QuestionActionButton from './QuestionActionButton.svelte';
  import { displayMode, type DisplayModeQuestion } from '../lib/display-mode.svelte';
  import { displayQuestionFromDraft } from '../lib/display-question';
  import { revealLocatedQuestion } from '../lib/question-locator';

  let { active = true }: { active?: boolean } = $props();

  const KNOWN_PAPER_SIZES = new Set([
    'us-letter',
    'us-legal',
    'us-ledger',
    'a3',
    'a4',
    'a5',
    'b4',
    'b5',
  ]);
  const DOCUMENT_FONT_GROUPS: DocumentFontGroup[] = ['Mathematical', 'Paper serif', 'Classroom'];

  function initialTestTitle(): string {
    const classes = appState.demoMode ? [...CLASSES, ...DEMO_CLASSES, ...customClasses.catalog] : [...CLASSES, ...customClasses.catalog];
    return classes.find((c) => c.id === appState.lastClassId)?.name ?? 'Test';
  }

  testEditor.initialize(appSettings.createDefaultTestConfig(initialTestTitle()));
  let config = $derived(testEditor.config);

  $effect(() => {
    if (appSettings.testTabsEnabled) untrack(() => testTabs.reconcileCurrent());
  });

  // ── Test library state ────────────────────────────────────────────────────
  $effect(() => {
    const changed = (event: Event) => {
      const { oldName, name, ext } = (event as CustomEvent<{ oldName: string; name: string; ext: string }>).detail;
      testEditor.renameImageReferences(value => rewriteImageReferences(value, oldName, name, ext));
    };
    window.addEventListener(IMAGE_RENAMED_EVENT, changed);
    return () => window.removeEventListener(IMAGE_RENAMED_EVENT, changed);
  });
  let activeTestId = $derived(testEditor.testId);
  let contentError = $state('');
  let loadingTestContent = $derived(activeTestId !== null && testLibrary.activeContent?.id !== activeTestId);
  $effect(() => {
    const id = activeTestId;
    testLibrary.contentScope;
    contentError = '';
    let cancelled = false;
    void untrack(() => testLibrary.activate(id)).catch(error => {
      if (!cancelled) contentError = error instanceof Error ? error.message : String(error);
    });
    return () => { cancelled = true; };
  });
  /** Workspace bank ids, or 'active' for whichever bank is open; empty means every bank. */
  let selectedBankIds = $state<string[]>([]);
  let questionsById = $derived(firstById([
    ...(config.ownQuestions ?? []),
    ...(testLibrary.activeContent?.id === activeTestId ? testLibrary.activeContent?.content.questionSnapshots ?? [] : []),
    ...workspaceCatalog.questions,
    ...bank.questions,
  ]));
  let testNarratives = $derived([...firstById([
    ...(testLibrary.activeContent?.id === activeTestId ? testLibrary.activeContent?.content.narrativeSnapshots ?? [] : []),
    ...narratives.narratives,
  ]).values()]);
  let isDirty = $derived(testEditor.dirty);
  let savedPanelVisible = $state(false);
  let zipSharing = $state<{ importing: boolean; ids?: string[] } | null>(null);
  let editingToolbarName = $state(false);
  let toolbarNameInput = $state('');
  let toolbarNameInputEl: HTMLInputElement | undefined = $state();

  let allClasses = $derived(mergeWorkspaceClasses([...(appState.demoMode ? [...CLASSES, ...DEMO_CLASSES] : CLASSES), ...customClasses.catalog, ...workspaceCatalog.classes]));
  let librarySearch = $state('');
  let libraryType = $state<'all' | TestType>('all');
  let libraryClass = $state('all');
  let librarySort = $state<'edited' | 'name'>('edited');
  let libraryArchiveMode = $state(false);
  const TEST_TYPES: TestType[] = ['quiz', 'test', 'exam', 'assignment', 'formative', 'worksheet', 'other'];
  const libraryCategory = (entry: SavedTest): TestType => TEST_TYPES.includes(entry.testType as TestType) ? entry.testType as TestType : 'other';
  let libraryClasses = $derived(allClasses.filter(cls => testLibrary.tests.some(entry => entry.classId === cls.id)));
  let visibleLibraryEntries = $derived.by(() => {
    const query = librarySearch.trim().toLocaleLowerCase();
    return testLibrary.tests
      .filter(entry => libraryArchiveMode ? Boolean(entry.archivedAt) : !entry.archivedAt)
      .filter(entry => libraryType === 'all' || libraryCategory(entry) === libraryType)
      .filter(entry => libraryClass === 'all' || (libraryClass === '__none__' ? !entry.classId : entry.classId === libraryClass))
      .filter(entry => !query || [entry.name, entry.testType, libraryCourse(entry), libraryUnit(entry)].filter(Boolean).join(' ').toLocaleLowerCase().includes(query))
      .sort((left, right) => librarySort === 'name'
        ? left.name.localeCompare(right.name) || right.updatedAt - left.updatedAt
        : right.updatedAt - left.updatedAt || left.name.localeCompare(right.name));
  });
  let visibleLibraryCount = $derived(visibleLibraryEntries.length);
  let activeLibraryCount = $derived(testLibrary.tests.filter(entry => !entry.archivedAt).length);
  let archivedLibraryCount = $derived(testLibrary.tests.filter(entry => entry.archivedAt).length);

  function categoryLabel(type: TestType): string {
    return type.charAt(0).toUpperCase() + type.slice(1);
  }

  function libraryCourse(entry: SavedTest): string {
    return entry.classId ? allClasses.find(cls => cls.id === entry.classId)?.name ?? entry.classId : 'No course';
  }

  function libraryUnit(entry: SavedTest): string {
    if (!entry.classId || !entry.unitId) return '';
    return allClasses.find(cls => cls.id === entry.classId)?.units.find(unit => unit.id === entry.unitId)?.name ?? entry.unitId;
  }

  function libraryDate(timestamp: number): string {
    return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' }).format(timestamp);
  }

  // ── Picker filters ────────────────────────────────────────────────────
  // Empty means every class.
  const initialClassId = appState.lastClassId || ((appState.demoMode ? [...CLASSES, ...DEMO_CLASSES] : CLASSES)[0]?.id ?? '');
  let selectedClassIds = $state<string[]>(initialClassId ? [initialClassId] : []);
  let selectedUnits = $state<string[]>([]);
  let selectedSections = $state<string[]>([]);
  let typeFilter = $state<QuestionTypeSelection>('');
  let indicatorFilter = $state<string | null>(null);
  let indicatorSearch = $state('');
  let sectionSearch = $state('');
  let testUsageSelection = $state(emptyTestUsageSelection());
  let testUsageRecords = $derived(activeTestUsageRecords(
    testLibrary.tests,
    gradebook.sections,
    gradebook.assessments,
    activeTestId,
  ));
  let excludedQuestionIds = $derived(questionIdsUsedBy(testUsageRecords, testUsageSelection));

  function isMCQ(q: { choices?: Record<string, string>; answer?: string; solution?: string }): boolean {
    return (q.choices != null && Object.keys(q.choices).length >= 2) ||
      /^[A-Ea-e]$/.test(q.answer ?? '') ||
      /^[A-Ea-e]$/.test(q.solution ?? '');  // backward compat: old data stored letter in solution
  }

  const curriculumKey = (...ids: (string | undefined)[]) => JSON.stringify(ids);
  let filterUnits = $derived(allClasses.filter(c => !selectedClassIds.length || selectedClassIds.includes(c.id))
    .flatMap(c => c.units.map(u => ({ ...u, classId: c.id,
      key: curriculumKey(c.id, u.id), label: `${selectedClassIds.length === 1 ? '' : c.name + ' · '}${unitLabel(u)}` }))));
  let filterSections = $derived(filterUnits.filter(u => !selectedUnits.length || selectedUnits.includes(u.key))
    .flatMap(u => u.sections.map(section => ({ ...section,
      key: curriculumKey(u.classId, u.id, section.id),
      label: `${u.label} · ${sectionLabel(section)}` }))));
  let visibleSections = $derived(filterSections.filter(section =>
    `${section.id} ${section.name} ${section.label}`.toLowerCase().includes(sectionSearch.trim().toLowerCase())));

  $effect(() => {
    const valid = selectedUnits.filter(key => filterUnits.some(u => u.key === key));
    if (valid.length !== selectedUnits.length) selectedUnits = valid;
  });
  $effect(() => {
    const valid = selectedSections.filter(key => filterSections.some(section => section.key === key));
    if (valid.length !== selectedSections.length) selectedSections = valid;
  });

  function toggleFilter(values: string[], value: string): string[] {
    return values.includes(value) ? values.filter(v => v !== value) : [...values, value];
  }

  // Follow the class viewed in the Bank. Only a change applies, so a multi-class
  // selection survives unrelated updates to the class list.
  let syncedClassId = initialClassId;
  $effect(() => {
    const classId = appState.lastClassId;
    if (!classId || classId === syncedClassId || !allClasses.some(c => c.id === classId)) return;
    syncedClassId = classId;
    selectedClassIds = [classId];
  });

  // Persist a single chosen class so the next test session starts from it.
  $effect(() => {
    const classId = selectedClassIds.length === 1 ? selectedClassIds[0] : '';
    if (classId && appState.lastClassId !== classId) {
      syncedClassId = classId;
      appState.setLastClassId(classId);
    }
  });

  let pickerSearch = $state('');
  let pickerQuery = $state('');
  let searchPending = $derived(pickerSearch.trim().toLowerCase() !== pickerQuery);
  $effect(() => {
    const query = pickerSearch.trim().toLowerCase();
    if (!query) { pickerQuery = ''; return; }
    const timer = setTimeout(() => { pickerQuery = query; }, 100);
    return () => clearTimeout(timer);
  });

  // ── Exact tag filter ───────────────────────────────────────
  // Mirrors the bank view's tag dropdown: checked tags match exactly, so a tag
  // that is a substring of another ("graph" vs "graphing") no longer drags extras in.
  let selectedTags = $state<string[]>([]);
  let tagMatchAll = $state(true);
  let filtersOpen = $state(false);
  let tagSearch = $state('');


  function matchesTagFilter(q: { tags?: string[] }): boolean {
    if (selectedTags.length === 0) return true;
    const tags = new Set((q.tags ?? []).map((t) => t.toLowerCase()));
    return tagMatchAll
      ? selectedTags.every((t) => tags.has(t))
      : selectedTags.some((t) => tags.has(t));
  }

  /** Questions from the chosen banks; the active bank may sit outside the workspace. */
  function bankPool(bankIds: string[]) {
    if (!workspaceCatalog.banks.length) return bank.questions;
    if (!bankIds.length) return workspaceCatalog.questions;
    const activeInWorkspace = workspaceCatalog.banks.some(source => source.id === bankView.activeBankId);
    const ids = new Set(bankIds.map(id => id === 'active' ? bankView.activeBankId : id));
    const qs = workspaceCatalog.questions.filter(q => ids.has(workspaceCatalog.sources[q.id]?.bankId ?? ''));
    return bankIds.includes('active') && !activeInWorkspace ? [...bank.questions, ...qs] : qs;
  }

  function matchesOutcome(q: Question, outcome: string | null): boolean {
    return !outcome || (outcome === UNTAGGED ? !q.indicators?.length : !!q.indicators?.includes(outcome));
  }

  /** Bank and class menus count with their own group left open. */
  function filterQuestions({ banks = selectedBankIds, classes = selectedClassIds, curriculum = true, outcome = indicatorFilter } = {}) {
    let qs = bankPool(banks).filter((q) => !q.renderError);
    if (classes.length) qs = qs.filter(q => classes.includes(q.classId ?? ''));
    if (curriculum && selectedUnits.length) qs = qs.filter(q => selectedUnits.includes(curriculumKey(q.classId, q.unitId)));
    if (curriculum && selectedSections.length) qs = qs.filter(q => selectedSections.includes(curriculumKey(q.classId, q.unitId, q.sectionId)));
    if (typeFilter) qs = qs.filter(q => isMCQ(q) === (typeFilter === 'mcq'));
    if (outcome) qs = qs.filter(q => matchesOutcome(q, outcome));
    return qs;
  }

  let outcomeScope = $derived(filterQuestions({ outcome: null }).filter(q => !excludedQuestionIds.has(q.id)));
  let scopedQuestions = $derived(indicatorFilter ? outcomeScope.filter(q => matchesOutcome(q, indicatorFilter)) : outcomeScope);

  let classOptions = $derived.by(() => {
    const counts = new Map<string, number>();
    // Units and sections belong to a class, so they don't narrow the other classes' counts.
    for (const q of filterQuestions({ classes: [], curriculum: false })) counts.set(q.classId ?? '', (counts.get(q.classId ?? '') ?? 0) + 1);
    return allClasses.map(c => ({ id: c.id, label: c.name, count: counts.get(c.id) ?? 0 }));
  });

  let bankOptions = $derived.by(() => {
    if (!workspaceCatalog.banks.length) return [];
    const counts = new Map<string, number>();
    for (const q of filterQuestions({ banks: [] })) {
      const bankId = workspaceCatalog.sources[q.id]?.bankId;
      if (bankId) counts.set(bankId, (counts.get(bankId) ?? 0) + 1);
    }
    return [
      { id: 'active', label: 'Active bank', count: filterQuestions({ banks: ['active'] }).length, pinned: true },
      ...workspaceCatalog.banks.filter(source => !workspaceCatalog.hiddenBankIds.has(source.id))
        .map(source => ({ id: source.id, label: source.name, count: counts.get(source.id) ?? 0 })),
    ];
  });

  // A bank that leaves the workspace, or the menu, can't stay checked.
  $effect(() => {
    const valid = selectedBankIds.filter(id => id === 'active' || bankOptions.some(option => option.id === id));
    if (valid.length !== selectedBankIds.length) selectedBankIds = valid;
  });

  /** Tags in scope with their question counts, most used first. */
  let tagOptions = $derived.by(() => {
    const counts = new Map<string, number>();
    for (const q of scopedQuestions) {
      for (const raw of q.tags ?? []) {
        const tag = raw.trim().toLowerCase();
        if (tag) counts.set(tag, (counts.get(tag) ?? 0) + 1);
      }
    }
    // A checked tag stays listed even when nothing in scope carries it.
    for (const tag of selectedTags) if (!counts.has(tag)) counts.set(tag, 0);
    return [...counts.entries()]
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
  });

  let visibleTagOptions = $derived(
    tagSearch.trim()
      ? tagOptions.filter((t) => t.tag.includes(tagSearch.trim().toLowerCase()))
      : tagOptions,
  );

  function toggleTag(tag: string) {
    selectedTags = selectedTags.includes(tag)
      ? selectedTags.filter((t) => t !== tag)
      : [...selectedTags, tag];
  }

  function testUsageChipLabel(): string {
    if (testUsageSelection.mode === 'any') return 'Not on any other active test';
    const names = [
      ...testUsageSelection.classIds.map(id => allClasses.find(course => course.id === id)?.name ?? id),
      ...testUsageSelection.gradebookSectionIds.map(id => testUsageRecords.find(record => record.gradebookSectionId === id)?.gradebookSectionName ?? id),
      ...testUsageSelection.savedTestIds.map(id => testUsageRecords.find(record => record.kind === 'saved-test' && record.id === id)?.name ?? id),
      ...testUsageSelection.assessmentIds.map(id => testUsageRecords.find(record => record.kind === 'assessment' && record.id === id)?.name ?? id),
    ].filter((name, index, all) => all.indexOf(name) === index);
    return names.length ? `Not on: ${names[0]}${names.length > 1 ? ` +${names.length - 1}` : ''}` : 'Not on selected tests';
  }

  let filterChips = $derived([
    ...filterUnits.filter(u => selectedUnits.includes(u.key)).map(u => ({ kind: 'unit', key: u.key, label: u.label })),
    ...filterSections.filter(section => selectedSections.includes(section.key)).map(section => ({ kind: 'section', key: section.key, label: section.label })),
    ...(indicatorFilter ? [{ kind: 'outcome', key: indicatorFilter, label: indicatorFilter === UNTAGGED ? 'Without outcome' : `Outcome: ${indicatorFilter}` }] : []),
    ...selectedTags.map(key => ({ kind: 'tag', key, label: `Tag: ${key}` })),
    ...(testUsageSelection.mode === 'none' || (testUsageSelection.mode === 'specific' && testUsageSelectionCount(testUsageSelection) === 0) ? [] : [{
      kind: 'test-usage',
      key: 'test-usage',
      label: testUsageChipLabel(),
    }]),
  ]);

  function removeFilter(kind: string, key: string) {
    if (kind === 'unit') selectedUnits = selectedUnits.filter(v => v !== key);
    if (kind === 'section') selectedSections = selectedSections.filter(v => v !== key);
    if (kind === 'outcome') indicatorFilter = null;
    if (kind === 'tag') selectedTags = selectedTags.filter(v => v !== key);
    if (kind === 'test-usage') testUsageSelection = emptyTestUsageSelection();
  }

  function clearFilters() {
    selectedUnits = [];
    selectedSections = [];
    typeFilter = '';
    indicatorFilter = null;
    indicatorSearch = '';
    sectionSearch = '';
    selectedTags = [];
    tagSearch = '';
    tagMatchAll = true;
    pickerSearch = '';
    selectedClassIds = [];
    selectedBankIds = [];
    testUsageSelection = emptyTestUsageSelection();
  }

  function closeFilters() {
    filtersOpen = false;
    tick().then(() => document.getElementById('picker-filter-toggle')?.focus());
  }

  $effect(() => {
    if (!filtersOpen) return;
    tick().then(() => document.getElementById('picker-filters-done')?.focus());
    const closeOnEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); closeFilters(); }
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  });

  let tagFilteredQuestions = $derived(selectedTags.length ? scopedQuestions.filter(matchesTagFilter) : scopedQuestions);
  let searchNarratives = $derived(narrativeIndex(narratives.narratives));
  let visibleQuestions = $derived.by(() => {
    const query = pickerQuery;
    if (!query) return tagFilteredQuestions;
    const done = perf.start('Build: question search');
    const scored: { question: Question; score: number }[] = [];
    for (const question of tagFilteredQuestions) {
      const text = questionSearchText(question);
      const narrative = narrativeSearchText(question, searchNarratives);
      const score = fuzzyScoreMultiLower(query, [
        { text: text.content, weight: 2 },
        { text: narrative.body, weight: 1.6 },
        { text: narrative.title, weight: 1 },
        { text: text.tags, weight: 1.5 },
        { text: text.solution, weight: 1 },
        { text: text.answer, weight: 1 },
      ]);
      if (score > 0) scored.push({ question, score });
    }
    const matches = scored.sort((a, b) => b.score - a.score).map(item => item.question);
    done();
    return matches;
  });

  // ── Question label helper ─────────────────────────────────────────────
  const PICKER_PAGE_SIZE = 100;
  let pickerPage = $state(0);
  let pickerPageCount = $derived(Math.max(1, Math.ceil(visibleQuestions.length / PICKER_PAGE_SIZE)));
  let pageQuestions = $derived(visibleQuestions.slice(pickerPage * PICKER_PAGE_SIZE, (pickerPage + 1) * PICKER_PAGE_SIZE));
  $effect(() => { visibleQuestions; pickerPage = 0; });


  function questionLabel(q: (typeof bank.questions)[0]): string {
    if (q.sectionId && q.unitId && q.classId) {
      const sec = findSection(q.classId, q.unitId, q.sectionId);
      if (sec) return `${q.sectionId} — ${sec.name}`;
    }
    if (q.unitId) return `Unit ${q.unitId}`;
    return '';
  }

  // ── Selected questions (ordered) ──────────────────────────────────────
  let selectedQuestions = $derived(
    (() => {
      const qs = config.selectedIds
        .map((id) => questionsById.get(id))
        .filter(Boolean) as typeof bank.questions;
      // Task groups (lettered questions from Generate) move together.
      return sortQuestions(qs, config, testNarratives);
    })()
  );

  let selectedTotal    = $derived(selectedQuestions.filter((q) => !isBonusQuestion(q.id)).reduce((sum, q) => sum + questionPointValue(q), 0));
  let selectedItems = $derived(testContentItems(selectedQuestions, config));
  let selectedQuestionIndexes = $derived(new Map(selectedQuestions.map((question, index) => [question.id, index])));
  let selectedPage = $state(0);
  let selectedPageCount = $derived(Math.max(1, Math.ceil(selectedItems.length / PICKER_PAGE_SIZE)));
  let selectedPageStart = $derived(Math.min(selectedPage, selectedPageCount - 1) * PICKER_PAGE_SIZE);
  let selectedPageItems = $derived(selectedItems.slice(selectedPageStart, selectedPageStart + PICKER_PAGE_SIZE));
  let selectedList = $state<HTMLDivElement>();
  let showSelectedOptions = $state(true);
  let buildPreview = $state<ReturnType<typeof Preview>>();
  let numberMove = $state<{ id: string; value: string; error: string } | null>(null);
  let numberMoveConfig: typeof config | undefined;
  $effect(() => {
    const lastPage = selectedPageCount - 1;
    if (selectedPage > lastPage) selectedPage = lastPage;
  });

  function showSelectedPage(page: number) {
    if (page === selectedPage) return;
    selectedPage = page;
    if (selectedList) selectedList.scrollTop = 0;
  }

  function showSelectedItem(id: string) {
    const index = selectedItems.findIndex(item => item.id === id);
    if (index >= 0) showSelectedPage(Math.floor(index / PICKER_PAGE_SIZE));
  }

  function numberedItems(questions = selectedQuestions) {
    return groupTestItems(questions, testNarratives, config.startNumber ?? 1, narrativeBreaks(config));
  }

  function selectedCard(id: string) {
    return selectedList?.querySelector<HTMLElement>(`[data-selected-id="${CSS.escape(id)}"]`) ?? null;
  }

  async function locatePreviewQuestion(id: string, moveFocus = false) {
    pickerExpanded = false;
    hoveredQ = null;
    await tick();
    buildPreview?.locateQuestion(id, moveFocus);
  }

  function onSelectedDoubleClick(event: MouseEvent, id: string) {
    if (!(event.target instanceof Element)
      || event.target.closest('button, input, select, textarea, label, summary, a, .sel-layout, .equation-notices')) return;
    void locatePreviewQuestion(id);
  }

  async function locateSelectedQuestion(id: string) {
    if (!selectedQuestionIndexes.has(id)) return;
    if (window.matchMedia('(max-width: 760px)').matches) pickerExpanded = true;
    else pickerVisible = true;
    selectPickerTab('selected');
    showSelectedItem(id);
    const card = await revealLocatedQuestion(() => selectedCard(id));
    card?.querySelector<HTMLButtonElement>('[data-move-by-number]')?.focus({ preventScroll: true });
  }

  async function startNumberMove(id: string) {
    const item = numberedItems().find(group => group.questions.some(question => question.id === id));
    if (!item || testEditor.transitioning) return;
    numberMoveConfig = config;
    numberMove = { id, value: String(item.number), error: '' };
    await tick();
    const input = selectedCard(id)?.querySelector<HTMLInputElement>('.sel-number-input');
    input?.focus();
    input?.select();
  }

  async function finishNumberMove(id: string, restoreFocus = true) {
    if (numberMove?.id !== id) return;
    numberMove = null;
    numberMoveConfig = undefined;
    if (!restoreFocus) return;
    await tick();
    selectedCard(id)?.querySelector<HTMLButtonElement>('[data-move-by-number]')?.focus({ preventScroll: true });
  }

  async function moveToQuestionNumber(move: NonNullable<typeof numberMove>) {
    if (numberMoveConfig !== config || testEditor.transitioning) {
      await finishNumberMove(move.id);
      return;
    }
    const items = numberedItems();
    const first = config.startNumber ?? 1;
    const target = Number(move.value) - first;
    if (!/^[0-9]+$/.test(move.value.trim()) || !Number.isInteger(target) || target < 0 || target >= items.length) {
      move.error = `Enter a question number from ${first} to ${first + items.length - 1}.`;
      return;
    }
    const from = items.findIndex(item => item.questions.some(question => question.id === move.id));
    if (from < 0 || from === target) {
      await finishNumberMove(move.id);
      return;
    }
    const [item] = items.splice(from, 1);
    items.splice(target, 0, item);
    const order = items.flatMap(group => group.questions);
    const sorted = sortQuestions(order, config, testNarratives);
    if (sorted.some((question, index) => question.id !== order[index].id)) {
      move.error = 'Turn off MCQs first to move between question types.';
      return;
    }
    const regrouped = numberedItems(sorted);
    if (regrouped.length !== items.length || regrouped.some((group, index) => group.questions.length !== items[index].questions.length)) {
      move.error = 'That move would join or split questions that share instructions.';
      return;
    }
    const ids = order.map(question => question.id);
    const visible = new Set(ids);
    let index = 0;
    config.selectedIds = config.selectedIds.map(id => visible.has(id) ? ids[index++] : id);
    testEditor.checkpoint();
    showSelectedItem(move.id);
    await finishNumberMove(move.id);
    void revealLocatedQuestion(() => selectedCard(move.id));
  }

  function handleNumberMoveKey(event: KeyboardEvent) {
    if (!numberMove) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      void moveToQuestionNumber(numberMove);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      void finishNumberMove(numberMove.id);
    }
  }
  let pointsTotalPreviewText = $derived(pointsTotalPreview(config, selectedTotal));
  let selectedBonusTotal = $derived(selectedQuestions.filter((q) => isBonusQuestion(q.id)).reduce((sum, q) => sum + questionPointValue(q), 0));
  let typstSource      = $derived(generateTypst(config, selectedQuestions, testNarratives));
  let previewDocumentSource = $derived(generateTypst(config, selectedQuestions, testNarratives, {
    checkEquationOverflow: config.pageColumns === 2 || (config.showAnswerKey && config.answerKeyColumns === 2),
    linkQuestions: true,
  }));
  let equationLabels = $derived(questionLabels(selectedQuestions, config, testNarratives));
  let testOnlySource   = $derived(generateTypst({ ...config, showAnswerKey: false }, selectedQuestions, testNarratives));
  let answerKeySource  = $derived(generateAnswerKeyPage(config, selectedQuestions, testNarratives));
  let combinedSource   = $derived(generateTypst({ ...config, showAnswerKey: true }, selectedQuestions, testNarratives));
  function paddedCombinedSource(): string {
    return generateTypst({ ...config, showAnswerKey: true }, selectedQuestions, testNarratives, { padBeforeAnswerKey: true });
  }
  let classSetMcqCount = $derived(selectedQuestions.filter(question => choicesForQuestion(question)).length);
  let classSetStripAvailable = $derived(hasMcqAnswers(selectedQuestions, config));
  let activeTestClassId = $derived(activeTestId ? testLibrary.get(activeTestId)?.classId ?? null : null);
  let printSections = $derived(gradebook.sections
    .filter(section => !section.archivedAt && !section.trashedAt)
    .map(section => ({
      id: section.id,
      name: section.name,
      studentCount: gradebook.studentsForSection(section.id).length,
      recommended: Boolean(activeTestClassId && section.linkedClassId === activeTestClassId),
    }))
    .sort((left, right) => Number(right.recommended) - Number(left.recommended) || left.name.localeCompare(right.name)));
  /** The separate answer key cannot see the test's pages, so read where each MCQ landed first. */
  async function resolveAnswerKey(): Promise<string | null> {
    const positions = await queryValues<McqPosition>(testOnlySource, MCQ_POSITION_SELECTOR);
    return generateAnswerKeyPage(config, selectedQuestions, testNarratives, positions);
  }
  async function resolveClassSet(request: ClassSetPrintRequest, countPages: (source: string) => Promise<number | null>) {
    if (!selectedQuestions.length) return null;
    const printConfig = config;
    const questions = selectedQuestions;
    const narratives = testNarratives;
    const initial = generateClassSet(request, printConfig, questions, narratives);
    const includeStrip = request.includeAnswerStrip ?? printConfig.answerStrip;
    const [pageCounts, positions] = await Promise.all([
      Promise.all(initial.versionSources.map(countPages)),
      includeStrip ? Promise.all(initial.versionSources.map(versionSource =>
        queryValues<McqPosition>(versionSource, MCQ_POSITION_SELECTOR))) : Promise.resolve([]),
    ]);
    if (positions.some(version => version.length === 0)) {
      throw new Error('The answer strip could not be prepared for every version. Turn off “Include answer strip page” to print without it.');
    }
    const pagesByVersion = pageCounts.every(count => count !== null) ? pageCounts : [];
    const oddStudentCopies = pagesByVersion.length
      ? initial.plan.sequence.filter(version => pagesByVersion[version] % 2 === 1).length : null;
    const source = includeStrip || (request.padForDuplex && oddStudentCopies)
      ? generateClassSet(request, printConfig, questions, narratives, positions, pagesByVersion).source : initial.source;
    return { source, oddStudentCopies };
  }

  function reloadAfterCompilerError(): string | undefined {
    testEditor.checkpoint();
    if (testEditor.recoveryError) return testEditor.recoveryError;
    window.location.reload();
  }
  /** Printed labels, e.g. "3" or "4b". */
  let selectedLabels   = $derived(questionLabels(selectedQuestions, { ...config, mcqFirst: false }, testNarratives));
  let firstFrqId       = $derived(selectedQuestions.find((q) => !isMCQ(q))?.id ?? null);
  let hasMcqBoundary   = $derived(config.mcqFirst && selectedQuestions.some(isMCQ) && selectedQuestions.some((q) => !isMCQ(q)));

  function toggleQuestion(id: string) {
    if (config.selectedIds.includes(id)) {
      setDisplayOrder(selectedItems.filter(item => item.id !== id).map(item => item.id));
      config.bonusQuestionIds = (config.bonusQuestionIds ?? []).filter((x) => x !== id);
    } else {
      config.selectedIds = [...config.selectedIds, id];
    }
  }

  async function removeSelectedQuestion(id: string, keyboard: boolean) {
    const index = selectedQuestionIndexes.get(id) ?? 0;
    onPickerLeave();
    toggleQuestion(id);
    if (!keyboard) return;

    await tick();
    const next = selectedQuestions[index] ?? selectedQuestions[index - 1];
    const action = next && selectedCard(next.id)?.querySelector<HTMLButtonElement>('[data-edit-selected]');
    (action || document.getElementById('picker-tab-selected'))?.focus();
  }

  function handlePickerItemKeydown(e: KeyboardEvent, id: string) {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    toggleBrowseQuestion(id);
  }

  function toggleBrowseQuestion(id: string) {
    const copies = testEditor.selectedIdsBySource.get(id);
    toggleQuestion(copies?.includes(id) ? id : copies?.[0] ?? id);
  }

  function canDropOnTarget(targetId: string): boolean {
    if (!config.mcqFirst || dragFromId === null) return true;
    if (config.customNarratives?.some(n => n.id === dragFromId || n.id === targetId)) return true;
    const dragged = questionsById.get(dragFromId);
    const target = questionsById.get(targetId);
    if (!dragged || !target) return false;
    return isMCQ(dragged) === isMCQ(target);
  }

  function handleDrop(targetId: string) {
    if (dragFromId === null || dragFromId === targetId) {
      dragFromId = null;
      dragOverId = null;
      return;
    }

    if (!canDropOnTarget(targetId)) {
      dragFromId = null;
      dragOverId = null;
      return;
    }

    const displayIds = selectedItems.map(item => item.id);
    const fromIdx = displayIds.indexOf(dragFromId);
    const toIdx = displayIds.indexOf(targetId);
    if (fromIdx === -1 || toIdx === -1) {
      dragFromId = null;
      dragOverId = null;
      return;
    }

    const reorderedDisplayIds = [...displayIds];
    const [moved] = reorderedDisplayIds.splice(fromIdx, 1);
    reorderedDisplayIds.splice(toIdx, 0, moved);

    setDisplayOrder(reorderedDisplayIds);

    dragFromId = null;
    dragOverId = null;
  }

  /** Turn the visible sequence back into question order and narrative positions. */
  function setDisplayOrder(ids: string[]) {
    const narrativesById = new Map((config.customNarratives ?? []).map(n => [n.id, n]));
    const orderedNarratives: NonNullable<typeof config.customNarratives> = [];
    const questionIds: string[] = [];
    let afterQuestionId: string | null = null;
    for (const id of ids) {
      const narrative = narrativesById.get(id);
      if (narrative) orderedNarratives.push({ ...narrative, afterQuestionId });
      else { questionIds.push(id); afterQuestionId = id; }
    }
    config.selectedIds = questionIds;
    config.customNarratives = orderedNarratives;
  }

  function addNarrative(afterQuestionId: string | null = selectedQuestions.at(-1)?.id ?? null) {
    const narrative = { id: createId(), body: '', afterQuestionId };
    config.customNarratives = [...(config.customNarratives ?? []), narrative];
    selectPickerTab('selected');
    showSelectedItem(narrative.id);
    testNarrativeEditor.start(narrative, true);
  }

  function canMoveSelectedItem(index: number, direction: -1 | 1): boolean {
    const item = selectedItems[index];
    const adjacent = selectedItems[index + direction];
    return !!item && !!adjacent && (item.kind === 'narrative' || adjacent.kind === 'narrative'
      || !config.mcqFirst || isMCQ(item.question) === isMCQ(adjacent.question));
  }

  async function moveSelectedItem(id: string, direction: -1 | 1) {
    const ids = selectedItems.map(item => item.id);
    const index = ids.indexOf(id);
    if (index < 0 || !canMoveSelectedItem(index, direction)) return;
    const target = index + direction;
    [ids[index], ids[target]] = [ids[target], ids[index]];
    setDisplayOrder(ids);
    showSelectedItem(id);
    await tick();
    const card = selectedCard(id);
    const buttons = card?.querySelectorAll<HTMLButtonElement>('[data-move]');
    const button = buttons?.[direction === -1 ? 0 : 1];
    const next = button?.disabled ? buttons?.[direction === -1 ? 1 : 0] : button;
    const more = next?.closest('details');
    if (more) more.open = true;
    next?.focus();
  }

  function handleSettingsResize(e: MouseEvent) {
    e.preventDefault();
    const startX = e.clientX;
    const startW = settingsPanelWidth;
    let dragged = false;

    function onMove(ev: MouseEvent) {
      if (!dragged && Math.abs(ev.clientX - startX) > 4) dragged = true;
      if (dragged) {
        const delta = ev.clientX - startX;
        const newWidth = Math.max(240, Math.min(450, startW + delta));
        settingsPanelWidth = newWidth;
      }
    }
    function onUp() {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    }
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }

  function handlePickerResize(e: MouseEvent) {
    e.preventDefault();
    const startX = e.clientX;
    const startW = pickerPanelWidth;
    let dragged = false;

    function onMove(ev: MouseEvent) {
      if (!dragged && Math.abs(ev.clientX - startX) > 4) dragged = true;
      if (dragged) {
        const delta = ev.clientX - startX;
        const newWidth = Math.max(240, Math.min(500, startW - delta));
        pickerPanelWidth = newWidth;
      }
    }
    function onUp() {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    }
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }

  function selectAll() {
    const toAdd = visibleQuestions
      .filter(q => !q.renderError)
      .map((q) => q.id)
      .filter((id) => !testEditor.selectedIdsBySource.has(id));
    config.selectedIds = [...config.selectedIds, ...toAdd];
  }

  function selectRandom(n: number) {
    const pool = visibleQuestions
      .filter(q => !q.renderError)
      .map((q) => q.id)
      .filter((id) => !testEditor.selectedIdsBySource.has(id));
    config.selectedIds = [...config.selectedIds, ...pool.sort(() => Math.random() - 0.5).slice(0, n)];
  }

  function clearSelection() { config.selectedIds = []; config.customNarratives = []; }

  // Parse choices out of old-format bodies where grid is embedded as Typst markup.
  function extractChoicesFromBody(body: string): Record<string, string> | null {
    const gridIdx = body.lastIndexOf('\n\n#grid(');
    if (gridIdx === -1) return null;
    const gridPart = body.slice(gridIdx);
    const choices: Record<string, string> = {};
    for (const m of gridPart.matchAll(/\[\*\(([A-E])\)\*\s*(.*?)\]/g)) {
      choices[m[1]] = m[2].trim();
    }
    return Object.keys(choices).length >= 2 ? choices : null;
  }

  function getChoices(q: (typeof bank.questions)[0]): Record<string, string> | null {
    return q.choices && Object.keys(q.choices).length >= 2
      ? q.choices
      : extractChoicesFromBody(q.body);
  }

  function openBuildDisplay(question: Question, scope: readonly Question[], origin: 'browse' | 'selected') {
    const testId = activeTestId;
    const tabId = testTabs.activeTabId;
    const activeBankId = bankView.activeBankId;
    const applyOrder = (item: DisplayModeQuestion): DisplayModeQuestion => {
      const override = config.choiceOverrides[item.id];
      return override ? { ...item, choices: override.choices, answer: override.solution || item.answer } : item;
    };
    const project = (item: Question) => applyOrder({ ...item, narrative: resolveQuestionNarrative(item, testNarratives)?.body });
    const questions = scope.map(project);
    displayMode.open({
      title: 'Build · Question display',
      questions,
      initialId: question.id,
      questionFor: item => {
        if (bankView.activeBankId !== activeBankId || activeTestId !== testId || testTabs.activeTabId !== tabId) return;
        if (origin === 'selected') {
          const edit = testQuestionEditor.session;
          if (edit && edit.testId === testId && edit.questionId === item.id && config.selectedIds.includes(item.id)) {
            const draft = displayQuestionFromDraft(edit.draft, testNarratives, item.id);
            return edit.draft.original && sameTestChoices(draft, edit.draft.original) ? applyOrder(draft) : draft;
          }
          const live = questionsById.get(item.id);
          return live && project(live);
        }
        const source = workspaceCatalog.sources[item.id];
        const sourceBankId = source?.bankId ?? activeBankId;
        const sourceId = source?.questionId ?? item.id;
        const draft = editor.findBankDraft(sourceId, sourceBankId);
        if (draft) return displayQuestionFromDraft(draft, sourceBankId === activeBankId ? narratives.narratives : [], item.id);
        const live = sourceBankId === activeBankId
          ? bank.questions.find(entry => entry.id === sourceId)
          : workspaceCatalog.questions.find(entry => entry.id === item.id);
        if (live) return project({ ...live, id: item.id });
      },
      imagesFor: () => workspaceCatalog.images,
      onLocate: async item => {
        window.location.hash = '#/build';
        pickerVisible = true;
        if (window.matchMedia('(max-width: 760px)').matches) pickerExpanded = true;
        selectPickerTab(origin);
        if (origin === 'browse') {
          const index = visibleQuestions.findIndex(candidate => candidate.id === item.id);
          if (index >= 0) pickerPage = Math.floor(index / PICKER_PAGE_SIZE);
        } else showSelectedItem(item.id);
        await tick();
        const panel = origin === 'selected' ? '.selected-list' : '.picker-list';
        await revealLocatedQuestion(() => document.querySelector<HTMLElement>(`${panel} [data-display-question-id="${CSS.escape(item.id)}"]`));
      },
    });
  }

  function shuffleChoices(q: (typeof bank.questions)[0]) {
    const srcChoices = getChoices(q);
    if (!srcChoices) return;
    // Start from original question choices (not current override) so re-shuffling is fair
    const origLetters = Object.keys(srcChoices);
    for (let i = origLetters.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [origLetters[i], origLetters[j]] = [origLetters[j], origLetters[i]];
    }
    const newChoices: Record<string, string> = {};
    let newSolution = '';
    const correctOrig = (q.answer ?? q.solution ?? '').toUpperCase(); // q.answer preferred; q.solution for legacy
    origLetters.forEach((origLetter, idx) => {
      const newLetter = String.fromCharCode(65 + idx);
      newChoices[newLetter] = srcChoices[origLetter];
      if (origLetter === correctOrig) newSolution = newLetter;
    });
    config.choiceOverrides = { ...config.choiceOverrides, [q.id]: { choices: newChoices, solution: newSolution } };
  }

  function resetChoiceOrder(qId: string) {
    const { [qId]: _, ...rest } = config.choiceOverrides;
    config.choiceOverrides = rest;
  }

  const choiceColumnCounts = [1, 2, 3, 4, 5] as const;
  function setChoiceColumns(questionId: string, value: string) {
    const overrides = { ...config.mcqChoiceColumnOverrides };
    if (value === 'test') delete overrides[questionId];
    else overrides[questionId] = value === 'auto' ? 'auto' : Number(value) as McqChoiceColumns;
    config.mcqChoiceColumnOverrides = Object.keys(overrides).length ? overrides : undefined;
  }

  const equationFixes: { mode: EquationLayout; label: string }[] = [
    { mode: 'reclaim-indent', label: 'Reclaim equation indent' },
    { mode: 'shrink', label: 'Shrink to fit' },
    { mode: 'full-width', label: 'Full width' },
  ];
  const equationOverrideKey = {
    question: 'equationLayoutOverrides',
    solution: 'solutionEquationLayoutOverrides',
  } as const;
  let equationIndentEnabled = $derived(config.customPreamble === undefined
    ? config.flushLeftMath !== false : config.customPreamble.includes(displayMathRules({})));

  let previewLayout = $state.raw<{ source: string; values: unknown[] | null }>();
  let checkedEquationValues = $derived(previewLayout?.source === previewDocumentSource ? previewLayout.values : null);
  let equationsReady = $derived(checkedEquationValues !== null);
  let equationMeasurements = $derived.by(() => {
    const measurements = new Map<string, Map<EquationScope, number | null>>();
    for (const value of checkedEquationValues ?? []) {
      if (!value || typeof value !== 'object') continue;
      const { id, scope, scale } = value as Partial<EquationLayoutMeasurement>;
      if (typeof id !== 'string' || (scope !== 'question' && scope !== 'solution') || !equationLabels.has(id)) continue;
      if (scale !== null && (typeof scale !== 'number' || !Number.isFinite(scale) || scale <= 0 || scale >= 1)) continue;
      const scopes = measurements.get(id) ?? new Map<EquationScope, number | null>();
      const previous = scopes.get(scope);
      if (previous === undefined || scale === null || (previous !== null && scale < previous)) scopes.set(scope, scale);
      measurements.set(id, scopes);
    }
    return measurements;
  });
  function isSmallEquation(scale: number | null | undefined) {
    return typeof scale === 'number' && scale * 100 < SMALL_EQUATION_SCALE_PERCENT;
  }
  let equationReviewIds = $derived(new Set(
    [...equationMeasurements].filter(([, scopes]) => [...scopes.values()].some(scale => scale === null || isSmallEquation(scale)))
      .map(([id]) => id),
  ));
  let pendingEquationShrinks = $derived.by(() => {
    const pending: EquationLayoutTarget[] = [];
    for (const [id, scopes] of equationMeasurements) {
      for (const [scope, scale] of scopes) {
        if (scale === null && config[equationOverrideKey[scope]]?.[id] !== 'shrink') pending.push({ id, scope });
      }
    }
    return pending;
  });

  function equationNotices(id: string) {
    const scopes: EquationScope[] = [];
    if (config.pageColumns === 2) scopes.push('question');
    if (config.showAnswerKey && config.answerKeyColumns === 2) scopes.push('solution');
    return scopes.map(scope => {
      const scale = equationMeasurements.get(id)?.get(scope);
      return {
        id, scope, scale,
        overflow: scale === null,
        smallPrint: isSmallEquation(scale),
        mode: config[equationOverrideKey[scope]]?.[id],
      };
    }).filter(notice => notice.scale !== undefined || notice.mode);
  }

  async function reviewEquationWarnings() {
    const id = selectedQuestions.find(q => equationReviewIds.has(q.id))?.id;
    if (!id) return;
    selectPickerTab('selected');
    showSelectedItem(id);
    const card = await revealLocatedQuestion(() => selectedList?.querySelector<HTMLElement>(`[data-selected-id="${CSS.escape(id)}"]`) ?? null);
    card?.querySelector<HTMLElement>('.overflowing summary, .small-print summary')?.focus({ preventScroll: true });
  }

  function shrinkAllWideEquations() {
    if (testEditor.transitioning || !pendingEquationShrinks.length) return;
    const pending = pendingEquationShrinks;
    for (const scope of ['question', 'solution'] as const) {
      const entries = pending.filter(item => item.scope === scope).map(({ id }) => [id, 'shrink'] as const);
      if (!entries.length) continue;
      const key = equationOverrideKey[scope];
      config[key] = { ...config[key], ...Object.fromEntries(entries) };
    }
    testEditor.checkpoint();
    document.getElementById(`picker-tab-${pickerTab}`)?.focus({ preventScroll: true });
  }

  function setEquationLayout(event: MouseEvent, { id, scope }: EquationLayoutTarget, mode?: EquationLayout) {
    if (testEditor.transitioning || !equationLabels.has(id)) return;
    const button = event.currentTarget as HTMLButtonElement;
    if (mode) button.closest('details')?.querySelector('summary')?.focus();
    else button.closest('.sel-item')?.querySelector<HTMLButtonElement>('[data-edit-selected]')?.focus();
    const key = equationOverrideKey[scope];
    const { [id]: _, ...rest } = config[key] ?? {};
    const overrides = mode ? { ...rest, [id]: mode } : rest;
    config[key] = Object.keys(overrides).length ? overrides : undefined;
    testEditor.checkpoint();
  }

  function editOverflowingEquation({ id, scope }: EquationLayoutTarget) {
    const question = questionsById.get(id);
    const label = equationLabels.get(id);
    if (question && label) testQuestionEditor.start(question, label, scope);
  }

  /** Scramble the question order; a generated section's lettered questions stay together. */
  function scrambleQuestions() {
    config.selectedIds = scrambleOrder(config.selectedIds, (id) => questionsById.get(id)?.taskGroup?.id);
  }

  // ── Swapping for questions that assess the same thing ─────────────────
  let swapFor = $state<string | null>(null);
  let versionNote = $state('');
  /** Bank questions that could replace `q`: same indicator first, then same section. */
  function alternatives(q: Question, taken: ReadonlySet<string> = new Set(config.selectedIds)): SwapMatch[] {
    return swapMatches(q, bankPool([]).filter((other) => !other.renderError), indicatorCatalog.index, taken);
  }
  function swapQuestion(q: Question, replacement: Question) {
    swapFor = null;
    testEditor.swapQuestions([[q.id, replacement.id]]);
  }
  /**
   * Another version of the test: each question is swapped for a random alternative from the
   * best level it has (same indicator, else same section), never one the test already uses.
   */
  function makeVersion() {
    const taken = new Set(config.selectedIds);
    const pairs: [string, string][] = [];
    for (const q of selectedQuestions) {
      const matches = alternatives(q, taken);
      const best = matches.filter((m) => m.level === matches[0]?.level);
      if (!best.length) continue;
      const pick = best[Math.floor(Math.random() * best.length)].question;
      taken.add(pick.id);
      pairs.push([q.id, pick.id]);
    }
    const swapped = testEditor.swapQuestions(pairs);
    const kept = selectedQuestions.length - swapped;
    versionNote = swapped
      ? `Swapped ${swapped} question${swapped === 1 ? '' : 's'}${kept ? `; ${kept} had no alternative` : ''}. Use Save as to keep this as a separate version.`
      : 'No question has an alternative with the same indicator or section.';
  }

  function shuffleAllMCQ() {
    for (const q of selectedQuestions) {
      if (getChoices(q)) shuffleChoices(q);
    }
  }



  /**
   * The editable original behind a picker row, or null when there is none.
   *
   * With a workspace connected the picker lists catalog copies, whose ids are
   * rewritten per bank. A copy of the active bank's own question is still
   * editable — it just has to be mapped back to the original the bank holds.
   * Copies belonging to another bank are not, since editing them would not
   * reach the bank that owns them.
   */
  function editableOriginal(q: (typeof bank.questions)[0]): (typeof bank.questions)[0] | null {
    const source = workspaceCatalog.sources[q.id];
    // Look the question up in the bank: a saved test's row may be its frozen copy.
    if (!source) return bank.questions.find((original) => original.id === q.id) ?? null;
    if (source.bankId !== bankWorkspaces.activeBankId) return null;
    return bank.questions.find((original) => original.id === source.questionId) ?? null;
  }

  /** Picker rows edit the bank question itself. */
  function editQuestion(q: (typeof bank.questions)[0]): void {
    const original = editableOriginal(q);
    if (original) openInEditor(original);
  }

  function editTitle(q: (typeof bank.questions)[0]): string {
    if (editableOriginal(q)) return 'Edit this question';
    return 'Switch to the source bank to edit its original question';
  }

  // ── Question hover preview ────────────────────────────────────────────
  let currentTheme = $state(document.documentElement.getAttribute('data-theme') ?? 'auto');
  $effect(() => {
    const obs = new MutationObserver(() => {
      currentTheme = document.documentElement.getAttribute('data-theme') ?? 'auto';
    });
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => obs.disconnect();
  });
  let prefersDark = $state(window.matchMedia('(prefers-color-scheme: dark)').matches);

  const MAX_HOVER_CACHE_ENTRIES = 96;
  const MAX_HOVER_CACHE_CHARACTERS = 4_000_000;
  const hoverConsumerId = previewConsumer('build-hover');
  const hoverCache = new Map<string, string>();
  let hoverCacheCharacters = 0;

  let hoveredQ      = $state<(typeof bank.questions)[0] | null>(null);
  let hoverSvg      = $state<string | null>(null);
  let hoverBusy     = $state(false);
  let hoverY        = $state(0);
  let hoverPopupEl  = $state<HTMLDivElement | null>(null);
  let hoverPopupH   = $state(100);
  let hoverEnterTimer: ReturnType<typeof setTimeout> | null = null;
  let hoverLeaveTimer: ReturnType<typeof setTimeout> | null = null;

  $effect(() => {
    const el = hoverPopupEl;
    if (!el) return;
    const ro = new ResizeObserver(() => { hoverPopupH = el.offsetHeight; });
    ro.observe(el);
    return () => ro.disconnect();
  });

  function hoverCacheKey(source: string): string {
    return `${imageStore.revisionOf(scanImageRefs(source))}\n${source}`;
  }

  function cacheHoverSvg(key: string, svg: string) {
    if (hoverCache.has(key)) {
      hoverCacheCharacters -= key.length + hoverCache.get(key)!.length;
      hoverCache.delete(key);
    }
    if (key.length + svg.length > MAX_HOVER_CACHE_CHARACTERS) return;
    hoverCache.set(key, svg);
    hoverCacheCharacters += key.length + svg.length;
    while (hoverCache.size > MAX_HOVER_CACHE_ENTRIES || hoverCacheCharacters > MAX_HOVER_CACHE_CHARACTERS) {
      const oldest = hoverCache.keys().next().value!;
      hoverCacheCharacters -= oldest.length + hoverCache.get(oldest)!.length;
      hoverCache.delete(oldest);
    }
  }

  $effect(() => {
    if (active) return;
    if (hoverEnterTimer) clearTimeout(hoverEnterTimer);
    if (hoverLeaveTimer) clearTimeout(hoverLeaveTimer);
    hoveredQ = null;
  });

  function onPickerEnter(q: (typeof bank.questions)[0], e: MouseEvent) {
    if (hoverLeaveTimer) { clearTimeout(hoverLeaveTimer); hoverLeaveTimer = null; }
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const targetY = rect.top + rect.height / 2;
    if (hoverEnterTimer) { clearTimeout(hoverEnterTimer); hoverEnterTimer = null; }
    const key = hoverCacheKey(hoverSource(q));
    if (hoverCache.has(key)) {
      // Already cached — update instantly, no delay
      hoverY = targetY;
      hoveredQ = q;
    } else {
      // Not cached — short delay so quick mouse passes don't flash a spinner
      hoverEnterTimer = setTimeout(() => {
        hoverY = targetY;
        hoveredQ = q;
      }, 100);
    }
  }

  function onPickerLeave() {
    if (hoverEnterTimer) { clearTimeout(hoverEnterTimer); hoverEnterTimer = null; }
    hoverLeaveTimer = setTimeout(() => { hoveredQ = null; }, 80);
  }

  function hoverSource(q: (typeof bank.questions)[0]): string {
    const colors = getThemeColors(currentTheme, prefersDark);
    const resolvedNarrative = resolveQuestionNarrative(q, narratives.narratives);
    const structured = formatQuestionParts(q, !resolvedNarrative);
    const formattedBody = q.choices && Object.keys(q.choices).length >= 2
      ? formatBody(structured, q.choices) : structured;
    const bodyWithNarrative = resolvedNarrative?.body.trim()
      ? `${resolvedNarrative.body.trim()}\n\n${formattedBody}`
      : formattedBody;
    const graphTypst = q.graphTypst?.trim();
    const body = graphTypst && !(/Recovered graph/i.test(graphTypst) && /Recovered graph/i.test(bodyWithNarrative))
      ? `${bodyWithNarrative}\n\n${graphTypst}`
      : bodyWithNarrative;
    const imports = autoImports(body);
    return `${imports}#set page(width: 13cm, height: auto, margin: 0.75cm, fill: rgb("${colors.bgTypst}"))
#set text(font: "New Computer Modern", size: 13pt, fill: rgb("${colors.textTypst}"))
#set par(justify: false)

${body}`;
  }

  $effect(() => {
    const selected = hoveredQ;
    const q = selected ? questionsById.get(selected.id) ?? selected : null;
    if (!active || !q) { hoverSvg = null; hoverBusy = false; return; }
    const source = hoverSource(q);
    const key = hoverCacheKey(source);
    const cached = hoverCache.get(key);
    if (cached) {
      cacheHoverSvg(key, cached);
      hoverSvg = cached;
      hoverBusy = false;
      return;
    }
    hoverSvg = null;
    hoverBusy = true;
    let cancelled = false;
    // Render the question under the pointer, without compiling the rest of the bank.
    void compileSvg(source, { consumer: hoverConsumerId, priority: 'interactive' }).then((result) => {
      if (cancelled || result.cancelled) return;
      hoverBusy = false;
      if (result.svg) {
        cacheHoverSvg(key, result.svg);
        hoverSvg = result.svg;
      }
    });
    return () => { cancelled = true; cancelPreview(hoverConsumerId); };
  });

  let settingsPanelWidth = $state(300);
  let settingsVisible    = $state(true);
  let settingsSections = $state({ advanced: false, questions: true, header: true, answerKey: true, scoring: false });
  let pickerPanelWidth   = $state(320);
  let pickerVisible      = $state(true);
  let pickerExpanded = $state(false);
  let pickerExpandButton = $state<HTMLButtonElement>();
  let pickerToggleButton = $state<HTMLButtonElement>();

  async function showPrintLayoutSettings() {
    settingsVisible = true;
    pickerExpanded = false;
    await tick();
    const paper = document.querySelector<HTMLSelectElement>('#t-paper');
    paper?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    paper?.focus();
  }

  async function togglePickerExpanded() {
    const list = pickerTab === 'selected' ? selectedList : undefined;
    const anchor = list && Array.from(list.querySelectorAll<HTMLElement>('[data-selected-id]'))
      .find(card => card.offsetTop + card.offsetHeight > list.scrollTop);
    const offset = anchor && list ? list.scrollTop - anchor.offsetTop : 0;
    pickerExpanded = !pickerExpanded;
    filtersOpen = false;
    if (hoverEnterTimer) { clearTimeout(hoverEnterTimer); hoverEnterTimer = null; }
    hoveredQ = null;
    await tick();
    if (anchor && list === selectedList && list) list.scrollTop = anchor.offsetTop + offset;
    const button = pickerExpanded || (pickerVisible && !window.matchMedia('(max-width: 760px)').matches)
      ? pickerExpandButton : pickerToggleButton;
    button?.focus({ preventScroll: true });
  }

  function handlePickerEscape(event: KeyboardEvent) {
    if (event.key !== 'Escape' || event.defaultPrevented || !pickerExpanded || filtersOpen) return;
    if (!active || !(event.target instanceof Element) || !event.target.closest('.picker-panel')) return;
    event.preventDefault();
    void togglePickerExpanded();
  }
  function togglePickerVisible() {
    // On narrow screens the picker occupies the workspace instead of a sidebar.
    if (window.matchMedia('(max-width: 760px)').matches) {
      togglePickerExpanded();
    } else {
      pickerVisible = !pickerVisible;
    }
  }

  let pickerTab = $state<'browse' | 'selected'>('browse');
  let expandLabel = $derived(pickerExpanded ? 'Return to preview'
    : pickerTab === 'selected' ? 'Expand selected questions' : 'Expand question picker');
  let dragFromId = $state<string | null>(null);
  let dragOverId = $state<string | null>(null);

  function selectPickerTab(tab: 'browse' | 'selected') {
    pickerTab = tab;
    filtersOpen = false;
    if (hoverEnterTimer) { clearTimeout(hoverEnterTimer); hoverEnterTimer = null; }
    hoveredQ = null;
  }

  let addedQuestionNotice = $state<{ id: string; bankName?: string } | null>(null);
  function openNewTestQuestion() {
    if (testQuestionEditor.startNew()) {
      addedQuestionNotice = null;
      selectPickerTab('selected');
    }
  }
  $effect(() => {
    const added = testQuestionEditor.addedQuestion;
    if (!active || !added) return;
    untrack(() => {
      testQuestionEditor.addedQuestion = null;
      if (!config.selectedIds.includes(added.id)) return;
      addedQuestionNotice = added;
      selectPickerTab('selected');
      showSelectedItem(added.id);
      void revealLocatedQuestion(() => document.querySelector<HTMLElement>(`.selected-list [data-display-question-id="${CSS.escape(added.id)}"]`));
    });
  });

  function handlePickerTabKeydown(event: KeyboardEvent) {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const tab = event.key === 'Home' ? 'browse' : event.key === 'End' ? 'selected'
      : pickerTab === 'browse' ? 'selected' : 'browse';
    selectPickerTab(tab);
    document.getElementById(`picker-tab-${tab}`)?.focus();
  }

  // Responsive: auto-hide picker on small screens (only on initial load)
  $effect.pre(() => {
    const width = window.innerWidth;
    // On initial load of page on small screens, start with picker hidden
    // Users can still show it with the toolbar button
    if (width < 1024) {
      pickerVisible = false;
    }
  });

  let randomCount = $state(5);

  // ── Per-question answer-space overrides ───────────────────────────────
  function setDefaultSpace(value: number) {
    if (!Number.isFinite(value) || value < 0 || value > 20) return;
    if (config.answerSpaceFill) config.answerSpaceFillMinimum = value;
    else config.answerSpace = value;
  }

  function setDefaultFill(enabled: boolean) {
    if (enabled) {
      config.answerSpaceFillMinimum = config.answerSpace;
    } else if (config.answerSpaceFillMinimum !== undefined) {
      config.answerSpace = config.answerSpaceFillMinimum;
      config.answerSpaceFillMinimum = undefined;
    }
    config.answerSpaceFill = enabled || undefined;
  }

  function setSpace(id: string, value: number) {
    if (!Number.isFinite(value) || value < 0 || value > 20) return;
    const fills = fillsAnswerSpace(config, id);
    if (value === defaultAnswerSpace(config) && (!config.answerSpaceFill || fills)) {
      clearSpaceOverride(id);
      return;
    }
    // A custom amount normally disables inherited fill. Keep fill active when editing its minimum.
    if (config.answerSpaceFill && fills && !hasVfill(id)) {
      setAfterLayout(id, { vfill: true, pagebreak: hasPageBreak(id) });
    }
    config.answerSpaceOverrides = { ...config.answerSpaceOverrides, [id]: value };
  }

  function clearSpaceOverride(id: string) {
    const next = { ...config.answerSpaceOverrides };
    delete next[id];
    config.answerSpaceOverrides = next;
  }

  function adjustNumberInput(el: HTMLInputElement, delta: number) {
    const current = parseFloat(el.value) || 0;
    const min = parseFloat(el.min) || 0;
    const max = parseFloat(el.max) || Infinity;
    const step = parseFloat(el.step) || 1;
    const newVal = Math.max(min, Math.min(max, current + delta * step));
    el.value = newVal.toString();
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }

  // Input refs for number controls
  let randomInput: HTMLInputElement;

  function hasOverride(id: string): boolean {
    return id in config.answerSpaceOverrides;
  }

  function hasVfill(questionId: string): boolean {
    return config.pageBreakAfter[questionId]?.vfill === true;
  }

  function hasPageBreak(questionId: string): boolean {
    return config.pageBreakAfter[questionId]?.pagebreak === true;
  }

  function isBonusQuestion(questionId: string): boolean {
    return config.bonusQuestionIds?.includes(questionId) ?? false;
  }

  function toggleBonusQuestion(questionId: string): void {
    const ids = new Set(config.bonusQuestionIds ?? []);
    if (ids.has(questionId)) ids.delete(questionId);
    else ids.add(questionId);
    config.bonusQuestionIds = [...ids];
  }

  function setAfterLayout(id: string, next: { vfill?: boolean; pagebreak?: boolean }) {
    const updated = { ...config.pageBreakAfter };
    if (next.vfill || next.pagebreak) {
      updated[id] = {
        vfill: next.vfill ? true : undefined,
        pagebreak: next.pagebreak ? true : undefined,
      };
    } else {
      delete updated[id];
    }
    config.pageBreakAfter = updated;
  }

  function togglePageBreak(id: string) {
    setAfterLayout(id, {
      vfill: hasVfill(id),
      pagebreak: !hasPageBreak(id),
    });
  }

  function toggleVfill(id: string) {
    const fills = fillsAnswerSpace(config, id);
    const inheritsFill = !fills && config.answerSpaceFill === true && questionAnswerSpace(config, id) === defaultAnswerSpace(config);
    if (inheritsFill) clearSpaceOverride(id);
    if (fills && config.answerSpaceFill && !hasOverride(id)) {
      config.answerSpaceOverrides = { ...config.answerSpaceOverrides, [id]: questionAnswerSpace(config, id) };
    }
    setAfterLayout(id, {
      vfill: !fills && !inheritsFill,
      pagebreak: hasPageBreak(id),
    });
  }

  // ── Custom preamble ───────────────────────────────────────────────────
  const customPreambleActive = $derived(config.customPreamble !== undefined);

  async function enableCustomPreamble() {
    config.customPreamble = generatePreamble(config);
    await tick();
    const preamble = document.querySelector<HTMLTextAreaElement>('#t-custom-preamble');
    preamble?.focus();
    preamble?.setSelectionRange(0, 0);
    if (preamble) preamble.scrollTop = 0;
  }

  async function disableCustomPreamble() {
    config.customPreamble = undefined;
    await tick();
    document.getElementById('t-custom-preamble-enable')?.focus();
  }

  // Recovery is synchronous; named tests are committed through the library
  // after a short debounce, including their frozen questions and image assets.
  $effect(() => {
    testEditor.serializedConfig;
    untrack(() => testEditor.checkpoint());
  });

  $effect(() => {
    if (!active) untrack(() => void testEditor.flush());
  });

  $effect(() => {
    const checkpoint = () => testEditor.checkpoint();
    const visibility = () => {
      if (document.visibilityState === 'hidden') void testEditor.flush();
    };
    const beforeUnload = (event: BeforeUnloadEvent) => {
      checkpoint();
      if (testEditor.recoveryError) { event.preventDefault(); event.returnValue = ''; }
    };
    const keydown = (event: KeyboardEvent) => {
      if (active && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        void handleSave();
      } else if (active && appSettings.testTabsEnabled && event.altKey && !event.ctrlKey && !event.metaKey) {
        const key = event.key.toLowerCase();
        if (key === 'w') {
          event.preventDefault();
          void closeTestTab(testTabs.activeTabId);
        } else if (key === 't') {
          event.preventDefault();
          if (event.shiftKey) void reopenTestTab();
          else void handleNewTest();
        }
      }
    };
    window.addEventListener('pagehide', checkpoint);
    window.addEventListener('beforeunload', beforeUnload);
    window.addEventListener('keydown', keydown);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      checkpoint();
      window.removeEventListener('pagehide', checkpoint);
      window.removeEventListener('beforeunload', beforeUnload);
      window.removeEventListener('keydown', keydown);
      document.removeEventListener('visibilitychange', visibility);
    };
  });

  // ── Test library handlers ──────────────────────────────────────────────────
  async function loadSavedTest(id: string) {
    const opened = appSettings.testTabsEnabled ? await testTabs.openSaved(id) : await testEditor.open(id);
    if (opened) savedPanelVisible = false;
  }

  async function startNewFromLibrary() {
    await handleNewTest();
    savedPanelVisible = false;
  }

  function handleSaveAs() {
    saveDialogStore.open(config, allClasses, selectedClassIds.length === 1 ? selectedClassIds[0] : '', handleSaveConfirm);
  }

  async function handleSaveConfirm(result: {
    name: string;
    classId: string | null;
    unitId: string | null;
    testType: TestType | null;
  }) {
    if (await testEditor.saveAs(result)) saveDialogStore.close();
  }

  async function handleSave() {
    if (!activeTestId) { handleSaveAs(); return; }
    await testEditor.flush();
  }

  async function handleNewTest(resume = false) {
    const unnamed = activeTestId ? testEditor.unnamedDraft : config;
    const defaults = appSettings.createDefaultTestConfig(initialTestTitle());
    if (appSettings.testTabsEnabled) {
      const next = resume && testEditor.unnamedDraft ? testEditor.unnamedDraft : defaults;
      if (resume) {
        testEditor.unnamedDraft = undefined;
        testEditor.checkpoint();
      }
      if (!await testTabs.newBlank(next)) return;
      savedPanelVisible = false;
      selectPickerTab('browse');
      return;
    }
    if (!resume && unnamed && JSON.stringify({ ...unnamed, date: '' }) !== JSON.stringify({ ...defaults, date: '' })
      && !window.confirm('Start a new test and discard the unnamed draft? Use Save As first if you want to keep it.')) return;
    if (!await testEditor.newTest(defaults, resume)) return;
    selectPickerTab('browse');
  }

  async function activateTestTab(id: string) {
    if (await testTabs.activate(id)) savedPanelVisible = false;
  }

  async function closeTestTab(id: string) {
    const defaults = appSettings.createDefaultTestConfig(initialTestTitle());
    await testTabs.close(id, defaults);
  }

  async function reopenTestTab() {
    if (await testTabs.reopenClosed()) savedPanelVisible = false;
  }

  function handleDeleteSaved(id: string) {
    const entry = testLibrary.get(id);
    if (!entry || !window.confirm(`Delete “${entry.name}” permanently? Archive it instead if you may need it later.`)) return;
    testEditor.delete(id);
  }

  function archiveSavedTest(entry: SavedTest) {
    if (entry.archivedAt) testLibrary.restore(entry.id);
    else testLibrary.archive(entry.id);
  }

  function beginRename(entry: SavedTest) {
    // Open the save dialog to edit the entry
    saveDialogStore.openForEdit(entry, allClasses, (result) => {
      try {
        const previousType = entry.testType;
        testLibrary.updateMetadata(entry.id, {
          name: result.name,
          classId: result.classId,
          unitId: result.unitId,
          testType: result.testType,
        });
        if (result.testType !== previousType) {
          gradebook.updateAssessmentsForSavedTest(entry.id, { testType: result.testType });
        }
      } catch (e) {
        console.error('Edit failed:', e);
      }
    });
  }

  function startToolbarRename() {
    if (activeTestId) {
      const entry = testLibrary.get(activeTestId);
      if (entry) {
        toolbarNameInput = entry.name;
        editingToolbarName = true;
        tick().then(() => toolbarNameInputEl?.focus());
      }
    }
  }

  function commitToolbarRename() {
    if (activeTestId && toolbarNameInput.trim()) {
      testLibrary.rename(activeTestId, toolbarNameInput.trim());
    }
    editingToolbarName = false;
    toolbarNameInput = '';
  }

  async function addSavedTestToGradebook(entry: SavedTest) {
    if (!appSettings.gradebookExperimentalEnabled) return;
    if (gradebook.sections.length === 0) {
      window.alert('Create a Gradebook section before adding saved tests.');
      window.location.hash = '/gradebook';
      return;
    }

    const candidates = gradebook.sections.filter((section) => !section.archivedAt && !section.trashedAt)
      .sort((left, right) => Number(savedTestFitsSection(entry, right)) - Number(savedTestFitsSection(entry, left)));
    if (candidates.length === 0) {
      window.alert('Create or restore an active Gradebook section to add this test.');
      return;
    }
    const section = chooseGradebookSection(candidates);
    if (!section) return;
    try {
      const saved = await testLibrary.read(entry.id);
      if (!saved) throw new Error('This saved test is no longer available.');
      const assessment = gradebook.createAssessmentFromSavedTest(saved, bank.questions, section.id);
      window.alert(`Added "${assessment.savedTestName}" to ${section.name}.`);
      window.location.hash = '/gradebook';
    } catch (error) { appState.showNotice(String(error)); }
  }

  function chooseGradebookSection(candidates: GradebookSection[]) {
    if (candidates.length === 1) return candidates[0];

    const promptText = [
      'Add this saved test to which gradebook section?',
      ...candidates.map((section, index) => `${index + 1}. ${section.name}${section.termLabel ? ` (${section.termLabel})` : ''}`),
    ].join('\n');
    const answer = window.prompt(promptText, '1');
    if (answer === null) return null;
    const index = Number(answer) - 1;
    return Number.isInteger(index) ? candidates[index] ?? null : null;
  }
</script>

<svelte:window onkeydown={handlePickerEscape} />
<div class="build-tab" class:picker-expanded={pickerExpanded}>
  <!-- Toolbar -->
  <div id="tut-test-toolbar" class="test-toolbar">
    <div class="toolbar-left">
      {#if !pickerExpanded}
      <button class:active={savedPanelVisible} class="ghost small" aria-expanded={savedPanelVisible} onclick={() => (savedPanelVisible = !savedPanelVisible)} title={savedPanelVisible ? 'Return to the test editor' : 'Open the saved test library'}>
        {savedPanelVisible ? '← Back to editor' : '▦ Saved Tests'}
      </button>
      {#if !savedPanelVisible}
      <button class="ghost small" aria-expanded={settingsVisible} aria-controls={settingsVisible ? 'build-settings' : undefined} onclick={() => (settingsVisible = !settingsVisible)}>
        {settingsVisible ? 'Hide settings' : 'Show settings'}
      </button>
      <button class="ghost small" bind:this={pickerToggleButton} aria-expanded={pickerVisible} onclick={togglePickerVisible}>
        {pickerVisible ? 'Hide questions' : 'Show questions'}
      </button>
      {/if}
      {/if}
    </div>
    <div class="toolbar-center">
      {#if savedPanelVisible}
        <span class="test-name">Saved test library</span>
      {:else if activeTestId && editingToolbarName}
        <input
          bind:this={toolbarNameInputEl}
          class="toolbar-name-input"
          type="text"
          bind:value={toolbarNameInput}
          onblur={commitToolbarRename}
          onkeydown={(e) => {
            if (e.key === 'Enter') commitToolbarRename();
            if (e.key === 'Escape') { editingToolbarName = false; toolbarNameInput = ''; }
          }}
        />
      {:else if activeTestId}
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <span
          class="test-name"
          role="button"
          tabindex="0"
          ondblclick={startToolbarRename}
          onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') startToolbarRename(); }}
          title="Double-click to rename"
        >
          {testLibrary.get(activeTestId)?.name ?? 'Recovered test'}
        </span>
      {:else}
        <span class="test-name muted">Unsaved test</span>
      {/if}
    </div>
    <div class="toolbar-right">
      {#if !savedPanelVisible}
      <span class="save-status" role="status" title="Named tests save automatically. A local recovery copy is kept immediately; connected folders and sync keep their existing save status.">{testEditor.status}</span>
      {#if activeTestId && testEditor.unnamedDraft}
        <button class="ghost small" onclick={() => handleNewTest(true)} disabled={testEditor.transitioning}>Resume draft</button>
      {/if}
      {#if activeTestId}
        <button class="ghost small" onclick={handleSave} disabled={testEditor.transitioning || (!isDirty && !testEditor.error && !testEditor.recoveryError)} title="Save now (Ctrl/Cmd+S). Changes also save automatically.">Save</button>
      {/if}
      <button class="ghost small" onclick={handleSaveAs} disabled={testEditor.transitioning} title="Save the current test configuration with a name">Save As…</button>
      <button class="ghost small" onclick={() => handleNewTest()} disabled={testEditor.transitioning} title="Start a new unsaved test">New</button>
      {/if}
    </div>
  </div>

  {#if appSettings.testTabsEnabled}
    <div class="test-tab-strip" role="tablist" aria-label="Open tests">
      <div class="test-tab-scroll">
        {#each testTabs.tabs as tab (tab.id)}
          <div class="test-tab" class:active={tab.id === testTabs.activeTabId}>
            <button
              class="test-tab-label"
              role="tab"
              aria-selected={tab.id === testTabs.activeTabId}
              title={testTabs.title(tab)}
              onclick={() => activateTestTab(tab.id)}
            >
              {#if testTabs.dirty(tab)}<span class="tab-dirty" aria-label="Unsaved changes">●</span>{/if}
              <span>{testTabs.title(tab)}</span>
            </button>
            <button class="test-tab-close" aria-label="Close {testTabs.title(tab)}" title="Close tab (Alt+W)" onclick={() => closeTestTab(tab.id)}>×</button>
          </div>
        {/each}
      </div>
      <button class="test-tab-new" aria-label="New blank test tab" title="New test tab (Alt+T)" onclick={() => handleNewTest()}>＋</button>
      <button class="test-tab-reopen" aria-label="Reopen last closed test tab" title="Reopen closed tab (Alt+Shift+T)" disabled={testTabs.closedTabs.length === 0} onclick={reopenTestTab}>↶</button>
    </div>
  {/if}

  {#if testEditor.error || testEditor.recoveryError}
    <div class="save-error" role="alert">
      <span>{testEditor.recoveryError || testEditor.error}</span>
      <button class="ghost small" onclick={() => testEditor.flush()}>Retry save</button>
    </div>
  {/if}

  <!-- Saved Tests Library + Three-Pane Editor -->
  <div class="view-area" inert={testEditor.transitioning} aria-busy={testEditor.transitioning}>
    {#if savedPanelVisible}
      <section class="saved-library" transition:slide={{ axis: 'y', duration: 160 }} aria-label="Saved tests">
        <header class="saved-library-header">
          <div>
            <p class="library-eyebrow">Test library</p>
            <h1>{libraryArchiveMode ? 'Archived tests' : 'Saved tests'}</h1>
            <p>{libraryArchiveMode ? 'Past tests stay available without cluttering your current library.' : 'Find, reuse, and manage your assessments.'}</p>
          </div>
          <div class="library-header-actions">
            <button onclick={() => zipSharing = { importing: true }}>Import tests ZIP</button>
            <button onclick={() => zipSharing = { importing: false }}>Export tests ZIP</button>
            <button class="primary" onclick={startNewFromLibrary}>＋ New test</button>
          </div>
        </header>

        <div class="saved-library-tabs" role="tablist" aria-label="Library section">
          <button role="tab" aria-selected={!libraryArchiveMode} class:active={!libraryArchiveMode} onclick={() => (libraryArchiveMode = false)}>
            Current <span>{activeLibraryCount}</span>
          </button>
          <button role="tab" aria-selected={libraryArchiveMode} class:active={libraryArchiveMode} onclick={() => (libraryArchiveMode = true)}>
            Archive <span>{archivedLibraryCount}</span>
          </button>
        </div>

        <div class="saved-library-tools">
          <label class="library-search">
            <span aria-hidden="true">⌕</span>
            <input type="search" bind:value={librarySearch} placeholder="Search by test, course, or unit…" aria-label="Search saved tests" />
          </label>
          <select bind:value={libraryClass} aria-label="Filter by course">
            <option value="all">All courses</option>
            {#each libraryClasses as cls (cls.id)}<option value={cls.id}>{cls.name}</option>{/each}
            {#if testLibrary.tests.some(entry => !entry.classId)}<option value="__none__">No course</option>{/if}
          </select>
          <select bind:value={librarySort} aria-label="Sort saved tests">
            <option value="edited">Recently edited</option>
            <option value="name">Name A–Z</option>
          </select>
        </div>

        <div class="category-filter" aria-label="Filter by category">
          <button class:active={libraryType === 'all'} onclick={() => (libraryType = 'all')}>All <span>{libraryArchiveMode ? archivedLibraryCount : activeLibraryCount}</span></button>
          {#each TEST_TYPES as type}
            {@const count = testLibrary.tests.filter(entry => (libraryArchiveMode ? Boolean(entry.archivedAt) : !entry.archivedAt) && libraryCategory(entry) === type).length}
            {#if count > 0}<button class:active={libraryType === type} onclick={() => (libraryType = type)}>{categoryLabel(type)} <span>{count}</span></button>{/if}
          {/each}
        </div>

        <div class="saved-library-results">
          <div class="library-results-summary">
            <span>{visibleLibraryCount} {visibleLibraryCount === 1 ? 'test' : 'tests'}</span>
            {#if librarySearch || libraryType !== 'all' || libraryClass !== 'all'}
              <button class="link" onclick={() => { librarySearch = ''; libraryType = 'all'; libraryClass = 'all'; }}>Clear filters</button>
            {/if}
          </div>

          {#if testLibrary.tests.length === 0 && !libraryArchiveMode}
            <div class="saved-empty library-empty">
              <strong>Your test library is ready.</strong>
              <span>Save the test you are building, or start a new one.</span>
              <button class="primary" onclick={startNewFromLibrary}>＋ New test</button>
            </div>
          {:else if visibleLibraryCount === 0}
            <div class="saved-empty library-empty">
              <strong>{libraryArchiveMode && archivedLibraryCount === 0 ? 'Your archive is empty.' : 'No tests match these filters.'}</strong>
              <span>{libraryArchiveMode && archivedLibraryCount === 0 ? 'Archive older tests to keep the current library focused.' : 'Try another search, course, or category.'}</span>
            </div>
          {:else}
            <div class="test-card-grid">
              {#each visibleLibraryEntries as entry (entry.id)}
                <article class="test-card" class:active={activeTestId === entry.id}>
                  <div class="test-card-topline">
                    <span class="type-badge type-{libraryCategory(entry)}">{categoryLabel(libraryCategory(entry))}</span>
                    {#if activeTestId === entry.id}<span class="open-badge">Open now</span>{/if}
                  </div>
                  <button class="test-card-title" onclick={() => loadSavedTest(entry.id)}>{entry.name}</button>
                  <div class="test-card-location">
                    <strong>{libraryCourse(entry)}</strong>
                    {#if libraryUnit(entry)}<span>· {libraryUnit(entry)}</span>{/if}
                  </div>
                  <div class="test-card-facts">
                    <span>{entry.config.selectedIds.length} {entry.config.selectedIds.length === 1 ? 'question' : 'questions'}</span>
                    <span>Edited {libraryDate(entry.updatedAt)}</span>
                  </div>
                  <div class="test-card-actions">
                    <button class="primary small" onclick={() => loadSavedTest(entry.id)}>Open</button>
                    {#if appSettings.gradebookExperimentalEnabled}
                      <button class="ghost small" onclick={() => addSavedTestToGradebook(entry)}>Add to Gradebook</button>
                    {/if}
                    <button class="ghost small" onclick={() => beginRename(entry)}>Details</button>
                    <button class="ghost small" onclick={() => zipSharing = { importing: false, ids: [entry.id] }}>Export ZIP</button>
                    <button class="ghost small" onclick={() => archiveSavedTest(entry)}>{entry.archivedAt ? 'Restore' : 'Archive'}</button>
                    {#if entry.archivedAt}<button class="ghost small danger-text" onclick={() => handleDeleteSaved(entry.id)}>Delete</button>{/if}
                  </div>
                </article>
              {/each}
            </div>
          {/if}
        </div>
      </section>
    {:else}
    <div class="view">
      <!-- LEFT PANE: Test Settings (Hideable) -->
  {#if settingsVisible}
    <aside id="build-settings" class="settings-panel" aria-label="Test formatting settings" style="width: {settingsPanelWidth}px">
      <div class="settings-content">
        <section class="settings-card page-setup" aria-labelledby="page-setup-heading">
          <h2 id="page-setup-heading" class="settings-heading">Page setup</h2>
          <div class="settings-fields">
            <div class="field-pair">
              <div class="field">
                <label for="t-paper">Paper</label>
                <select id="t-paper" bind:value={config.paper}>
                  <option value="us-letter">US Letter</option>
                  <option value="us-legal">US Legal</option>
                  <option value="us-ledger">US Ledger / Tabloid</option>
                  <option value="a3">A3</option>
                  <option value="a4">A4</option>
                  <option value="a5">A5</option>
                  <option value="b4">B4</option>
                  <option value="b5">B5</option>
                </select>
              </div>
              <div class="field">
                <label for="t-orientation">Orientation</label>
                <select id="t-orientation" value={config.orientation ?? 'portrait'} onchange={(e) => (config.orientation = e.currentTarget.value === 'landscape' ? 'landscape' : 'portrait')}>
                  <option value="portrait">Portrait</option>
                  <option value="landscape">Landscape</option>
                </select>
              </div>
            </div>
            <div class="field-pair">
              <div class="field">
                <label for="t-page-columns">Test columns</label>
                <select id="t-page-columns" value={config.pageColumns ?? 1} onchange={(e) => {
                  config.pageColumns = Number(e.currentTarget.value) === 2 ? 2 : 1;
                  if (config.pageColumns === 1) config.columnRule = false;
                }}>
                  <option value={1}>One column</option>
                  <option value={2}>Two columns</option>
                </select>
              </div>
              <div class="field">
                <label for="t-margin">Margins <span class="field-hint">(in)</span></label>
                <input id="t-margin" type="number" min="0.5" max="2" step="0.25" bind:value={config.marginIn} />
              </div>
            </div>
            {#if (config.pageColumns ?? 1) === 2}
              <label class="checkbox-row">
                <input type="checkbox" aria-label="Vertical rule between test columns" checked={config.columnRule ?? false} onchange={(e) => (config.columnRule = e.currentTarget.checked)} />
                Vertical rule between columns
              </label>
            {/if}
            <div class="field field-inline">
              <label for="t-page-numbers">Page numbers</label>
              <select id="t-page-numbers" value={config.pageNumbers ?? 'none'} onchange={(e) => (config.pageNumbers = e.currentTarget.value as PageNumberPlacement)}
                title="Inside and outside alternate sides for double-sided printing: outside is right on odd pages and left on even pages">
                <option value="none">None</option>
                <option value="inside">Bottom inside</option>
                <option value="centre">Bottom centre</option>
                <option value="outside">Bottom outside</option>
              </select>
            </div>
          </div>
        </section>

        <details class="settings-card" bind:open={settingsSections.advanced}>
          <summary class="settings-heading">
            Advanced formatting
            {#if customPreambleActive}<span class="settings-status">Custom Typst</span>{/if}
          </summary>
          <div class="settings-fields">
            <div class="field">
              <label for="t-document-font">Document font</label>
              <select id="t-document-font" value={config.documentFont ?? DEFAULT_DOCUMENT_FONT} onchange={(e) => (config.documentFont = e.currentTarget.value)}>
                {#each DOCUMENT_FONT_GROUPS as group (group)}
                  <optgroup label={group}>
                    {#each DOCUMENT_FONTS.filter(option => option.group === group) as option (option.id)}
                      <option value={option.id}>{option.label}</option>
                    {/each}
                  </optgroup>
                {/each}
              </select>
            </div>
            <div class="field field-inline">
              <label for="t-fontsize">Font size</label>
              <select id="t-fontsize" bind:value={config.fontSize}>
                <option value={10}>10 pt</option>
                <option value={11}>11 pt</option>
                <option value={12}>12 pt</option>
              </select>
            </div>
            <label class="checkbox-row" title="Align display equations to the left, with a smaller indent in narrow columns">
              <input type="checkbox" checked={config.flushLeftMath !== false} onchange={(e) => (config.flushLeftMath = e.currentTarget.checked)} />
              Flush-left display math
            </label>
            <div class="preamble-section">
              {#if !customPreambleActive}
                <button id="t-custom-preamble-enable" class="ghost small" onclick={enableCustomPreamble} title="Edit the Typst source for the page styling and test header">Edit Typst preamble…</button>
              {:else}
                <div class="preamble-header">
                  <label for="t-custom-preamble">Custom Typst preamble</label>
                  <button class="ghost small danger-text" onclick={disableCustomPreamble} title="Discard the custom preamble and restore automatic settings">Reset</button>
                </div>
                <textarea
                  id="t-custom-preamble"
                  class="preamble-editor"
                  spellcheck={false}
                  value={config.customPreamble}
                  oninput={(e) => (config.customPreamble = e.currentTarget.value)}
                ></textarea>
              {/if}
            </div>
          </div>
        </details>

        <details class="settings-card" bind:open={settingsSections.questions}>
          <summary class="settings-heading">Question layout</summary>
          <div class="settings-fields">
            <div class="field field-inline">
              <label for="t-space">{config.answerSpaceFill ? 'Minimum answer space' : 'Answer space'} <span class="field-hint">(cm)</span></label>
              <input id="t-space" type="number" min="0" max="20" step="0.5" value={defaultAnswerSpace(config)}
                oninput={(e) => setDefaultSpace(e.currentTarget.valueAsNumber)}
                onblur={(e) => (e.currentTarget.value = String(defaultAnswerSpace(config)))} />
            </div>
            <label class="checkbox-row" title="Share remaining space on each page or column among questions using the default answer space">
              <input id="t-answer-space-fill" type="checkbox" checked={config.answerSpaceFill ?? false}
                onchange={(e) => setDefaultFill(e.currentTarget.checked)} />
              Fill remaining space
            </label>
            <label class="checkbox-row" title="Move a question to the next page or column if it fits there as a whole">
              <input id="t-keep-questions-together" type="checkbox" checked={config.keepQuestionsTogether ?? false}
                onchange={(e) => (config.keepQuestionsTogether = e.currentTarget.checked || undefined)} />
              Keep each question together
            </label>
            <div class="field field-inline" title="Start at a different number when this test continues another">
              <label for="t-start">First question number</label>
              <input id="t-start" type="number" min="1" max="999" step="1" value={config.startNumber ?? 1}
                onchange={(e) => { const n = Math.max(1, Math.round(Number(e.currentTarget.value) || 1)); config.startNumber = n === 1 ? undefined : n; }} />
            </div>
            <div class="settings-subgroup">
              <div class="field">
                <label for="t-mcq-choice-columns">MCQ choice columns</label>
                <select id="t-mcq-choice-columns" value={config.mcqChoiceColumns ?? 'auto'}
                  onchange={(e) => (config.mcqChoiceColumns = e.currentTarget.value === 'auto' ? undefined : Number(e.currentTarget.value) as McqChoiceColumns)}
                  title="Auto fits as many choices as possible without wrapping. A selected count can wrap text or use fewer columns when needed.">
                  <option value="auto">Auto (fit to width)</option>
                  {#each choiceColumnCounts as count}<option value={count}>{count}</option>{/each}
                </select>
              </div>
              <label class="checkbox-row">
                <input type="checkbox" bind:checked={config.mcqFirst} />
                MCQs first
              </label>
              <label class="checkbox-row" title="A box left of each multiple-choice question for the student to write their letter">
                <input type="checkbox" checked={config.mcqAnswerBoxes ?? false} onchange={(e) => (config.mcqAnswerBoxes = e.currentTarget.checked)} />
                MCQ answer boxes
              </label>
            </div>
          </div>
        </details>

        <details class="settings-card" bind:open={settingsSections.header}>
          <summary class="settings-heading">Test header</summary>
          <div class="settings-fields">
            <div class="field">
              <label for="t-title">Title</label>
              <input id="t-title" type="text" bind:value={config.title} />
            </div>
            <div class="field">
              <label for="t-subtitle">Test name <span class="field-hint">(optional)</span></label>
              <input id="t-subtitle" type="text" placeholder="Test 2" bind:value={config.subtitle} />
            </div>
            <div class="field">
              <label for="t-instr">Instructions</label>
              <input id="t-instr" type="text" bind:value={config.instructions} />
            </div>
            <label class="checkbox-row">
              <input type="checkbox" bind:checked={config.showDate} />
              Include date line
            </label>
            {#if config.showDate}
              <div class="field">
                <label for="t-date">Date</label>
                <input id="t-date" type="text" bind:value={config.date} />
              </div>
            {/if}
          </div>
        </details>

        <details class="settings-card" bind:open={settingsSections.answerKey}>
          <summary class="settings-heading">Answer key</summary>
          <div class="settings-fields">
            <label class="checkbox-row">
              <input type="checkbox" bind:checked={config.showAnswerKey} />
              Include answer key
            </label>
            {#if config.showAnswerKey}
              <div class="field indented">
                <label for="t-answer-key-columns">Answer key columns</label>
                <select id="t-answer-key-columns" value={config.answerKeyColumns ?? 1} onchange={(e) => (config.answerKeyColumns = Number(e.currentTarget.value) === 2 ? 2 : 1)}>
                  <option value={1}>One column</option><option value={2}>Two columns</option>
                </select>
              </div>
              <label class="checkbox-row indented" title="Moves a solution to the next page or column when needed. Solutions taller than a full column can still split to keep all content visible.">
                <input type="checkbox" aria-label="Keep each solution together" checked={config.keepSolutionsTogether ?? false} onchange={(e) => (config.keepSolutionsTogether = e.currentTarget.checked)} />
                Keep each solution together
              </label>
              <label class="checkbox-row indented">
                <input type="checkbox" bind:checked={config.mcqFullSolutions} />
                Include full MCQ solutions
              </label>
            {/if}
            <label class="checkbox-row" title="Adds a last page with each MCQ answer level with its question, one column per test page. Hold it behind the test so the column for that page shows beside the answer boxes.">
              <input type="checkbox" checked={config.answerStrip ?? false} onchange={(e) => (config.answerStrip = e.currentTarget.checked)} />
              Answer strip page
            </label>
          </div>
        </details>

        <details class="settings-card" bind:open={settingsSections.scoring}>
          <summary class="settings-heading">Scoring</summary>
          <div class="settings-fields">
            <label class="checkbox-row">
              <input type="checkbox" bind:checked={config.showPoints} />
              Show point values
            </label>
            {#if config.showPoints}
              <label class="checkbox-row indented">
                <input type="checkbox" bind:checked={config.pointsBold} />
                Bold point values
              </label>
            {/if}
            <label class="checkbox-row">
              <input type="checkbox" bind:checked={config.showPointsTotal} />
              Show points total
            </label>
            {#if config.showPointsTotal}
              <div class="field indented">
                <label for="t-total-where">Total placement</label>
                <select id="t-total-where" bind:value={config.pointsTotalPlacement}>
                  <option value="header">On the title line</option>
                  <option value="instructions">Under the instructions</option>
                  <option value="end">At the end of the test</option>
                </select>
              </div>
              <div class="field indented">
                <label for="t-total-text">Wording <span class="field-hint">(&#123;total&#125; is the number)</span></label>
                <input
                  id="t-total-text"
                  type="text"
                  placeholder="Total: &#123;total&#125; points"
                  bind:value={config.pointsTotalText}
                />
              </div>
              <p class="total-preview indented">Prints as: {pointsTotalPreviewText}</p>
            {/if}
          </div>
        </details>
      </div>
    </aside>
  {/if}

  <!-- Resize only; visibility is controlled by the toolbar. -->
  {#if settingsVisible}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="resize-handle settings-divider" title="Drag to resize settings" onmousedown={handleSettingsResize}></div>
  {/if}

  <!-- MIDDLE PANE: Preview -->
  <div class="preview-panel" inert={pickerExpanded} aria-hidden={pickerExpanded}>
    {#if loadingTestContent}
      <p role={contentError ? 'alert' : 'status'}>{contentError || 'Loading saved question copies…'}</p>
    {:else}
    <Preview
      bind:this={buildPreview}
      {active}
      source={typstSource}
      previewSource={previewDocumentSource}
      previewSelector={previewDocumentSource.includes(EQUATION_LAYOUT_SELECTOR) ? EQUATION_LAYOUT_SELECTOR : undefined}
      onPreviewValues={(source, values) => previewLayout = { source, values }}
      onFindQuestion={locateSelectedQuestion}
      {testOnlySource}
      {answerKeySource}
      {combinedSource}
      {paddedCombinedSource}
      {resolveAnswerKey}
      {resolveClassSet}
      {printSections}
      {classSetMcqCount}
      {classSetStripAvailable}
      classSetStripDefault={config.answerStrip ?? false}
      fileName={exportBaseName(config.title, config.subtitle)}
      paper={config.paper}
      orientation={config.orientation ?? 'portrait'}
      onAdjustLayout={showPrintLayoutSettings}
      onReload={reloadAfterCompilerError}
    />
    {/if}
  </div>

  {#snippet equationLayoutNotices(id: string)}
    {@const notices = equationNotices(id)}
    {#if notices.length}
      <section class="equation-notices" aria-label="Equation layout" aria-busy={!equationsReady}>
        {#each notices as notice (notice.scope)}
          {@const target = notice.scope === 'solution' ? 'Solution equation' : 'Question equation'}
          {@const percent = typeof notice.scale === 'number' ? Math.floor(notice.scale * 100) : null}
          <details data-equation-scope={notice.scope} open={notice.overflow || notice.smallPrint}
            class:overflowing={notice.overflow} class:small-print={notice.smallPrint}>
            <summary>
              <strong>{target}</strong>
              <span role="status">
                {#if notice.overflow}Too wide
                {:else if percent !== null}Shrunk to {percent < 1 ? 'less than 1%' : `${percent}%`}
                {:else}{equationFixes.find(fix => fix.mode === notice.mode)?.label}
                {/if}
              </span>
            </summary>
            <div class="equation-actions">
              {#each equationFixes as fix (fix.mode)}
                {#if fix.mode !== 'reclaim-indent' || equationIndentEnabled || notice.mode === fix.mode}
                  <button class="ghost tiny" aria-pressed={notice.mode === fix.mode} disabled={testEditor.transitioning}
                    title={fix.mode === 'shrink' ? 'Reduce overflowing equations to fit the available width' : undefined}
                    onclick={event => setEquationLayout(event, notice, fix.mode)}>{fix.label}</button>
                {/if}
              {/each}
              {#if notice.overflow || notice.smallPrint}
                <button class="ghost tiny" disabled={testEditor.transitioning} onclick={() => editOverflowingEquation(notice)}>Add a line break in Editor</button>
              {/if}
              {#if notice.mode}
                <button class="ghost tiny" disabled={testEditor.transitioning} onclick={event => setEquationLayout(event, notice)}>Reset</button>
              {/if}
            </div>
            {#if notice.overflow && notice.mode === 'shrink'}
              <p>There’s no usable width here. Try Full width or add a line break.</p>
            {:else if notice.smallPrint}
              <p>This may be hard to read in print. Try Full width or add a line break.</p>
            {/if}
          </details>
        {/each}
      </section>
    {/if}
  {/snippet}

  <!-- Resize only; visibility is controlled by the toolbar. -->
  {#if pickerVisible}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="resize-handle picker-divider" title="Drag to resize questions" onmousedown={handlePickerResize}></div>
  {/if}

  <!-- RIGHT PANE: Question Picker + Selected Questions (Conditionally Visible) -->
  {#if (pickerVisible || pickerExpanded) && !loadingTestContent}
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
    <aside id="tut-test-picker" aria-label="Test questions" class="picker-panel" style="width: {pickerPanelWidth}px" onmouseleave={() => { if (hoverEnterTimer) { clearTimeout(hoverEnterTimer); hoverEnterTimer = null; } hoveredQ = null; }}>
      <div class="picker-heading">
      <div class="picker-tabs" role="tablist" aria-label="Questions">
        <button id="picker-tab-browse" role="tab" aria-selected={pickerTab === 'browse'}
          aria-controls="picker-browse" tabindex={pickerTab === 'browse' ? 0 : -1}
          onclick={() => selectPickerTab('browse')} onkeydown={handlePickerTabKeydown}>Browse</button>
        <button id="picker-tab-selected" role="tab" aria-selected={pickerTab === 'selected'}
          aria-controls="picker-selected" tabindex={pickerTab === 'selected' ? 0 : -1}
          onclick={() => selectPickerTab('selected')} onkeydown={handlePickerTabKeydown}>Selected ({selectedQuestions.length})</button>
      </div>
      <button class="picker-expand" bind:this={pickerExpandButton} aria-label={expandLabel}
        title={expandLabel} aria-pressed={pickerExpanded}
        onclick={togglePickerExpanded}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          {#if pickerExpanded}
            <path d="M3 3l6 6M9 3v6H3M21 21l-6-6M15 21v-6h6" />
          {:else}
            <path d="M9 9L3 3M3 9V3h6M15 15l6 6M21 15v6h-6" />
          {/if}
        </svg>
        <span>{pickerExpanded ? 'Preview' : 'Expand'}</span>
      </button>
      </div>
      <div class="picker-summary">
        <span role="status">
          {selectedQuestions.length} question{selectedQuestions.length === 1 ? '' : 's'} · {selectedTotal} point{selectedTotal === 1 ? '' : 's'}
          {#if selectedBonusTotal > 0} · +{selectedBonusTotal} bonus{/if}
          {#if config.customNarratives?.length} · {config.customNarratives.length} narrative{config.customNarratives.length === 1 ? '' : 's'}{/if}
        </span>
        {#if equationReviewIds.size}
          <div class="equation-review-actions">
            <button class="ghost tiny review-equations" onclick={reviewEquationWarnings}>Review layout ({equationReviewIds.size})</button>
            {#if pendingEquationShrinks.length}
              <button class="ghost tiny" onclick={shrinkAllWideEquations} disabled={testEditor.transitioning}
                title="Use Shrink to fit for every question or solution flagged as too wide">Shrink all to fit</button>
            {/if}
          </div>
        {/if}
      </div>
      <div class="picker-add">
        <button class="ghost small" onclick={openNewTestQuestion} disabled={testEditor.transitioning || bankView.switching || testQuestionEditor.busy}>+ New question</button>
        <button class="ghost small" onclick={() => addNarrative()}>+ Add narrative</button>
        {#if addedQuestionNotice && config.selectedIds.includes(addedQuestionNotice.id)}
          <span class="picker-add-status" role="status">Question added to this test.{#if addedQuestionNotice.bankName} Copy saved in “{addedQuestionNotice.bankName}”.{/if}</span>
        {/if}
      </div>
      <!-- Keep both panels mounted so each list retains its scroll position. -->
      <div id="picker-selected" role="tabpanel" aria-labelledby="picker-tab-selected"
        class="picker-section selected-section" hidden={pickerTab !== 'selected'} tabindex="0">
        {#if selectedItems.length > 0}
          <div class="selected-tools">
            <label class="checkbox-row">
              <input type="checkbox" bind:checked={showSelectedOptions} />
              Show options
            </label>
          </div>
          <div class="selected-list" bind:this={selectedList}>
            {#each selectedPageItems as content, pageIndex (content.id)}
              {@const contentIndex = selectedPageStart + pageIndex}
              {#if content.kind === 'narrative'}
                <!-- svelte-ignore a11y_no_static_element_interactions -->
                <div class="sel-item narrative-item" data-selected-id={content.id} class:drag-over={dragOverId === content.id} class:dragging={dragFromId === content.id}
                  draggable={true}
                  ondragstart={(e) => { dragFromId = content.id; e.dataTransfer?.setData('text/plain', content.id); if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move'; }}
                  ondragover={(e) => { e.preventDefault(); dragOverId = content.id; }}
                  ondragleave={() => dragOverId = null}
                  ondrop={(e) => { e.preventDefault(); handleDrop(content.id); }}
                  ondragend={() => { dragFromId = null; dragOverId = null; }}>
                  <div class="sel-item-top">
                    <span class="drag-handle" aria-hidden="true">⠿</span>
                    <strong>Narrative</strong>
                  </div>
                  <div class="sel-body"><QuestionSnippet body={content.narrative.body || 'Empty narrative'} /></div>
                  <div class="sel-actions">
                    <button class="ghost tiny" data-move aria-label="Move narrative up" disabled={!canMoveSelectedItem(contentIndex, -1)} onclick={() => moveSelectedItem(content.id, -1)}>↑</button>
                    <button class="ghost tiny" data-move aria-label="Move narrative down" disabled={!canMoveSelectedItem(contentIndex, 1)} onclick={() => moveSelectedItem(content.id, 1)}>↓</button>
                    <button class="ghost tiny" aria-label="Edit narrative" title="Edit this narrative in the Typst editor" onclick={() => testNarrativeEditor.start(content.narrative)}>✎</button>
                    <button class="ghost tiny" aria-label="Remove narrative" onclick={() => config.customNarratives = config.customNarratives?.filter(n => n.id !== content.id)}>✕</button>
                  </div>
                </div>
              {:else}
              {@const q = content.question}
              {@const i = selectedQuestionIndexes.get(q.id) ?? contentIndex}
              {@const label = selectedLabels.get(q.id) ?? i + 1}
              {@const usesFill = fillsAnswerSpace(config, q.id)}
              {#if hasMcqBoundary && i === 0 && isMCQ(q)}
                <div class="sel-group-label"><span>Multiple choice</span></div>
              {/if}
              {#if hasMcqBoundary && firstFrqId === q.id}
                <div class="sel-group-label"><span>Written response</span></div>
              {/if}
              <article
                class="sel-item"
                aria-label="Question {label}"
                data-selected-id={q.id}
                data-display-question-id={q.id}
                class:options-collapsed={!showSelectedOptions}
                class:drag-over={dragOverId === q.id}
                class:dragging={dragFromId === q.id}
                draggable={true}
                ondragstart={(e) => {
                  dragFromId = q.id;
                  e.dataTransfer?.setData('text/plain', q.id);
                  if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
                }}
                ondragover={(e) => {
                  e.preventDefault();
                  if (e.dataTransfer) {
                    e.dataTransfer.dropEffect = canDropOnTarget(q.id) ? 'move' : 'none';
                  }
                  dragOverId = canDropOnTarget(q.id) ? q.id : null;
                }}
                ondragleave={() => (dragOverId = null)}
                ondrop={(e) => { e.preventDefault(); handleDrop(q.id); }}
                ondragend={() => { dragFromId = null; dragOverId = null; }}
                ondblclick={(event) => onSelectedDoubleClick(event, q.id)}
                onmouseenter={(e) => { if (!pickerExpanded) onPickerEnter(q, e); }}
                onmouseleave={onPickerLeave}
              >
                <div class="sel-item-top">
                  <span class="drag-handle" aria-hidden="true">⠿</span>
                  {#if numberMove?.id === q.id}
                    <input class="sel-number-input" type="text" inputmode="numeric" bind:value={numberMove.value}
                      aria-label="Move question {label} to number" title="Enter a destination number and press Enter"
                      aria-invalid={Boolean(numberMove.error)} aria-describedby={numberMove.error ? `move-number-error-${q.id}` : undefined}
                      oninput={() => { if (numberMove) numberMove.error = ''; }}
                      onkeydown={handleNumberMoveKey} onblur={() => finishNumberMove(q.id, false)} />
                  {:else}
                    <button type="button" class="sel-num" data-move-by-number aria-label="Move question {label} by number"
                      title={typeof label === 'string' && /[a-z]$/.test(label) ? 'Move the whole question group by number' : 'Move this question by number'}
                      onclick={() => startNumberMove(q.id)} disabled={testEditor.transitioning}>{label}</button>
                  {/if}
                  {#if isBonusQuestion(q.id)}<span class="sel-bonus">Bonus</span>{/if}
                  <div class="sel-actions">
                    <QuestionActionButton icon="edit" compact outlined data-edit-selected label="Edit question {label}"
                      onclick={() => testQuestionEditor.start(q, label)} />
                    <DisplayModeButton compact outlined onopen={() => openBuildDisplay(q, selectedQuestions, 'selected')}
                      label="Open question {label} in the display window" />
                    <QuestionActionButton icon="remove" compact outlined label="Remove question {label} from test"
                      disabled={testEditor.transitioning} onclick={(event) => removeSelectedQuestion(q.id, event.detail === 0)} />
                  </div>
                </div>
                {#if numberMove?.id === q.id && numberMove.error}
                  <p class="sel-number-error" id="move-number-error-{q.id}" role="alert">{numberMove.error}</p>
                {/if}
                <div class="sel-content">
                  <div class="sel-body" title="Double-click to show in the preview"><QuestionSnippet body={q.parts ? q.parts.stem || q.body || q.parts.items[0]?.body : q.body} /></div>
                  {@render equationLayoutNotices(q.id)}
                </div>
                <div class="sel-layout" hidden={!showSelectedOptions}>
                  <div class="sel-layout-controls">
                    <div class="sel-points-control">
                      <QuestionPointsControl question={q} {label} disabled={testEditor.transitioning}
                        oncommit={(points, path) => testEditor.setQuestionPoints(questionsById.get(q.id) ?? q, points, path)} />
                    </div>
                    <div class="sel-space">
                      <span class="sel-field-label">{usesFill ? 'Minimum answer space' : 'Answer space'}</span>
                      <div class="sel-space-control">
                        <label class="space-value">
                          <input
                            type="number" min="0" max="20" step="0.5"
                            class:overridden={hasOverride(q.id)}
                            value={questionAnswerSpace(config, q.id)}
                            oninput={(e) => setSpace(q.id, e.currentTarget.valueAsNumber)}
                            onblur={(e) => (e.currentTarget.value = String(questionAnswerSpace(config, q.id)))}
                            aria-label={usesFill ? 'Minimum answer space in centimeters' : 'Answer space in centimeters'}
                          />
                          <span class="space-unit">cm</span>
                        </label>
                        <button class="ghost tiny space-fill" class:active={usesFill} aria-label="Fill remaining answer space"
                          aria-pressed={usesFill} onclick={() => toggleVfill(q.id)}>Fill</button>
                        <button class="ghost tiny space-break" class:active={hasPageBreak(q.id)} aria-pressed={hasPageBreak(q.id)}
                          aria-label={config.pageColumns === 2 ? 'Column break after this question' : 'Page break after this question'}
                          onclick={() => togglePageBreak(q.id)}>Break</button>
                      </div>
                    </div>
                  </div>
                  {#if Object.keys(config.choiceOverrides[q.id]?.choices ?? q.choices ?? {}).length >= 2}
                    <label class="sel-choice-columns">
                      Choice columns
                      <select aria-label="Choice columns for question {selectedLabels.get(q.id) ?? i + 1}"
                        value={config.mcqChoiceColumnOverrides?.[q.id] ?? 'test'}
                        onchange={(e) => setChoiceColumns(q.id, e.currentTarget.value)}>
                        <option value="test">Use test setting ({config.mcqChoiceColumns ?? 'Auto'})</option>
                        <option value="auto">Auto (fit to width)</option>
                        {#each choiceColumnCounts as count}<option value={count}>{count}</option>{/each}
                      </select>
                    </label>
                  {/if}
                  <details class="sel-more">
                    <summary aria-label="More actions for question {label}">More actions</summary>
                    <div class="sel-secondary-actions">
                      <button class="ghost tiny" onclick={(event) => locatePreviewQuestion(q.id, event.detail === 0)}>Show in preview</button>
                      {#if selectedItems.length > 1}
                        <button class="ghost tiny" data-move aria-label="Move question {label} up" disabled={!canMoveSelectedItem(contentIndex, -1)}
                          onclick={() => moveSelectedItem(q.id, -1)}>↑ Move up</button>
                        <button class="ghost tiny" data-move aria-label="Move question {label} down" disabled={!canMoveSelectedItem(contentIndex, 1)}
                          onclick={() => moveSelectedItem(q.id, 1)}>↓ Move down</button>
                      {/if}
                      <button class="ghost tiny" onclick={() => addNarrative(q.id)} aria-label="Add narrative after question {label}">Add narrative</button>
                      {#if getChoices(q)}
                        <button class="ghost tiny" class:shuffled={!!config.choiceOverrides[q.id]}
                          onclick={() => shuffleChoices(q)} title="Shuffle answer choice order">Shuffle choices</button>
                      {/if}
                      <button class="ghost tiny" class:active={swapFor === q.id} onclick={() => swapFor = swapFor === q.id ? null : q.id}
                        aria-label="Swap question {label}" aria-expanded={swapFor === q.id}>Swap question</button>
                      <button class="ghost tiny" aria-pressed={isBonusQuestion(q.id)} onclick={() => toggleBonusQuestion(q.id)}>Bonus</button>
                    </div>
                    {#if swapFor === q.id}
                      {@const matches = alternatives(q).slice(0, 12)}
                      <div class="swap-list">
                        {#if q.indicators?.length}
                          <div class="swap-indicators">{#each q.indicators as id}<span title={indicatorCatalog.get(id) ? indicatorLabel(indicatorCatalog.get(id)!) : ''}>{id}</span>{/each}</div>
                        {/if}
                        {#each matches as match (match.question.id)}
                          <button class="swap-option" onclick={() => swapQuestion(q, match.question)}
                            onmouseenter={(e) => onPickerEnter(match.question, e)} onmouseleave={onPickerLeave}>
                            <span class="swap-level" class:same={match.level === 'indicator'}>{match.level === 'indicator' ? match.shared.join(', ') : 'Same section'}</span>
                            <span class="swap-body">{match.question.body}</span>
                            <span class="swap-points">{questionPointValue(match.question)} pt{questionPointValue(match.question) === 1 ? '' : 's'}</span>
                          </button>
                        {:else}
                          <p class="swap-empty">{q.indicators?.length || q.sectionId ? 'No other question has the same curricular outcome or section.' : 'Give this question a section or granular curricular outcomes in the Editor to find alternatives.'}</p>
                        {/each}
                      </div>
                    {/if}
                  </details>
                </div>
              </article>
              {/if}
            {/each}
          </div>
          {#if selectedPageCount > 1}
            <nav class="picker-pagination" aria-label="Selected item pages">
              <button class="ghost small" aria-label="Previous selected page" disabled={selectedPage === 0} onclick={() => showSelectedPage(selectedPage - 1)}>Previous</button>
              <span>{selectedPageStart + 1}–{selectedPageStart + selectedPageItems.length} of {selectedItems.length}</span>
              <button class="ghost small" aria-label="Next selected page" disabled={selectedPage >= selectedPageCount - 1} onclick={() => showSelectedPage(selectedPage + 1)}>Next</button>
            </nav>
          {/if}
          <div class="selected-footer">
            <button class="ghost small" onclick={clearSelection} title="Remove all questions and narratives from this test">Clear all</button>
            {#if selectedQuestions.some(q => !!getChoices(q))}
              <button class="ghost small" onclick={shuffleAllMCQ} title="Randomize answer choice order for all multiple-choice questions">Shuffle MCQ</button>
            {/if}
            <button class="ghost small" onclick={makeVersion} title="Swap each question for a random one with the same granular curricular outcome (or, failing that, the same section)">New version</button>
            {#if selectedQuestions.length > 1}
              <button class="ghost small" onclick={scrambleQuestions} title="Randomize the order of the questions (a generated section's lettered questions stay together)">Shuffle order</button>
            {/if}
            {#if versionNote}<span class="version-note" role="status">{versionNote}</span>{/if}
          </div>
        {:else}
          <div class="picker-empty">
            <p>No questions selected yet.</p>
            <button class="ghost small" onclick={() => selectPickerTab('browse')}>Browse questions</button>
          </div>
        {/if}
      </div>

      <div id="picker-browse" role="tabpanel" aria-labelledby="picker-tab-browse"
        class="picker-section selector-section" hidden={pickerTab !== 'browse'} tabindex="0">
          <!-- Filters -->
          <div class="picker-filters" inert={filtersOpen}>
            {#if workspaceCatalog.banks.length}
              <ScopeSelect label="Banks" allLabel="All workspace banks" options={bankOptions} bind:selected={selectedBankIds} />
            {/if}
            <ScopeSelect label="Classes" allLabel="All classes" options={classOptions} bind:selected={selectedClassIds} />
            <input type="search" class="picker-search" placeholder="Search questions…" aria-label="Search questions" bind:value={pickerSearch} />
            <div class="picker-filter-actions">
              <QuestionTypeFilter bind:selection={typeFilter} />
              <button id="picker-filter-toggle" aria-expanded={filtersOpen} aria-controls="picker-filter-panel"
                onclick={() => filtersOpen = !filtersOpen}>Filters{filterChips.length ? ` (${filterChips.length})` : ''}</button>
            </div>
          </div>
          {#if filterChips.length || typeFilter || selectedClassIds.length || selectedBankIds.length || pickerSearch}
            <div class="filter-chips" inert={filtersOpen}>
              {#each filterChips as chip (chip.kind + chip.key)}
                <button class="filter-chip" title={chip.label} aria-label={`Remove ${chip.label} filter`}
                  onclick={() => removeFilter(chip.kind, chip.key)}>{chip.label} <span aria-hidden="true">×</span></button>
              {/each}
              <button class="ghost small" onclick={clearFilters}>Clear filters</button>
            </div>
          {/if}
          {#if filtersOpen}
            <section id="picker-filter-panel" class="filter-panel" aria-label="Question filters">
              <div class="filter-panel-head">
                <strong>Filters</strong>
                <span>{visibleQuestions.length} matching</span>
                <button id="picker-filters-done" onclick={closeFilters}>Done</button>
              </div>
              <p class="filter-help">Leave a group unselected to include all.</p>
              <div class="filter-panel-body">
                <fieldset>
                  <legend>Units</legend>
                  <div class="filter-options">
                    {#each filterUnits as unit (unit.key)}
                      <label class="tag-option"><input type="checkbox" checked={selectedUnits.includes(unit.key)}
                        onchange={() => selectedUnits = toggleFilter(selectedUnits, unit.key)} />{unit.label}</label>
                    {:else}<p class="tag-empty">No units in this class.</p>{/each}
                  </div>
                </fieldset>
                <fieldset>
                  <legend>Sections</legend>
                  <input class="tag-menu-search" type="search" placeholder="Find a section…" aria-label="Search sections" bind:value={sectionSearch} />
                  <div class="filter-options">
                    {#each visibleSections as section (section.key)}
                      <label class="tag-option"><input type="checkbox" checked={selectedSections.includes(section.key)}
                        onchange={() => selectedSections = toggleFilter(selectedSections, section.key)} />{section.label}</label>
                    {:else}<p class="tag-empty">{sectionSearch.trim() ? 'No sections match.' : 'No sections in these units.'}</p>{/each}
                  </div>
                </fieldset>
                <fieldset>
                  <legend>Curricular outcomes</legend>
                  <CurricularOutcomeFilter id="picker-outcome" questions={outcomeScope}
                    bind:selection={indicatorFilter} bind:search={indicatorSearch} />
                </fieldset>
                <TestUsageFilter classes={allClasses} records={testUsageRecords} bind:selection={testUsageSelection} />
                <fieldset>
                  <legend>Tags</legend>
                  <input class="tag-menu-search" type="search" placeholder="Find a tag…" aria-label="Find a tag" bind:value={tagSearch} />
                  <div class="tag-mode">
                    <button class:active={tagMatchAll} aria-pressed={tagMatchAll} onclick={() => tagMatchAll = true}>Match all tags</button>
                    <button class:active={!tagMatchAll} aria-pressed={!tagMatchAll} onclick={() => tagMatchAll = false}>Match any tag</button>
                  </div>
                  <div class="filter-options">
                    {#each visibleTagOptions as option (option.tag)}
                      <label class="tag-option"><input type="checkbox" checked={selectedTags.includes(option.tag)} onchange={() => toggleTag(option.tag)} />
                        <span class="tag-option-name">{option.tag}</span><span class="tag-option-count">{option.count}</span></label>
                    {:else}<p class="tag-empty">No tags match.</p>{/each}
                  </div>
                </fieldset>
              </div>
              <div class="filter-panel-foot"><button class="ghost small" onclick={clearFilters}>Clear filters</button></div>
            </section>
          {/if}

          <!-- Toolbar -->
          <div class="picker-toolbar" inert={filtersOpen}>
          <span class="q-count">{visibleQuestions.length} q</span>
          <div class="picker-actions">
            <button class="ghost small" onclick={selectAll} disabled={searchPending || visibleQuestions.length === 0} title="Add all matching questions across pages to the test">
              All
            </button>
            <div class="random-group">
              <button class="ghost small" onclick={() => selectRandom(randomCount)} disabled={searchPending || visibleQuestions.length === 0} title="Add {randomCount} randomly selected questions from all matching pages">
                Random
              </button>
              <div class="number-input-wrap">
                <input type="number" min="1" max={visibleQuestions.length || 1} bind:value={randomCount} bind:this={randomInput} title="Count" />
                <div class="number-buttons">
                  <button class="num-adjust" onclick={() => adjustNumberInput(randomInput, 1)} title="Increase">+</button>
                  <button class="num-adjust" onclick={() => adjustNumberInput(randomInput, -1)} title="Decrease">−</button>
                </div>
              </div>
            </div>
          </div>
        </div>

        {#if questionsById.size === (config.ownQuestions?.length ?? 0) && visibleQuestions.length === 0}
          <div class="picker-empty">Add questions to the bank first</div>
        {:else if visibleQuestions.length === 0}
          <div class="picker-empty">No questions match</div>
        {:else}
          <div class="picker-list" inert={filtersOpen || searchPending}>
          {#each pageQuestions as q (q.id)}
            {@const checked = testEditor.selectedIdsBySource.has(q.id)}
            <div
              class="picker-item"
              data-display-question-id={q.id}
              class:checked
              class:errored={!!q.renderError}
              role="checkbox"
              aria-checked={checked}
              tabindex="0"
              onclick={() => toggleBrowseQuestion(q.id)}
              onkeydown={(e) => handlePickerItemKeydown(e, q.id)}
              onmouseenter={(e) => onPickerEnter(q, e)}
              onmouseleave={onPickerLeave}
            >
              <input
                type="checkbox"
                {checked}
                aria-label="Include question in test"
                onclick={(e) => e.stopPropagation()}
                onchange={() => toggleBrowseQuestion(q.id)}
              />
              <div class="picker-info">
                <span class="picker-body">{pickerExpanded ? q.body : q.body.slice(0, 60)}{!pickerExpanded && q.body.length > 60 ? '…' : ''}</span>
                {#if workspaceCatalog.sources[q.id]}<small>{workspaceCatalog.sources[q.id].bankName}</small>{/if}
              </div>
              <span class="picker-pts">{questionPointValue(q)}pt</span>
              <DisplayModeButton compact onopen={() => openBuildDisplay(q, visibleQuestions, 'browse')} label="Open this question in the display window" />
              <button
                class="ghost tiny picker-edit"
                type="button"
                onclick={(e) => { e.stopPropagation(); editQuestion(q); }}
                disabled={!editableOriginal(q)}
                title={editTitle(q)}
              >✎</button>
            </div>
          {/each}
        </div>
        {#if pickerPageCount > 1}
          <nav inert={filtersOpen} class="picker-pagination" aria-label="Question pages">
            <button class="ghost small" aria-label="Previous question page" disabled={pickerPage === 0} onclick={() => pickerPage -= 1}>Previous</button>
            <span>{pickerPage * PICKER_PAGE_SIZE + 1}–{Math.min((pickerPage + 1) * PICKER_PAGE_SIZE, visibleQuestions.length)} of {visibleQuestions.length}</span>
            <button class="ghost small" aria-label="Next question page" disabled={pickerPage >= pickerPageCount - 1} onclick={() => pickerPage += 1}>Next</button>
          </nav>
        {/if}
      {/if}
      </div>
    </aside>
  {/if}
</div>
{/if}
</div>

{#if hoveredQ && (hoverSvg || hoverBusy)}
  {@const topPx = Math.max(12, Math.min(window.innerHeight - hoverPopupH - 12, hoverY - hoverPopupH / 2))}
  <div
    bind:this={hoverPopupEl}
    class="hover-preview"
    data-preview-for={hoveredQ.id}
    use:portal
    style="top: {topPx}px; right: {pickerExpanded ? 16 : pickerPanelWidth + 10}px"
    onmouseenter={() => { if (hoverLeaveTimer) { clearTimeout(hoverLeaveTimer); hoverLeaveTimer = null; } }}
    onmouseleave={onPickerLeave}
    role="tooltip"
  >
    {#if hoverSvg}
      <div class="hover-svg" use:isolatedSvg={hoverSvg}></div>
    {:else}
      <div class="hover-spinner"><div class="spinner"></div></div>
    {/if}
    {#if hoveredQ.tags?.length}
      <ul class="hover-tags" aria-label="Tags">
        {#each hoveredQ.tags as tag (tag)}<li>{tag}</li>{/each}
      </ul>
    {/if}
  </div>
{/if}


</div>

{#if zipSharing && active}<ShareZipModal kind="tests" importing={zipSharing.importing} initialTestIds={zipSharing.ids ?? []} initialClass={zipSharing.ids?.length ? 'all' : libraryClass} onclose={() => zipSharing = null} />{/if}

<style>
  .picker-pagination { display: flex; align-items: center; justify-content: space-between; gap: .4rem; padding: .4rem; flex-shrink: 0; font-size: .8rem; }
  /* ── Build Tab Wrapper ───────────────────────────────────────────── */
  .build-tab {
    display: flex;
    flex-direction: column;
    height: 100%;
    overflow: hidden;
  }

  /* ── Toolbar ────────────────────────────────────────────────────── */
  .test-toolbar {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0 0.75rem;
    height: 38px;
    flex-shrink: 0;
    border-bottom: 1px solid var(--border);
    background: var(--bg-2);
  }

  .toolbar-left  { display: flex; gap: 0.35rem; align-items: center; }
  .toolbar-center { flex: 1; display: flex; align-items: center; justify-content: center; gap: 0.4rem; overflow: hidden; }
  .toolbar-right { display: flex; gap: 0.35rem; align-items: center; }

  .test-name {
    font-size: 13px;
    font-weight: 500;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 300px;
    cursor: pointer;
    padding: 2px 4px;
    border-radius: 2px;
    transition: background 0.15s;
  }

  .test-name:hover {
    background: var(--bg-3);
  }

  .test-name.muted { color: var(--text-2); font-weight: 400; }



  .toolbar-name-input {
    max-width: 300px;
    padding: 4px 8px;
    border: 1px solid var(--primary);
    border-radius: 3px;
    background: var(--bg-input);
    color: var(--text);
    font-size: 13px;
    font-weight: 500;
    font-family: inherit;
  }

  .toolbar-name-input:focus {
    outline: none;
    box-shadow: 0 0 0 2px rgba(59, 130, 246, 0.2);
  }

  .save-status { font-size: 12px; color: var(--text-2); }
  .save-error { display: flex; gap: 12px; align-items: center; padding: 8px 16px; color: var(--danger, #c2410c); background: var(--bg-2); }

  .test-tab-strip {
    display: flex;
    align-items: stretch;
    min-width: 0;
    height: 35px;
    flex-shrink: 0;
    padding: 4px 0.55rem 0;
    background: var(--bg-2);
    border-bottom: 1px solid var(--border);
  }

  .test-tab-scroll {
    display: flex;
    align-items: stretch;
    min-width: 0;
    overflow-x: auto;
    overflow-y: hidden;
    scrollbar-width: thin;
  }

  .test-tab {
    display: flex;
    align-items: center;
    min-width: 8rem;
    max-width: 13rem;
    margin-right: 2px;
    color: var(--text-2);
    background: color-mix(in srgb, var(--bg-3) 65%, var(--bg-2));
    border: 1px solid transparent;
    border-bottom: 0;
    border-radius: 6px 6px 0 0;
  }

  .test-tab.active {
    color: var(--text);
    background: var(--bg);
    border-color: var(--border);
  }

  .test-tab-label {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    min-width: 0;
    flex: 1;
    height: 30px;
    padding: 0 0.35rem 0 0.65rem;
    color: inherit;
    background: transparent;
    border: 0;
    box-shadow: none;
    font-size: 11px;
    font-weight: 500;
  }

  .test-tab-label > span:last-child {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .tab-dirty { color: var(--primary); font-size: 7px; flex-shrink: 0; }

  .test-tab-close,
  .test-tab-new,
  .test-tab-reopen {
    width: 28px;
    height: 28px;
    flex-shrink: 0;
    padding: 0;
    color: var(--text-2);
    background: transparent;
    border: 0;
    box-shadow: none;
    font-size: 14px;
  }

  .test-tab-close { width: 24px; margin-right: 2px; opacity: 0.65; }
  .test-tab:hover .test-tab-close,
  .test-tab.active .test-tab-close { opacity: 1; }
  .test-tab-close:hover:not(:disabled) { color: var(--text); background: var(--bg-3); }
  .test-tab-new { margin-left: 0.25rem; }
  .test-tab-reopen { font-size: 16px; }

  /* ── View Area ──────────────────────────────────────────────────── */
  .view-area {
    flex: 1;
    display: flex;
    overflow: hidden;
    height: 100%;
    width: 100%;
  }

  /* ── Saved Tests Library ───────────────────────────────────────── */
  .saved-library {
    width: 100%;
    height: 100%;
    min-width: 0;
    overflow-y: auto;
    background: var(--bg);
  }

  .saved-library-header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 2rem;
    padding: 2rem clamp(1.25rem, 4vw, 4rem) 1.4rem;
    background: linear-gradient(135deg, color-mix(in srgb, var(--primary) 8%, var(--bg-2)), var(--bg));
    border-bottom: 1px solid var(--border);
  }

  .saved-library-header h1 {
    margin: 0.15rem 0 0.35rem;
    font-size: clamp(1.55rem, 3vw, 2.15rem);
    line-height: 1.1;
    letter-spacing: -0.025em;
  }

  .saved-library-header p { margin: 0; color: var(--text-2); }
  .saved-library-header .library-eyebrow {
    color: var(--primary);
    font-size: 0.72rem;
    font-weight: 700;
    letter-spacing: 0.12em;
    text-transform: uppercase;
  }

  .library-header-actions { display: flex; gap: 0.5rem; flex-shrink: 0; flex-wrap: wrap; }

  .saved-library-tabs {
    display: flex;
    gap: 1.5rem;
    padding: 0 clamp(1.25rem, 4vw, 4rem);
    border-bottom: 1px solid var(--border);
  }

  .saved-library-tabs button {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    padding: 0.85rem 0.15rem 0.7rem;
    color: var(--text-2);
    background: none;
    border: 0;
    border-bottom: 2px solid transparent;
    border-radius: 0;
    font-weight: 600;
  }

  .saved-library-tabs button.active { color: var(--primary); border-bottom-color: var(--primary); }
  .saved-library-tabs button span,
  .category-filter button span {
    padding: 0.05rem 0.38rem;
    border-radius: 999px;
    color: var(--text-2);
    background: var(--bg-3);
    font-size: 0.7rem;
  }

  .saved-library-tools {
    display: grid;
    grid-template-columns: minmax(15rem, 1fr) minmax(11rem, auto) minmax(10rem, auto);
    gap: 0.65rem;
    padding: 1.15rem clamp(1.25rem, 4vw, 4rem) 0.75rem;
  }

  .saved-library-tools input,
  .saved-library-tools select { min-width: 0; height: 38px; }

  .library-search {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    height: 38px;
    padding-left: 0.7rem;
    border: 1px solid var(--border);
    border-radius: 5px;
    background: var(--bg-input);
    color: var(--text-2);
  }

  .library-search:focus-within { border-color: var(--primary); }
  .library-search input { width: 100%; padding-left: 0; border: 0; background: transparent; outline: 0; }

  .category-filter {
    display: flex;
    gap: 0.4rem;
    padding: 0 clamp(1.25rem, 4vw, 4rem) 1rem;
    overflow-x: auto;
  }

  .category-filter button {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    flex-shrink: 0;
    padding: 0.4rem 0.68rem;
    border: 1px solid var(--border);
    border-radius: 999px;
    background: var(--bg);
    color: var(--text-2);
  }

  .category-filter button.active {
    color: var(--primary);
    border-color: color-mix(in srgb, var(--primary) 45%, var(--border));
    background: color-mix(in srgb, var(--primary) 8%, var(--bg));
  }

  .saved-library-results {
    padding: 0 clamp(1.25rem, 4vw, 4rem) 4rem;
  }

  .library-results-summary {
    display: flex;
    justify-content: space-between;
    align-items: center;
    min-height: 2rem;
    color: var(--text-2);
    font-size: 0.78rem;
  }

  .test-card-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(19rem, 100%), 1fr));
    gap: 0.8rem;
  }

  .test-card {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 185px;
    padding: 1rem;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: var(--bg-2);
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.04);
    transition: border-color 120ms, box-shadow 120ms, transform 120ms;
  }

  .test-card:hover {
    transform: translateY(-1px);
    border-color: color-mix(in srgb, var(--primary) 40%, var(--border));
    box-shadow: 0 5px 15px rgba(0, 0, 0, 0.07);
  }

  .test-card.active { border-color: var(--primary); box-shadow: inset 0 0 0 1px var(--primary); }
  .test-card-topline { display: flex; align-items: center; justify-content: space-between; min-height: 22px; }
  .open-badge { color: var(--primary); font-size: 0.7rem; font-weight: 600; }

  .test-card-title {
    margin: 0.7rem 0 0.35rem;
    padding: 0;
    overflow: hidden;
    color: var(--text);
    background: none;
    border: 0;
    font-size: 1rem;
    font-weight: 650;
    line-height: 1.3;
    text-align: left;
    text-overflow: ellipsis;
    white-space: nowrap;
    box-shadow: none;
  }

  .test-card-title:hover { color: var(--primary); }
  .test-card-location { display: flex; gap: 0.3rem; overflow: hidden; color: var(--text-2); font-size: 0.78rem; white-space: nowrap; }
  .test-card-location strong,
  .test-card-location span { overflow: hidden; text-overflow: ellipsis; }
  .test-card-location strong { color: var(--text); font-weight: 500; }

  .test-card-facts {
    display: flex;
    gap: 0.5rem;
    margin: 0.65rem 0 0.85rem;
    color: var(--text-2);
    font-size: 0.72rem;
  }

  .test-card-facts span + span::before { content: '·'; margin-right: 0.5rem; }
  .test-card-actions { display: flex; flex-wrap: wrap; gap: 0.35rem; margin-top: auto; padding-top: 0.75rem; border-top: 1px solid var(--border); }
  .test-card-actions button { min-height: 30px; }

  .type-badge {
    display: inline-flex;
    padding: 2px 6px;
    border-radius: 3px;
    font-size: 10px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    white-space: nowrap;
    flex-shrink: 0;
  }

  .type-quiz { background: rgba(99, 102, 241, 0.15); color: rgb(99, 102, 241); }
  .type-test { background: rgba(59, 130, 246, 0.15); color: rgb(59, 130, 246); }
  .type-exam { background: rgba(239, 68, 68, 0.15); color: rgb(239, 68, 68); }
  .type-assignment { background: rgba(34, 197, 94, 0.15); color: rgb(34, 197, 94); }
  .type-formative { background: rgba(14, 165, 233, 0.15); color: rgb(14, 116, 144); }
  .type-worksheet { background: rgba(245, 158, 11, 0.15); color: rgb(180, 83, 9); }
  .type-other { background: rgba(107, 114, 128, 0.15); color: rgb(107, 114, 128); }

  .saved-empty {
    padding: 1.5rem 1rem;
    font-size: 12px;
    color: var(--text-2);
    text-align: center;
    line-height: 1.5;
  }

  .library-empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.45rem;
    max-width: 34rem;
    margin: 4rem auto;
    padding: 2.5rem;
    border: 1px dashed var(--border);
    border-radius: 10px;
    background: var(--bg-2);
  }

  .library-empty strong { color: var(--text); font-size: 1rem; }
  .library-empty button { margin-top: 0.5rem; }

  .view {
    display: flex;
    flex: 1;
    height: 100%;
    overflow: hidden;
    background: var(--bg);
  }

  /* ── Settings Panel (Left) ────────────────────────────────────── */
  .settings-panel {
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    container-type: inline-size;
    background: var(--bg-2);
    overflow: hidden;
  }

  .settings-content {
    flex: 1;
    overflow: auto;
    padding: 0.75rem;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }

  .settings-card {
    flex-shrink: 0;
    min-width: 0;
    border: 1px solid var(--border-soft);
    border-radius: var(--radius);
    background: var(--bg);
  }

  .settings-heading {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.45rem;
    min-height: 40px;
    margin: 0;
    padding: 0.6rem 0.75rem;
    font-size: 13px;
    font-weight: 650;
    color: var(--text);
  }

  .page-setup .settings-heading { font-size: 15px; }

  summary.settings-heading {
    cursor: pointer;
    list-style: none;
    border-radius: inherit;
  }

  summary.settings-heading::-webkit-details-marker { display: none; }

  summary.settings-heading::before {
    content: '';
    width: 0.4rem;
    height: 0.4rem;
    margin: 0 0.25rem 0 0.1rem;
    border: solid var(--text-2);
    border-width: 0 1.5px 1.5px 0;
    transform: rotate(-45deg);
  }

  details[open] > summary.settings-heading::before { transform: translateY(-2px) rotate(45deg); }
  summary.settings-heading:hover { background: var(--bg-2); }
  summary.settings-heading:focus-visible {
    outline: 2px solid var(--focus);
    outline-offset: -2px;
  }

  .settings-status {
    margin-inline-start: auto;
    font-size: 11px;
    font-weight: 500;
    color: var(--text-2);
  }

  .settings-fields,
  .settings-subgroup {
    display: grid;
    gap: 0.45rem;
  }

  .settings-fields { padding: 0 0.75rem 0.75rem; }
  .settings-subgroup, .preamble-section {
    margin-top: 0.2rem;
    padding-top: 0.65rem;
    border-top: 1px solid var(--border-soft);
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    min-width: 0;
  }

  .field-pair, .field-inline {
    display: grid;
    grid-template-columns: minmax(0, 1.1fr) minmax(0, 0.9fr);
    gap: 0.55rem;
  }

  .field-inline {
    grid-template-columns: minmax(0, 1fr) minmax(4.25rem, 1fr);
    align-items: center;
  }

  @container (max-width: 265px) {
    .field-pair, .field-inline { grid-template-columns: minmax(0, 1fr); }
  }

  .field label, .preamble-header label {
    margin: 0;
    font-size: 12px;
    font-weight: 500;
    color: var(--text);
  }

  .field-hint {
    font-size: 11px;
    font-weight: 400;
    color: var(--text-2);
  }

  .field input, .field select {
    width: 100%;
    min-width: 0;
    min-height: 34px;
    box-sizing: border-box;
    padding: 0.3rem 0.45rem;
    font-family: inherit;
    font-size: 13px;
    border-color: var(--border-soft);
    background: var(--control-bg);
  }

  .field input:focus, .field select:focus { border-color: var(--focus); }
  .field input:disabled { opacity: 0.55; }

  .checkbox-row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    min-height: 28px;
    margin: 0;
    font-size: 13px;
    font-weight: 400;
    color: var(--text);
    cursor: pointer;
  }

  .checkbox-row input[type="checkbox"] {
    appearance: auto;
    accent-color: var(--primary);
    box-sizing: border-box;
    flex: 0 0 16px;
    width: 16px;
    height: 16px;
    margin: 0;
    padding: 0;
    cursor: pointer;
  }

  .checkbox-row input:focus-visible {
    outline: 2px solid var(--focus);
    outline-offset: 2px;
  }

  .field.indented, .total-preview.indented, .checkbox-row.indented { margin-inline-start: 1.5rem; }

  .total-preview {
    margin-block: 0.1rem 0;
    font-size: 11px;
    color: var(--text-2);
  }

  .preamble-section {
    display: grid;
    gap: 0.5rem;
  }

  .preamble-section > button { justify-self: start; }
  .preamble-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .preamble-editor {
    font-family: 'Fira Code', monospace;
    font-size: 11px;
    line-height: 1.5;
    min-height: 120px;
    resize: vertical;
  }

  /* ── Selected Questions Section ────────────────────────────────── */
  .selected-tools { padding: 0.2rem 0.75rem; border-bottom: 1px solid var(--border-soft); }
  .selected-list {
    position: relative;
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
    overflow: auto;
    padding: 0.65rem;
    background: var(--bg-2);
    container: selected-questions / inline-size;
  }

  .sel-group-label {
    display: flex;
    align-items: center;
    gap: 0.65rem;
    margin: 0.25rem 0.1rem;
    color: var(--text-2);
    font-size: 11px;
    font-weight: 650;
  }

  .sel-group-label::after {
    content: '';
    flex: 1;
    height: 1px;
    background: var(--border);
  }

  .sel-item {
    flex: 0 0 auto;
    min-width: 0;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 0.45rem;
    padding: 0.5rem 0.65rem;
    background: var(--bg);
    border: 1px solid var(--border-soft);
    border-radius: var(--radius);
    font-size: 13px;
  }

  .sel-item:focus-within { border-color: var(--border); }

  .sel-item.drag-over {
    border-color: var(--primary);
    background: color-mix(in srgb, var(--primary) 8%, var(--bg));
  }

  .sel-item.dragging { opacity: 0.5; }

  .sel-item-top {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    min-width: 0;
  }

  .drag-handle {
    cursor: grab;
    user-select: none;
    color: var(--text-2);
    line-height: 1;
  }

  .sel-num, .sel-number-input {
    min-width: 1.75rem;
    padding: 0.2rem 0.3rem;
    text-align: center;
    color: var(--text);
    background: var(--bg-3);
    border-radius: 5px;
    font: inherit;
    font-weight: 650;
    font-variant-numeric: tabular-nums;
  }

  .sel-num { cursor: pointer; }
  .sel-number-input { width: 3rem; background: var(--bg); }
  .sel-number-error { grid-column: 1 / -1; margin: 0; color: var(--danger); font-size: 12px; }

  .sel-bonus { color: var(--text-2); font-size: 11px; white-space: nowrap; }

  .sel-actions, .sel-secondary-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.3rem;
  }

  .sel-item-top .sel-actions { margin-inline-start: auto; }

  .sel-item .ghost.tiny {
    min-height: 28px;
    padding: 0.15rem 0.45rem;
    font-size: 12px;
  }

  .sel-content { min-width: 0; }

  .sel-body :global(.snippet) { font-size: 14px; line-height: 1.4; }

  .sel-layout {
    display: grid;
    gap: 0.35rem;
    padding: 0.45rem;
    border-radius: 6px;
    background: var(--bg-2);
  }
  .sel-layout[hidden] { display: none; }
  .sel-layout-controls { display: flex; align-items: flex-start; flex-wrap: wrap; gap: 0.4rem; }
  .sel-points-control { min-width: 0; }

  .sel-space { display: grid; gap: 0.2rem; }

  .sel-field-label, .sel-choice-columns {
    color: var(--text-2);
    font-size: 12px;
    font-weight: 500;
  }

  .sel-space-control { display: flex; gap: 0.25rem; align-items: stretch; }

  .sel-item .sel-space-control button { min-height: 27px; padding-inline: 0.35rem; }

  .space-value {
    display: flex;
    align-items: center;
    margin: 0;
    max-width: 6.5rem;
    border: 1px solid var(--border-soft);
    border-radius: 6px;
    background: var(--bg);
  }

  .space-value:focus-within { border-color: var(--focus); }
  .space-value input {
    width: 3rem;
    min-width: 0;
    padding: 0.2rem 0.35rem;
    border: 0;
    box-shadow: none;
    background: transparent;
    font-family: inherit;
  }

  .space-value input.overridden { color: var(--primary); font-weight: 650; }
  .space-unit { padding-inline-end: 0.35rem; color: var(--text-2); }

  .sel-item button[aria-pressed="true"] {
    color: var(--primary);
    background: color-mix(in srgb, var(--primary) 10%, var(--bg));
    box-shadow: inset 0 0 0 1px var(--primary);
  }

  .sel-choice-columns { display: grid; gap: 0.25rem; margin: 0; }
  .sel-choice-columns select { min-width: 0; padding: 0.25rem 0.35rem; background: var(--bg); }

  .sel-more > summary {
    cursor: pointer;
    width: max-content;
    max-width: 100%;
    color: var(--text-2);
    font-size: 12px;
  }
  .sel-more[open] > summary { margin-bottom: 0.45rem; }

  .picker-add { display: flex; flex-wrap: wrap; align-items: center; gap: .25rem .5rem; padding: .35rem 1rem; border-bottom: 1px solid var(--border); }
  .picker-add-status { flex-basis: 100%; font-size: 11px; color: var(--text-2); }
  .narrative-item { border-color: color-mix(in srgb, var(--primary) 25%, var(--border)); }

  @container selected-questions (min-width: 580px) {
    .sel-item:not(.narrative-item, .options-collapsed) {
      grid-template-columns: minmax(0, 1fr) minmax(15rem, 29%);
      column-gap: 1rem;
    }
    .sel-item-top { grid-column: 1 / -1; }
    .sel-layout { align-self: start; }
  }

  .number-input-wrap {
    display: flex;
    align-items: stretch;
    gap: 0;
    flex-shrink: 0;
    border: 1px solid var(--border);
    border-radius: 4px;
    background: var(--bg-2);
    height: 32px;
    width: 100%;
  }

  .number-input-wrap input {
    flex: 1;
    padding: 0.45rem 0.6rem;
    font-size: 13px;
    text-align: left;
    border: none;
    background: transparent;
    color: var(--text);
    outline: none;
  }

  .number-input-wrap input::-webkit-outer-spin-button,
  .number-input-wrap input::-webkit-inner-spin-button {
    -webkit-appearance: none;
    margin: 0;
  }

  .number-input-wrap input[type=number] {
    -moz-appearance: textfield;
  }

  .number-buttons {
    display: flex;
    flex-direction: column;
    gap: 0;
    border-left: 1px solid var(--border);
  }

  .num-adjust {
    width: 16px;
    height: 15px;
    padding: 0;
    font-size: 9px;
    font-weight: 600;
    background: transparent;
    color: var(--text-2);
    border: none;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    transition: color 150ms;
  }

  .num-adjust:last-of-type {
    margin-top: -2px;
  }

  .num-adjust:hover {
    color: var(--text);
  }

  .num-adjust:active {
    color: white;
    background: var(--primary);
  }

  .fill-toggle {
    min-width: 34px;
  }

  .swap-list { grid-column: 1 / -1; display: grid; gap: .25rem; padding: .4rem 0 .2rem; }
  .swap-indicators { display: flex; flex-wrap: wrap; gap: .3rem; font-size: 11px; color: var(--text-2); }
  .swap-indicators span { border: 1px solid var(--border); border-radius: 4px; padding: 0 .3rem; }
  .swap-option { display: grid; grid-template-columns: auto 1fr auto; gap: .5rem; align-items: baseline; text-align: left; font-size: 12px; padding: .3rem .45rem; background: var(--bg); border: 1px solid var(--border); border-radius: 6px; cursor: pointer; min-width: 0; }
  .swap-option:hover { border-color: var(--primary); }
  .swap-level { font-size: 11px; color: var(--text-2); white-space: nowrap; }
  .swap-level.same { color: var(--primary); }
  .swap-body { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
  .swap-points { font-size: 11px; color: var(--text-2); white-space: nowrap; }
  .swap-empty { margin: 0; font-size: 12px; color: var(--text-2); }
  .version-note { flex-basis: 100%; font-size: 12px; color: var(--text-2); }
  .selected-footer {
    display: flex;
    gap: 0.5rem;
    flex-wrap: wrap;
    padding: 0.45rem 0.65rem;
    border-top: 1px solid var(--border-soft);
  }

  /* ── Picker Panel (Middle) ────────────────────────────────────── */
  .picker-panel {
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    border-right: 1px solid var(--border);
    background: var(--bg);
    overflow: hidden;
    height: 100%;
  }

  .picker-expanded .settings-panel,
  .picker-expanded .resize-handle {
    display: none;
  }

  .picker-expanded .view {
    position: relative;
    isolation: isolate;
    padding: 24px;
  }

  .picker-expanded .preview-panel {
    position: absolute;
    inset: 0;
    filter: blur(5px);
    pointer-events: none;
  }

  .picker-expanded .view::before {
    content: '';
    position: absolute;
    inset: 0;
    z-index: 1;
    background: color-mix(in srgb, var(--bg) 40%, transparent);
    pointer-events: none;
  }

  .picker-expanded .picker-panel {
    position: relative;
    z-index: 2;
    display: flex;
    width: 100% !important;
    max-width: 1200px;
    min-width: 0;
    flex: 1;
    margin-inline: auto;
    border: 1px solid var(--border);
    border-radius: 14px;
    box-shadow: 0 12px 36px rgb(0 0 0 / 18%);
    transform-origin: right center;
    animation: picker-pop 180ms ease-out;
  }

  @keyframes picker-pop {
    from { opacity: 0.6; transform: translateX(14px) scale(0.97); }
    to { opacity: 1; transform: translateX(0) scale(1); }
  }

  @media (prefers-reduced-motion: reduce) {
    .picker-expanded .picker-panel { animation: none; }
  }

  .picker-heading {
    display: flex;
    align-items: stretch;
    flex-shrink: 0;
    border-bottom: 1px solid var(--border);
  }

  .picker-expand {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 0.3rem;
    flex-shrink: 0;
    min-height: 44px;
    margin: 3px;
    padding: 0 0.5rem;
    font-size: 12px;
    border: none;
    border-radius: 8px;
    background: transparent;
    color: var(--text-2);
    cursor: pointer;
  }

  .picker-expand:hover {
    background: var(--bg-2);
    color: var(--text);
  }

  .picker-expand:focus-visible {
    outline: 2px solid var(--primary);
    outline-offset: -2px;
  }

  .picker-expanded .picker-filters {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(220px, 100%), 1fr));
  }

  .picker-tabs {
    display: flex;
    flex: 1;
    min-width: 0;
  }

  .picker-tabs button {
    flex: 1;
    border: none;
    border-radius: 0;
    border-bottom: 3px solid transparent;
    background: transparent;
    color: var(--text-2);
    padding: 0.75rem 0.5rem;
  }

  .picker-tabs button[aria-selected='true'] {
    color: var(--primary);
    border-bottom-color: var(--primary);
    font-weight: 600;
  }

  .picker-summary {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 0.35rem;
    flex-shrink: 0;
    padding: 0.5rem 1rem;
    font-size: 12px;
    color: var(--text-2);
    border-bottom: 1px solid var(--border);
  }

  .review-equations { color: var(--danger); }
  .equation-review-actions { display: flex; flex-wrap: wrap; gap: 0.25rem; }

  .picker-section {
    display: flex;
    flex-direction: column;
    overflow: hidden;
    flex: 1;
    min-height: 0;
  }

  .picker-section[hidden] {
    display: none;
  }

  .picker-header {
    flex-shrink: 0;
    display: flex;
    gap: 0.5rem;
    padding: 1rem;
    border-bottom: 1px solid var(--border);
    align-items: center;
  }

  .picker-search {
    flex: 1;
    font-size: 13px;
  }

  .picker-toggle {
    flex-shrink: 0;
    font-size: 14px;
  }

  .selector-section { position: relative; }
  .filter-panel {
    position: absolute;
    inset: 0;
    z-index: 5;
    display: flex;
    flex-direction: column;
    background: var(--bg);
    min-height: 0;
  }
  .filter-panel-head, .filter-panel-foot {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 10px 12px;
    flex-shrink: 0;
    border-bottom: 1px solid var(--border);
  }
  .filter-panel-head span { flex: 1; color: var(--text-2); font-size: 12px; }
  .filter-help { font-size: 12px; color: var(--text-2); margin: 8px 12px; }
  .filter-panel-body {
    overflow-y: auto;
    min-height: 0;
    padding: 8px 12px;
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(280px, 100%), 1fr));
    align-content: start;
    gap: 16px;
  }
  .filter-panel fieldset { min-width: 0; margin: 0; padding: 8px; border: 1px solid var(--border); border-radius: 6px; }
  .filter-panel legend { font-size: 12px; font-weight: 600; }
  .filter-options { max-height: 240px; overflow-y: auto; }
  .filter-panel .tag-option { align-items: flex-start; }
  .filter-panel .tag-option input { margin-top: 2px; flex-shrink: 0; }
  .filter-panel-foot { border-top: 1px solid var(--border); border-bottom: none; }
  .filter-chips { display: flex; flex-wrap: wrap; gap: 4px; padding: 0 12px 8px; max-height: 100px; overflow-y: auto; flex-shrink: 0; }
  .filter-chip { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: 4px 8px; font-size: 11px; border-radius: 12px; }

  .picker-filters {
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
    padding: 0.75rem 1rem;
    border-top: 1px solid var(--border);
    flex-shrink: 0;
  }

  .tag-menu-search {
    width: 100%;
    font-size: 12px;
    padding: 0.25rem 0.4rem;
  }

  .picker-filter-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem;
  }

  .picker-filter-actions > button { flex: 1; }

  .tag-mode {
    display: flex;
    gap: 0.25rem;
  }

  .tag-mode button {
    flex: 1;
    font-size: 11px;
    padding: 0.2rem 0.4rem;
  }

  .tag-mode button.active {
    border-color: var(--primary);
    color: var(--primary);
    font-weight: 600;
  }

  .tag-option {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    padding: 0.25rem 0.35rem;
    border-radius: 5px;
    font-size: 12px;
    cursor: pointer;
  }

  .tag-option:hover { background: var(--bg-2); }

  .tag-option input[type='checkbox'] {
    width: auto;
    flex: none;
    margin: 0;
  }

  .tag-option-name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .tag-option-count {
    font-size: 10px;
    color: var(--text-2);
    flex-shrink: 0;
  }

  .tag-empty {
    font-size: 11px;
    color: var(--text-2);
    margin: 0;
    padding: 0.5rem;
  }

  .picker-toolbar {
    flex-shrink: 0;
    display: flex;
    gap: 0.5rem;
    align-items: center;
    justify-content: space-between;
    padding: 0.75rem 1rem;
    border-bottom: 1px solid var(--border);
  }

  .q-count {
    font-size: 12px;
    color: var(--text-2);
    font-weight: 500;
  }

  .picker-actions {
    display: flex;
    gap: 0.35rem;
    align-items: center;
  }

  .random-group {
    display: flex;
    align-items: stretch;
    gap: 0;
    flex-shrink: 0;
    border: 1px solid var(--border);
    border-radius: 4px;
    background: var(--bg-2);
    height: 32px;
    overflow: hidden;
  }

  .random-group button {
    padding: 0 8px;
    font-size: 13px;
    background: transparent;
    color: var(--text);
    cursor: pointer;
    border: none;
    border-right: 1px solid var(--border);
    border-radius: 0;
    display: flex;
    align-items: center;
    flex-shrink: 0;
  }

  .random-group button:hover {
    background: var(--bg-3);
  }

  .random-group button:active {
    background: var(--bg-3);
  }

  .random-group .number-input-wrap {
    flex: 0;
    border: none;
    border-radius: 0;
    background: transparent;
    height: 32px;
    width: auto;
    display: flex;
    align-items: stretch;
    gap: 0;
  }

  .random-group .number-input-wrap input {
    border: none;
    background: transparent;
    text-align: left;
    font-size: 13px;
    padding: 0.45rem 0.6rem;
    height: 32px;
    color: var(--text);
    outline: none;
    width: auto;
    min-width: 40px;
  }

  .random-group .number-input-wrap input::-webkit-outer-spin-button,
  .random-group .number-input-wrap input::-webkit-inner-spin-button {
    -webkit-appearance: none;
    margin: 0;
  }

  .random-group .number-input-wrap input[type=number] {
    -moz-appearance: textfield;
  }

  .random-group .number-buttons {
    border-left: 1px solid var(--border);
    display: flex;
    flex-direction: column;
    gap: 0;
  }

  .random-group .num-adjust {
    height: 15px;
    width: 16px;
    padding: 0;
    font-size: 9px;
    background: transparent;
    color: var(--text-2);
    border: none;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    transition: color 150ms;
  }

  .random-group .num-adjust:hover {
    color: var(--text);
  }

  .random-group .num-adjust:active {
    color: white;
    background: var(--primary);
  }

  .random-group .num-adjust:last-of-type {
    margin-top: -2px;
  }

  .picker-list {
    flex: 1;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 0.5rem;
  }

  .picker-item {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    gap: 0.5rem;
    padding: 6px 8px;
    min-height: 32px;
    border-radius: 4px;
    cursor: pointer;
    font-size: 12px;
    border: 1px solid transparent;
    transition: background 0.1s, border-color 0.1s;
    user-select: none;
    -webkit-tap-highlight-color: color-mix(in srgb, var(--primary) 18%, transparent);
  }

  .picker-item:focus-visible {
    outline: 2px solid var(--primary);
    outline-offset: 2px;
  }

  .picker-item:hover {
    background: var(--bg-2);
  }

  .picker-edit {
    opacity: 0;
    flex-shrink: 0;
    padding: 0.1rem 0.3rem;
    font-size: 11px;
    transition: opacity 0.12s;
  }
  .picker-item:hover .picker-edit {
    opacity: 0.7;
  }
  .picker-edit:hover {
    opacity: 1 !important;
  }

  .picker-item.checked {
    background: color-mix(in srgb, var(--primary) 10%, var(--bg-2));
    border-color: var(--primary);
  }

  .picker-item.errored {
    background: color-mix(in srgb, #ef4444 12%, var(--bg));
    border-left: 2px solid #ef4444;
  }

  .picker-item.errored:hover {
    background: color-mix(in srgb, #ef4444 20%, var(--bg));
  }

  .picker-item input[type="checkbox"] {
    width: 16px;
    height: 16px;
    min-width: 16px;
    min-height: 16px;
    margin: 0;
    padding: 0;
    cursor: pointer;
    appearance: none;
    -webkit-appearance: none;
    -moz-appearance: none;
    border: 1.5px solid var(--border);
    border-radius: 3px;
    background: var(--bg);
    flex-shrink: 0;
    box-sizing: border-box;
    transition: all 150ms;
  }

  .picker-item input[type="checkbox"]:hover {
    border-color: var(--primary);
    background: color-mix(in srgb, var(--primary) 8%, var(--bg));
  }

  .picker-item input[type="checkbox"]:checked {
    border-color: var(--primary);
    background: var(--primary);
    background-image: url('data:image/svg+xml;utf8,<svg viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M3 8l3 3 7-7" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>');
    background-repeat: no-repeat;
    background-position: center;
    background-size: 12px;
  }

  @media (hover: none), (pointer: coarse) {
    .picker-item {
      min-height: 44px;
      padding: 8px 10px;
    }

    .picker-edit {
      opacity: 0.8;
      min-width: 34px;
      min-height: 34px;
    }

    .picker-item input[type="checkbox"] {
      width: 20px;
      height: 20px;
      min-width: 20px;
      min-height: 20px;
    }
  }

  .picker-info {
    flex: 1;
    min-width: 0;
  }

  .picker-info small {
    display: block;
    margin-top: 2px;
    overflow: hidden;
    color: var(--text-2);
    font-size: 10px;
    line-height: 1.25;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .picker-body {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-family: 'Fira Code', monospace;
    font-size: 11px;
    color: var(--text);
  }

  .picker-pts {
    font-size: 11px;
    color: var(--text-2);
    font-weight: 500;
    flex-shrink: 0;
  }

  .picker-empty {
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 12px;
    color: var(--text-2);
    text-align: center;
    padding: 1rem;
  }

  /* ── Show Picker Button ───────────────────────────────────────── */
  .show-picker-btn {
    flex-shrink: 0;
    width: 40px;
    padding: 0;
    background: transparent;
    border: none;
    color: var(--text-2);
    font-size: 12px;
    writing-mode: vertical-rl;
    text-orientation: mixed;
    border-right: 1px solid var(--border);
    cursor: pointer;
    transition: color 0.1s, background 0.1s;
  }

  .show-picker-btn:hover {
    color: var(--text);
    background: var(--bg-2);
  }

  /* ── Resize Handles ──────────────────────────────────────────── */
  .resize-handle {
    width: 10px;
    flex-shrink: 0;
    background: var(--bg-2);
    border-left: 1px solid var(--border);
    border-right: 1px solid var(--border);
    cursor: col-resize;
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    transition: background 0.15s;
  }

  .resize-handle:hover {
    background: var(--bg-3);
  }

  /* ── Preview Panel (Right) ────────────────────────────────────– */
  .equation-notices { display: grid; gap: 0.4rem; margin-top: 0.55rem; }
  .equation-notices details {
    min-width: 0;
    padding: 0.45rem 0.55rem;
    border: 1px solid var(--border-soft);
    border-radius: 6px;
    background: var(--bg-2);
    font-size: 12px;
  }
  .equation-notices :is(.overflowing, .small-print) {
    border-color: color-mix(in srgb, var(--danger) 44%, var(--border));
    background: color-mix(in srgb, var(--danger) 7%, var(--bg));
  }
  .equation-notices summary { cursor: pointer; line-height: 1.45; }
  .equation-notices summary span { margin-inline-start: 0.3rem; color: var(--text-2); }
  .equation-notices :is(.overflowing, .small-print) summary span { color: var(--danger); font-weight: 650; }
  .equation-notices p { margin: 0.4rem 0 0; }
  .equation-actions { display: flex; flex-wrap: wrap; gap: 0.3rem; margin-top: 0.4rem; }

  .preview-panel {
    flex: 1;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    background: var(--bg);
  }

  /* ── Utility Buttons ──────────────────────────────────────────– */
  button.ghost.small {
    padding: 4px 8px;
    font-size: 12px;
  }

  button.ghost.tiny {
    padding: 2px 4px;
    font-size: 11px;
  }

  button.icon-btn {
    width: 28px;
    height: 28px;
    padding: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .danger-text {
    color: var(--danger);
  }

  /* ── Hover preview popup ─────────────────────────────────────────── */
  .hover-preview {
    position: fixed;
    z-index: 500;
    width: 480px;
    max-height: 680px;
    overflow-y: auto;
    background: var(--bg);
    border: 1px solid var(--border);
    border-radius: 8px;
    box-shadow: 0 6px 28px rgba(0, 0, 0, 0.22);
    padding: 0.6rem;
    pointer-events: auto;
  }

  .hover-tags {
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem;
    margin: 0.5rem 0 0;
    padding: 0.5rem 0 0;
    border-top: 1px solid var(--border);
    list-style: none;
  }

  .hover-tags li {
    padding: 0.1rem 0.45rem;
    border-radius: 999px;
    background: color-mix(in srgb, var(--primary) 10%, var(--bg));
    color: var(--text);
    font-size: 0.72rem;
    line-height: 1.4;
  }

  .hover-spinner {
    display: flex;
    align-items: center;
    justify-content: center;
    height: 60px;
  }

  .spinner {
    width: 16px;
    height: 16px;
    border: 2px solid var(--border);
    border-top-color: var(--primary);
    border-radius: 50%;
    animation: spin 0.6s linear infinite;
  }
  @keyframes spin { to { transform: rotate(360deg); } }

  @media (max-width: 760px) {
    .picker-expanded .view { padding: 0; }

    .picker-expanded .preview-panel,
    .picker-expanded .view::before { display: none; }

    .picker-expanded .picker-panel {
      max-width: none;
      border: 0;
      border-radius: 0;
      box-shadow: none;
      animation: none;
    }

    .test-toolbar {
      height: auto;
      min-height: 52px;
      flex-wrap: wrap;
      align-items: stretch;
      padding: 0.55rem 0.75rem;
      gap: 0.5rem;
    }

    .toolbar-center {
      display: none;
    }

    .toolbar-left,
    .toolbar-right {
      flex: 1 1 auto;
      overflow-x: auto;
      -webkit-overflow-scrolling: touch;
    }

    .toolbar-right {
      justify-content: flex-end;
    }

    .test-name {
      max-width: 100%;
      font-size: 15px;
    }

    .test-toolbar button,
    .test-card-actions button {
      min-height: 44px;
      font-size: 14px;
    }

    .test-tab-strip { height: 43px; padding-inline: 0.35rem; }
    .test-tab { min-width: 9rem; max-width: 11rem; }
    .test-tab-label { height: 38px; font-size: 12px; }
    .test-tab-close,
    .test-tab-new,
    .test-tab-reopen { width: 36px; height: 36px; }

    .view-area {
      position: relative;
      overflow: hidden;
    }

    .view {
      display: block;
      height: 100%;
      overflow: hidden;
    }

    .settings-panel,
    .settings-divider,
    .picker-divider,
    .picker-panel,
    .hover-preview {
      display: none;
    }

    .saved-library-header { flex-direction: column; gap: 1rem; padding-block: 1.35rem 1rem; }
    .library-header-actions { width: 100%; }
    .library-header-actions button { flex: 1; }
    .saved-library-tools { grid-template-columns: 1fr 1fr; }
    .library-search { grid-column: 1 / -1; }
    .test-card { min-height: 0; }

    .preview-panel {
      width: 100%;
      height: 100%;
      min-width: 0;
      overflow: hidden;
    }

    button.ghost.small,
    button.ghost.tiny {
      min-height: 44px;
    }
  }
</style>
