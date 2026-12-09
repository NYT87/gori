// Business-rule failures of the admin service. `code` is a stable snake_case string; adapters map it to a transport
// status (HTTP, exit code). The message is for humans and never includes secrets or submitted values. `status` (optional) is
// the HTTP status for a code core does not know, such as a plugin's own.
export class AdminError extends Error {
  constructor(code, message, status) {
    super(message);
    this.name = 'AdminError';
    this.code = code;
    if (status) this.status = status;
  }
}
