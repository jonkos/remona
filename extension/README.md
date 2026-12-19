# Remona Screen Capture (Chrome/Edge extension)

Capture the **current browser tab** — including logged-in SaaS apps — as a screen in a Remona mapped demo.

## Install (unpacked, ~20 seconds)

1. Open `chrome://extensions` (or `edge://extensions`).
2. Enable **Developer mode**.
3. Click **Load unpacked** and select this `extension/` folder.
4. Open any page of the app you want to demo and click the **Remona Screen Capture** toolbar icon.

## Use

1. Create a **write** API key in Remona → Developers, and pick the demo id/slug/token (e.g. `acme-demo`).
2. In the extension popup fill Remona URL, API key and demo. Settings stay in local extension storage.
3. Click **Capture current tab**. The extension sends the visible screenshot, page title/text and normalized interactive hotspots to
   `POST /api/v1/demos/:demo/screens/import`; the demo switches to Mapped mode and the screen is appended.
4. Optionally set a title override in the popup. Edit captions, hotspot targets and reorder in Remona → demo → Screens.

Permissions: `activeTab`, `scripting` (read DOM of the current tab), `storage` (remember settings), and host access to call Remona.
Nothing is sent anywhere except the Remona URL you configure.
