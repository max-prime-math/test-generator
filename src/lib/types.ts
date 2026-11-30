export interface Section {
  id: string;    // e.g. "1.1"
  name: string;  // e.g. "Defining Limits and Using Limit Notation"
  /** Short name shown in place of a wordy `name`. */
  nickname?: string;
  /** Action phrase used after “next step is to” in student comments. */
  nextStep?: string;
  /** Any granular curriculum indicator to recommend when this outcome is a challenge. */
  nextStepIndicator?: CurriculumIndicatorRef;
  /** Evidence that a student has met the section's outcome; questions refer to these by id. */
  indicators?: AchievementIndicator[];
}

export interface AchievementIndicator {
  id: string;    // e.g. "11P.A.2.3"
  text: string;  // e.g. "Express a mixed radical with a numerical radicand as an entire radical."
  /** Short name shown in place of a wordy `text`. */
  nickname?: string;
  /** Action phrase used after “next step is to” in student comments. */
  nextStep?: string;
  /** Any granular curriculum indicator to recommend when this outcome is a challenge. */
  nextStepIndicator?: CurriculumIndicatorRef;
}

/** Exact curriculum placement of an indicator; ids alone are not globally unique. */
export interface CurriculumIndicatorRef {
  classId: string;
  unitId: string;
  sectionId: string;
  indicatorId: string;
}

export interface Unit {
  id: string;    // e.g. "1"
  name: string;  // e.g. "Limits and Continuity"
  sections: Section[];
}

export interface Class {
  id: string;       // e.g. "ap-calc-bc"
  name: string;     // e.g. "AP Calculus BC"
  /** Stable external or local catalog identity for this course definition. */
  curriculumSource?: { catalogId: string; version: string };
  units: Unit[];
}

export interface QuestionPart {
  label?: string;
  body: string;
  /** Hidden parts remain in the bank but are omitted from previews, tests, and point totals. */
  hidden?: boolean;
  /** Used when the containing QuestionParts scores by part. */
  points?: number;
  parts?: QuestionParts;
}

export interface QuestionParts {
  stem: string;
  items: QuestionPart[];
  /** `question` uses Question.points; `parts` totals the visible part scores. */
  pointsMode?: 'question' | 'parts';
  /** `tasks` lays top-level parts left-to-right across a grid; omitted means a vertical list. */
  layout?: 'list' | 'tasks';
  /** Number of task-grid columns. Defaults to 2 when layout is `tasks`. */
  columns?: number;
}

export type AlgorithmScopeKind = 'question' | 'narrative' | 'matching-group';
export type AlgorithmDefinitionKind = 'variable' | 'constant' | 'condition' | 'user-function' | 'unknown';
export type AlgorithmSequenceEntryKind =
  | 'variable-name'
  | 'rule'
  | 'sample-value'
  | 'condition'
  | 'support-token'
  | 'control'
  | 'unknown';
export type GraphFamily = 'cartesian' | 'polar' | 'number-line' | 'unknown';
export type GraphObjectKind =
  | 'function'
  | 'relation'
  | 'point'
  | 'ray'
  | 'segment'
  | 'picture'
  | 'shape'
  | 'text'
  | 'unknown';
export type GraphRelation = '=' | '<' | '<=' | '>' | '>=' | 'unknown';
export type GraphPointStyle = 'none' | 'solid' | 'hollow' | 'open-bracket' | 'closed-bracket' | 'unknown';
export type GraphLabelStyle = 'none' | 'coordinates' | 'custom' | 'unknown';
export type GraphRayDirection = 'left' | 'right' | 'unknown';
export type DiagnosticLevel = 'info' | 'warning' | 'error';

export interface QuestionDecodeDiagnostic {
  level: DiagnosticLevel;
  code: string;
  message: string;
}

export interface AlgorithmDefinition {
  id: string;
  name: string;
  kind: AlgorithmDefinitionKind;
  rawExpression?: string;
  sampleValue?: string;
  /** How the value is printed; defaults to plain. */
  display?: AlgorithmDisplayFormat;
  dependencies: string[];
  source: string;
}

export interface AlgorithmDisplayFormat {
  /** 'always' prints a signed term ("+ 5", "- 5"); 'auto' prints "-5" only when negative. */
  sign?: 'auto' | 'always';
  /** Fixed number of decimals. */
  decimals?: number;
  /** Remove zeroes at the end of the fractional part after rounding. */
  trimTrailingZeros?: boolean;
  /** Group digits of values with 5+ integer digits: "20 712". */
  group?: boolean;
  /** Render 1/-1 as an omitted unit coefficient (""/"-", or "+ "/"- " with sign always). */
  coefficient?: boolean;
}

/**
 * One place a variable's value is shown. `field` is 'body', 'narrative', 'solution' or
 * 'choice:<id>'; the slot is the `occurrence`-th match (0-based, overlapping) of `text` there.
 */
export interface AlgorithmSlot {
  name: string;
  field: string;
  text: string;
  occurrence: number;
}

export interface AlgorithmSequenceEntry {
  id: string;
  order: number;
  text: string;
  kind: AlgorithmSequenceEntryKind;
  ownerKind: AlgorithmScopeKind;
  definitionName?: string;
  source: string;
}

export interface AlgorithmModel {
  scope: {
    kind: AlgorithmScopeKind;
  };
  definitions: AlgorithmDefinition[];
  sequence: AlgorithmSequenceEntry[];
  /** Exact places values are shown. When present, variants replace these instead of searching for old values. */
  slots?: AlgorithmSlot[];
  /** Graphs redrawn from the calculated values (Math Graph documents with expression values). */
  graphs?: AlgorithmGraphTemplate[];
  source: string;
}

/**
 * A graph that follows the algorithm. `image` is the image name the question currently shows
 * for it; `graph` is a Math Graph document in which numbers may be expressions in the variables,
 * function expressions may use the variables, objects may carry `visibleIf`, and label text may
 * contain `{expression}` placeholders.
 */
export interface AlgorithmGraphTemplate {
  image: string;
  graph: Record<string, unknown>;
}

export interface AlgorithmEvaluationEntry {
  name: string;
  status: 'resolved' | 'unresolved';
  value?: string;
}

export interface AlgorithmEvaluation {
  entries: AlgorithmEvaluationEntry[];
  diagnostics: QuestionDecodeDiagnostic[];
}

export interface GraphPoint {
  x: number;
  y: number;
}

export interface GraphPointObject {
  x: string;
  y: string;
  style?: GraphPointStyle;
  labelStyle?: GraphLabelStyle;
  label?: string;
  labelPosition?: string;
}

export interface GraphRayObject {
  endpoint: string;
  direction: GraphRayDirection;
  endpointStyle?: GraphPointStyle;
  labelStyle?: GraphLabelStyle;
  label?: string;
  labelPosition?: string;
}

export interface GraphObject {
  id: string;
  kind: GraphObjectKind;
  expression?: string;
  typstMath?: string;
  latexMath?: string;
  relation?: GraphRelation;
  domain?: {
    min?: string;
    max?: string;
  };
  displayCondition?: string;
  variables?: string[];
  color?: string;
  linePattern?: string;
  shading?: string;
  point?: GraphPointObject;
  ray?: GraphRayObject;
  samplePoints?: GraphPoint[];
}

export interface GraphModel {
  family: GraphFamily;
  objects: GraphObject[];
  variables?: Record<string, string>;
  rawExpressions: string[];
  source: string;
}

export interface Question {
  id: string;
  narrative?: string;
  narrativeId?: string; // references Narrative.id; narrative remains a fallback snapshot
  /** Generated questions: printed with the rest of their group as one numbered, lettered item. */
  taskGroup?: TaskGroup;
  body: string;        // Typst markup — stem only for MCQs (choices stored separately)
  parts?: QuestionParts;
  algorithmModel?: AlgorithmModel;
  algorithmEvaluation?: AlgorithmEvaluation;
  algorithmSeed?: number;
  algorithmVariant?: number;
  /** Seeds of the variants calculated for this question, oldest first (each recalculates exactly). */
  algorithmHistory?: number[];
  graphModel?: GraphModel;
  graphTypst?: string;
  decodeDiagnostics?: QuestionDecodeDiagnostic[];
  questionType?: string;
  answer?: string;     // Correct MCQ letter (A–E); separate from written solution
  solution?: string;   // Written explanation (any length); for MCQs this is the explanation, not the letter
  choices?: Record<string, string>; // MCQ choices: { A: '...', B: '...', ... }
  points: number;
  tags: string[];
  images?: string[];   // Basenames of images referenced by the body (see image-store)
  // Curriculum placement (all optional for uncategorised questions)
  classId?: string;    // references Class.id
  unitId?: string;     // references Unit.id
  sectionId?: string;  // references Section.id
  /** Ids of granular curricular outcomes the question assesses (e.g. Manitoba indicators or AP learning objectives). */
  indicators?: string[];
  createdAt: number;
  updatedAt?: number;  // Last modification time (unix ms); undefined before first edit
  renderError?: string; // Non-null = last render attempt failed; value is the typst error message
  checked?: boolean;   // True = validation check has been run; undefined/false = not checked
  /** How Generate made this question, so it can be reopened there with the same settings. */
  generatorItem?: GeneratorItem;
}

/** A generated question's settings: problem type, level, seed, question type and fine-tuning options. */
export interface GeneratorItem {
  generatorId: string;
  difficulty: 1 | 2 | 3;
  seed: number;
  format: 'written' | 'mcq';
  options?: Record<string, string>;
}

/** A question being staged for bulk import (before it becomes a full Question). */
export interface DraftQuestion {
  narrative?: string;
  narrativeId?: string;
  body:      string;
  parts?:    QuestionParts;
  algorithmModel?: AlgorithmModel;
  algorithmEvaluation?: AlgorithmEvaluation;
  graphModel?: GraphModel;
  graphTypst?: string;
  decodeDiagnostics?: QuestionDecodeDiagnostic[];
  questionType?: string;
  answer:    string;  // MCQ correct letter (A–E); empty string means none
  solution:  string;  // Written explanation; empty string means none
  choices?:  Record<string, string>; // MCQ choices extracted during ingest
  points:    number;
  tagInput:  string;  // comma-separated tags (converted on import)
  classId:   string;
  className?: string; // Optional detected class name from package/comment metadata
  unitId:    string;
  sectionId: string;
  indicators?: string[];
  unitName?: string;   // Optional detected unit name from comment metadata
  sectionName?: string; // Optional detected section name from comment metadata
  images?:   string[]; // Image basenames referenced by the question
  rawLatex?: string;   // Original pre-conversion chunk; only present during import
  rawFormat?: 'latex' | 'typst'; // Format used when rawLatex was captured
}

/**
 * Questions that print as one numbered item: the instruction once, then each
 * question lettered a), b), … and laid out across columns, like LaTeX's \tasks.
 */
export interface TaskGroup {
  id: string;
  /** Typst markup, e.g. "Factor completely." */
  instructions: string;
  /** Questions per row, 1–4. */
  columns: number;
  /** Leading text of each body that the instruction replaces, e.g. "Factor completely: ". */
  strip?: string;
  /** Trailing text of each body that the instruction replaces, e.g. " using exponents.". */
  stripEnd?: string;
}

export interface Narrative {
  id: string;
  title: string;
  body: string;
  tags: string[];
  classId?: string;
  unitId?: string;
  sectionId?: string;
  createdAt: number;
  updatedAt?: number;
}

/** Unnumbered Typst content placed independently among a test's questions. */
export interface TestNarrative {
  id: string;
  body: string;
  /** null places it before the first question; otherwise it follows this question. */
  afterQuestionId: string | null;
}

export interface ChoiceOverride {
  choices:  Record<string, string>;
  solution: string;
}

export interface AfterQuestionLayout {
  vfill?: boolean;
  pagebreak?: boolean;
}

export interface GraphDefaults {
  showGrid: boolean;
  gridColor: string;
  axisWeight: number;
  curveWeight: number;
  asymptoteColor: string;
  defaultWidth: number;
  defaultHeight: number;
  xStep: number;
  yStep: number;
}

/** Where the total mark value is printed on a test. */
export type PointsTotalPlacement = 'header' | 'instructions' | 'end';
export type PageOrientation = 'portrait' | 'landscape';

export interface TestConfig {
  title: string;        // Class name, e.g. "Grade 10 Advanced Math"
  subtitle: string;     // Test identifier, e.g. "Test 2"
  showDate: boolean;
  date: string;
  instructions: string;
  selectedIds: string[];  // Ordered list of selected question IDs and layout item tokens
  customNarratives?: TestNarrative[];
  showPoints: boolean;
  pointsBold: boolean;    // Render point values in bold instead of plain
  showPointsTotal: boolean;             // Print the total mark value on the test
  pointsTotalPlacement: PointsTotalPlacement;
  pointsTotalText: string;              // Label template; `{total}` is the number
  answerSpace: number;    // Default blank space in cm below each question
  /** Share the unused page or column height among questions that use default spacing. */
  answerSpaceFill?: boolean;
  /** Default minimum in cm when filling. Older tests with fill enabled have a zero minimum. */
  answerSpaceFillMinimum?: number;
  startNumber?: number;   // Number of the first question (e.g. 21 for the second part of a test); 1 when unset
  answerSpaceOverrides: Record<string, number>; // Per-question overrides keyed by question ID
  bonusQuestionIds: string[]; // Question IDs that should be labeled and graded as bonus questions
  choiceOverrides: Record<string, ChoiceOverride>; // Shuffled choice order per question ID
  /** Target columns for MCQ choices. Missing means fit as many as possible. */
  mcqChoiceColumns?: McqChoiceColumns;
  /** Target for a single question, keyed by its ID in this test. */
  mcqChoiceColumnOverrides?: Record<string, McqChoiceColumns | 'auto'>;
  /** Test-only fixes for display equations in a two-column layout. */
  equationLayoutOverrides?: Record<string, EquationLayout>;
  solutionEquationLayoutOverrides?: Record<string, EquationLayout>;
  pageBreakAfter: Record<string, AfterQuestionLayout>; // Per-question layout controls emitted after the question body
  /** Bundled default document font. Missing keeps the legacy New Computer Modern default. */
  documentFont?: string;
  fontSize: number;       // Body font size in pt (e.g. 10, 11, 12)
  paper: string;          // Typst paper name, e.g. 'us-letter', 'us-legal', 'a4'
  marginIn: number;       // Page margin in inches (applied to all sides)
  /** Number of columns used for the test questions. Missing means one. */
  pageColumns?: 1 | 2;
  /** Keep each numbered question together whenever it fits on a page or column. */
  keepQuestionsTogether?: boolean;
  /** Page orientation. Missing means portrait. */
  orientation?: PageOrientation;
  /** Draw a vertical divider in the gutter of a two-column test. */
  columnRule?: boolean;
  showAnswerKey: boolean;
  /** Number of columns in the answer key; missing means one. */
  answerKeyColumns?: 1 | 2;
  /** Keep a solution in one page/column whenever it fits in a full column. */
  keepSolutionsTogether?: boolean;
  mcqFirst: boolean;           // Sort MCQs before FRQs in the generated PDF
  mcqFullSolutions: boolean;   // Also include MCQs in the verbose solutions section
  /** Display math flush left with an indent that shrinks in narrow columns. Missing means on. */
  flushLeftMath?: boolean;
  /** A box left of each multiple-choice question for the student's letter. */
  mcqAnswerBoxes?: boolean;
  /** A last answer-key page with each MCQ answer level with its question, to hold behind the test. */
  answerStrip?: boolean;
  graphDefaults: GraphDefaults;
  customPreamble?: string; // If set, used verbatim instead of auto-generated preamble
  /** Page numbers at the bottom of each page. Inside and outside alternate for double-sided printing. */
  pageNumbers?: PageNumberPlacement;
  /** Questions that belong to this test alone, not to a bank (added from Generate). */
  ownQuestions?: Question[];
}

export type PageNumberPlacement = 'none' | 'inside' | 'centre' | 'outside';
export type McqChoiceColumns = 1 | 2 | 3 | 4 | 5;
export type EquationLayout = 'reclaim-indent' | 'shrink' | 'full-width';

export function defaultTestConfig(title = '', options: { paper?: string } = {}): TestConfig {
  return {
    title,
    subtitle: '',
    showDate: false,
    date: new Date().toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    }),
    instructions: 'Answer each question to the best of your ability.  You may not use a calculator.',
    selectedIds: [],
    showPoints: true,
    pointsBold: false,
    showPointsTotal: false,
    pointsTotalPlacement: 'header',
    pointsTotalText: 'Total: {total} points',
    answerSpace: 4,
    answerSpaceOverrides: {},
    bonusQuestionIds: [],
    choiceOverrides: {},
    pageBreakAfter: {},
    documentFont: 'new-computer-modern',
    fontSize: 11,
    paper: options.paper ?? 'us-letter',
    marginIn: 0.5,
    pageColumns: 1,
    orientation: 'portrait',
    columnRule: false,
    showAnswerKey: false,
    answerKeyColumns: 1,
    keepSolutionsTogether: false,
    mcqFirst: true,
    mcqFullSolutions: false,
    flushLeftMath: true,
    graphDefaults: {
      showGrid: false,
      gridColor: 'silver',
      axisWeight: 1,
      curveWeight: 1,
      asymptoteColor: 'red',
      defaultWidth: 8,
      defaultHeight: 5,
      xStep: 1,
      yStep: 1,
    },
  };
}

export type TestType = 'quiz' | 'test' | 'exam' | 'assignment' | 'formative' | 'worksheet' | 'other';

export interface SavedTest {
  id: string;
  name: string;
  classId: string | null;
  unitId: string | null;
  testType: TestType | null;
  config: TestConfig;
  createdAt: number;
  updatedAt: number;
  /** Hidden from the active library, but retained for reuse and Gradebook lookup. */
  archivedAt?: number;
  /** Frozen content lets tests travel without their source banks. */
  questionSnapshots?: Question[];
  narrativeSnapshots?: Narrative[];
}

export interface GradebookSection {
  id: string;
  name: string;
  linkedClassId: string | null;
  termLabel: string | null;
  categoryWeights: Partial<Record<TestType, number>>;
  missingGradePolicy?: 'exclude' | 'zero';
  /** Per student/category: drop up to N lowest percentages, retaining at least one counted score. */
  droppedScorePolicy?: Partial<Record<TestType, number>>;
  previousDroppedScorePolicy?: Partial<Record<TestType, number>>;
  /** Archived: a finished section kept out of the active list, restorable at any time. */
  archivedAt?: number;
  /** In the Trash: hidden, and restorable until it is deleted for good. */
  trashedAt?: number;
  createdAt: number;
  updatedAt: number;
}

export interface GradebookStudent {
  id: string;
  sisId?: string;
  firstName: string;
  lastName: string;
  /** Preferred first name ("Known by"); falls back to firstName when unset. */
  knownBy?: string;
  /** Derived "Known-by Last" name kept for backups and CSV exports. */
  displayName: string;
  email?: string;
  active: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface GradebookEnrollment {
  id: string;
  sectionId: string;
  studentId: string;
  active: boolean;
  startedAt: number;
  endedAt?: number;
  createdAt: number;
  updatedAt: number;
}

export interface GradebookAssessmentQuestionSnapshot {
  /** Stable score key; for a lettered group this is the first member's question ID. */
  questionId: string;
  /** Every frozen question represented by this one printed/Gradebook item. */
  memberQuestionIds?: string[];
  label: string;
  order: number;
  points: number;
  isBonus: boolean;
  /** Bonus portion when one grouped item mixes ordinary and bonus lettered parts. */
  bonusPoints?: number;
  classId?: string;
  unitId?: string;
  sectionId?: string;
  /** Frozen granular curricular outcomes from the administered question. */
  indicators?: string[];
  bodyPreview?: string;
}

/** 'questions' records a score per question; 'total' records one score per student. */
export type GradebookGradingMode = 'questions' | 'total';

export interface GradebookAssessment {
  id: string;
  sectionId: string;
  /** Empty for an external assessment, which was not made in TestGen. */
  savedTestId: string;
  /** The assessment's display name; for an external assessment, the name the teacher typed. */
  savedTestName: string;
  source?: 'saved-test' | 'external';
  title: string;
  subtitle: string;
  testType: TestType | null;
  selectedQuestionIds: string[];
  questionSnapshots: GradebookAssessmentQuestionSnapshot[];
  gradingMode?: GradebookGradingMode;
  totalPoints: number;
  bonusPoints: number;
  administeredAt: number;
  categoryId?: string;
  notes?: string;
  createdAt: number;
  updatedAt: number;
}

export type GradebookScoreState = 'normal' | 'missing' | 'excused' | 'absent' | 'incomplete' | 'alternative';

export interface GradebookQuestionScore {
  questionId: string;
  points: number | null;
}

export interface GradebookScore {
  id: string;
  sectionId: string;
  assessmentId: string;
  studentId: string;
  state: GradebookScoreState;
  points: number | null;
  /** Student-specific denominator when state is alternative. */
  alternativeTotalPoints?: number | null;
  questionScores?: GradebookQuestionScore[];
  comment?: string;
  gradedAt?: number;
  /** Internal sync lineage used to distinguish a stale Drive copy from an independent edit. */
  syncRevision?: string;
  syncAncestors?: string[];
  createdAt: number;
  updatedAt: number;
}

export interface GradebookSettings {
  defaultScoreState: GradebookScoreState;
}

/** Notes belong to a student's enrollment in one course section. */
export interface GradebookStudentNote {
  id: string;
  sectionId: string;
  studentId: string;
  text: string;
  includeInReports: boolean;
  previous?: { text: string; includeInReports: boolean };
  trashedAt?: number;
  createdAt: number;
  updatedAt: number;
}

export interface GradebookFilterRules {
  studentQuery: string;
  category: TestType | 'all';
  workState: 'all' | 'missing' | 'incomplete' | 'ungraded';
  belowPercent: number | null;
}

export interface GradebookSavedFilter {
  id: string;
  sectionId: string;
  name: string;
  rules: GradebookFilterRules;
  previous?: { name: string; rules: GradebookFilterRules };
  trashedAt?: number;
  createdAt: number;
  updatedAt: number;
}

export interface GradebookData {
  version: 1;
  sections: GradebookSection[];
  students: GradebookStudent[];
  enrollments: GradebookEnrollment[];
  assessments: GradebookAssessment[];
  scores: GradebookScore[];
  studentNotes?: GradebookStudentNote[];
  savedFilters?: GradebookSavedFilter[];
  settings: GradebookSettings;
}
