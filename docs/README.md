# Remona (radni naziv)

Open-source AI demo engineer: AI agent koji na web widgetu ili pozivu demonstrira
tvoj proizvod glasom, deli ekran, odgovara na pitanja i ostavlja lead + transkript.

## Šta je provereno o konkurenciji (16.12.2026)

- **Cedric / Supercedric** (supercedric.com) — zvanično: „Your first 1,000 minutes are
  free. We set it up for you." i „Book a call. We build your first demo in 5 days."
  Radi na pravom proizvodu, glasom, ekranom; Zoom/Meet/Teams, Slack/Teams, API/MCP;
  integracije Notion/Confluence/Zendesk/GitHub/GitBook + CRM. **Cena posle 1.000 min
  nije javna**; setup je concierge.
- **1mind** — AI sales engineer, $30M funding (osnivač 6sense).
- **Sable**, **Naoma** — još AI sales/demo agenata.
- **Tour alati** (Navattic, Arcade, Storylane) i overlay (WalkMe, Pendo) — nisu živi agenti.
- **Open source:** samo demo skripte po GitHubu — nema proizvoda sa zajednicom.

## Zašto ipak ima mesta (i gde ga NEMA)

**Ne** možemo da pobedimo Cedric na „1.000 minuta besplatno" i done-for-you setupu za
enterprise. To je njihova igra.

**Možemo ako se pozicioniramo drugačije:**
1. **Self-host / open source / BYO ključevi** — podaci i model ostaju kod korisnika; nema
   per-minute naplate; može da se menja kod i prilagodi (Rakazo potez).
2. **Long tail / indie SaaS i agencije** — neće da zakažu sales poziv i daju pristup
   proizvodu zbog 1.000 min; hoće `docker compose up` i tvoje ime.
3. **Always-on web widget** — 1.000 min se brzo potroši ako demo ide svakom posetiocu;
   tada je kontrola troška (BYO ključ) presudna.
4. **Jezik/region** — srpski/ex-YU; lokalne integracije i podrška.
5. **Developer-first** — framework/skills za sopstveni demo agent, ne zatvorena usluga.

## Hipoteza za validaciju

Mali SaaS/devtool timovi (5–50 ljudi, bez sales engineer-a) pre će izabrati
**open-source + self-host (BYO model/voice)** nego zatvorenog agenta sa
„book a call" i nepoznatom cenom.

## Sledećih 7 dana (Nedelja 1 iz validacije)

1. **Landing** — vidi [LANDING.md](LANDING.md) / [landing.html](landing.html); postavi
   na domen (npr. remona.dev) i poveži formu (Tally/Google Form).
2. **Lista 30 ICP** — u [TRACKER.csv](TRACKER.csv); iz X/IndieHackers/Product Hunt/LinkedIn
   + lokalni SaaS/devtool.
3. **15 outreach poruka** — šabloni u [OUTREACH.md](OUTREACH.md); cilj 10 razgovora.
4. **Razgovori** — pitanja i beleške u [INTERVIEW.md](INTERVIEW.md); pitaj direktno
   „da li te 1.000 besplatnih minuta kod Cedrica odbija ili ne".
5. **Kriterijum:** 3 plaćena pilota/LOI (founder pilot $99/mes) pre koda; inače NO-GO.

## Fajlovi

- [LANDING.md](LANDING.md) — copy za landing
- [landing.html](landing.html) — statična stranica (spremna za hosting)
- [OUTREACH.md](OUTREACH.md) — DM/mejl šabloni (EN + SR)
- [INTERVIEW.md](INTERVIEW.md) — 10 pitanja + šablon beleški
- [TRACKER.csv](TRACKER.csv) — tabela leadova/razgovora
- [PRICING.md](PRICING.md) — cene, poređenje sa Cedricom, unit economics
