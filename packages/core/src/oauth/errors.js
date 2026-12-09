// Failures of the OAuth start flow. `code` is a stable snake_case string; the message never includes secrets or submitted values.
export class OAuthError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'OAuthError';
    this.code = code;
  }
}
