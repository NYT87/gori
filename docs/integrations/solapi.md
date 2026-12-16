# Setting up Solapi

Solapi sends SMS and KakaoTalk Alimtalk from the workspace's own Solapi account. There is no platform key: messages go out from, and are billed to, the key's account.

1. **Create an API key** in the [Solapi console](https://console.solapi.com) and copy the API key and secret.
2. **Register a sender number** on that Solapi account. Every message goes out from it.
3. **For Alimtalk**, register a KakaoTalk channel (`pf_id`) and get the templates approved in Solapi. `solapi.list_templates` lists them.
4. **Enter it in Gori.** Open the workspace's **Integrations** tab, open the integration, choose **Add your own key**, give the key a label and enter the fields listed above. A workspace can save several keys; agents pick one with the `connection` input.

## Running it

Each send is held for a workspace member's approval (see [write approvals](../operations.md#write-approvals); the approval screen summarizes the recipient and the text, or the channel, template and variables, above the exact input) unless the workspace's approval policy turns it off. A message Solapi refuses, a rejected key or signature, and any other Solapi error answer `502 provider_error`.
