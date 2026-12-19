# Bidirectional CRM sync, lead routing and alerts

Remona pushes new leads to the configured CRM providers, then routes the lead and records alerts on the session. It can also pull the latest contact/deal context back from the CRM and push deal stage changes the other way.

## Lead routing

Configure rules on the workspace with `PATCH /api/team`:

```json
{
  "leadRouting": {
    "defaultAssignee": "Fallback sales",
    "defaultEmail": "sales@example.com",
    "rules": [
      {
        "name": "Enterprise demo",
        "when": {
          "demoId": "enterprise-invoicing",
          "source": "newsletter",
          "minScore": 20,
          "emailDomain": "example.com",
          "plan": "pro",
          "branch": "finance"
        },
        "assignee": "Enterprise AE",
        "email": "ae@example.com",
        "slack": true,
        "note": "Route to enterprise team within 5 minutes."
      }
    ],
    "alerts": {
      "hotScore": 75,
      "slack": true,
      "webhookUrl": "https://hooks.example.com/remona-leads"
    }
  }
}
```

- Rules are evaluated top to bottom; the first match wins. All conditions inside `when` are ANDed.
- Supported conditions: `demoId` (id, slug or token), `source` (UTM/link/source value substring), `minScore` (session intelligence score 0–100), `emailDomain`, `plan` (personalization/source plan) and `branch` (selected branch id or label).
- If no rule matches, `defaultAssignee` / `defaultEmail` is applied. A rule needs at least an assignee, email or Slack flag.
- The decision is stored on the session as `routing` (`ruleName`, `assignee`, `email`, `note`, `reason`, `score`, `matches`) and shown in the session drawer.
- Set `leadRouting: null` (or `{}`) to clear the configuration.

Rules can be edited in **Dashboard → Developers → Lead routing & alerts** with quick fields for the default assignee, hot-lead threshold, Slack toggle, alert webhook and a JSON rules editor.

## Alerts

On lead capture, after CRM sync and routing:

- **Hot lead**: when the intelligence score is at or above `alerts.hotScore`, a Slack alert is sent if Slack is configured and/or an alert webhook is set.
- **Rule alert**: a rule with `"slack": true` triggers a Slack notification even below the hot threshold (a failed delivery is recorded if Slack is not configured).
- **Slack**: `SLACK_WEBHOOK_URL`; message includes hot/routed heading, lead, owner, rule and score.
- **Webhook**: `alerts.webhookUrl` receives a `lead.routed` payload with the normal lead fields plus `routing`. It retries once on network/5xx failures and is skipped when `REMONA_OFFLINE=on`.
- Deliveries are stored on the session as `alerts` (`kind: hot_lead | rule`, `provider`, `ok`, `at`, `detail`, `score`, `assignee`).

## Two-way CRM sync

Lead sync deliveries now include the provider record ids in `crm` (`externalId`, `externalDealId`), and provider payloads include `routing` and `crmContext` when present.

`POST /api/sessions/:id/crm/refresh` pulls the latest record back from the first configured provider (last-used provider first):

- **HubSpot**: finds the contact by email and the most recent associated deal; returns lifecycle stage, owner, deal stage, amount and currency.
- **Pipedrive**: finds the person by recorded id or email search and reads the latest deal.
- **Salesforce**: reads the recorded Lead and queries its latest Opportunity (stage, amount, currency, owner).
- **Intercom**: reads the recorded contact.
- **monday.com**: reads the recorded board item.

The result is stored on the session as `crmContext` (`provider`, `externalId`, `externalDealId`, `name`, `email`, `company`, `lifecycleStage`, `owner`, `dealStage`, `dealAmount`, `dealCurrency`, `updatedAt`, `pulledAt`). Each attempt is appended to the session `crm` delivery log. Pass `{"reroute": true}` to re-run routing/alerts after the refresh.

Deal stage/amount changes are pushed back automatically when a deal is linked to a session whose `crmContext` contains an `externalDealId`:

- **HubSpot**: `PATCH /crm/v3/objects/deals/:id` with `dealstage` (`open` → `appointmentscheduled`, `won` → `closedwon`, `lost` → `closedlost`) and amount.
- **Pipedrive**: `PUT /api/v1/deals/:id` with `status` (`open`/`won`/`lost`), value and currency.
- The delivery is logged on the session and `crmContext.dealStage`/`dealAmount` are updated.

## Notes

- Refresh works without a prior push only for providers that can look up by email (HubSpot, Pipedrive). Salesforce, Intercom and monday.com require a recorded external id from a previous sync.
- In `REMONA_OFFLINE=on`, CRM providers and Slack are cleared, so refresh reports no configured provider and alert webhooks are skipped.
- The session drawer shows the routing decision, CRM context and alert deliveries with **Sync CRM** and **Refresh CRM context** buttons.
