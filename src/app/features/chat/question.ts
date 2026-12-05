import { environment } from '../../../environments/environment';

export const MAX_API_MESSAGES = 10;
export const MAX_API_MESSAGE_CHARS = 2000;

/**
 * Client-side question check (AC-1.4, AC-1.5). The API validates again and is the authority;
 * this only gives immediate feedback. Returns a message, or `null` when the question is fine.
 */
export function validateQuestion(
  raw: string,
  maxLength: number = environment.maxQuestionLength,
): string | null {
  const text = raw.trim();
  if (text.length === 0) {
    return 'Please enter a question.';
  }
  if (text.length > maxLength) {
    return `Questions are limited to ${maxLength} characters (this one has ${text.length}).`;
  }
  return null;
}
