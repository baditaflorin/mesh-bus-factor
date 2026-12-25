export const DEFAULT_TOPICS = [
  "auth",
  "billing",
  "deploy",
  "search",
  "on-call",
  "frontend build",
  "database migrations",
  "observability",
];

/**
 * The list everybody sees: the eight topics to start with, then the added ones,
 * without the removed ones. The first eight are never written into the room,
 * so a phone that joins cannot add them a second time.
 */
export function topicList(added: string[], removed: (topic: string) => boolean): string[] {
  return [...new Set([...DEFAULT_TOPICS, ...added])].filter((topic) => !removed(topic));
}
