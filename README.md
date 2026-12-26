<div align="center">

<img src="public/logo.png" alt="" width="72" />

# WebMTP

**Android file transfer in your browser. Plug in, connect, done — nothing to install.**

[**Open WebMTP →**](https://webmtp.ethiodeploy.app)

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Next.js 16](https://img.shields.io/badge/Next.js-16-black)
![WebUSB](https://img.shields.io/badge/WebUSB-Chrome%20%C2%B7%20Edge%20%C2%B7%20Opera-orange)

<img src="docs/screenshot.png" alt="The WebMTP landing page: a phone and a Mac window joined by a USB cable" width="860" />

</div>

WebMTP is an open-source replacement for Google's discontinued *Android File Transfer* app on macOS. It speaks **MTP** (Media Transfer Protocol) to your phone directly from the browser over **WebUSB**, so files move between your Android phone and your computer without a desktop app, driver or account.

## Features

- **Zero install** — a web page, not an app or driver.
- **Guided connection** — walks you through unlocking the phone and choosing *File transfer*, then opens your files by itself.
- **Full file browser** — folders, breadcrumbs, back/forward, search, sort, grid and list views, photo and video thumbnails, and a filter by type (photos, videos, audio, documents).
- **Transfers both ways** — drag files or whole folders onto the window to send them to the phone; download single files or bulk-download selections with their folder structure.
- **Transfer control** — pause, resume and cancel; live speed; open finished downloads, or jump to where an upload landed on the phone.
- **File management** — new folder, rename, move (drag onto a folder), delete with confirmation.
- **Large files and libraries** — files over 4 GB, SD cards and other storages, and folders with thousands of photos.
- **Private by design** — files go straight between the phone and your computer. Nothing is uploaded anywhere.

## Using WebMTP

1. Open **[webmtp.ethiodeploy.app](https://webmtp.ethiodeploy.app)** in Chrome, Edge or Opera on your computer.
2. Plug your phone in with a USB cable that carries data, and unlock it.
3. Press **Connect phone** and choose your phone in the browser's list.
4. On the phone, tap the USB notification and choose **File transfer**. Your files open automatically.

### Browser and OS support

| | Status |
|---|---|
| Chrome, Edge, Opera (desktop) | Supported |
| Firefox, Safari | Not supported — no WebUSB |
| macOS | Tested |
| Linux, ChromeOS | Expected to work; not regularly tested |
| Windows | Usually blocked: Windows' own MTP driver holds the phone |

### Troubleshooting

- **Phone not in the list?** Try another cable or USB port — many cables only charge. Keep the phone unlocked.
- **"Another app is using your phone"** — quit Photos, Image Capture, Preview, Android File Transfer, OpenMTP, Android Studio or other phone apps, then replug the phone. If you use adb, run `adb kill-server`. If WebMTP is open in another tab, use **Use phone here**.
- **Still busy on macOS?** The system's camera service, `ptpcamerad`, can keep hold of the phone and restarts when stopped. Run `while true; do pkill -9 ptpcamerad; sleep 0.2; done` in Terminal, connect in WebMTP, then press Ctrl+C.
- **Samsung** phones may ask *"Allow access to phone data?"* — tap **Allow**.
- **Slow transfers?** Many USB-C cables are USB 2 only (about 35 MB/s at best). A cable rated USB 3 / 5 Gbps, plugged straight into the computer, is much faster on phones that support it.

## How it works

The browser grants the page access to one USB device you pick. WebMTP claims the phone's MTP interface and talks the protocol itself:

```
src/
├── lib/usb/usb-manager.ts   WebUSB transport: find and claim the MTP interface, bulk/control transfers
├── lib/mtp/                 MTP protocol: containers, sessions, listing, partial reads, uploads, cancel
├── hooks/use-mtp.ts         App state: connection phases, navigation, transfers, selection
├── app/page.tsx             Landing page
├── app/app/page.tsx         File browser
└── components/              File items, transfer panel, animated scene
```

Notable details: folders are listed with `GetObjectPropList` (one request per property for the whole folder, falling back to `GetObjectInfo` per file), downloads stream in 16 MB `GetPartialObject`/`GetPartialObject64` chunks straight to disk via the File System Access API, and stale data left by an interrupted transfer is drained when a session opens.

## Development

Requires **Node.js 22.18+** (see [`.nvmrc`](.nvmrc)) and a Chromium-based browser.

```bash
git clone https://github.com/Brooksolomon/webmtp.git
cd webmtp
npm install
npm run dev        # http://localhost:3000
```

| Script | |
|---|---|
| `npm run dev` | Dev server |
| `npm run build` / `npm start` | Production build and server |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript |

WebUSB only works in a secure context: `https://` or `http://localhost`.

**Optional environment variable**

| Variable | Purpose |
|---|---|
| `NEXT_PUBLIC_GOOGLE_ANALYTICS_ID` | Enables Google Analytics page views. Leave unset for no analytics. |

**Deploying** — it is a standard Next.js app: any Node host that runs `npm run build` and `npm start` works. The public instance runs on [EthioDeploy](https://ethiodeploy.com).

## Privacy

Files never leave your computer and phone: transfers run locally over USB, inside your browser. The hosted site at webmtp.ethiodeploy.app records anonymous page views with Google Analytics; no file names or file data are collected. Self-hosted builds have no analytics unless you set `NEXT_PUBLIC_GOOGLE_ANALYTICS_ID`.

## Contributing

Bug reports, device compatibility notes and pull requests are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE) © WebMTP contributors
