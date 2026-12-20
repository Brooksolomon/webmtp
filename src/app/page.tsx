"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  Cable,
  Check,
  AppWindow,
  FolderDown,
  FolderPlus,
  FolderUp,
  HardDrive,
  ListChecks,
  MousePointerClick,
  PauseCircle,
  Smartphone,
  Trash2,
  X,
} from "lucide-react";
import { TransferScene } from "@/components/orbit/TransferScene";
import { ConnectButton, useWebUsbSupport } from "@/components/orbit/ConnectButton";

const GITHUB_URL = "https://github.com/brooksolomon/webmtp";

function Wordmark() {
  return (
    <Link href="/" className="flex items-center gap-3" aria-label="WebMTP home">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/logo.png" alt="" className="h-8 w-auto" />
      <span className="font-display text-[1.05rem] font-light tracking-[0.42em] text-approach">WEBMTP</span>
    </Link>
  );
}

function PreflightRow({ ok, label, detail }: { ok: boolean | null; label: string; detail: string }) {
  return (
    <li className="grid grid-cols-[1.25rem_1fr] gap-x-4 gap-y-1 py-3.5 first:pt-0 last:pb-0">
      <span
        className={
          ok === false
            ? "mt-0.5 grid size-5 place-items-center rounded-full border border-recession text-recession"
            : ok
              ? "mt-0.5 grid size-5 place-items-center rounded-full border border-ring text-ring"
              : "mt-0.5 grid size-5 place-items-center rounded-full border border-horizon text-approach-faint"
        }
        aria-hidden="true"
      >
        {ok === false ? <X className="size-3" strokeWidth={2.5} /> : ok ? <Check className="size-3" strokeWidth={2.5} /> : null}
      </span>
      <span className="text-[0.95rem] text-approach">{label}</span>
      <span className="col-start-2 text-sm leading-relaxed text-approach-faint">{detail}</span>
    </li>
  );
}

function Preflight() {
  const supported = useWebUsbSupport();
  return (
    <section aria-label="Before you connect" className="panel-orbit w-full max-w-[30rem] p-6">
      <div className="mb-5 flex items-center justify-between">
        <h2 className="label-orbit text-disk-bright">Pre-flight</h2>
        <span className="label-orbit text-approach-faint">3 checks</span>
      </div>
      <ul className="divide-y divide-horizon/70">
        <PreflightRow
          ok={supported}
          label={supported === false ? "This browser can't reach USB" : "Browser can reach USB"}
          detail={
            supported === false
              ? "Open this page in Chrome, Edge or Opera on your Mac."
              : supported
                ? "Checked just now: WebUSB is available here."
                : "Checking your browser…"
          }
        />
        <PreflightRow ok={null} label="Phone on a USB cable" detail="Any cable that carries data, not just charge. Unlock the phone." />
        <PreflightRow ok={null} label="“File Transfer” mode" detail="Tap the USB notification on the phone and choose File Transfer." />
      </ul>
    </section>
  );
}

const STEPS = [
  {
    icon: Cable,
    title: "Plug in",
    body: "Connect the phone with a USB cable, unlock it, and pick “File Transfer” in the USB notification.",
  },
  {
    icon: MousePointerClick,
    title: "Choose your phone",
    body: "Press Connect phone. Your browser lists the USB devices it can see; pick yours. It remembers next time.",
  },
  {
    icon: FolderDown,
    title: "Move files",
    body: "Browse the phone like a Finder window. Download to your Mac, or drag files and folders in to send them over.",
  },
];

const CAPABILITIES = [
  { icon: HardDrive, label: "Internal storage and SD card", value: "Switch between them from the path bar" },
  { icon: FolderDown, label: "Download", value: "One file, or whole folders into a folder you pick" },
  { icon: FolderUp, label: "Upload", value: "Drag files or entire folders onto the window" },
  { icon: PauseCircle, label: "Transfers", value: "Live progress and speed; pause, resume, cancel" },
  { icon: ListChecks, label: "Large files", value: "Videos over 4 GB, where the phone supports it" },
  { icon: FolderPlus, label: "Organise", value: "New folder, rename, drag onto a folder to move" },
  { icon: Trash2, label: "Delete", value: "Always asks first, folders included" },
];

export default function LandingPage() {
  const [energy, setEnergy] = useState(0);

  return (
    <div className="relative min-h-screen overflow-x-clip bg-void text-approach">
      {/* ——— First viewport ——— */}
      <header className="relative z-20 mx-auto flex max-w-[90rem] items-center justify-between px-6 pt-7 sm:px-10">
        <Wordmark />
        <nav className="flex items-center gap-2 sm:gap-6">
          <a href="#how" className="label-orbit hidden text-approach-dim hover:text-approach md:inline">How it works</a>
          <a href="#privacy" className="label-orbit hidden text-approach-dim hover:text-approach md:inline">Privacy</a>
          <a href={GITHUB_URL} target="_blank" rel="noreferrer" className="pill-ghost h-10 px-5 text-[0.6875rem]">
            GitHub <ArrowUpRight className="size-3.5" />
          </a>
        </nav>
      </header>

      <section className="relative mx-auto grid min-h-[calc(100svh-5rem)] max-w-[90rem] items-center px-6 pb-16 sm:px-10 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:gap-10">
        {/* Live demo: sample files crossing the cable. Above the copy on phones, right on desktop. */}
        <figure className="relative order-first mx-auto mt-4 w-full max-w-[36rem] lg:order-last lg:-mr-[6vw] lg:mt-0 lg:w-[calc(100%+6vw)] 2xl:-mr-[10vw] 2xl:w-[calc(100%+10vw)] lg:max-w-none">
          <TransferScene energy={energy} className="aspect-[10/9] w-full" />
          <figcaption className="label-orbit absolute bottom-1 left-[38%] !text-[0.625rem] text-approach-faint">Live demo · sample files</figcaption>
        </figure>

        <div className="relative z-10 flex flex-col items-start pt-6 lg:pt-6">
          <h1 className="font-display text-[clamp(2.75rem,6.4vw,5.5rem)] font-extralight leading-[0.95] tracking-[-0.02em] text-balance">
            Your Android,
            <br />
            one cable from
            <br />
            your Mac.
          </h1>
          <p className="mt-7 max-w-[34rem] text-lg leading-relaxed text-approach-dim">
            Android File Transfer, rebuilt in the browser. Plug the phone in, press Connect, and its files are right here.
            Nothing to install.
          </p>
          <div className="mt-10 flex flex-wrap items-center gap-4">
            <ConnectButton onEnergy={setEnergy} />
            <Link href="/app" className="pill-ghost h-16 px-7 text-xs">
              Open file browser
            </Link>
          </div>
          <div className="mt-10 w-full">
            <Preflight />
          </div>
        </div>
      </section>

      {/* ——— How it works ——— */}
      <section id="how" className="relative mx-auto max-w-[90rem] scroll-mt-10 px-6 py-28 sm:px-10 lg:py-36">
        <h2 className="max-w-3xl font-display text-[clamp(2.25rem,4.4vw,3.75rem)] font-extralight leading-[1.05] tracking-[-0.01em] text-balance">
          Three steps across the cable.
        </h2>
        <p className="mt-5 max-w-[38rem] text-lg leading-relaxed text-approach-dim">
          Your browser speaks MTP, the same protocol Android File Transfer used, straight over USB.
        </p>

        <ol className="relative mt-20 grid gap-14 md:grid-cols-3 md:gap-10">
          {/* The path the files travel: blue from the phone, ember toward it, gold at the link. */}
          <span
            aria-hidden="true"
            className="absolute left-[1.375rem] top-0 h-full w-px bg-[linear-gradient(180deg,#7ea6e0,#ffc857_50%,#ff3e1f)] md:left-0 md:top-[1.375rem] md:h-px md:w-full md:bg-[linear-gradient(90deg,#7ea6e0,#ffc857_50%,#ff3e1f)]"
          />
          {STEPS.map(({ icon: Icon, title, body }, i) => (
            <li key={title} className="relative grid grid-cols-[2.75rem_1fr] gap-x-6 md:block">
              <span className="relative grid size-11 place-items-center rounded-full border border-horizon bg-void text-approach">
                <Icon className="size-[1.1rem]" strokeWidth={1.5} />
                <span className="absolute -right-1 -top-1 grid size-5 place-items-center rounded-full bg-void font-mono text-[0.65rem] text-ring">
                  {i + 1}
                </span>
              </span>
              <div className="md:mt-8">
                <h3 className="font-display text-2xl font-light">{title}</h3>
                <p className="mt-3 max-w-[22rem] leading-relaxed text-approach-dim">{body}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      {/* ——— Capabilities: an instrument readout ——— */}
      <section className="relative border-y border-horizon/70 bg-void-raised/60">
        <div className="mx-auto grid max-w-[90rem] gap-16 px-6 py-28 sm:px-10 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:py-32">
          <div>
            <h2 className="font-display text-[clamp(2.25rem,4.4vw,3.75rem)] font-extralight leading-[1.05] tracking-[-0.01em] text-balance">
              Everything the old app did. Minus the app.
            </h2>
            <p className="mt-6 max-w-[30rem] text-lg leading-relaxed text-approach-dim">
              A full file browser for the phone, with a transfer queue that tells you what is happening, at what speed,
              and lets you stop it.
            </p>
            <div className="mt-10 flex gap-6 text-sm text-approach-dim">
              <span className="flex items-center gap-2.5"><span className="size-2 rounded-full bg-disk-bright" />Arriving on your Mac</span>
              <span className="flex items-center gap-2.5"><span className="size-2 rounded-full bg-recession" />Leaving for the phone</span>
            </div>
          </div>

          <dl className="divide-y divide-horizon/70 border-y border-horizon/70">
            {CAPABILITIES.map(({ icon: Icon, label, value }) => (
              <div key={label} className="grid grid-cols-[1.5rem_minmax(0,12rem)_1fr] items-baseline gap-x-6 py-5 max-sm:grid-cols-[1.5rem_1fr] max-sm:gap-y-1">
                <Icon className="size-4 translate-y-0.5 text-approach-faint" strokeWidth={1.5} aria-hidden="true" />
                <dt className="label-orbit text-approach">{label}</dt>
                <dd className="text-approach-dim max-sm:col-start-2">{value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {/* ——— Privacy ——— */}
      <section id="privacy" className="relative mx-auto max-w-[90rem] scroll-mt-10 px-6 py-28 sm:px-10 lg:py-40">
        <div className="grid items-center gap-16 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
          <h2 className="font-display text-[clamp(2.5rem,6vw,5rem)] font-extralight leading-[1] tracking-[-0.02em] text-balance">
            Your files travel the cable. Nowhere else.
          </h2>
          <div className="space-y-6 text-lg leading-relaxed text-approach-dim">
            <p>
              WebMTP runs entirely in this browser tab. Files travel over the cable between your phone and your Mac,
              and nowhere else: there is no server in between that could see them.
            </p>
            <p>
              The code is open source, so you don&apos;t have to take that on trust.{" "}
              <a href={GITHUB_URL} target="_blank" rel="noreferrer" className="text-approach underline decoration-ring/60 hover:decoration-ring">
                Read it on GitHub
              </a>
              .
            </p>
          </div>
        </div>
      </section>

      {/* ——— Requirements ——— */}
      <section className="mx-auto max-w-[90rem] px-6 pb-28 sm:px-10">
        <div className="grid gap-px overflow-hidden rounded-[14px] border border-horizon bg-horizon md:grid-cols-3">
          {[
            { icon: AppWindow, title: "Chrome, Edge or Opera", body: "On macOS. Safari and Firefox don't offer WebUSB." },
            { icon: Smartphone, title: "Phone unlocked", body: "In File Transfer mode, not Charging only." },
            { icon: X, title: "Quit Android File Transfer", body: "Only one app can hold the phone at a time." },
          ].map(({ icon: Icon, title, body }) => (
            <div key={title} className="flex gap-4 bg-void p-7">
              <Icon className="mt-0.5 size-5 shrink-0 text-approach-faint" strokeWidth={1.5} aria-hidden="true" />
              <div>
                <h3 className="text-approach">{title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-approach-faint">{body}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* ——— Close ——— */}
      <section className="relative overflow-hidden border-t border-horizon/70">
        <div className="mx-auto flex max-w-[90rem] flex-col items-center px-6 py-32 text-center sm:px-10">
          <h2 className="font-display text-[clamp(2.5rem,6vw,5rem)] font-extralight leading-[1] tracking-[-0.02em]">
            Plug in. Pick up.
          </h2>
          <p className="mt-6 max-w-[32rem] text-lg text-approach-dim">Your phone&apos;s files, one click away.</p>
          <ConnectButton className="mt-12 items-center" onEnergy={setEnergy} />
        </div>
      </section>

      <footer className="mx-auto flex max-w-[90rem] flex-wrap items-center justify-between gap-4 border-t border-horizon/70 px-6 py-8 text-sm text-approach-faint sm:px-10">
        <span>© {new Date().getFullYear()} WebMTP. Open source.</span>
        <a href={GITHUB_URL} target="_blank" rel="noreferrer" className="hover:text-approach">github.com/brooksolomon/webmtp</a>
      </footer>
    </div>
  );
}
