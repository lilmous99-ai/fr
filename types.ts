export enum ProficiencyLevel {
  Beginner = 'Débutant (初級)',
  Intermediate = 'Intermédiaire (中級)',
  Advanced = 'Avancé (上級)'
}

export enum QuestionType {
  Open = 'open',
  FillBlank = 'fill-blank'
}

export interface WordDefinition {
  word: string;
  definitionJp: string;
  definitionFr: string;
  partOfSpeech: string;
  gender?: string;
}

export interface Flashcard extends WordDefinition {
  id: string;
  addedAt: string; // ISO Date
  // SRS Fields
  nextReview: number; // Timestamp
  interval: number; // Days
  easeFactor: number;
  repetitions: number;
  // Enriched Content
  exampleSentence?: string;
  conjugation?: string; // Markdown/Text for verbs
}

export interface JournalPrompt {
  id: number;
  type: QuestionType;
  text: string;
  context?: string; // Japanese context
  vocabulary: WordDefinition[]; // Pre-loaded vocabulary
}

export interface Correction {
  original: string;
  corrected: string;
  explanation: string;
  tips: string;
}

export interface JournalEntry {
  prompt: JournalPrompt;
  userAnswer: string;
  correction: Correction | null;
}

export interface CompletedSession {
  id: string;
  date: string; // ISO Date
  level: ProficiencyLevel;
  entries: JournalEntry[];
}

export interface UserData {
  id: string; // Unique ID (Google sub or 'guest')
  name: string;
  email?: string;
  photoURL?: string;
  joinedAt: string;
  flashcards: Flashcard[];
  history: CompletedSession[];
}

export interface AppSettings {
  level: ProficiencyLevel;
  questionCount: number;
}