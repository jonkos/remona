# CRM connectors

On lead capture (and on **Sync CRM** in the session drawer), Remona forwards the lead to every configured CRM/provider. Each delivery is recorded on the session and shown in the session drawer; a failed provider does not block the others. Successful deliveries include `externalId`/`externalDealId` where the provider returns ids, enabling the two-way sync, routing and alerts described in `docs/CRM-ROUTING.md`.

## Generic webhook

Set `LEAD_WEBHOOK_URL` to any HTTP endpoint. Payload matches `LeadPayload` in `src/crm.ts` (`event`, `lead`, `visitor`, `recap`, `followUp`, `session`, `flow`, `transcript`, `answers`, `screensReached`, `source`, `page`, `demoUrl`). Retries once on network/5xx errors.

## HubSpot

Set `HUBSPOT_ACCESS_TOKEN` (private app token). Remona upserts the contact, adds a note and follow-up task, and opens a deal associated with the contact. Optional base override for tests: `HUBSPOT_API_BASE`.

## Pipedrive

Set:

```bash
PIPEDRIVE_API_TOKEN=...
PIPEDRIVE_COMPANY_DOMAIN=acme    # or PIPEDRIVE_API_BASE for proxies/tests
```

On lead capture Remona creates a person (`name`, primary email) and opens a deal titled `<demo name> — <lead name>` linked to that person. Provider id is `pipedrive`; delivery detail shows both ids.

## Salesforce

Set:

```bash
SALESFORCE_ACCESS_TOKEN=...
SALESFORCE_INSTANCE_URL=https://acme.my.salesforce.com
# optional: SALESFORCE_API_VERSION=v60.0, SALESFORCE_API_BASE for tests/proxies
```

Remona creates a Lead with `FirstName`/`LastName`, `Email`, `Company` (or `Unknown`), `LeadSource: Remona demo` and a `Description` containing the demo name, link, session summary and source. Provider id is `salesforce`. A connected-app OAuth flow is not included; use an access token from your Salesforce integration.

## Intercom

Set:

```bash
INTERCOM_ACCESS_TOKEN=...
# optional: INTERCOM_API_BASE
```

Remona creates (or sends) a `role: lead` contact with email, name and company using `Intercom-Version: 2.10`. Provider id is `intercom`. If Intercom returns an existing-contact conflict, the delivery error is recorded and the other providers still run.

## monday.com

Set:

```bash
MONDAY_API_TOKEN=...
MONDAY_BOARD_ID=1234567890
# optional: MONDAY_EMAIL_COLUMN_ID=email   (board column id for the visitor email)
# optional: MONDAY_API_URL=https://api.monday.com/v2
```

Remona calls the `create_item` GraphQL mutation with item name `<demo name> — <lead name> <email>` and, when `MONDAY_EMAIL_COLUMN_ID` is set, an email column value. Provider id is `monday`. Board-specific column ids depend on your monday board.

## Health and offline mode

`GET /api/health` reports configured providers under `crm`:

```json
{
  "crm": {
    "webhook": false,
    "changeWebhook": false,
    "hubspot": false,
    "pipedrive": true,
    "salesforce": true,
    "intercom": true,
    "monday": true,
    "email": false,
    "slack": false
  }
}
```

With `REMONA_OFFLINE=on`, every CRM token/webhook is cleared so no lead leaves the appliance. Session responses include each delivery in `crm` (`provider`, `ok`, `at`, `detail`).

## Notes

- Credentials stay in environment variables and are never returned in API responses.
- A lead needs an email address; providers return a recorded failure if it is missing.
- Existing HubSpot, Slack and email-draft behaviour is unchanged.
- For Salesforce/Pipedrive/monday field mapping, customize `src/crm.ts` push functions if you need extra custom fields.
