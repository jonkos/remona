# Data Processing Agreement (template)

> **Template notice**: this document is a practical starting point for Remona deployments, not legal advice. Have counsel review it and complete the bracketed fields before signing with a customer.

This Data Processing Agreement (“DPA”) is entered into between **[Customer legal name]** (“Controller”) and **[Provider legal name]** (“Processor”) for the Remona demonstration platform.

## 1. Roles and scope

- Controller determines the purposes and means of processing visitor, lead and demo session data submitted to Remona.
- Processor processes personal data only to provide, secure and support Remona on Controller's documented instructions.
- Processing purposes: hosting demos, running AI/scripted demo sessions, captions/transcripts, lead capture and CRM handoff, analytics, billing/usage metering, email follow-ups and support.
- Data categories: visitor name, email, company, source/UTM parameters, chat transcripts, screen recordings/audio (if enabled), ratings, qualification answers, lead notes, deal/CRM identifiers, account/user data (name, email, role, login metadata).
- Data subjects: Controller's visitors, leads, demo participants and authorized users.

## 2. Subprocessors

Controller authorizes the subprocessors listed at `/legal/subprocessors` and in `docs/SUBPROCESSORS.md`. Processor will give reasonable notice before adding or replacing a subprocessor that processes personal data and will remain liable for subprocessors' compliance with equivalent obligations. Self-hosted deployments may disable cloud providers entirely (`REMONA_OFFLINE=on`).

## 3. Security measures

Processor implements appropriate technical and organizational measures, including:

- Role-based access (owner, admin, editor, analyst, member, viewer), optional team login, OIDC/SSO support and SCIM provisioning/deactivation.
- Encryption in transit (TLS at the reverse proxy) and optional encrypted/private object storage; secrets kept in environment variables and never returned by APIs.
- Audit logging of administrative, authentication, provisioning, domain, export and retention actions; audit export (JSON/CSV).
- Configurable session retention (global `REMONA_RETENTION_DAYS` and workspace `dataRetentionDays`), automatic media cleanup and manual retention runs.
- Data subject export/delete endpoints by visitor email.
- Rate limiting, offline appliance mode and least-privilege CRM/webhook configuration.
- Incident handling and vulnerability management per Processor's documented policies.

## 4. Security incidents

Processor will notify Controller without undue delay after becoming aware of a personal data breach and will provide information reasonably necessary for Controller's regulatory notifications, including nature of incident, likely consequences and remediation steps.

## 5. Data subject requests

Processor will assist Controller in responding to access, correction, deletion, restriction and portability requests using the export/delete/retention tooling, taking into account that records already exported to Controller's CRM or email provider are governed by those services.

## 6. International transfers

The deployment region is recorded in `/api/privacy/policy` (`REMONA_DATA_REGION`). Where Controller requires regional processing, Controller deploys Remona and its Postgres/object storage/LLM/TTS in the selected region or enables offline mode. Where a subprocessor processes outside the region, the parties rely on the transfer mechanism checked in the order form/Standard Contractual Clauses as applicable: **[SCCs / other mechanism]**.

## 7. Retention and deletion

Personal data is retained for the effective retention period (global default, workspace override, or longer if Controller configures so) and deleted on expiry or Controller instruction. On termination, Processor will delete or return Controller data within **[30]** days unless law requires otherwise.

## 8. Audit and assistance

Processor will make available information reasonably necessary to demonstrate compliance with this DPA and allow for audits as agreed in the main agreement, subject to confidentiality and security safeguards.

## 9. Liability and term

Liability, indemnities and term follow the main agreement between the parties; this DPA forms part of it.

**Signatures**

Controller: ______________________ Date: __________

Processor: ______________________ Date: __________
