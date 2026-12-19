# Remona Licensing

Remona uses a component-level licensing model so the hosted product is protected while customers can still embed demos freely.

| Component | License |
| --- | --- |
| Server, admin dashboard, public site, CLI, MCP server, docs, tests and other core files | GNU Affero General Public License v3.0 or later (`AGPL-3.0-or-later`) — see [LICENSE](LICENSE) |
| JavaScript SDK (`sdk/remona.js`, `sdk/remona.d.ts`, `sdk/react/`), `sdk/README.md` and the embed widget (`web/public/embed.js`) | MIT — see [sdk/LICENSE](sdk/LICENSE) |
| Third-party dependencies, models and system tools | Listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) |

## Why the core is AGPL

The AGPL keeps Remona open source and self-hostable, while preventing someone from taking the core, modifying it, and offering it as a closed-source SaaS or competing product without sharing their changes. If you modify Remona and make it available to users over a network, section 13 of the AGPL requires you to offer those users the corresponding source code.

The SDK and embed widget are deliberately MIT so external websites and applications can integrate Remona without adopting copyleft obligations for their own code.

## Commercial licensing

If your organization wants to use Remona core without complying with AGPL-3.0-or-later obligations — for example in a closed-source SaaS, an appliance, or an embedded product — a separate commercial license may be available from the copyright holder. Contact the repository maintainer through their GitHub profile to discuss terms.

Open-source use under AGPL-3.0-or-later and the MIT SDK remains available to everyone.

## Prior MIT releases

Code that was published while the repository used the MIT license remains available under MIT for those versions; changing the license does not revoke rights already granted for old snapshots. The AGPL-3.0-or-later terms apply to the current and future versions.

## Contributions

If you plan to accept external contributions and also offer commercial licenses, use a contributor license agreement (CLA) or equivalent grant that permits the project to license contributions under both AGPL-3.0-or-later and the commercial license. See [SECURITY.md](SECURITY.md) for security reporting.
