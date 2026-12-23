# Board Downloader for Pinterest

A tiny Chrome extension that downloads every pin of a Pinterest board in one click, without opening them one by one. Free, no built-in limits, no third-party libraries.

## Features

- Downloads images in original resolution when available
- Includes carousel images and board sections (as subfolders)
- Downloads videos as MP4 when available, otherwise the cover image
- Uses your existing browser session and never asks for your password
- Only talks to Pinterest and its media servers

## Install

1. Download the project (**Code → Download ZIP**) and extract it.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and select the folder that contains `manifest.json`.

## Usage

Open a board and click **⬇ Download board** in the bottom-left corner. Files are saved to `Downloads/Pinterest/<board name>/`.

If Chrome asks where to save each file, turn that option off in `chrome://settings/downloads`.

## Disclaimer

- Unofficial project, not affiliated with or endorsed by Pinterest.
- It relies on internal Pinterest endpoints, which can change at any time.
- Pinterest's terms forbid automated data collection without permission. Use at your own risk: your account could be restricted.
- Images belong to their authors. Downloading them does not give you the right to reuse or sell them.

## License

MIT, see [LICENSE](LICENSE).
