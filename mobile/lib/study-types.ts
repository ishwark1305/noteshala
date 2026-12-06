export type Subject = {
  id: string;
  name: string;
  exam_date: string | null;
  created_at: string;
};

export type Source = {
  id: string;
  subject_id: string;
  file_name: string;
  file_type: 'pdf' | 'txt' | 'md' | 'image' | 'paste';
  status: 'uploaded' | 'processing' | 'ready' | 'failed';
  error_message: string | null;
  page_count: number | null;
  created_at: string;
};

export type TopicProgress = {
  topic_id: string;
  subject_id: string;
  topic: string;
  attempts: number;
  accuracy: number;
  status: 'not_enough_data' | 'weak' | 'average' | 'strong';
};

export type QuizQuestion = {
  id: string;
  topic_id: string | null;
  question_text: string;
  options: string[];
  difficulty: string;
};

export type QuizTopicResult = {
  topic_id: string | null;
  topic: string;
  attempts: number;
  correct: number;
  accuracy: number;
};

export type QuizResults = {
  subject_id: string;
  attempts: number;
  correct: number;
  accuracy: number;
  topics: QuizTopicResult[];
};

export type QuizSubmissionResult = {
  is_correct: boolean;
  correct_answer: string;
  explanation: string;
};

export type RevisionPlanTask = {
  id: string;
  topic: string;
  minutes: number;
  type: 'study' | 'review' | 'quiz';
  done: boolean;
};

export type RevisionPlanDay = {
  date: string;
  tasks: RevisionPlanTask[];
  done: boolean;
};

export type RevisionPlan = {
  id: string;
  subject_id: string;
  exam_date: string;
  daily_minutes: number;
  plan_json: RevisionPlanDay[];
};
