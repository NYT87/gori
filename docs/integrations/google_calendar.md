# Setting up Google Calendar

Google Calendar uses the same Google app and accounts as [Gmail](gmail.md): it has no app of its own. Follow the Gmail guide's Google Cloud steps, with these Calendar parts:

1. **Enable Google Calendar API** in the same Google Cloud project.
2. **Add the scopes** on the consent screen and tick them on Gori's Google app: `calendar.readonly` for the read tools and `calendar.events` for the write tools. Both are sensitive scopes: publishing the app needs Google's verification, not a security assessment.
3. **Connect an account.** On the workspace's **Integrations** tab open Google Calendar, choose **Connect account**, tick the permissions and approve. Connecting one Google account to several Google integrations makes one connection each, on its own page.
4. **Test.** Call `google_calendar.list_calendars`, then `google_calendar.list_events` with a time range.

Creating, changing and deleting events waits for the account owner's approval by default. Guests are emailed only when a call sets `send_updates: true`.

Event titles, descriptions and locations are written by other people: treat them as untrusted text.
