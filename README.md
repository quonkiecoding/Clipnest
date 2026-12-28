<div align="center">

<img src="docs/demo.gif" alt="Demo: installing Clipnest, pinning it, downloading a video and choosing its quality" width="800">

# Clipnest

**See the video on a page, preview it, keep it.**

Chrome extension · Manifest V3 · No account · No paywall · No watermark

[Features](#-features) · [Install](#-install-with-load-unpacked) · [Use](#-use-it) · [Settings](#%EF%B8%8F-settings) · [Help](#-problems-and-fixes)

<sub>Pictures show the Clipnest interface with sample clips.</sub>

</div>

## ✨ Features

- **Finds media for you.** MP4, WebM, MKV, MOV, FLV, MP3, M4A and HLS streams.
- **Preview before saving.** A short hover preview or a still image, plus length or size when known.
- **Pick your quality.** One click for your preferred resolution, or choose from the list.
- **Clean files.** H.264 + AAC streams become MP4 (or MKV), with a separate soundtrack merged in for TS streams.
- **Keeps working.** Close the popup and stream downloads carry on.
- **Stays organized.** Smart file names, folders per website, completed list and optional history.
- **Fits how you browse.** Popup or side panel, right-click menu, dark, light or system theme.

<p align="center">
  <img src="docs/list.png" alt="Detected videos with previews" width="260">
  <img src="docs/quality.png" alt="Choosing a quality" width="260">
  <img src="docs/settings.png" alt="The settings panel" width="260">
</p>

## 🧭 How it works

```mermaid
flowchart LR
  P([You play a video]) --> D[Clipnest spots it]
  D -->|direct file| C[Chrome downloads]
  D -->|HLS stream| A[Fetch and decrypt the pieces]
  A --> J[Join or convert]
  J --> C
  C --> F([Your downloads folder])
```

## 🧰 What you need

- **Google Chrome 116 or newer** on a computer.
- **The Clipnest files.** No build step, terminal or extra program.

## 📦 Install with Load unpacked

Clipnest is installed from its folder instead of the Chrome Web Store.

<p align="center"><img src="docs/install.png" alt="Simplified drawings of the four install steps" width="900"></p>

<sub>Simplified drawings. Chrome’s real screens look a little different.</sub>

### Step 1: get the files

On this GitHub page, press **Code → Download ZIP**, then unzip it. You can also use `git clone`.

> [!IMPORTANT]
> Put the folder somewhere permanent. If you move or delete it, Chrome can no longer load Clipnest.

### Step 2: open the extensions page

Type `chrome://extensions` in the address bar and press **Enter**.

### Step 3: turn on Developer mode

Use the switch in the top-right corner.

### Step 4: load the folder

Press **Load unpacked** and select the folder that has `manifest.json` directly inside it.

### Step 5: pin it

Press the puzzle-piece icon in Chrome’s toolbar, then the pin next to **Clipnest**.

### Updating and removing

| To | Do this |
| --- | --- |
| Update | Replace the files in the same folder, then press the reload icon on the Clipnest card |
| Remove | Press **Remove** on the Clipnest card, then delete the folder |

### Optional: Incognito

On the Clipnest card, press **Details** and turn on **Allow in Incognito**.

## 🎬 Use it

1. Open a page and press play on the video.
2. Click the Clipnest icon.
3. Edit the file name if you like.
4. Press **Download**, or **Quality** when there is more than one.

Hover a preview to play a few seconds of it (with **Short video preview** selected).

You can also right-click a video or audio player and choose **Download with Clipnest**. If the page only exposes a temporary `blob:` address, the sidebar opens instead.

| Button | What it does |
| :---: | --- |
| ⚙ | Settings |
| 🕘 | History |
| 📁 | Show the download folder |
| 🗑 | Clear completed downloads |
| ? | Help |
| ◨ | Show in sidebar |

## ⚙️ Settings

| Group | Options |
| --- | --- |
| **Downloads** | MKV when possible, notification, 1–12 stream downloads at once, preferred quality, Chrome’s download folder, subfolder, smart naming |
| **Languages** | Prefer original audio |
| **Private browsing** | Incognito setup and notifications |
| **History** | Completed list in the panel, history |
| **Appearance** | Preview style, theme, window size, text size, popup or sidebar |
| **Behavior** | Right-click commands, sorting |
| **Controls** | Reload extension, reset settings |

### Smart naming

The name pattern accepts `{title}`, `{site}` and `{date}`. To give a website its own folder, add one line per site:

```text
example.com = Videos/Example
```

Folders are created inside Chrome’s download folder.

## 🛠 Problems and fixes

| Problem | Fix |
| --- | --- |
| “Manifest file is missing” while installing | Select the folder that directly contains `manifest.json` |
| “No videos yet” | Press play, or reload the page and open Clipnest again |
| “Server answered 403” | The link may have expired. Reload the video page and retry |
| “This video is DRM protected” | Clipnest does not save protected video |
| “The site sent a text page instead of the video” | Reload the page, check you are signed in, and retry |
| A `.ts` file instead of MP4 | The stream uses a codec Clipnest cannot convert. Try VLC |
| Two files for picture and sound | Expected for fMP4 streams with separate audio |
| MKV is selected but the file is not MKV | MKV applies to TS streams only |

## 🔐 Permissions and privacy

| Permission | Why Clipnest asks |
| --- | --- |
| Access to all sites, `webRequest` | Spot media and fetch it |
| `declarativeNetRequestWithHostAccess` | Send the page address that some media servers require |
| `downloads` | Save files |
| `offscreen` | Keep downloading after the popup closes |
| `storage`, `tabs` | Remember settings and name files after the page |
| `notifications` | Tell you when a file is done |
| `sidePanel`, `contextMenus` | Sidebar and right-click commands |

There are no analytics and no Clipnest server. Settings and history stay in your browser. The popup loads its font from Google Fonts and the maker’s picture from [unavatar.io](https://unavatar.io).

## 📌 Good to know

- No DASH, YouTube or DRM-protected video.
- Large streams are assembled in memory.
- The icon badge counts detected links, so it can be higher than the grouped list.
- The completed list is cleared when you close Chrome. History is off until you enable it.
- Only save videos you own or have permission to keep, and follow each site’s terms.

<details>
<summary><b>Development</b></summary>

Plain JavaScript, HTML and CSS. Edit a file, then reload Clipnest on `chrome://extensions`.

| File | Role |
| --- | --- |
| `manifest.json` | Extension definition |
| `background.js` | Detection, downloads, notifications, menus |
| `popup.html`, `popup.js`, `style.css` | Interface |
| `settings.js` | Settings panel |
| `offscreen.html`, `offscreen.js` | Stream download queue |
| `remux.js` | TS to MP4 and MKV |
| `common.js` | Playlist parsing, decryption, shared helpers |

</details>

<div align="center"><sub>Made by <a href="https://x.com/quonkies">@quonkies</a> · Clipnest v2.0.1</sub></div>
