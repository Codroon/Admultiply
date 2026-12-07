"use client";

import { useState, type ReactNode } from "react";
import {
  ArrowUpRight,
  Download,
  ExternalLink,
  LogOut,
  MessageSquare,
  Monitor,
  Moon,
  Palette,
  Settings,
  Sun,
  Upload,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/input";
import { Meter } from "@/components/ui/meter";
import { Segmented } from "@/components/ui/segmented";

type Tone = "Light" | "Dark";
type Mode = "system" | "light" | "dark";

const muted = "text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]";
const line = "border-black/[0.08] dark:border-white/[0.08]";

const SWATCHES: Record<Tone, { name: string; hex: string; fill: string }[]> = {
  Light: [
    { name: "Page", hex: "#F6F6F4", fill: "#f6f6f4" },
    { name: "Card", hex: "#FFFFFF", fill: "#ffffff" },
    { name: "Line", hex: "Black 8%", fill: "rgba(0,0,0,0.08)" },
    { name: "Text", hex: "#0A0A0A", fill: "#0a0a0a" },
    { name: "Quiet text", hex: "#525252", fill: "#525252" },
    { name: "Orange", hex: "#F97316", fill: "#f97316" },
  ],
  Dark: [
    { name: "Page", hex: "#0A0A0A", fill: "#0a0a0a" },
    { name: "Card", hex: "#141414", fill: "#141414" },
    { name: "Line", hex: "White 8%", fill: "rgba(255,255,255,0.08)" },
    { name: "Text", hex: "#FAFAFA", fill: "#fafafa" },
    { name: "Quiet text", hex: "#A3A3A3", fill: "#a3a3a3" },
    { name: "Orange", hex: "#F97316", fill: "#f97316" },
  ],
};

const THEME_OPTIONS: { value: Mode; label: string; icon: ReactNode }[] = [
  { value: "system", label: "System", icon: <Monitor size={14} /> },
  { value: "light", label: "Light", icon: <Sun size={14} /> },
  { value: "dark", label: "Dark", icon: <Moon size={14} /> },
];

function Row({ name, note, children }: { name: string; note?: string; children: ReactNode }) {
  return (
    <section className={`grid gap-5 border-t py-10 lg:grid-cols-[190px_minmax(0,1fr)] lg:gap-10 ${line}`}>
      <div>
        <h2 className="label-caps">{name}</h2>
        {note && <p className={`mt-2 max-w-[22rem] text-xs leading-relaxed ${muted}`}>{note}</p>}
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

function Specimen({ tag, spec, children }: { tag: string; spec: string; children: ReactNode }) {
  return (
    <div className={`grid items-baseline gap-x-6 gap-y-1 border-b py-4 last:border-b-0 sm:grid-cols-[88px_minmax(0,1fr)_auto] ${line}`}>
      <span className={`label-caps ${muted}`}>{tag}</span>
      <div className="min-w-0">{children}</div>
      <span className={`font-mono text-[11px] ${muted}`}>{spec}</span>
    </div>
  );
}

/* The buttons as they are on the site today, kept here only for the
   comparison at the top of the sheet. */
const oldButton =
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full px-4 py-2.5 text-sm font-semibold";

function ButtonSet({ title, caps }: { title: string; caps: boolean }) {
  return (
    <Card className="p-5 sm:p-6" data-lettering={caps ? "caps" : undefined}>
      <p className="text-[15px] font-semibold">{title}</p>

      <div className="mt-5 flex flex-wrap items-center gap-2.5">
        <Button>
          <Upload size={15} />
          Upload your first video
        </Button>
        <Button variant="dark">
          <Download size={15} />
          Download HD
        </Button>
        <Button variant="secondary">Remove watermark</Button>
        <Button variant="ghost">Log out</Button>
        <Button variant="danger">Delete</Button>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2.5">
        <Button variant="dark" size="sm">
          Small
        </Button>
        <Button variant="dark" size="md">
          Medium
        </Button>
        <Button variant="dark" size="lg">
          Large
        </Button>
        <Button variant="secondary" loading>
          Manage billing
        </Button>
        <Button variant="dark" disabled>
          Download HD
        </Button>
      </div>

      <Button size="lg" className="mt-4 w-full">
        Upgrade to Starter
        <ArrowUpRight size={15} />
      </Button>
    </Card>
  );
}

export function KitSheet({ tone }: { tone: Tone }) {
  const [theme, setTheme] = useState<Mode>("system");
  const [menuTheme, setMenuTheme] = useState<Mode>("system");
  const id = tone.toLowerCase();

  return (
    <div className="mx-auto max-w-[1200px] px-5 pb-16 pt-12 sm:px-10 sm:pt-16">
      <header className="flex flex-wrap items-end justify-between gap-4 pb-10">
        <div>
          <p className={`label-caps ${muted}`}>AdMultiply</p>
          <h1 className="title mt-2">The kit</h1>
        </div>
        <Badge>{tone}</Badge>
      </header>

      <Row
        name="Today and new"
        note="The same line and the same two buttons, as they are now and as the kit draws them."
      >
        <div className="grid gap-4 md:grid-cols-2">
          <Card className="p-6 sm:p-8">
            <p className={`label-caps ${muted}`}>Today</p>
            <p className="display-sm mt-6">
              Good afternoon, <span className="text-brand-500">Mujtaba</span>
            </p>
            <div className="mt-7 flex flex-wrap gap-2.5">
              <span className={`${oldButton} bg-brand-500 text-white shadow-sm shadow-brand-500/30`}>
                <Upload size={15} />
                Upload your first video
              </span>
              <span className={`${oldButton} bg-white text-[var(--color-ink)] ring-1 ring-black/10 dark:bg-white/5 dark:text-white dark:ring-white/10`}>
                Manage billing
              </span>
            </div>
          </Card>
          <Card className="p-6 sm:p-8">
            <p className={`label-caps ${muted}`}>New</p>
            <p className="headline mt-6">
              Good afternoon, <span className="text-brand-500">Mujtaba</span>
            </p>
            <div className="mt-7 flex flex-wrap gap-2.5">
              <Button>
                <Upload size={15} />
                Upload your first video
              </Button>
              <Button variant="secondary">Manage billing</Button>
            </div>
          </Card>
        </div>
      </Row>

      <Row
        name="Buttons"
        note="One orange button on a screen, for the main thing to do there. The rest are dark or outlined. The lettering is shown both ways so one can be picked."
      >
        <div className="grid gap-4 xl:grid-cols-2">
          <ButtonSet title="A. Capitals" caps />
          <ButtonSet title="B. Normal" caps={false} />
        </div>
      </Row>

      <Row name="Type" note="Headlines are larger and lighter. Everything below them stays in the body face.">
        <div>
          <Specimen tag="Headline" spec="52, 32 on a phone">
            <p className="headline">
              Good afternoon, <span className="text-brand-500">Mujtaba</span>
            </p>
          </Specimen>
          <Specimen tag="Title" spec="28, 24 on a phone">
            <p className="title">My Library</p>
          </Specimen>
          <Specimen tag="Heading" spec="15, semibold">
            <p className="text-[15px] font-semibold">Choose the right plan for you</p>
          </Specimen>
          <Specimen tag="Body" spec="14">
            <p className="max-w-xl text-sm leading-relaxed">
              Turn one winning ad into three repurposed micro ads. Downloads are unlocked by your
              plan, never by tokens.
            </p>
          </Specimen>
          <Specimen tag="Small" spec="12">
            <p className={`text-xs ${muted}`}>2 of 5 tokens used this cycle. Renews on 6 Jan 2027</p>
          </Specimen>
          <Specimen tag="Label" spec="11, capitals">
            <p className="label-caps">Most popular</p>
          </Specimen>
        </div>
      </Row>

      <Row name="Colour">
        <div className="grid grid-cols-3 gap-4 sm:grid-cols-6">
          {SWATCHES[tone].map((s) => (
            <div key={s.name}>
              <div className={`h-16 rounded-lg border ${line}`} style={{ backgroundColor: s.fill }} />
              <p className="mt-2 text-[13px] font-medium">{s.name}</p>
              <p className={`font-mono text-[11px] ${muted}`}>{s.hex}</p>
            </div>
          ))}
        </div>
      </Row>

      <Row name="Fields" note="The same height as a button, so the two line up on one row.">
        <div className="grid gap-5 md:grid-cols-3">
          <Field label="Full name" htmlFor={`${id}-name`}>
            <Input id={`${id}-name`} defaultValue="Mujtaba Zaidi" />
          </Field>
          <Field label="Email" htmlFor={`${id}-email`} hint="Your email cannot be changed here.">
            <Input id={`${id}-email`} defaultValue="mujtaba@example.com" readOnly />
          </Field>
          <Field label="Full name" htmlFor={`${id}-wrong`} error="Enter your name to continue.">
            <Input id={`${id}-wrong`} placeholder="Your name" invalid />
          </Field>
        </div>
        <div className="mt-5 flex flex-wrap items-end gap-2.5">
          <div className="w-full max-w-xs">
            <Field label="Full name" htmlFor={`${id}-inline`}>
              <Input id={`${id}-inline`} placeholder="Your name" />
            </Field>
          </div>
          <Button variant="dark">Save changes</Button>
        </div>
      </Row>

      <Row name="Cards and labels" note="A card is drawn by a thin edge, with no shadow. Corners are 12px on cards and 8px on buttons and fields.">
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
          <Card className="p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-[17px] font-semibold">Free Plus+ plan</p>
                  <Badge tone="brand">$9/mo</Badge>
                  <Badge tone="success">Active</Badge>
                </div>
                <p className={`mt-1 text-xs ${muted}`}>
                  2 of 5 tokens used this cycle. Renews on 6 Jan 2027
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button>
                  Upgrade to Starter
                  <ArrowUpRight size={15} />
                </Button>
                <Button variant="secondary">
                  Manage billing
                  <ExternalLink size={14} />
                </Button>
              </div>
            </div>
            <Meter value={2} max={5} label="Tokens used" className="mt-5" />
          </Card>

          <Card className="p-5 sm:p-6">
            <p className={`label-caps ${muted}`}>Labels</p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Badge>Low res</Badge>
              <Badge tone="brand">Most popular</Badge>
              <Badge tone="success">Ready</Badge>
              <Badge tone="warning">Ending</Badge>
              <Badge tone="danger">Failed</Badge>
              <Badge tone="info">Working</Badge>
            </div>
          </Card>
        </div>
      </Row>

      <Row name="Theme" note="Follows the device until the customer picks one. The choice sits in the profile menu.">
        <div className="flex flex-wrap items-center gap-4">
          <Segmented label="Theme" value={theme} onChange={setTheme} options={THEME_OPTIONS} />
          <Segmented
            label="Theme"
            size="sm"
            value={theme}
            onChange={setTheme}
            options={THEME_OPTIONS.map(({ value, label }) => ({ value, label }))}
          />
        </div>
      </Row>

      <Row name="Put together" note="The profile menu, built from the pieces above. It is a picture of the direction; the working one comes with the frame.">
        <Card className="w-full max-w-[340px] p-2 shadow-xl shadow-black/[0.08] dark:shadow-none">
          <div className="flex items-center gap-3 px-2 pb-3 pt-2">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-black/[0.06] text-sm font-semibold dark:bg-white/10">
              M
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">Mujtaba Zaidi</p>
              <p className={`text-xs ${muted}`}>Free Plus+ plan</p>
            </div>
          </div>

          <div className="rounded-lg bg-black/[0.04] p-3 dark:bg-white/[0.05]">
            <div className="flex items-baseline justify-between">
              <p className="text-[13px] font-medium">Tokens</p>
              <p className={`text-[13px] ${muted}`}>3 left</p>
            </div>
            <Meter value={3} max={5} label="Tokens left" className="mt-2.5" />
            <p className={`mt-2 text-xs ${muted}`}>Renews on 6 Jan 2027</p>
            <Button size="sm" className="mt-3 w-full">
              Upgrade to Starter
              <ArrowUpRight size={13} />
            </Button>
          </div>

          <div className="mt-2 flex flex-col">
            <MenuRow icon={<Settings size={16} />}>Settings</MenuRow>
            <div className="flex h-10 items-center justify-between gap-3 rounded-lg px-3">
              <span className="flex items-center gap-2.5 text-sm font-medium">
                <Palette size={16} />
                Theme
              </span>
              <Segmented
                label="Theme"
                size="sm"
                value={menuTheme}
                onChange={setMenuTheme}
                options={THEME_OPTIONS.map(({ value, label }) => ({ value, label }))}
              />
            </div>
            <MenuRow icon={<MessageSquare size={16} />}>Product feedback</MenuRow>
          </div>

          <div className={`mt-2 border-t pt-2 ${line}`}>
            <p className={`truncate px-3 py-1.5 text-xs ${muted}`}>mujtaba@example.com</p>
            <MenuRow icon={<LogOut size={16} />}>Log out</MenuRow>
          </div>
        </Card>
      </Row>
    </div>
  );
}

function MenuRow({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <button
      type="button"
      className="flex h-10 w-full items-center gap-2.5 rounded-lg px-3 text-left text-sm font-medium transition-colors hover:bg-black/[0.05] dark:hover:bg-white/[0.07]"
    >
      {icon}
      {children}
    </button>
  );
}
