import { config } from './config.js';
import { attributionDetail } from './attribution.js';
import * as store from './store.js';
import { postSlack, slackConfigured } from './slack.js';
import type { ChangeRequest, CrmContext, CrmDelivery, Deal, EmailDraft, Flow, LeadRoutingSettings, Session, SessionRouting } from './types.js';

export type LeadPayload = {
  event: 'lead.captured' | 'session.ended' | 'change.requested' | 'lead.routed';
  lead?: { name?: string; email: string; note?: string };
  visitor?: Session['visitor'];
  recap?: EmailDraft;
  followUp?: EmailDraft;
  session?: Record<string, unknown>;
  flow?: Record<string, unknown>;
  transcript?: Session['transcript'];
  answers?: Session['answers'];
  screensReached?: string[];
  source?: Record<string, string>;
  page?: string;
  demoUrl?: string;
  changeRequest?: ChangeRequest;
  routing?: SessionRouting;
  crmContext?: CrmContext;
};

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function postJson(
  url: string,
  payload: unknown,
  headers: Record<string, string> = {},
  timeoutMs = 6000,
  method = 'POST'
): Promise<{ ok: boolean; status?: number; detail?: string; body?: unknown }> {
  try {
    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await res.text().catch(() => '');
    let body: unknown = undefined;
    try {
      body = text ? JSON.parse(text) : undefined;
    } catch {
      body = undefined;
    }
    if (!res.ok) return { ok: false, status: res.status, detail: text.slice(0, 400) || `HTTP ${res.status}` };
    return { ok: true, status: res.status, body, detail: `HTTP ${res.status}` };
  } catch (err) {
    return { ok: false, detail: (err as Error).message || String(err) };
  }
}

async function getJson(
  url: string,
  headers: Record<string, string> = {},
  timeoutMs = 6000
): Promise<{ ok: boolean; status?: number; detail?: string; body?: unknown }> {
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await res.text().catch(() => '');
    let body: unknown = undefined;
    try {
      body = text ? JSON.parse(text) : undefined;
    } catch {
      body = undefined;
    }
    if (!res.ok) return { ok: false, status: res.status, detail: text.slice(0, 400) || `HTTP ${res.status}` };
    return { ok: true, status: res.status, body, detail: `HTTP ${res.status}` };
  } catch (err) {
    return { ok: false, detail: (err as Error).message || String(err) };
  }
}

/** POST to a CRM webhook, retrying once on network/5xx failure. */
export async function postWebhook(url: string, payload: LeadPayload): Promise<CrmDelivery> {
  let last: { ok: boolean; status?: number; detail?: string } = { ok: false, detail: 'not sent' };
  for (let attempt = 0; attempt < 2; attempt++) {
    last = await postJson(url, payload);
    if (last.ok) break;
    if (last.status && last.status >= 400 && last.status < 500) break;
    if (attempt === 0) await delay(500);
  }
  return {
    provider: 'webhook',
    ok: last.ok,
    at: new Date().toISOString(),
    detail: last.ok ? last.detail : `${last.status ? `HTTP ${last.status}: ` : ''}${last.detail || 'failed'}`.slice(0, 400),
  };
}

export function hubspotConfigured(): boolean {
  return Boolean(config.hubspotToken);
}

export function pipedriveConfigured(): boolean {
  return Boolean(config.pipedriveToken);
}

export function salesforceConfigured(): boolean {
  return Boolean(config.salesforceAccessToken && config.salesforceBaseUrl);
}

export function intercomConfigured(): boolean {
  return Boolean(config.intercomAccessToken);
}

export function mondayConfigured(): boolean {
  return Boolean(config.mondayApiToken && config.mondayBoardId);
}

function splitName(name?: string): { firstname?: string; lastname?: string } {
  const parts = (name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return {};
  if (parts.length === 1) return { firstname: parts[0] };
  return { firstname: parts[0], lastname: parts.slice(1).join(' ') };
}

/** Upsert a contact + note in HubSpot CRM using a private app token. */
export async function pushHubSpot(session: Session, flow: Flow, demoUrl?: string): Promise<CrmDelivery> {
  const at = new Date().toISOString();
  if (!config.hubspotToken) return { provider: 'hubspot', ok: false, at, detail: 'HubSpot is not configured' };
  const email = session.visitor?.email || session.lead?.email;
  if (!email) return { provider: 'hubspot', ok: false, at, detail: 'No visitor email to sync' };
  const base = config.hubspotBaseUrl;
  const headers = { Authorization: `Bearer ${config.hubspotToken}` };
  const name = splitName(session.visitor?.name || session.lead?.name);
  const properties: Record<string, string> = {
    email,
    ...(name.firstname ? { firstname: name.firstname } : {}),
    ...(name.lastname ? { lastname: name.lastname } : {}),
    ...(session.visitor?.company ? { company: session.visitor.company } : {}),
  };

  let contactId = '';
  const search = await postJson(
    `${base}/crm/v3/objects/contacts/search`,
    {
      filterGroups: [{ filters: [{ propertyName: 'email', operator: 'EQ', value: email }] }],
      properties: ['email', 'firstname', 'lastname', 'company'],
      limit: 1,
    },
    headers
  );
  if (search.ok) {
    const results = (search.body as { results?: Array<{ id?: string }> })?.results || [];
    if (results[0]?.id) contactId = String(results[0].id);
  }

  if (contactId) {
    const patched = await postJson(
      `${base}/crm/v3/objects/contacts/${contactId}`,
      { properties },
      headers,
      6000,
      'PATCH'
    );
    if (!patched.ok) {
      return {
        provider: 'hubspot',
        ok: false,
        at,
        detail: `contact update failed: ${patched.detail || 'request failed'}`.slice(0, 400),
      };
    }
  } else {
    const created = await postJson(`${base}/crm/v3/objects/contacts`, { properties }, headers);
    if (created.ok) {
      contactId = String((created.body as { id?: string })?.id || '');
    } else if (created.status === 409) {
      const retrySearch = await postJson(
        `${base}/crm/v3/objects/contacts/search`,
        {
          filterGroups: [{ filters: [{ propertyName: 'email', operator: 'EQ', value: email }] }],
          properties: ['email'],
          limit: 1,
        },
        headers
      );
      const results = (retrySearch.body as { results?: Array<{ id?: string }> })?.results || [];
      contactId = results[0]?.id ? String(results[0].id) : '';
      if (!contactId) {
        return { provider: 'hubspot', ok: false, at, detail: 'contact conflict but lookup failed' };
      }
    } else {
      return {
        provider: 'hubspot',
        ok: false,
        at,
        detail: `contact create failed: ${created.detail || 'unknown error'}`.slice(0, 400),
      };
    }
  }

  const noteBody = [
    `Remona recap — ${flow.name}`,
    session.summary || '',
    demoUrl ? `Demo: ${demoUrl}` : '',
    session.recap?.body || '',
  ]
    .filter(Boolean)
    .join('\n\n')
    .slice(0, 9000);
  let noteDetail = '';
  try {
    const noteRes = await postJson(
      `${base}/crm/v3/objects/notes`,
      {
        properties: {
          hs_timestamp: String(Date.now()),
          hs_note_body: noteBody,
        },
      },
      headers
    );
    const noteId = String((noteRes.body as { id?: string })?.id || '');
    if (noteRes.ok && noteId && contactId) {
      const assoc = await fetch(
        `${base}/crm/v4/objects/notes/${encodeURIComponent(noteId)}/associations/default/contacts/${encodeURIComponent(contactId)}`,
        { method: 'PUT', headers, signal: AbortSignal.timeout(6000) }
      ).catch(() => null);
      if (!assoc || !assoc.ok) noteDetail = ' (note created, association failed)';
    } else if (!noteRes.ok) {
      noteDetail = ` (note not created: ${noteRes.detail || 'failed'})`;
    }
  } catch {
    noteDetail = ' (note failed)';
  }
  let taskDetail = '';
  try {
    const due = session.followUp?.dueAt
      ? new Date(session.followUp.dueAt).toISOString()
      : new Date(Date.now() + 3 * 86_400_000).toISOString();
    const taskRes = await postJson(
      `${base}/crm/v3/objects/tasks`,
      {
        properties: {
          hs_task_subject: `Follow up: ${flow.name} demo`,
          hs_task_body: (session.summary || session.recap?.body || 'Demo follow-up').slice(0, 9000),
          hs_task_status: 'NOT_STARTED',
          hs_task_priority: 'MEDIUM',
          hs_timestamp: due,
        },
      },
      headers
    );
    const taskId = String((taskRes.body as { id?: string })?.id || '');
    if (taskRes.ok && taskId && contactId) {
      const assoc = await fetch(
        `${base}/crm/v4/objects/tasks/${encodeURIComponent(taskId)}/associations/default/contacts/${encodeURIComponent(contactId)}`,
        { method: 'PUT', headers, signal: AbortSignal.timeout(6000) }
      ).catch(() => null);
      taskDetail = assoc && assoc.ok ? `; task ${taskId}` : `; task ${taskId} (association failed)`;
    } else if (!taskRes.ok) {
      taskDetail = `; task not created (${taskRes.detail || 'failed'})`;
    }
  } catch {
    taskDetail = '; task failed';
  }
  let dealDetail = '';
  let dealId = '';
  try {
    const dealRes = await postJson(
      `${base}/crm/v3/objects/deals`,
      {
        properties: {
          dealname: `${flow.name} — ${session.visitor?.name || session.lead?.name || email}`.slice(0, 250),
          dealstage: 'appointmentscheduled',
          pipeline: 'default',
          hs_timestamp: new Date().toISOString(),
          description: [
            `Remona demo: ${flow.name}`,
            session.summary || '',
            session.recap?.body || '',
            session.visitor?.company ? `Company: ${session.visitor.company}` : '',
          ]
            .filter(Boolean)
            .join('\n\n')
            .slice(0, 9000),
        },
      },
      headers
    );
    dealId = String((dealRes.body as { id?: string })?.id || '');
    if (dealRes.ok && dealId && contactId) {
      const assoc = await fetch(
        `${base}/crm/v4/objects/deals/${encodeURIComponent(dealId)}/associations/default/contacts/${encodeURIComponent(contactId)}`,
        { method: 'PUT', headers, signal: AbortSignal.timeout(6000) }
      ).catch(() => null);
      dealDetail = assoc && assoc.ok ? `; deal ${dealId}` : `; deal ${dealId} (association failed)`;
    } else if (!dealRes.ok) {
      dealDetail = `; deal not created (${dealRes.detail || 'failed'})`;
    }
  } catch {
    dealDetail = '; deal failed';
  }
  return {
    provider: 'hubspot',
    ok: true,
    at,
    ...(contactId ? { externalId: contactId } : {}),
    ...(dealId ? { externalDealId: dealId } : {}),
    detail: `contact ${contactId}${noteDetail}${taskDetail}${dealDetail}`.slice(0, 400),
  };
}

function leadName(session: Session): string {
  return String(session.visitor?.name || session.lead?.name || '').trim();
}

function leadEmail(session: Session): string {
  return String(session.visitor?.email || session.lead?.email || '').trim();
}

function failure(provider: CrmDelivery['provider'], at: string, detail: string): CrmDelivery {
  return { provider, ok: false, at, detail: detail.slice(0, 400) };
}

/** Upsert a person and open a deal in Pipedrive. */
async function pushPipedrive(session: Session, flow: Flow): Promise<CrmDelivery> {
  const at = new Date().toISOString();
  if (!config.pipedriveToken) return failure('pipedrive', at, 'Pipedrive is not configured');
  const email = leadEmail(session);
  if (!email) return failure('pipedrive', at, 'No visitor email to sync');
  const name = leadName(session) || email.split('@')[0];
  const headers = { 'x-api-token': config.pipedriveToken };
  const person = await postJson(
    `${config.pipedriveBaseUrl}/api/v1/persons`,
    {
      name,
      email: [{ value: email, primary: true, label: 'work' }],
    },
    headers
  );
  const personId = (person.body as { data?: { id?: number | string } })?.data?.id;
  if (!person.ok || !personId) {
    return failure('pipedrive', at, `person failed: ${person.detail || 'no id returned'}`);
  }
  const deal = await postJson(
    `${config.pipedriveBaseUrl}/api/v1/deals`,
    {
      title: `${flow.name} — ${name}`.slice(0, 250),
      person_id: personId,
      status: 'open',
    },
    headers
  );
  const dealId = (deal.body as { data?: { id?: number | string } })?.data?.id;
  if (!deal.ok || !dealId) {
    return failure('pipedrive', at, `person ${personId}; deal failed: ${deal.detail || 'no id returned'}`);
  }
  return {
    provider: 'pipedrive',
    ok: true,
    at,
    externalId: String(personId),
    externalDealId: String(dealId),
    detail: `person ${personId}; deal ${dealId}`,
  };
}

/** Create a Salesforce Lead with the demo summary and visitor details. */
async function pushSalesforce(session: Session, flow: Flow, demoUrl?: string): Promise<CrmDelivery> {
  const at = new Date().toISOString();
  if (!config.salesforceAccessToken || !config.salesforceBaseUrl) {
    return failure('salesforce', at, 'Salesforce is not configured');
  }
  const email = leadEmail(session);
  if (!email) return failure('salesforce', at, 'No visitor email to sync');
  const name = leadName(session);
  const { firstname, lastname } = splitName(name || email.split('@')[0]);
  const description = [
    `Remona demo: ${flow.name}`,
    demoUrl ? `Demo: ${demoUrl}` : '',
    session.summary || '',
    session.visitor?.company ? `Company: ${session.visitor.company}` : '',
    session.source?.utm_source ? `Source: ${session.source.utm_source}` : '',
  ]
    .filter(Boolean)
    .join('\n\n')
    .slice(0, 30000);
  const res = await postJson(
    `${config.salesforceBaseUrl}/services/data/${config.salesforceApiVersion}/sobjects/Lead`,
    {
      LastName: lastname || 'Visitor',
      ...(firstname ? { FirstName: firstname } : {}),
      Email: email,
      Company: session.visitor?.company || 'Unknown',
      LeadSource: 'Remona demo',
      Description: description,
    },
    { Authorization: `Bearer ${config.salesforceAccessToken}` }
  );
  const id = (res.body as { id?: string })?.id;
  if (!res.ok || !id) return failure('salesforce', at, `Lead failed: ${res.detail || 'no id returned'}`);
  return { provider: 'salesforce', ok: true, at, externalId: String(id), detail: `lead ${id}` };
}

/** Create or update a lead contact in Intercom. */
async function pushIntercom(session: Session, flow: Flow): Promise<CrmDelivery> {
  const at = new Date().toISOString();
  if (!config.intercomAccessToken) return failure('intercom', at, 'Intercom is not configured');
  const email = leadEmail(session);
  if (!email) return failure('intercom', at, 'No visitor email to sync');
  const name = leadName(session);
  const res = await postJson(
    `${config.intercomBaseUrl}/contacts`,
    {
      role: 'lead',
      email,
      ...(name ? { name } : {}),
      ...(session.visitor?.company ? { company: session.visitor.company } : {}),
    },
    { Authorization: `Bearer ${config.intercomAccessToken}`, 'Intercom-Version': '2.10' }
  );
  const id = (res.body as { id?: string })?.id;
  if (!res.ok || !id) return failure('intercom', at, `contact failed: ${res.detail || 'no id returned'}`);
  return { provider: 'intercom', ok: true, at, externalId: String(id), detail: `contact ${id} (${flow.slug || flow.id})` };
}

/** Create an item on a monday.com board. */
async function pushMonday(session: Session, flow: Flow, demoUrl?: string): Promise<CrmDelivery> {
  const at = new Date().toISOString();
  if (!config.mondayApiToken || !config.mondayBoardId) {
    return failure('monday', at, 'monday.com is not configured');
  }
  const email = leadEmail(session);
  if (!email) return failure('monday', at, 'No visitor email to sync');
  const name = leadName(session) || email.split('@')[0];
  const columns: Record<string, string> = {};
  if (config.mondayEmailColumnId) columns[config.mondayEmailColumnId] = email;
  const query = `mutation ($board: ID!, $name: String!, $cols: JSON) {
  create_item(board_id: $board, item_name: $name, column_values: $cols) { id }
}`;
  const res = await postJson(
    config.mondayApiUrl,
    {
      query,
      variables: {
        board: config.mondayBoardId,
        name: `${flow.name} — ${name} <${email}>`.slice(0, 250),
        cols: JSON.stringify(columns),
      },
    },
    { Authorization: config.mondayApiToken },
    8000
  );
  const body = res.body as { data?: { create_item?: { id?: string } }; errors?: Array<{ message?: string }> };
  const id = body?.data?.create_item?.id;
  if (!res.ok || !id || body?.errors?.length) {
    return failure('monday', at, `create_item failed: ${body?.errors?.[0]?.message || res.detail || 'no id returned'}`);
  }
  return { provider: 'monday', ok: true, at, externalId: String(id), detail: `item ${id} on board ${config.mondayBoardId}` };
}

function latestDelivery(session: Session, provider: CrmDelivery['provider']): CrmDelivery | undefined {
  return [...(session.crm || [])]
    .reverse()
    .find((delivery) => delivery.provider === provider && delivery.ok && delivery.externalId);
}

function leadEmailAddress(session: Session): string {
  return String(session.visitor?.email || session.lead?.email || '').trim();
}

async function pullHubSpot(session: Session, email: string): Promise<CrmContext> {
  if (!config.hubspotToken) throw new Error('HubSpot is not configured');
  const base = config.hubspotBaseUrl;
  const headers = { Authorization: `Bearer ${config.hubspotToken}` };
  const search = await postJson(
    `${base}/crm/v3/objects/contacts/search`,
    {
      filterGroups: [{ filters: [{ propertyName: 'email', operator: 'EQ', value: email }] }],
      properties: ['email', 'firstname', 'lastname', 'company', 'lifecyclestage', 'hubspot_owner_id', 'hs_lastmodifieddate'],
      limit: 1,
    },
    headers
  );
  if (!search.ok) throw new Error(`contact search failed: ${search.detail || 'request failed'}`);
  const contact = (search.body as { results?: Array<{ id?: string; properties?: Record<string, string>; updatedAt?: string }> })?.results?.[0];
  if (!contact?.id) throw new Error('no HubSpot contact found for this email');
  const props = contact.properties || {};
  let dealId: string | undefined;
  let dealStage: string | undefined;
  let dealAmount: number | undefined;
  let dealCurrency: string | undefined;
  let owner: string | undefined = props.hubspot_owner_id || undefined;
  const dealSearch = await postJson(
    `${base}/crm/v3/objects/deals/search`,
    {
      filterGroups: [{ filters: [{ propertyName: 'associations.contact', operator: 'EQ', value: contact.id }] }],
      properties: ['dealname', 'dealstage', 'amount', 'deal_currency_code', 'hubspot_owner_id', 'hs_lastmodifieddate'],
      sorts: [{ propertyName: 'hs_lastmodifieddate', direction: 'DESCENDING' }],
      limit: 1,
    },
    headers
  );
  if (dealSearch.ok) {
    const deal = (dealSearch.body as { results?: Array<{ id?: string; properties?: Record<string, string> }> })?.results?.[0];
    if (deal?.id) {
      dealId = String(deal.id);
      const dp = deal.properties || {};
      if (dp.dealstage) dealStage = dp.dealstage;
      if (dp.amount !== undefined && dp.amount !== '' && Number.isFinite(Number(dp.amount))) dealAmount = Number(dp.amount);
      if (dp.deal_currency_code) dealCurrency = dp.deal_currency_code;
      if (dp.hubspot_owner_id) owner = dp.hubspot_owner_id;
    }
  }
  return {
    provider: 'hubspot',
    externalId: String(contact.id),
    ...(dealId ? { externalDealId: dealId } : {}),
    ...(props.firstname || props.lastname ? { name: [props.firstname, props.lastname].filter(Boolean).join(' ') } : {}),
    ...(props.email || email ? { email: props.email || email } : {}),
    ...(props.company ? { company: props.company } : {}),
    ...(props.lifecyclestage ? { lifecycleStage: props.lifecyclestage } : {}),
    ...(owner ? { owner } : {}),
    ...(dealStage ? { dealStage } : {}),
    ...(dealAmount !== undefined ? { dealAmount } : {}),
    ...(dealCurrency ? { dealCurrency } : {}),
    ...(contact.updatedAt ? { updatedAt: String(contact.updatedAt) } : {}),
    pulledAt: new Date().toISOString(),
  };
}

async function pullPipedrive(session: Session, email: string): Promise<CrmContext> {
  if (!config.pipedriveToken) throw new Error('Pipedrive is not configured');
  const headers = { 'x-api-token': config.pipedriveToken };
  let personId = latestDelivery(session, 'pipedrive')?.externalId || '';
  if (!personId) {
    const search = await getJson(
      `${config.pipedriveBaseUrl}/api/v1/persons/search?term=${encodeURIComponent(email)}&fields=email&exact_match=true`,
      headers
    );
    if (!search.ok) throw new Error(`person search failed: ${search.detail || 'request failed'}`);
    const items = (search.body as { data?: { items?: Array<{ item?: { id?: number | string } }> } })?.data?.items || [];
    personId = items[0]?.item?.id !== undefined ? String(items[0].item.id) : '';
  }
  if (!personId) throw new Error('no Pipedrive person found for this email');
  const personRes = await getJson(`${config.pipedriveBaseUrl}/api/v1/persons/${encodeURIComponent(personId)}`, headers);
  if (!personRes.ok) throw new Error(`person lookup failed: ${personRes.detail || 'request failed'}`);
  const person = (personRes.body as { data?: Record<string, any> })?.data || {};
  const dealsRes = await getJson(
    `${config.pipedriveBaseUrl}/api/v1/deals?person_id=${encodeURIComponent(personId)}&status=all_not_deleted&limit=1`,
    headers
  );
  const deals = (dealsRes.body as { data?: Array<Record<string, any>> })?.data || [];
  const deal = deals[0];
  const emails = Array.isArray(person.email) ? person.email : [];
  const primaryEmail = emails[0]?.value ? String(emails[0].value) : email;
  return {
    provider: 'pipedrive',
    externalId: personId,
    ...(deal?.id !== undefined ? { externalDealId: String(deal.id) } : {}),
    ...(person.name ? { name: String(person.name) } : {}),
    email: primaryEmail,
    ...(person.org_name ? { company: String(person.org_name) } : {}),
    ...(deal?.status ? { dealStage: String(deal.status) } : deal?.stage_id ? { dealStage: String(deal.stage_id) } : {}),
    ...(deal?.value !== undefined && Number.isFinite(Number(deal.value)) ? { dealAmount: Number(deal.value) } : {}),
    ...(deal?.currency ? { dealCurrency: String(deal.currency) } : {}),
    ...(deal?.owner_name || person.owner_id ? { owner: String(deal?.owner_name || person.owner_id) } : {}),
    ...(deal?.update_time ? { updatedAt: String(deal.update_time) } : person.update_time ? { updatedAt: String(person.update_time) } : {}),
    pulledAt: new Date().toISOString(),
  };
}

async function pullSalesforce(session: Session, email: string): Promise<CrmContext> {
  if (!config.salesforceAccessToken || !config.salesforceBaseUrl) throw new Error('Salesforce is not configured');
  const headers = { Authorization: `Bearer ${config.salesforceAccessToken}` };
  const version = config.salesforceApiVersion || 'v60.0';
  const leadId = latestDelivery(session, 'salesforce')?.externalId || '';
  if (!leadId) throw new Error('no Salesforce lead id recorded; sync the lead first');
  const res = await getJson(`${config.salesforceBaseUrl}/services/data/${version}/sobjects/Lead/${encodeURIComponent(leadId)}`, headers);
  if (!res.ok) throw new Error(`lead lookup failed: ${res.detail || 'request failed'}`);
  const lead = (res.body as Record<string, any>) || {};
  let dealId: string | undefined;
  let dealStage: string | undefined;
  let dealAmount: number | undefined;
  let dealCurrency: string | undefined;
  let owner: string | undefined = lead.Owner?.Name || lead.OwnerId || undefined;
  const safeId = leadId.replace(/'/g, "\\'");
  const soql = encodeURIComponent(
    `SELECT Id, StageName, Amount, CurrencyIsoCode, Owner.Name FROM Opportunity WHERE LeadId = '${safeId}' LIMIT 1`
  );
  const oppRes = await getJson(`${config.salesforceBaseUrl}/services/data/${version}/query?q=${soql}`, headers);
  if (oppRes.ok) {
    const opp = (oppRes.body as { records?: Array<Record<string, any>> })?.records?.[0];
    if (opp?.Id) {
      dealId = String(opp.Id);
      if (opp.StageName) dealStage = String(opp.StageName);
      if (opp.Amount !== undefined && Number.isFinite(Number(opp.Amount))) dealAmount = Number(opp.Amount);
      if (opp.CurrencyIsoCode) dealCurrency = String(opp.CurrencyIsoCode);
      if (opp.Owner?.Name) owner = String(opp.Owner.Name);
    }
  }
  return {
    provider: 'salesforce',
    externalId: String(lead.Id || leadId),
    ...(dealId ? { externalDealId: dealId } : {}),
    ...(lead.Name ? { name: String(lead.Name) } : {}),
    ...(lead.Email || email ? { email: String(lead.Email || email) } : {}),
    ...(lead.Company ? { company: String(lead.Company) } : {}),
    ...(lead.Status ? { lifecycleStage: String(lead.Status) } : {}),
    ...(owner ? { owner } : {}),
    ...(dealStage ? { dealStage } : {}),
    ...(dealAmount !== undefined ? { dealAmount } : {}),
    ...(dealCurrency ? { dealCurrency } : {}),
    ...(lead.LastModifiedDate ? { updatedAt: String(lead.LastModifiedDate) } : {}),
    pulledAt: new Date().toISOString(),
  };
}

async function pullIntercom(session: Session, email: string): Promise<CrmContext> {
  if (!config.intercomAccessToken) throw new Error('Intercom is not configured');
  const contactId = latestDelivery(session, 'intercom')?.externalId || '';
  if (!contactId) throw new Error('no Intercom contact id recorded; sync the lead first');
  const res = await getJson(`${config.intercomBaseUrl}/contacts/${encodeURIComponent(contactId)}`, {
    Authorization: `Bearer ${config.intercomAccessToken}`,
    'Intercom-Version': '2.10',
  });
  if (!res.ok) throw new Error(`contact lookup failed: ${res.detail || 'request failed'}`);
  const contact = (res.body as Record<string, any>) || {};
  return {
    provider: 'intercom',
    externalId: String(contact.id || contactId),
    ...(contact.name ? { name: String(contact.name) } : {}),
    ...(contact.email || email ? { email: String(contact.email || email) } : {}),
    ...(contact.role ? { lifecycleStage: String(contact.role) } : {}),
    ...(contact.owner_id !== undefined ? { owner: String(contact.owner_id) } : {}),
    ...(contact.updated_at ? { updatedAt: String(contact.updated_at) } : {}),
    pulledAt: new Date().toISOString(),
  };
}

async function pullMonday(session: Session, email: string): Promise<CrmContext> {
  if (!config.mondayApiToken || !config.mondayBoardId) throw new Error('monday.com is not configured');
  const itemId = latestDelivery(session, 'monday')?.externalId || '';
  if (!itemId) throw new Error('no monday.com item id recorded; sync the lead first');
  const res = await postJson(config.mondayApiUrl, {
    query: `query ($id: [ID!]) { items(ids: $id) { id name updated_at column_values { id text value } } }`,
    variables: { id: [itemId] },
  }, { Authorization: config.mondayApiToken }, 8000);
  const body = res.body as { data?: { items?: Array<Record<string, any>> }; errors?: Array<{ message?: string }> };
  const item = body?.data?.items?.[0];
  if (!res.ok || !item || body?.errors?.length) {
    throw new Error(`item lookup failed: ${body?.errors?.[0]?.message || res.detail || 'not found'}`);
  }
  const columns = Array.isArray(item.column_values) ? item.column_values : [];
  const emailCol = columns.find((col: any) => col?.id === config.mondayEmailColumnId);
  return {
    provider: 'monday',
    externalId: String(item.id || itemId),
    ...(item.name ? { name: String(item.name) } : {}),
    ...(emailCol?.text || email ? { email: String(emailCol?.text || email) } : {}),
    ...(item.updated_at ? { updatedAt: String(item.updated_at) } : {}),
    pulledAt: new Date().toISOString(),
  };
}

function pullConfigured(provider: CrmContext['provider']): boolean {
  switch (provider) {
    case 'hubspot': return hubspotConfigured();
    case 'pipedrive': return pipedriveConfigured();
    case 'salesforce': return salesforceConfigured();
    case 'intercom': return intercomConfigured();
    case 'monday': return mondayConfigured();
    default: return false;
  }
}

/**
 * Pull the latest contact/deal state from the configured CRM back into Remona.
 * Tries the last-used provider first, then any other configured provider.
 */
export async function pullCrmContext(session: Session): Promise<{
  ok: boolean;
  context?: CrmContext;
  provider?: CrmContext['provider'];
  detail?: string;
  attempts: CrmDelivery[];
}> {
  const email = leadEmailAddress(session);
  if (!email) return { ok: false, detail: 'No visitor email to pull CRM context for', attempts: [] };
  const order: CrmContext['provider'][] = ['hubspot', 'pipedrive', 'salesforce', 'intercom', 'monday'];
  const stored = session.crmContext?.provider;
  if (stored && order.includes(stored)) order.splice(order.indexOf(stored), 1), order.unshift(stored);
  const candidates = order.filter((provider) => pullConfigured(provider));
  if (!candidates.length) return { ok: false, detail: 'No CRM provider is configured', attempts: [] };
  const attempts: CrmDelivery[] = [];
  let lastError = 'No CRM context could be pulled';
  for (const provider of candidates) {
    const at = new Date().toISOString();
    try {
      const context =
        provider === 'hubspot' ? await pullHubSpot(session, email)
        : provider === 'pipedrive' ? await pullPipedrive(session, email)
        : provider === 'salesforce' ? await pullSalesforce(session, email)
        : provider === 'intercom' ? await pullIntercom(session, email)
        : await pullMonday(session, email);
      attempts.push({
        provider,
        ok: true,
        at,
        externalId: context.externalId,
        ...(context.externalDealId ? { externalDealId: context.externalDealId } : {}),
        detail: `pulled ${context.externalDealId ? 'contact+deal' : 'contact'}${context.owner ? ` · owner ${context.owner}` : ''}${context.dealStage ? ` · stage ${context.dealStage}` : ''}`,
      });
      return { ok: true, context, provider, attempts };
    } catch (err) {
      const detail = (err as Error).message || String(err);
      lastError = detail;
      attempts.push({ provider, ok: false, at, detail: detail.slice(0, 400) });
    }
  }
  return { ok: false, detail: lastError.slice(0, 400), attempts };
}

/** Push a stage/amount update for a deal back to the CRM it was originally synced to. */
export async function pushDealToCrm(deal: Deal, session: Session | undefined): Promise<CrmDelivery | null> {
  const context = session?.crmContext;
  if (!context || !context.externalDealId) return null;
  const at = new Date().toISOString();
  if (context.provider === 'hubspot' && config.hubspotToken) {
    const stage = deal.stage === 'won' ? 'closedwon' : deal.stage === 'lost' ? 'closedlost' : 'appointmentscheduled';
    const res = await postJson(
      `${config.hubspotBaseUrl}/crm/v3/objects/deals/${encodeURIComponent(context.externalDealId)}`,
      {
        properties: {
          dealstage: stage,
          ...(Number.isFinite(deal.amount) ? { amount: String(deal.amount) } : {}),
          ...(deal.note ? { description: deal.note.slice(0, 9000) } : {}),
        },
      },
      { Authorization: `Bearer ${config.hubspotToken}` },
      6000,
      'PATCH'
    );
    return {
      provider: 'hubspot',
      ok: res.ok,
      at,
      externalDealId: context.externalDealId,
      detail: res.ok ? `deal ${context.externalDealId} updated` : `deal update failed: ${res.detail || 'request failed'}`,
    };
  }
  if (context.provider === 'pipedrive' && config.pipedriveToken) {
    const status = deal.stage === 'won' ? 'won' : deal.stage === 'lost' ? 'lost' : 'open';
    const res = await postJson(
      `${config.pipedriveBaseUrl}/api/v1/deals/${encodeURIComponent(context.externalDealId)}`,
      {
        status,
        ...(Number.isFinite(deal.amount) ? { value: deal.amount } : {}),
        ...(deal.currency ? { currency: deal.currency } : {}),
      },
      { 'x-api-token': config.pipedriveToken },
      6000,
      'PUT'
    );
    return {
      provider: 'pipedrive',
      ok: res.ok,
      at,
      externalId: context.externalId,
      externalDealId: context.externalDealId,
      detail: res.ok ? `deal ${context.externalDealId} updated` : `deal update failed: ${res.detail || 'request failed'}`,
    };
  }
  return null;
}

/** Send Slack and/or webhook alerts for a hot or routed lead. */
export async function notifyLeadRouting(
  session: Session,
  flow: Flow,
  routing: SessionRouting,
  settings: LeadRoutingSettings | undefined,
  score: number,
  demoUrl?: string
): Promise<CrmDelivery[]> {
  if (!settings) return [];
  const deliveries: CrmDelivery[] = [];
  const alerts = settings.alerts || {};
  const hot = alerts.hotScore !== undefined && score >= alerts.hotScore;
  const name = session.visitor?.name || session.lead?.name || 'Visitor';
  const email = leadEmailAddress(session) || 'no email';
  const reasons: string[] = [];
  if (hot) reasons.push(`hot lead (${score}/100, threshold ${alerts.hotScore})`);
  if (routing.assignee || routing.email) reasons.push(`assigned to ${routing.assignee || routing.email}`);
  if (routing.ruleName) reasons.push(`rule ${routing.ruleName}`);
  const slackWanted = Boolean(hot || routing.notifySlack || alerts.slack);
  if (slackWanted && (slackConfigured() || routing.notifySlack)) {
    const text = `${hot ? 'Hot lead' : 'Routed lead'} — ${flow.name}: ${name} <${email}>${reasons.length ? ` · ${reasons.join(' · ')}` : ''}`;
    const blocks: Array<Record<string, unknown>> = [
      { type: 'section', text: { type: 'mrkdwn', text: `*${hot ? 'Hot demo lead' : 'Demo lead routed'} — ${flow.name}*\n*${name}* · ${email}\n${reasons.join('\n')}` } },
      ...(session.summary ? [{ type: 'context', elements: [{ type: 'mrkdwn', text: session.summary.slice(0, 300) }] }] : []),
      ...(demoUrl ? [{ type: 'section', text: { type: 'mrkdwn', text: `Demo link: ${demoUrl}` } }] : []),
    ];
    deliveries.push(await postSlack(text, blocks));
  }
  if (alerts.webhookUrl && !config.offline) {
    const payload: LeadPayload = {
      ...buildLeadPayload('lead.routed', session, flow, demoUrl),
      routing,
    };
    const delivery = await postWebhook(alerts.webhookUrl, payload);
    deliveries.push({ ...delivery, detail: `alert: ${delivery.detail || ''}`.slice(0, 400) });
  }
  return deliveries;
}

export function buildLeadPayload(
  event: LeadPayload['event'],
  session: Session,
  flow: Flow,
  demoUrl?: string
): LeadPayload {
  return {
    event,
    lead: session.lead,
    visitor: session.visitor,
    recap: session.recap,
    followUp: session.followUp,
    session: {
      id: session.id,
      status: session.status,
      startedAt: session.startedAt,
      endedAt: session.endedAt,
      durationSeconds: session.durationSeconds,
      summary: session.summary,
      rating: session.rating,
      completed: session.completed,
      ready: session.ready,
      ...(session.branch ? { branch: session.branch } : {}),
      ...(session.branchLabel ? { branchLabel: session.branchLabel } : {}),
      ...(session.task ? { task: session.task } : {}),
    },
    flow: {
      id: flow.id,
      name: flow.name,
      product: flow.product,
      slug: flow.slug || null,
      token: flow.token,
      goal: flow.goal,
      ctaLabel: flow.ctaLabel,
      ctaUrl: flow.ctaUrl,
    },
    transcript: session.transcript,
    answers: session.answers,
    screensReached: session.screensReached,
    source: session.source,
    page: session.page,
    ...(demoUrl ? { demoUrl } : {}),
    ...(session.routing ? { routing: session.routing } : {}),
    ...(session.crmContext ? { crmContext: session.crmContext } : {}),
  };
}

/** Push the lead to configured webhook and HubSpot, recording each result. */
export async function syncLead(session: Session, flow: Flow, demoUrl?: string): Promise<CrmDelivery[]> {
  const deliveries: CrmDelivery[] = [];
  if (config.leadWebhookUrl) {
    deliveries.push(await postWebhook(config.leadWebhookUrl, buildLeadPayload('lead.captured', session, flow, demoUrl)));
  }
  if (hubspotConfigured()) {
    deliveries.push(await pushHubSpot(session, flow, demoUrl));
  }
  if (pipedriveConfigured()) {
    deliveries.push(await pushPipedrive(session, flow));
  }
  if (salesforceConfigured()) {
    deliveries.push(await pushSalesforce(session, flow, demoUrl));
  }
  if (intercomConfigured()) {
    deliveries.push(await pushIntercom(session, flow));
  }
  if (mondayConfigured()) {
    deliveries.push(await pushMonday(session, flow, demoUrl));
  }
  if (slackConfigured()) {
    const email = session.visitor?.email || session.lead?.email || 'no email';
    const name = session.visitor?.name || session.lead?.name || 'Visitor';
    const text = `New ${flow.name} demo lead: ${name} <${email}>${demoUrl ? ` — ${demoUrl}` : ''}`;
    const blocks = [
      { type: 'section', text: { type: 'mrkdwn', text: `*New demo lead — ${flow.name}*\n*${name}* · ${email}` } },
      ...(session.summary ? [{ type: 'context', elements: [{ type: 'mrkdwn', text: session.summary.slice(0, 300) }] }] : []),
      ...(demoUrl ? [{ type: 'section', text: { type: 'mrkdwn', text: `Demo link: ${demoUrl}` } }] : []),
    ];
    deliveries.push(await postSlack(text, blocks));
  }
  for (const delivery of deliveries) store.addCrmDelivery(session.id, delivery);
  return deliveries;
}

function escapeHtml(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Build HTML with a tracking pixel, click-wrapped links and an unsubscribe link. */
function buildEmailHtml(draft: EmailDraft, baseUrl: string): string {
  const base = baseUrl.replace(/\/$/, '');
  const token = draft.trackingToken || '';
  const linked = draft.body.replace(/https?:\/\/[^\s<>"')]+/g, (url) => {
    const href = token
      ? `${base}/api/track/click/${encodeURIComponent(token)}?url=${encodeURIComponent(url)}`
      : url;
    return `<a href="${escapeHtml(href)}" style="color:#ff7a45">${escapeHtml(url)}</a>`;
  });
  const paragraphs = linked
    .split(/\n{2,}/)
    .map((part) => `<p style="margin:0 0 14px;line-height:1.55;color:#1f2937">${escapeHtml(part).replace(/\n/g, '<br>')}</p>`)
    .join('');
  const pixel = token
    ? `<img src="${base}/api/track/open/${encodeURIComponent(token)}.gif" width="1" height="1" alt="" style="display:block;border:0" />`
    : '';
  const unsubscribe = token
    ? `<p style="font-size:12px;color:#6b7280;margin-top:24px">Don't want these emails? <a href="${base}/api/track/unsubscribe/${encodeURIComponent(token)}">Unsubscribe</a></p>`
    : '';
  return `<!doctype html><html><body style="margin:0;padding:24px;background:#f8fafc;font-family:Inter,Segoe UI,Roboto,Arial,sans-serif"><div style="max-width:620px;margin:0 auto;background:#ffffff;border-radius:14px;padding:26px;border:1px solid #e5e7eb"><h2 style="margin:0 0 18px;font-size:20px;color:#0f172a">${escapeHtml(draft.subject)}</h2>${paragraphs}${unsubscribe}</div>${pixel}</body></html>`;
}

/** Send a recap/follow-up draft through Resend when configured. */
export async function sendEmailDraft(
  draft: EmailDraft,
  baseUrl?: string
): Promise<{ ok: boolean; provider?: string; detail?: string }> {
  if (!config.resendApiKey || !config.emailFrom) {
    return { ok: false, detail: 'Email is not configured (set RESEND_API_KEY and EMAIL_FROM)' };
  }
  if (!draft.to) return { ok: false, detail: 'No recipient email' };
  const base = baseUrl || config.publicUrl || `http://localhost:${config.port}`;
  const html = buildEmailHtml(draft, base);
  const res = await postJson(
    `${config.resendBaseUrl}/emails`,
    {
      from: config.emailFrom,
      to: [draft.to],
      subject: draft.subject,
      text: draft.body,
      html,
    },
    { Authorization: `Bearer ${config.resendApiKey}` },
    10000
  );
  if (!res.ok) return { ok: false, detail: `${res.status ? `HTTP ${res.status}: ` : ''}${res.detail || 'send failed'}`.slice(0, 400) };
  return { ok: true, provider: 'resend', detail: 'sent' };
}

export function emailConfigured(): boolean {
  return Boolean(config.resendApiKey && config.emailFrom);
}

/** Send a password reset link through the Resend-compatible email API. */
export async function sendPasswordResetEmail(
  to: string,
  resetUrl: string,
  ttlMinutes: number
): Promise<{ ok: boolean; detail?: string }> {
  if (!emailConfigured()) return { ok: false, detail: 'Email is not configured (set RESEND_API_KEY and EMAIL_FROM)' };
  const subject = 'Reset your Remona password';
  const text = `Use this link to choose a new password (valid for ${ttlMinutes} minutes):\n\n${resetUrl}\n\nIf you did not ask for this, you can ignore this email.`;
  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#f8fafc;font-family:Inter,Segoe UI,Roboto,Arial,sans-serif"><div style="max-width:560px;margin:0 auto;background:#fff;border:1px solid #e5e7eb;border-radius:14px;padding:26px"><h2 style="margin:0 0 14px;font-size:20px;color:#0f172a">Reset your Remona password</h2><p style="line-height:1.55;color:#1f2937">Use the button below to choose a new password. The link is valid for ${ttlMinutes} minutes.</p><p style="margin:22px 0"><a href="${resetUrl}" style="display:inline-block;background:#101828;color:#fff;padding:11px 18px;border-radius:9px;text-decoration:none;font-weight:600">Choose a new password</a></p><p style="font-size:12px;color:#6b7280">If you did not ask for this, you can ignore this email.</p></div></body></html>`;
  const res = await postJson(
    `${config.resendBaseUrl}/emails`,
    { from: config.emailFrom, to: [to], subject, text, html },
    { Authorization: `Bearer ${config.resendApiKey}` },
    10000
  );
  if (!res.ok) return { ok: false, detail: `${res.status ? `HTTP ${res.status}: ` : ''}${res.detail || 'send failed'}`.slice(0, 400) };
  return { ok: true, detail: 'sent' };
}

/** Notify a webhook when someone requests a change/demo. */
export async function notifyChangeRequest(
  request: ChangeRequest,
  flow: Flow | undefined
): Promise<CrmDelivery | null> {
  const url = config.changeWebhookUrl || config.leadWebhookUrl;
  const attribution = attributionDetail(request.source, request.page, request.referrer);
  const slackText = `New ${request.kind} request${flow ? ` for ${flow.name}` : ''}${attribution ? ` · ${attribution.slice(0, 140)}` : ''}: ${request.message.slice(0, 250)}`;
  let delivery: CrmDelivery | null = null;
  if (url) {
    const body: LeadPayload = {
      event: 'change.requested',
      flow: flow
        ? { id: flow.id, name: flow.name, slug: flow.slug || null, token: flow.token }
        : undefined,
      changeRequest: request,
    };
    delivery = await postWebhook(url, body);
  }
  if (slackConfigured()) {
    const slackDelivery = await postSlack(slackText);
    if (!delivery) delivery = slackDelivery;
  }
  return delivery;
}
