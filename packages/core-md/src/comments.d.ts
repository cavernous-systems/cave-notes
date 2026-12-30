export function readComment(raw: string): { author: string | null; date: string | null; text: string };
export function commentHead(author: string, now?: Date): string;
export const RESOLVED: string;
export function isResolved(raw: string): boolean;
export interface CommentThread { text: string; line: number; resolved: boolean; comments: Array<{ author: string | null; date: string | null; text: string }> }
export function threadsIn(text: string): CommentThread[];
export function mentionsIn(text: string, names: string[]): string[];
