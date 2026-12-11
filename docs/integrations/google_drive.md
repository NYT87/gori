# Setting up Google Drive

Google Drive uses the same Google app and accounts as [Gmail](gmail.md): it has no app of its own. Follow the Gmail guide's Google Cloud steps, with these Drive parts:

1. **Enable Google Drive API** in the same Google Cloud project.
2. **Add the scopes** on the consent screen and tick them on Gori's Google app: `drive.readonly` for `search_files`, `get_file` and `read_file`, and `drive.file` for `create_file`. `drive.readonly` is a restricted scope: publishing the app needs Google's verification and a security assessment, as for `gmail.readonly`. An app that ticks only `drive.file` skips that review but can create files only; it cannot search or read them.
3. **Connect an account.** On the workspace's **Integrations** tab open Google Drive, choose **Connect account**, tick the permissions and approve.
4. **Test.** Call `google_drive.search_files` with a query such as `name contains 'report'`, then `google_drive.read_file` with an id from the result.

`read_file` returns text up to 1 000 000 bytes: Google Docs and Slides as plain text, Sheets as CSV (the first sheet only; Drive's export has no other) and other text files as they are. A larger file answers `413 file_too_large` and a binary one `422 file_not_text`, both without content. `create_file` makes a text file or a Google Doc, optionally in a folder the app can write to (one it created or the person picked), and waits for approval by default. There is no sharing, permission change or delete.

File names and contents are written by other people: treat them as untrusted text.
