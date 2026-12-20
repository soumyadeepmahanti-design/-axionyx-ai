export type ReasoningDepth = 'fast';
export type ResponseLengthMode = 'auto' | 'short' | 'long';

export interface Attachment {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  dataBase64?: string;
  textContent?: string;
  previewUrl?: string;
}

export interface ToolExecution {
  id?: string;
  name: string;
  args: Record<string, unknown>;
  result?: Record<string, unknown>;
  status: 'running' | 'completed';
}

export interface GroundingSource {
  uri: string;
  title: string;
}

export interface UsageMetrics {
  promptTokens: number;
  thoughtTokens: number;
  outputTokens: number;
  durationMs: number;
}

export interface GeneratedImage {
  id: string;
  dataUrl: string;
  prompt: string;
  aspectRatio?: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  thoughts?: string;
  tools?: ToolExecution[];
  webSearchQueries?: string[];
  sources?: GroundingSource[];
  attachments?: Attachment[];
  images?: GeneratedImage[];
  reasoningDepth?: ReasoningDepth;
  enableSearch?: boolean;
  usage?: UsageMetrics;
  followUps?: string[];
  error?: string;
  createdAt: number;
}

export interface Thread {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messages: ChatMessage[];
}
