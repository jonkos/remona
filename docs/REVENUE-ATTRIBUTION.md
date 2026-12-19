# Revenue attribution

Connect the demo to the deals it influenced.

## Record a deal

From an existing session (the server inherits demo, visitor, source, page and named link):

```bash
curl -X POST https://remona.example.com/api/v1/deals \
  -H "Authorization: Bearer $REMONA_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"sessionId":"SESSION_ID","amount":1200,"currency":"USD","stage":"open","note":"Annual plan"}'
```

Standalone or from your CRM sync:

```bash
curl -X POST https://remona.example.com/api/v1/deals \
  -H "Authorization: Bearer $REMONA_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"demoId":"acme-demo","email":"buyer@acme.com","company":"Acme Inc.","amount":5000,"currency":"USD","stage":"won"}'
```

Update a deal as it moves:

```bash
curl -X PATCH https://remona.example.com/api/v1/deals/DEAL_ID \
  -H "Authorization: Bearer $REMONA_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"stage":"won","amount":1500}'
```

Stages: `open`, `won`, `lost`.

## Read attribution

```bash
curl "https://remona.example.com/api/v1/attribution?days=90" \
  -H "Authorization: Bearer $REMONA_API_KEY"
```

The response includes totals (`open` pipeline, `won` revenue, win rate, average deal) and breakdowns by demo, source, page and named link. Dashboard endpoint: `GET /api/attribution`; Insights shows the same card. MCP tools: `list_deals`, `create_deal`, `update_deal`, `get_attribution`.
