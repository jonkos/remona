# Remona — self-hosted vs SaaS paketiranje

Status: poslovno-tehnički predlog, ne obavezuje cenu. Cilj je da se jasno razdvoji šta se prodaje, šta klijent instalira i gde su pravi troškovi.

## Ukratko

Remona je danas najjača kao **self-hosted demo mašina za agencije i B2B SaaS timove** koja može i u **managed SaaS**. Ne treba birati jedno zauvek: isti kod podržava oba, ali SaaS zahteva dodatnu operativu pre naplate.

Preporuka:
1. **Self-hosted / Business licenca** odmah — klijent instalira na svoj server, koristi svoj LLM ključ ili lokalni model, podaci ostaju kod njega. Mi naplaćujemo licencu, onboarding i podršku.
2. **Managed SaaS** kada se završe Postgres kao primarni store, S3/objektni storage, worker queue i billing metering. Tu mi hostujemo model, glas i browser workere, a klijent samo unosi URL.
3. **BYO LLM (Bring Your Own Key)** kao opcija u oba paketa: klijent plaća OpenAI/Claude direktno, Remona ne preprodaje tokene.

## Šta Remona danas tehnički podržava

- Multi-workspace / multi-tenant izolacija (`teamId` na svim resursima), role owner/admin/member, invites, password reset, SSO header hook.
- API ključevi sa `read`/`write` scope i **MCP OAuth 2.0** (PKCE, dinamička registracija klijenata, refresh, revoke).
- Stripe Checkout/Portal/webhook i planovi free/starter/pro/enterprise; usage limiti po minutima i seatovima; PDF/CSV izveštaji nisu u fokusu.
- Self-hosted stack: `scripts/local-ai.sh` (llama.cpp + Whisper + Kokoro/Piper + Remona), Dockerfile i docker-compose.
- Privatni/offline appliance: `REMONA_OFFLINE=on` blokira cloud LLM/TTS/OIDC/CRM/email/Stripe, `scripts/appliance-bundle.sh` pravi tarball, `scripts/appliance-check.sh` proverava host, `deploy/remona.service` je systemd unit (vidi `docs/OFFLINE-APPLIANCE.md`).
- OIDC dashboard login sa `google`/`microsoft` presetima ili bilo kojim provajderom; white-label agencijski portal (`/portal/<slug>`), javna galerija i fork demoa.
- Postgres podrška: JSON state je glavni izvor, a normalizovane `remona_*` tabele se mirroruju kroz migracije.
- Lokalni glas i STT: Kokoro 8 jezika + Piper srpski, ZipVoice/RVC profili, Whisper STT.
- Meeting bot: zakazani browser auto-join (Meet/Zoom/Teams/web) sa opcionim chat porukama, TTS glasovnim pozdravom preko fake mikrofona i best-effort screen share zahtevom (`botActions`), bez slušanja/transkripcije sastanka.
- Video: 16:9/9:16 promo, muzika, prevodi, batch, highlight klipovi iz snimka.

## Šta još fali za ozbiljan SaaS

1. **Postgres kao primarni read/write store** — `opendemo_state` je autoritativni shared state row sa revision kolonom; upisi idu u red + normalizovani mirror kroz transakciju sa expected-revision proverom (`SELECT ... FOR UPDATE`), a konfliktni upisi se trojno spajaju (base/local/remote) po ključu kolekcije i polju pa retry-uju; druge instance se osvežavaju polling-om (`REMONA_PG_SYNC_INTERVAL_MS`, default 5s). `remona_*` tabele su i dalje read-model mirror, a konflikt istog polja se rešava lokalnim upisom uz `conflicts` brojač; vidi `docs/POSTGRES-PRIMARY.md`.
2. **Objektni storage** (S3/R2) — postoji S3-kompatibilni mirror + read-through za slike, snimke, video, titlove, TTS audio keš i voice profile fajlove (SigV4, bez SDK), sa lenjim povlačenjem voice fajlova na hladnoj instanci i čišćenjem pri izmeni/brisanju profila; video job JSON i dalje zahteva deljeni `DATA_DIR` za worker pool.
3. **Queue / worker pool** za browser sesije, snimanje, TTS i video rendere — video/highlight renderi imaju durable bounded queue i spoljašnji worker pool (`REMONA_VIDEO_WORKER=external` + `node dist/video-worker.js`, atomski lock claim, stale recovery, `/api/queue`); browser sesije, TTS i snimanja su i dalje u jednom Node procesu.
4. **SAML/enterprise SSO** (Google/Microsoft OIDC i generic OIDC već postoje; trusted reverse-proxy header hook takođe).
5. **Billing metering** — minuti i LLM tokeni po workspace-u se šalju nezavisnim Stripe meter eventima (delta-only, idempotentno, retry/error tracking, opcioni scheduler); token potrošnja se meri po workspace-u i mesecu, sa provider usage ili estimacijom i breakdown-om po izvoru (`docs/TOKEN-METERING.md`); broj aktivnih sedišta se sinhronizuje na quantity Stripe subscription item-a pri dodavanju/brisanju člana i preko `POST /api/billing/seats/sync`, sa retry/error state-om (`docs/USAGE-METERING.md`).
6. **Ops**: centralni logging/metrics/tracing, error tracking (health i error log već postoje), backup/restore sa RPO/RTO, data residency, abuse protection.
7. **Model kvalitet**: vidi `docs/LLM-EVAL.md`. Mali 3B na CPU je spor za live razgovor; SaaS treba hosted veći model ili GPU. Hybrid režim (skriptovani klikovi + LLM samo za Q&A) smanjuje rizik.
8. **Security review + DPA/GDPR** dokumentacija, retention politike po planu, brisanje naloga, audit export.

## Predlog paketa (za diskusiju)

| Paket | Kome | Šta dobija | Cena (predlog) |
| --- | --- | --- | --- |
| **Community / self-hosted** | developeri, manje agencije | open-source kod, lokalni stack, community support | besplatno / licenca po dogovoru |
| **Self-hosted Business** | agencije, B2B timovi | instalacija, ažuriranja, SSO hook, API/MCP, podrška, bez našeg hostinga | mesečna licenca po workspace-u ili godišnja + onboarding |
| **Self-hosted Enterprise** | velike firme | SLA, pravi OIDC/SAML, custom konektori, dedicated support, security review | po dogovoru |
| **SaaS Starter** | solo prodavci / mali timovi | naš hosting, LLM/glas/STT uključeni, X minuta demoa mesečno, 1 workspace | npr. €29–49/mes |
| **SaaS Pro** | sales/product timovi | više minuta, više seatova, A/B, video, CRM, custom domen | npr. €99–199/mes + prekoračenje po minutu |
| **Enterprise** | korporacije | SSO/SAML, dedicirani model/region, DPA, SLA, onboarding | po dogovoru |

Napomena: cene su samo okvir za razgovor; stvarni trošak SaaS-a zavisi od modela (cloud tokeni vs GPU), browser workers i video renderovanja.

## Kako naplaćivati LLM i glas

- **SaaS**: model i glas su uključeni u minute/seate; naplata po minutu razgovora pokriva LLM + STT + TTS + browser worker. Za skupe modele uvedi fair-use limit ili BYO key.
- **Self-hosted**: klijent plaća svoj LLM (OpenAI/Anthropic ključ ili lokalni llama.cpp na svom hardveru). Remona licenca ne uključuje tokene. Lokalni Kokoro/Piper/Whisper su besplatni, pa je marginalni trošak blizu nule (osim struje/GPU).
- **Voice cloning**: čuvati odvojeno kao premium (RVC/ZipVoice profil) jer troši disk i CPU/GPU.
- **Klijent ne trenira model.** U Remoni "treniranje" = odobreno znanje demoa, skripta, hotspotovi, snimljeni ekrani i glasovni profil. Foundation model ostaje naš/cloud ili klijentov lokalni.

## Odluka koju treba doneti

1. Da li prvi plaćeni kanal bude **self-hosted Business** (brže do prihoda, manje operativnog rizika) ili **managed SaaS** (veći potencijal, ali prvo treba 4–6 nedelja hardening-a)?
2. Koji je podrazumevani model u SaaS-u: cloud API (najbolji kvalitet, veći trošak) ili lokalni na GPU (privatnost, CAPEX)?
3. Da li je voice cloning uključen u Pro ili poseban add-on?

## Sledeći tehnički koraci ako idemo u SaaS

1. Prebaciti Postgres u primarni store (read/write) i zadržati JSON samo kao migracioni/backup format.
2. S3/R2 za medije + signed URL-ovi (već imamo HMAC potpisivanje).
3. Worker queue za browser sesije i video jobove.
4. (urađeno) OIDC login za dashboard (Google/Microsoft) pored postojećeg header SSO-a.
5. Usage metering po minutu/tokenu + Stripe usage records.
6. Monitoring/tracing + alerti + backup/restore runbook.
7. Ponoviti LLM eval na izabranom hosted modelu i zaključati model/prompt verziju.
