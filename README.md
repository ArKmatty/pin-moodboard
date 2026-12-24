<img src="icons/icon128.png" width="72" alt="">

# Pin Moodboard

![Manifest V3](https://img.shields.io/badge/manifest-v3-blue) ![License: MIT](https://img.shields.io/badge/license-MIT-green)

Turn a Pinterest board into a **scrapbook moodboard** in one click, or download every pin in full resolution. Works as a Chrome extension or a userscript. Free, no third-party libraries.

![The Download board button on a board page](docs/preview.png)
*Illustration: a mock board with the extension's buttons.*

## Moodboard

Click **▦ Moodboard** on any board and pick a style to get a single PNG with the board title, its pins and its main colours with hex codes:

- **Scrapbook:** tilted prints with tape on cream paper
- **Chrome Y2K:** black background, stars and chrome lettering
- **Lookbook:** clean white grid

Choose a format too: free height, Story (9:16), Post (4:5) or A4.

![Example moodboard made from test graphics](docs/moodboard.png)
*Example made with test graphics. It uses the first 100 pins. Pins belong to their authors: credit them or ask before sharing a moodboard publicly.*

## Features

- Downloads images in original resolution when available
- Includes carousel images and board sections (as subfolders)
- Downloads videos as MP4 when available, otherwise the cover image
- Uses your existing browser session and never asks for your password
- Only talks to Pinterest and its media servers

## Install

Pick **one** of the two (running both shows two buttons).

### Option A: userscript (no ZIP)

1. Install [Tampermonkey](https://www.tampermonkey.net/). On Chrome or Edge, also open the extension's details page and turn on **Allow User Scripts** (or Developer mode).
2. Open [pin-moodboard.user.js](https://raw.githubusercontent.com/ArKmatty/pin-moodboard/main/pin-moodboard.user.js) and click **Install**.
3. Recommended, to get one folder per board: open Tampermonkey's **Settings** and set **Config mode** to **Advanced** (the Downloads section is hidden in Novice mode). Then, under **Downloads**, set **Download Mode** to **Browser API**, save, and accept the permission. Without it, the board name goes into each file name instead.

If downloads fail, check that `jpg`, `png`, `gif`, `webp` and `mp4` are in Tampermonkey's whitelisted file extensions.

Other userscript managers may work, but are untested.

### Option B: unpacked extension

1. Download the project (**Code → Download ZIP**) and extract it.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and select the folder that contains `manifest.json`.

## Usage

Open a board and use the buttons in the bottom-left corner: **▦ Moodboard** saves one image to your downloads folder, **⬇ Download board** saves every file. Downloaded pins are saved to `Downloads/Pinterest/<board name>/`.

If Chrome asks where to save each file, turn that option off in `chrome://settings/downloads`.

## Privacy

No analytics, no accounts, no external servers. The extension reads the board you are viewing, only when you click the button, and saves the files to your computer.

| Permission | Why |
| --- | --- |
| `downloads` | Save the files |
| `i.pinimg.com`, `v1.pinimg.com` | Fetch images and videos |
| Content script on `pinterest.com` | Show the button and read the board |

## How it works

`content.js` lists the pins (and sections) through the same internal endpoints the Pinterest website uses, then sends each file to `background.js`, which saves it with `chrome.downloads`.

## Troubleshooting

- **No button:** reload the page after installing or updating the extension.
- **"Pinterest returned 429":** too many requests. Wait a few minutes and try again.
- **Something else:** [open an issue](https://github.com/ArKmatty/pin-moodboard/issues) with the message shown on the button. Do not include private board links or screenshots with personal data.

## Disclaimer

- Unofficial project, not affiliated with or endorsed by Pinterest.
- It relies on internal Pinterest endpoints, which can change at any time.
- Pinterest's terms forbid automated data collection without permission. Use at your own risk: your account could be restricted.
- Images belong to their authors. Downloading them does not give you the right to reuse or sell them.

## License

MIT, see [LICENSE](LICENSE).
