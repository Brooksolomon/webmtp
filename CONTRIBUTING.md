# Contributing to WebMTP

Thanks for helping. Bug reports, device compatibility notes and pull requests are all welcome.

## Reporting a bug

Open an [issue](https://github.com/Brooksolomon/webmtp/issues) with:

- Phone make and model, and Android version
- Computer OS and browser version
- What you did, what you expected, and what happened
- Any errors from the browser console (View → Developer → JavaScript Console)

Device reports matter most: MTP implementations differ between manufacturers, so "works on my Pixel / Galaxy / Xiaomi" (or doesn't) is useful even without a bug.

## Making a change

1. Fork the repo and create a branch from `main`.
2. Install and run it — see [Development](README.md#development). Node.js 22.18+ is required.
3. Keep the change focused. For larger features, open an issue first to agree on the approach.
4. Before opening a pull request, make sure these pass:

   ```bash
   npm run lint
   npm run typecheck
   npm run build
   ```

5. Test with a real phone when your change touches `src/lib/usb`, `src/lib/mtp` or transfers, and say in the pull request which device you used.

Commit messages follow [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `perf:`, `chore:` …).

## Where things live

- `src/lib/usb` — WebUSB transport
- `src/lib/mtp` — MTP protocol (packets, operations, transfers)
- `src/hooks/use-mtp.ts` — app state and actions
- `src/app` — landing page (`page.tsx`) and file browser (`app/page.tsx`)
- `src/components` — UI components

## License

By contributing you agree that your contributions are licensed under the [MIT License](LICENSE).
