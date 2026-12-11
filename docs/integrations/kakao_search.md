# Setting up Kakao Search

Kakao Search needs the REST API key of a Kakao application with the Local API enabled. It is a different setup from the [Kakao](kakao.md) integration, which uses Kakao Login for a person's account.

1. **Create an app.** In [Kakao Developers](https://developers.kakao.com), create an application (or open an existing one) and copy its **REST API key**.
2. **Enable the Local API** for the app (place and address search).
3. **Enter the key in Gori**, either way:
   - As the platform key, shared by every workspace: on the dashboard's **Integrations** page open **Kakao Search** and enter the key.
   - As a workspace's own key: Open the workspace's **Integrations** tab, open the integration, choose **Add your own key**, give the key a label and enter the fields listed above. A workspace can save several keys; agents pick one with the `connection` input.

## Running it

Results are returned as Kakao gives them and never stored. Gori's own per-minute limit is `kakao_search` in `GORI_RATE_LIMITS`.
