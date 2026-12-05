/** The web app holds configuration only, never a secret. The API key lives in the API process. */
export const environment = {
  apiBaseUrl: 'http://localhost:3000',
  maxQuestionLength: 500,
} as const;
