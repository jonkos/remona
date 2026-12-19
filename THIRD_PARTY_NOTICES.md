# Third-Party Notices

Remona core is licensed under the GNU Affero General Public License v3.0 or later (`AGPL-3.0-or-later`; see [LICENSE](LICENSE) and [LICENSING.md](LICENSING.md)). The JavaScript SDK and embed widget (`sdk/` and `web/public/embed.js`) are MIT (see [sdk/LICENSE](sdk/LICENSE)). This file lists the third-party software, models, and system tools used by Remona, their licenses, and important distribution notes.

The lists below reflect the dependency versions in `package.json`, `pnpm-lock.yaml`, and the local TTS runtime installed by `scripts/setup-tts.sh` at the time of writing. Transitive npm dependencies are included at the end of this file.

> **Commercial distribution warning**
>
> - The optional Serbian Piper voice `sr_RS-serbski_institut-medium` is distributed by its authors with a **CC-BY-NC-SA 4.0** dataset license per the upstream model card. Review it before commercial use; it is downloaded separately and is not committed to this repository.
> - The optional local TTS stack includes `piper-tts` and `eSpeak NG` under **GPL-3.0-or-later**. If you redistribute an appliance or container image that includes that runtime, include the corresponding source and license obligations for those components.
> - `ffmpeg`, Chromium, `qrencode`, Node.js, Debian packages, and optional external models/services have their own licenses; see the system and optional sections below.
>
> This file is an inventory, not legal advice.

## Direct npm dependencies

| Package | Version | License |
| --- | --- | --- |
| `@base-ui-components/react` | 1.0.0-rc.0 | MIT |
| `@fastify/static` | 11.0.0 | MIT |
| `@fastify/websocket` | 11.3.8 | MIT |
| `fastify` | 5.12.10 | MIT |
| `lucide-react` | 1.94.0 | ISC |
| `motion` | 15.0.3 | MIT |
| `playwright-core` | 1.66.0 | Apache-2.0 |
| `sonner` | 2.0.8 | MIT |
| `vaul` | 1.1.2 | MIT |

## Build and development npm dependencies

| Package | Version | License |
| --- | --- | --- |
| `@types/node` | 26.6.12 | MIT |
| `@types/react` | 19.3.4 | MIT |
| `@types/react-dom` | 19.3.0 | MIT |
| `@vitejs/plugin-react` | 6.3.1 | MIT |
| `react` | 19.3.1 | MIT |
| `react-dom` | 19.3.1 | MIT |
| `tsx` | 4.23.16 | MIT |
| `typescript` | 7.0.2 | Apache-2.0 |
| `vite` | 8.4.4 | MIT |

## Optional local TTS runtime (`scripts/setup-tts.sh`)

Installed into the gitignored `.venv-tts/` directory; not part of the source tree.

| Package | Version | License |
| --- | --- | --- |
| `attrs` | 26.1.0 | MIT |
| `cffi` | 2.1.1 | MIT-0 |
| `cloudpickle` | 3.1.3 | BSD-3-Clause |
| `dlinfo` | 2.0.0 | MIT |
| `espeakng-loader` | 0.2.4 | Loader wrapper license not declared in the wheel; bundles eSpeak NG GPL-3.0-or-later shared library and data |
| `eSpeak NG` | 1.52.0 (bundled in `espeakng-loader`) | GPL-3.0-or-later |
| `flatbuffers` | 26.12.11 | Apache-2.0 |
| `joblib` | 1.6.0 | BSD-3-Clause |
| `kokoro-onnx` | 0.6.1 | MIT |
| `numpy` | 2.5.5 | BSD-3-Clause AND 0BSD AND MIT AND Zlib AND CC0-1.0 |
| `onnxruntime` | 1.32.0 | MIT |
| `packaging` | 26.4 | Apache-2.0 OR BSD-2-Clause |
| `pathvalidate` | 3.3.1 | MIT |
| `phonemizer` | 3.6.0 | GPL-3.0-or-later |
| `piper-tts` | 1.9.2 | GPL-3.0-or-later (includes Apache-2.0 g2pW portions) |
| `protobuf` | 7.37.0 | BSD-3-Clause |
| `pycparser` | 3.12 | BSD-3-Clause |
| `soundfile` | 0.14.0 | BSD-3-Clause |
| `typing_extensions` | 4.16.0 | PSF-2.0 |

License texts for installed Python packages are available in `.venv-tts/lib/python3.13/site-packages/*.dist-info/licenses/` (path varies by Python version).

## Local AI models

These files are downloaded on demand by `scripts/setup-tts.sh` into the gitignored `models/` directory and are not committed to this repository.

| Component | Source | License / notes |
| --- | --- | --- |
| Kokoro-82M model weights and voice pack (`kokoro-v1.0.onnx`, `voices-v1.0.bin`) | [hexgrad/Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) via [thewh1teagle/kokoro-onnx](https://github.com/thewh1teagle/kokoro-onnx) model-files-v1.1 | Model card: Apache-2.0. The kokoro-onnx conversion tool is MIT. |
| Serbian Piper voice `sr_RS-serbski_institut-medium` | [rhasspy/piper-voices](https://huggingface.co/rhasspy/piper-voices/tree/main/sr/sr_RS/serbski_institut/medium) | Model card: dataset licensed **CC-BY-NC-SA 4.0** (non-commercial, share-alike). Review before commercial use. |
| Piper engine | [OHF-Voice/piper1-gpl](https://github.com/OHF-Voice/piper1-gpl) | GPL-3.0-or-later |

Optional external runtimes referenced but not bundled by Remona: whisper.cpp (MIT), llama.cpp (MIT), ZipVoice (Apache-2.0 per upstream), RVC (see upstream repository), and user-supplied Whisper/LLM model files. Check each upstream license before redistributing.

## System tools and container image

The Dockerfile installs Debian packages (`chromium`, `ffmpeg`, `qrencode`, `ca-certificates`) on a `node:22-bookworm-slim` base:

| Component | License / notice |
| --- | --- |
| Node.js 22 | MIT and third-party notices distributed with Node.js |
| Debian GNU/Linux base image | Debian licenses; package copyright files are installed under `/usr/share/doc/<package>/copyright` |
| Chromium | BSD-3-Clause-style license plus third-party licenses; see Chromium's `LICENSE` |
| FFmpeg (Debian package) | License depends on the Debian build configuration; typically GPL-compatible with LGPL libraries. See `/usr/share/doc/ffmpeg/copyright` in the image. |
| qrencode | LGPL-2.1-or-later (Debian packaging may vary) |
| PostgreSQL (`psql`, when used) | PostgreSQL License; not installed in the default Docker image |
| Playwright Chromium used by tests/scraping | Chromium licenses plus Playwright Apache-2.0 |

If you redistribute a built container or appliance, keep the Debian package copyright files and comply with the GPL/LGPL/BSD obligations of the included binaries and libraries.

## Optional external services

Remona can call external services when the operator configures credentials, including Stripe, OpenAI-compatible LLM endpoints, ElevenLabs, OpenAI TTS, Resend, Slack, and CRM providers. No SDKs or source code from those services are bundled; their own terms and license terms apply to their APIs.

## Transitive npm dependencies

Summary from `pnpm licenses list` (151 package entries):

- MIT: 125
- ISC: 9
- BlueOak-1.0.0: 6
- Apache-2.0: 4
- BSD-3-Clause: 4
- MPL-2.0: 2
- 0BSD: 1

### 0BSD (1)

- `tslib@2.9.1`

### Apache-2.0 (4)

- `@typescript/typescript-linux-x64@7.0.2`
- `detect-libc@2.1.2`
- `playwright-core@1.66.0`
- `typescript@7.0.2`

### BSD-3-Clause (4)

- `fast-uri@3.1.9, 4.2.4`
- `light-my-request@6.8.4`
- `secure-json-parse@4.1.1`
- `source-map-js@1.3.0`

### BlueOak-1.0.0 (6)

- `@isaacs/nonrecursive-glob-match@1.1.0`
- `glob@14.0.9`
- `lru-cache@11.6.0`
- `minimatch@11.0.13`
- `minipass@7.1.3`
- `path-scurry@3.0.3`

### ISC (9)

- `fastq@1.20.5`
- `inherits@2.0.4`
- `lucide-react@1.94.0`
- `once@1.4.0`
- `picocolors@1.1.1`
- `semver@7.8.6`
- `setprototypeof@1.2.0`
- `split2@4.2.0`
- `wrappy@1.0.2`

### MIT (125)

- `@babel/runtime@7.29.20`
- `@base-ui-components/react@1.0.0-rc.0`
- `@base-ui-components/utils@0.2.2`
- `@esbuild/linux-x64@0.28.2`
- `@fastify/accept-negotiator@2.1.3`
- `@fastify/ajv-compiler@4.0.9`
- `@fastify/deepmerge@3.2.4`
- `@fastify/error@4.3.0`
- `@fastify/fast-json-stringify-compiler@5.2.0`
- `@fastify/forwarded@3.1.2`
- `@fastify/merge-json-schemas@0.2.2`
- `@fastify/proxy-addr@5.1.3`
- `@fastify/send@4.2.1`
- `@fastify/static@11.0.0`
- `@fastify/websocket@11.3.8`
- `@floating-ui/core@1.8.0`
- `@floating-ui/dom@1.8.0`
- `@floating-ui/react-dom@2.1.9`
- `@floating-ui/utils@0.2.12`
- `@lukeed/ms@2.0.2`
- `@oxc-project/types@0.162.0`
- `@pinojs/redact@0.4.0`
- `@radix-ui/react-compose-refs@1.1.7`
- `@radix-ui/react-context@1.3.2`
- `@radix-ui/react-dialog@1.3.5`
- `@radix-ui/react-dismissable-layer@1.2.4`
- `@radix-ui/react-focus-guards@1.2.2`
- `@radix-ui/react-focus-scope@1.3.4`
- `@radix-ui/react-id@1.1.7`
- `@radix-ui/react-portal@1.3.0`
- `@radix-ui/react-presence@1.1.14`
- `@radix-ui/react-primitive@2.2.3`
- `@radix-ui/react-slot@1.5.3`
- `@radix-ui/react-use-callback-ref@1.1.7`
- `@radix-ui/react-use-controllable-state@1.3.3`
- `@radix-ui/react-use-effect-event@0.0.7`
- `@radix-ui/react-use-layout-effect@1.1.6`
- `@radix-ui/utils@0.0.5`
- `@rolldown/binding-linux-x64-gnu@1.5.0`
- `@rolldown/pluginutils@1.1.2`
- `@types/node@26.6.12`
- `@types/react@19.3.4`
- `@types/react-dom@19.3.0`
- `@vitejs/plugin-react@6.3.1`
- `abstract-logging@2.0.1`
- `ajv@8.20.0`
- `ajv-formats@3.0.1`
- `atomic-sleep@1.0.0`
- `avvio@9.3.1`
- `balanced-match@4.0.4`
- `brace-expansion@5.1.4`
- `content-disposition@3.1.0`
- `cookie@2.0.2`
- `csstype@3.2.4`
- `depd@2.0.0`
- `dequal@2.0.3`
- `detect-node-es@1.1.0`
- `duplexify@4.1.3`
- `end-of-stream@1.4.5`
- `esbuild@0.28.2`
- `escape-html@1.0.3`
- `fast-decode-uri-component@1.0.1`
- `fast-deep-equal@3.1.3`
- `fast-json-stringify@7.4.1`
- `fast-querystring@1.1.2`
- `fastify@5.12.10`
- `fastify-plugin@6.0.1`
- `fdir@6.5.0`
- `find-my-way@9.10.2`
- `framer-motion@15.0.3`
- `get-nonce@1.0.1`
- `http-errors@2.0.1`
- `ipaddr.js@2.5.0`
- `json-schema-ref-resolver@3.0.1`
- `json-schema-traverse@1.0.0`
- `mime@3.0.0`
- `motion@15.0.3`
- `motion-dom@15.0.3`
- `motion-utils@15.0.0`
- `nanoid@3.3.20`
- `on-exit-leak-free@2.1.2`
- `picomatch@4.0.7`
- `pino@10.4.0`
- `pino-abstract-transport@3.0.0`
- `pino-std-serializers@7.1.0`
- `postcss@8.5.35`
- `process-warning@5.1.1`
- `quick-format-unescaped@4.0.4`
- `react@19.3.1`
- `react-dom@19.3.1`
- `react-remove-scroll@2.7.2`
- `react-remove-scroll-bar@2.3.9`
- `react-style-singleton@2.2.3`
- `readable-stream@3.6.2`
- `real-require@1.0.0`
- `require-from-string@2.0.2`
- `reselect@5.3.0`
- `ret@0.5.1`
- `reusify@1.1.0`
- `rfdc@1.4.1`
- `rolldown@1.5.0`
- `safe-buffer@5.2.1`
- `safe-regex2@5.1.2`
- `safe-stable-stringify@2.5.0`
- `scheduler@0.28.0`
- `set-cookie-parser@4.1.0`
- `sonic-boom@4.2.1`
- `sonner@2.0.8`
- `statuses@2.0.2`
- `stream-shift@1.0.3`
- `string_decoder@1.4.0`
- `tabbable@6.5.3`
- `thread-stream@4.2.1`
- `tinyglobby@0.2.17`
- `toad-cache@3.7.4`
- `toidentifier@1.0.1`
- `tsx@4.23.16`
- `undici-types@8.9.0`
- `use-callback-ref@1.3.3`
- `use-sidecar@1.1.3`
- `use-sync-external-store@1.7.0`
- `util-deprecate@1.0.2`
- `vaul@1.1.2`
- `vite@8.4.4`
- `ws@8.23.2`

### MPL-2.0 (2)

- `lightningcss@1.33.0`
- `lightningcss-linux-x64-gnu@1.33.0`

## Regenerating this inventory

```bash
pnpm licenses list
.venv-tts/bin/pip list
```

For a complete license text copy, inspect the installed package directories, `node_modules/*/LICENSE`, Python `*.dist-info/licenses/`, and `/usr/share/doc/` inside the runtime image.
