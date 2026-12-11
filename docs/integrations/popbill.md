# Setting up Popbill

Popbill (팝빌) is where many Korean businesses issue electronic tax invoices. Gori only reads: it looks up invoices made through Popbill and collects the business's invoices from 홈택스 (Hometax). It cannot issue, amend or cancel anything. There is no platform key: each workspace enters its own Popbill partner credentials, so Popbill sees the workspace's own partner account.

1. **Become a Popbill partner.** Apply on the [Popbill partner form](https://developers.popbill.com/customer-center/partner-request). After Popbill approves it, it emails the partner **LinkID** and **SecretKey**. Which API products (tax invoice, 홈택스 collection) and prices apply is agreed in the partner contract.
2. **Test first.** Ask for sandbox points on the [test points form](https://developers.popbill.com/customer-center/testpoint). The sandbox is the `test` mode below; production is `live`.
3. **Register the business as a linked member (연동회원).** Popbill needs the business's 사업자번호 registered under your LinkID (the `joinMember` API, or Popbill's member sign-up). Gori does not register members.
4. **For 홈택스 collection**, register the business's 홈택스 credentials at Popbill. A 부서사용자 (department user, free from 홈택스) is recommended; a 공동인증서 also works but allows one 홈택스 login at a time. **Collection may be billed** by Popbill (flat-rate or per use), so `popbill.request_hometax_job` should only run when someone wants it.
5. **Enter it in Gori.** Open the workspace's **Integrations** tab, open the integration, choose **Add your own key**, give the key a label and enter the fields listed above: the LinkID, the SecretKey, the 10-digit business number (hyphens optional) and `mode` (`test` or `live`). A workspace can save several keys, for example one per business; agents pick one with the `connection` input.
6. **Try it.** Call `popbill.get_balance`. It returns the member's remaining points, and a wrong LinkID, SecretKey or business number normally fails with `provider_key_invalid`.

## Running it

- Every tool is a read, so none needs approval. Each call asks Popbill's auth server for a fresh session token (valid 30 minutes), signed with the SecretKey; nothing is cached.
- `popbill.search_invoices` covers only invoices made through Popbill, over at most 6 months per call. Invoices made only on 홈택스 need collection.
- Collection is two steps: `popbill.request_hometax_job` returns a `job_id` (valid 1 hour, one request covers at most 3 months), then call `popbill.get_hometax_job` until `state` is `done`. `failed` with an `error_code` usually means the 홈택스 credentials at Popbill need renewing.
- Results hold parties' business numbers and names, dates, amounts, tax type, status and the NTS confirmation number. Contact names, emails, phone numbers and an individual's resident number are never returned.
- Popbill's replies are never forwarded. A rejected signature or LinkID normally answers `403 provider_key_invalid`; a scope or product not agreed with Popbill, or a disallowed IP, normally answers `403 provider_key_not_approved`; an unknown invoice or job answers `404 not_found`; a refused date range answers `400 invalid_input`; any other error answers `502 provider_error`. Only the unknown-invoice and unknown-job codes are confirmed in Popbill's documentation; the other mappings are by Popbill's error-code page and should be checked in the sandbox.
- Gori asks Popbill to accept the token from any IP (`x-lh-forwarded: *`), because a Worker's outbound IP changes. If Popbill refuses that for your partner account, calls fail, normally with `provider_key_not_approved`.
