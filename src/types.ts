export type AppView = 'board' | 'upload' | 'exams' | 'library';

export type BoardStepType = 'concept' | 'formula' | 'diagram' | 'comparison' | 'example' | 'summary';

export interface DiagramNode {
  label: string;
  sublabel?: string;
}

export interface ComparisonRow {
  criterion: string;
  rightValue: string;
  leftValue: string;
}

export interface BoardStep {
  id: string;
  type: BoardStepType;
  title: string;
  narration: string;
  boardPoints: string[];
  formula?: string;
  formulaNote?: string;
  exampleProblem?: string;
  exampleSolution?: string[];
  diagramNodes?: DiagramNode[];
  comparisonHeaders?: [string, string];
  comparisonRows?: ComparisonRow[];
  takeaway?: string;
}

export interface KeyDefinition {
  term: string;
  definition: string;
}

export interface BookSummaryRecord {
  id: string;
  ownerId?: string;
  title: string;
  grade: string;
  subject: string;
  sourceType: 'pdf' | 'image' | 'text';
  fileName: string;
  summary: string;
  keyPoints: string[];
  definitions: KeyDefinition[];
  lessonSteps: BoardStep[];
  createdAtMs: number;
}

export interface ChalkboardLessonRecord {
  id: string;
  ownerId?: string;
  title: string;
  grade: string;
  subject: string;
  topic: string;
  bookId: string;
  steps: BoardStep[];
  createdAtMs: number;
}

export type ExamDifficulty = 'foundation' | 'easy' | 'medium' | 'hard' | 'expert' | 'olympiad';

export interface ExamQuestion {
  id: string;
  prompt: string;
  type: 'mcq' | 'true_false';
  options: string[];
  correctIndex: number;
  explanation: string;
  selectedIndex?: number;
}

export interface ExamAttemptRecord {
  id: string;
  ownerId?: string;
  title: string;
  grade: string;
  subject: string;
  difficulty: ExamDifficulty;
  totalQuestions: number;
  correctCount: number;
  scorePercent: number;
  durationSeconds: number;
  questions: ExamQuestion[];
  createdAtMs: number;
}

export interface StudentProfile {
  uid: string;
  displayName: string;
  selectedGrade: string;
  selectedSubject: string;
}
