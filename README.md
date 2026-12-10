# KaraSnap

> One-click clean tweet screenshot clipper for self-hosted **Karakeep**, with searchable metadata and instant multi-level list classification.
>
> 专为自托管 **Karakeep** 打造的 X（Twitter）推文高清截图剪藏 Chrome 扩展：一键裁掉底部互动栏、直传本地/Tailscale 远程 Karakeep、支持多级分类列表快速归类。

## Features

- **Pixel-Perfect Clean Screenshots**: Uses Chrome's native `captureVisibleTab` (instead of blurry `html2canvas`) to capture sharp screenshots matching your exact X theme (dark/dim/light).
- **Auto-Crop Bottom Engagement Bar**: Automatically crops out the bottom reply/retweet/like/views/bookmark bar and leaves clean breathing padding around the tweet card.
- **Tall Tweet Auto-Stitching**: Automatically hides overlapping sticky headers, scrolls in slices (respecting Chrome's capture rate limit), and stitches long tweets into a single seamless PNG.
- **Searchable Text & Links Preserved**: While the waterfall card shows your crisp screenshot, KaraSnap simultaneously extracts the author, permalink, full tweet text (with emojis), quoted tweet text, and expanded external links into the Karakeep bookmark `title` and `note`.
- **One-Click Save + Instant List Classification**: Saves immediately without blocking your scrolling, then pops up a non-intrusive Shadow DOM card synced with your Karakeep manual Lists (with emoji icons, parent list names, and instant search).
- **Persistent Saved Indicator**: Saved tweets turn the camera button into a solid X-blue icon (matching X's native bookmark highlight) across page reloads and tabs. Clicking a blue icon reopens the classification card to adjust lists, jump to Karakeep, undo, or re-snap without creating duplicates.
- **Tailscale / Self-Hosted Friendly**: All API uploads run from the Manifest V3 background service worker, bypassing CORS and HTTPS→HTTP mixed-content restrictions for Tailscale IPs (`http://100.x.x.x:3000`) and MagicDNS URLs.
- **Zero Build Step**: Pure vanilla Manifest V3 extension — load unpacked directly in Chrome.

## Installation

1. Clone or download this repository:
   ```bash
   git clone https://github.com/neotu23/karasnap.git
   ```
2. Open Chrome and navigate to `chrome://extensions/`.
3. Enable **Developer mode** (top-right toggle).
4. Click **Load unpacked** and select the `karasnap` folder.

## Configuration

1. Click the **KaraSnap** icon in your Chrome toolbar.
2. Fill in:
   - **Karakeep Server URL**: e.g., `http://100.x.x.x:3000` (Tailscale IP) or `https://karakeep.example.com`
   - **API Key**: Create one in Karakeep under **Settings → API Keys**
3. Click **测试连接并拉取分类** (Test Connection & Sync Lists) to verify connectivity and load your Karakeep lists.
4. Optionally pick a default list, default tags (e.g., `X`), or toggle local PNG copy downloads, then click **保存设置** (Save Settings).

## Usage

1. Browse `x.com` / `twitter.com` as usual.
2. Click the camera icon injected into the bottom action bar of any tweet.
3. The screenshot is immediately captured (without the bottom engagement bar) and uploaded to your Karakeep instance.
4. Optionally click any list in the bottom-right popup card to classify it on the spot, or simply keep scrolling and let it auto-dismiss.

## Project Structure

```text
karasnap/
├── manifest.json       # Chrome Manifest V3 configuration
├── background.js       # Service worker: native tab capture & Karakeep REST API client
├── content.js          # X.com button injection, clean cropping/stitching & list toast UI
├── popup/
│   ├── popup.html      # Settings popup UI
│   ├── popup.css       # Dark theme styles
│   └── popup.js        # Settings persistence & connection test
└── icons/              # Extension PNG icons (16, 32, 48, 128 px)
```

## License

MIT
