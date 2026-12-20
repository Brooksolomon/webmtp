# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Mac users with an Android phone who need to move photos, videos and files between the two. They are replacing Google's discontinued, unreliable Android File Transfer app. Typical moment: phone plugged into the Mac by USB cable, wanting to get files off (or onto) it quickly.

## Product Purpose

WebMTP is a file manager for Android phones that runs in the browser. Open the page, plug in the phone, and its storage appears: browse, download, upload, create folders, rename, move and delete. Success is the user getting their files across without installing anything or fighting a flaky desktop app.

## Positioning

No install, just plug in. The browser talks to the phone directly over WebUSB using the MTP protocol, so there is no app, driver or system extension to download. Secondary truths: everything runs locally in the browser (files never pass through a server), and it is open source on GitHub.

## Operating Context

- Phone connected by USB cable, unlocked, USB mode set to "File Transfer" (MTP).
- Chromium browsers only (Chrome, Edge, Opera); WebUSB is unavailable in Safari and Firefox.
- Only one app can hold the phone at a time: Android File Transfer or similar must be closed.
- The browser shows its own device-picker dialog on first connect.

## Capabilities and Constraints

- Browse internal storage and SD card; grid and list views; search; sort by name, date, size.
- Download single files (save dialog) or many files and folders into a chosen local folder.
- Upload files and whole folders, by picker or drag-and-drop.
- Create folder, rename, move (drag onto folder), delete (with confirmation).
- Transfer queue with progress, speed, pause, resume and cancel. A paused upload blocks the device until resumed or cancelled.
- Thumbnails for photos and videos where the phone provides them.
- Desktop-only in practice (needs a USB host and a Chromium browser).

## Brand Commitments

- Name: WebMTP.
- Logo: `public/logo.png` (keep).
- Everything else about the look may change.

## Evidence on Hand

- Public repository: https://github.com/brooksolomon/webmtp (live star count available via GitHub API).
- No testimonials, user counts, benchmarks or press exist. Do not invent any.

## Product Principles

1. Plug in and go: the shortest path from landing to seeing phone files wins.
2. Say plainly what is needed (Chromium browser, cable, File Transfer mode) before the user hits a wall.
3. The phone's files are the content; the interface stays out of their way.
4. Never surprise with destruction: deletes confirm, failures explain themselves.
