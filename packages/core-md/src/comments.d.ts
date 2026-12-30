export function readComment(raw: string): { author: string | null; date: string | null; text: string };
export function commentHead(author: string, now?: Date): string;
export const RESOLVED: string;
export function isResolved(raw: string): boolean;
