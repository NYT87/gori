# Setting up Delivery Tracker

The Delivery Tracker tools track parcels from Korean carriers (CJ Logistics, Korea Post, Hanjin, Lotte, Logen and more) and major international ones through [Delivery Tracker](https://tracker.delivery). Each workspace enters its own credentials: the quota and plan belong to the workspace's own Delivery Tracker project.

1. **Create credentials.** In [console.tracker.delivery](https://console.tracker.delivery), open a project, then **Credentials**, then **Create**. Copy the client ID and the client secret; the secret is shown once. Credentials created before 2024-05-13 cannot be used as API keys.
2. **Enter them in Gori.** Open the workspace's **Integrations** tab, open the integration, choose **Add your own key**, give the key a label and enter the fields listed above. A workspace can save several keys; agents pick one with the `connection` input.
3. **Test.** Call `delivery_tracker.list_carriers` with `{ "search": "한진" }`, then `delivery_tracker.track` with a carrier id from the list and a tracking number.

## Key expiry

**A free-plan key stops working after 21 days and must be re-created in the console.** A Pro ($49.99/month) or higher plan's key does not expire. When a key lapses, tools answer `403 provider_key_invalid`: create new credentials in the console and replace the saved key.

## Running it

- `delivery_tracker.list_carriers` takes an optional `search` and returns up to 100 carriers (`id`, `name`) with `has_more`; narrow it with `search` when `has_more` is true.
- `delivery_tracker.track` takes `{ carrier, tracking_number }` (for example `kr.cjlogistics`) and returns the current `status`, `delivered`, the `last_event` and the latest 20 `events`, oldest first, each with `time`, `status` (`code`, `name`), `location` and `description`.
- Gori never asks for the sender, recipient or courier contact details. If an event description holds a phone number, the whole description is returned as `null`.
- Delivery Tracker's limits are 10 calls a second per project and a soft quota of 10,000 distinct tracking numbers a month. A refused call answers `429 provider_rate_limited`; an unknown parcel is `404 no_data`. Delivery Tracker's error text is never returned. Results are not stored.
- Gori's own per-minute limit is `delivery_tracker` in `GORI_RATE_LIMITS`.
