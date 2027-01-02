# Pluggeding

## Overview

Pluggeding is a plugin system for the web. The portal (`pluggeding.github.io`) is the store where users browse, install and open plugins. It also provides the SDK that host websites use to authorize, store and run plugins.

The portal manages the plugin catalog and the user's authorization choices. The host-side SDK handles communication with the portal, persists the authorized installations in the host's own IndexedDB database, and mounts plugins in a sandboxed panel.

## Project structure

```
pluggeding.github.io/
├── index.html                  Store: featured plugins, category filter, grid, installed modal
├── auth.html                   Authorization page opened by host sites
├── README.md
├── LICENSE
├── VERSIONING.md
├── favicon.ico
├── config/
│   └── catalog.json            Curated catalog (manual audit)
└── assets/
    ├── css/
    │   ├── main.css            Portal styles
    │   └── vendor/
    │       └── bootstrap_min.css
    ├── image/
    │   └── icon.webp
    └── js/
        ├── main.mjs            Store and authorization logic
        ├── lib/
        │   └── AwesomeIndexedDB.mjs
        ├── sdk/
        │   └── pluggeding-sdk.mjs   Host-side authorization and runtime SDK
        ├── ui/
        │   └── panels.mjs      Slide panel (one at a time)
        └── vendor/
            └── bootstrap-native.mjs
```

## How plugins open

1. A store card dispatches `pluggeding:open`.
2. `ui/panels.mjs` opens the panel: 25, 50 or 75% of the width on desktop (as declared by the plugin), full screen for `fullscreen`, and 88% on mobile.
3. `sdk/pluggeding-sdk.mjs` mounts the plugin in an `iframe` with `sandbox="allow-scripts"` (opaque origin) and a `srcdoc` document. The plugin's entry and style load from its own repository on jsDelivr. The CSP allows only that path, plus `data:` for images and audio.
4. The handshake (`hello`, `port`, `ready`, `init`) opens a private channel. The startup timeout is 10 seconds.
5. Closing the panel, navigating the iframe or removing its container ends the instance.

Only one plugin instance is mounted at a time. Mounting another plugin ends the previous instance.

## Plugin repository

Plugins live in a separate repository: [subversivo58/pluggeding-plugins](https://github.com/subversivo58/pluggeding-plugins). Each plugin is a folder with `manifest.json`, an entry module, a stylesheet, an icon (256×256 WebP) and a banner (1200×400 WebP). Only the `main` branch is published.

Anyone can build a plugin, publish it in their own repository and submit it for curation. To request inclusion, contact the curators through the project's channel. The curators review the plugin, check that it works and that it follows the rules, and then add it to the catalog.

## Building a plugin

A plugin is a folder with these files. All of them are required.

- `manifest.json`: plugin metadata.
- The entry module, declared in `entry` (for example, `index.mjs`). It must be an ES module.
- The stylesheet, declared in `style` (for example, `style.css`).
- The icon, declared in `icon`: 256×256 WebP.
- The banner, declared in `banner`: 1200×400 WebP.

### Manifest

```json
{
    "name": "Hydration",
    "version": "1.0.0",
    "description": "Track your daily water intake with an adjustable goal and quick shortcuts.",
    "author": "Your Name",
    "repository": "https://github.com/your-user/your-plugin",
    "source": {
        "host": "cdn.jsdelivr.net",
        "protocol": "https",
        "path": "/gh/your-user/your-plugin/"
    },
    "sdk": ">=1.0.0",
    "entry": "index.mjs",
    "style": "style.css",
    "icon": "icon.webp",
    "banner": "banner.webp",
    "categories": ["health"],
    "display": "panel",
    "panelSize": 25,
    "permissions": {
        "required": [],
        "optional": ["storage:local"]
    }
}
```

- `categories` must use only the categories defined by the curators.
- `display` is `panel` or `fullscreen`. With `panel`, `panelSize` is 25, 50 or 75.
- `permissions.required` lists what the plugin cannot work without. If the user denies one of them, the plugin does not start.
- `permissions.optional` lists what the plugin can use if the user allows it. The user can change these later in the plugin's settings.
- The `source` path must match the folder in the repository, and the repository must be published on the `main` branch.

### Permissions

| Permission | What it allows |
|---|---|
| `storage:local` | Save and read the plugin's own data, through `window.pluggeding.storage`. |
| `audio:record` | Record audio from the microphone, through `window.pluggeding.audio`. |
| `audio:download` | Download an audio file. |
| `files:image` | Let the user pick an image file. |
| `files:text` | Let the user pick a text file. |
| `files:download` | Download a text file. |
| `image:download` | Download an image. |

### What the plugin runs in

The plugin runs in a sandboxed iframe with an opaque origin. It cannot read cookies, `localStorage`, `sessionStorage` or the portal's DOM. The only way to store data is `window.pluggeding.storage`.

The plugin's content security policy allows loading scripts, styles and fonts from its own repository path on jsDelivr. External runtime origins are disabled by default. Curators can explicitly grant additional HTTPS origins in the portal catalog's `external` entry for a reviewed plugin. The portal copies this curated policy into the loaded manifest; plugin manifests cannot grant themselves additional origins. Network requests remain blocked unless a curated `connections` origin is declared.

Because of this:

- Do not use inline scripts or inline styles in the HTML.
- Do not use `eval`.
- Do not use `blob:` URLs unless the plugin has an explicit, curator-approved `blob:` source in its catalog CSP policy.
- Import other modules with absolute URLs on the plugin's jsDelivr path, not relative paths.

### The API

After the handshake, the plugin receives `pluggeding:init` with the list of granted permissions, and removes the loading mask. The plugin uses `window.pluggeding`:

- `storage.get(key)`, `storage.set(key, value)`, `storage.remove(key)`
- `audio.start()`, `audio.stop()`, `audio.cancel()`
- `files.pickImage()`, `files.pickText()`
- `files.downloadImage(filename, dataUrl)`, `files.download(filename, content, mimeType)`
- `download(filename, dataUrl)`
- `post(data)`: send a message to the portal.

Every call checks the plugin's permissions first. A call for a permission that was not granted returns an error.

## Using the SDK on a host site

The host-side SDK is implemented in `assets/js/sdk/pluggeding-sdk.mjs`. It provides the authorization flow and the plugin runtime.

### SDK exports

The host-side SDK is an ES module. Its current public exports are:

| Export | Description |
|---|---|
| `initSdk()` | Initializes the SDK message listener and plugin panel handlers. Call once per page. |
| `authorizePlugins(installedPluginKeys?)` | Opens the authorization page, receives the user's selections and saves complete installation records and manifests in the host's IndexedDB database. Call directly from a user interaction so the popup is not blocked. |
| `getInstalledPlugins()` | Returns installations stored by the host without opening the portal. Each result contains `key`, `manifest`, `granted` and the complete `installation` record. |
| `mountPlugin(detail)` | Mounts a plugin in the SDK-managed panel. The detail object contains `key`, `manifest` and granted permissions in `granted`. |
| `openPlugin(detail)` | Opens the SDK-managed panel and mounts the selected plugin. |
| `closePluginPanel()` | Closes the panel and destroys the running plugin instance. |
| `destroyAll()` | Ends all running plugin instances and clears the plugin slot. |
| `eraseAll()` | Ends all running plugin instances, closes the host database connection, and permanently deletes the entire Pluggeding IndexedDB database. Returns a `Promise<void>` that resolves after deletion completes. |
| `uninstallPlugin(key)` | Removes an installation and its plugin-specific preferences from this host. The local removal is recorded separately from the portal authorization. |
| `getUninstalledPluginKeys()` | Returns plugin keys locally removed from this host. |
| `restorePlugin(key)` | Clears the local removal record for a plugin. The plugin can then be selected again through authorization. |
| `editPluginPermissions(key)` | Opens the permission manager. Required permissions remain enabled; optional permissions can be changed. Resolves to the updated grants or `null` if cancelled. |
| `onPluginsChanged(callback)` | Subscribes to completed installation, removal and permission changes. Returns an unsubscribe function. |

The `onPluginsChanged` callback receives an object with `action`, `keys` and `plugins`. The SDK also dispatches the document event `pluggeding:plugins-changed` with the same detail after the IndexedDB operation completes.

Example subscription:

```js
const unsubscribe = onPluginsChanged(({ action, keys, plugins }) => {
    console.log('Plugin installations changed:', action, keys, plugins);
});

// Call unsubscribe() when the host no longer needs these notifications.
```

### Authorization and mounting example

The host page must provide a button and an element with the ID `plugin-slot`. The SDK opens `auth.html` in a popup and manages the `pluggeding:ready`, `pluggeding:nonce` and `pluggeding:result` handshake internally. Host pages do not need to implement the message protocol or access the portal's IndexedDB.

```html
<button id="authorize-plugins" type="button">Authorize plugins</button>
<div id="plugin-slot"></div>

<script type="module">
    import {
        initSdk,
        authorizePlugins,
        mountPlugin,
        onPluginsChanged
    } from 'https://pluggeding.github.io/assets/js/sdk/pluggeding-sdk.mjs';

    initSdk();

    onPluginsChanged(({ action, keys }) => {
        console.log('Plugin installations changed:', action, keys);
    });

    document.getElementById('authorize-plugins').addEventListener('click', async () => {
        try {
            const authorized = await authorizePlugins();

            // This example mounts the first authorized plugin.
            // The SDK has already stored every authorized installation.
            const item = authorized[0];

            if (!item) return;

            await mountPlugin({
                key: item.installation.key,
                manifest: item.manifest,
                granted: Array.isArray(item.installation.granted)
                    ? item.installation.granted
                    : []
            });
        } catch (error) {
            console.error('Pluggeding authorization failed:', error);
        }
    });
</script>
```

The call to `authorizePlugins()` must happen as part of the button interaction. The SDK opens the popup synchronously before waiting for the authorization result, avoiding the browser's popup blocker.

When authorization succeeds, the promise resolves to an array of entries with this structure:

```js
{
    manifest: { /* complete plugin manifest */ },
    installation: {
        /* complete installation record from the portal's plugins store */
        key: 'plugin-key',
        // Other fields are preserved as received, including granted when present.
    }
}
```

The SDK stores each installation record in the host's `pluggeding` IndexedDB database, in the `plugins` store, with its complete manifest available as the `manifest` property. Existing installation fields are preserved. The portal's `preferences` store and plugin-generated data are not transferred.

The authorization page remains responsible for presenting the portal's installed and featured plugins and collecting the user's choices. The SDK handles the communication and host-side persistence; the host application only needs to initiate authorization and decide when to mount an authorized plugin.

## License

MIT License

Copyright (c) 2018 - 2026 Lauro Moraes [[AKA Subversivo58]](https://github.com/subversivo58)

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
