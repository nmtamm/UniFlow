/** A stored Gemini key, identified without exposing its secret. */
export interface ProjectApiKey {
  id: number;
  /** First four and last four characters, joined by an ellipsis. */
  keyHint: string;
}

export interface ProjectApiKeys {
  /** Oldest first, in the order the backend tries the keys. */
  keys: ProjectApiKey[];
  /** Whether the project's AI intervals can go below the shared-quota floor. */
  limitsUnlocked: boolean;
}
