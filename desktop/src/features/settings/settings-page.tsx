import { useQuery } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import {
  CheckCircle2,
  CircleAlert,
  FolderOpen,
  Monitor,
  Moon,
  Sun,
  Upload,
  Download,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Kbd, PageTitle, Panel } from "@/components/common";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useTheme } from "@/hooks/use-theme";
import { api } from "@/lib/api";
import {
  autoBackups,
  type BackupFile,
  createBackup,
  describeBackup,
  parseBackup,
  restoreBackup,
} from "@/lib/backup";
import { formatDate } from "@/lib/dates";
import { isTauri } from "@/lib/mobile";
import { useSaveSettings } from "@/lib/mutations";
import { useSettings } from "@/lib/queries";
import { formatRate } from "@/lib/receipt";
import { sampleDataOn, setSampleData } from "@/lib/sample-data";
import { saveFile } from "@/lib/save-file";
import type { CurrencyCode, ThemePreference } from "@/lib/types";
import { cn } from "@/lib/utils";

const THEMES: { value: ThemePreference; label: string; icon: typeof Sun }[] = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "System", icon: Monitor },
];
const CURRENCIES: { code: CurrencyCode; name: string }[] = [
  { code: "LKR", name: "Sri Lankan rupee" },
  { code: "USD", name: "US dollar" },
  { code: "EUR", name: "Euro" },
  { code: "GBP", name: "British pound" },
  { code: "INR", name: "Indian rupee" },
];

export function SettingsPage() {
  const { preference, setPreference } = useTheme();
  const { data: settings } = useSettings();
  const save = useSaveSettings();
  const desktop = isTauri();

  useEffect(() => {
    document.title = "Settings · Spendly";
    return () => {
      document.title = "Spendly";
    };
  }, []);

  return (
    <div className="mx-auto flex max-w-[860px] flex-col gap-5 px-7 pt-6 pb-10">
      <PageTitle title="Settings" summary="Saved on this computer." />

      <Panel title="Profile">
        <SettingRow
          label="Your name"
          htmlFor="user-name"
          hint="Used in the dashboard greeting."
        >
          <SavedInput
            id="user-name"
            value={settings?.userName ?? ""}
            maxLength={60}
            onSave={(v) => save.mutate({ userName: v.trim() })}
            className="w-[260px]"
          />
        </SettingRow>
      </Panel>

      <Panel title="Appearance" action={<Kbd keys="mod+shift+l" />}>
        <div
          role="radiogroup"
          aria-label="Theme"
          className="grid grid-cols-3 gap-3"
        >
          {THEMES.map((t) => (
            <button
              key={t.value}
              role="radio"
              aria-checked={preference === t.value}
              onClick={() => setPreference(t.value)}
              className={cn(
                "flex h-20 flex-col items-center justify-center gap-2 rounded-lg border text-[13px] transition-colors hover:bg-muted",
                preference === t.value &&
                  "border-brand bg-brand-soft font-medium hover:bg-brand-soft",
              )}
            >
              <t.icon className="size-4" strokeWidth={1.8} />
              {t.label}
            </button>
          ))}
        </div>
      </Panel>

      <Panel title="Money and locale">
        <div className="flex flex-col gap-4">
          <SettingRow
            label="Default currency"
            htmlFor="currency"
            hint="For new expenses and income. Existing records keep their currency."
          >
            <Select
              value={settings?.currency ?? "LKR"}
              onValueChange={(v) =>
                save.mutate({ currency: v as CurrencyCode })
              }
            >
              <SelectTrigger id="currency" className="h-[34px] w-[260px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CURRENCIES.map((c) => (
                  <SelectItem key={c.code} value={c.code}>
                    <span className="font-medium">{c.code}</span>{" "}
                    <span className="text-muted-foreground">{c.name}</span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </SettingRow>
          <SettingRow
            label="VAT rate"
            htmlFor="vat-rate"
            hint={
              settings?.vatRateBp
                ? `Receipts without a VAT line offer to add ${formatRate(settings.vatRateBp)} in review.`
                : "Set it to get a VAT suggestion when a receipt doesn't show VAT."
            }
          >
            <VatInput
              value={settings?.vatRateBp ?? null}
              onSave={(bp) => save.mutate({ vatRateBp: bp })}
            />
          </SettingRow>
          <SettingRow label="Dates and times">
            <span className="text-[13px] num">DD/MM/YYYY · 24-hour</span>
          </SettingRow>
        </div>
      </Panel>

      <Panel title="Receipt scanning">
        <OcrStatus desktop={desktop} />
      </Panel>

      {desktop && (
        <Panel title="AI assist (optional)">
          <AiAssist />
        </Panel>
      )}

      <Panel title="Your data">
        <SampleDataRow />
        <div className="my-5 border-t" />
        {desktop ? (
          <DataSection />
        ) : (
          <p className="text-[13px] text-muted-foreground">
            Backup, restore and the data folder are available in the desktop
            app.
          </p>
        )}
      </Panel>
    </div>
  );
}

function SampleDataRow() {
  const on = sampleDataOn();
  const [confirm, setConfirm] = useState(false);
  return (
    <div className="grid grid-cols-[200px_1fr] items-start gap-4">
      <span className="pt-1 text-[13px]">Sample data</span>
      <div className="flex flex-col gap-2">
        <p className="text-[13px]">
          {on
            ? "Sample expenses, income, budgets and receipts are shown alongside yours."
            : "Only your own data is shown."}
        </p>
        <div>
          {on ? (
            <Button variant="outline" onClick={() => setConfirm(true)}>
              Remove sample data
            </Button>
          ) : (
            <Button variant="outline" onClick={() => setSampleData(true)}>
              Show sample data again
            </Button>
          )}
        </div>
        <p className="text-xs text-muted-foreground">
          Your own expenses, income, budgets, categories and vendors are kept
          either way.
        </p>
      </div>
      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="text-sm font-semibold">
              Remove sample data?
            </AlertDialogTitle>
            <AlertDialogDescription className="text-[13px]">
              The demo expenses, income, budgets, vendors and receipts disappear
              and Spendly shows only what you've entered. Your own data isn't
              affected, and you can bring the samples back here at any time. The
              app reloads.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => setSampleData(false)}>
              Remove sample data
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function SettingRow({
  label,
  htmlFor,
  hint,
  children,
}: {
  label: string;
  htmlFor?: string;
  hint?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="grid grid-cols-[200px_1fr] items-start gap-4">
      <div className="pt-1.5">
        <Label htmlFor={htmlFor} className="text-[13px] font-normal">
          {label}
        </Label>
      </div>
      <div className="flex flex-col gap-1.5">
        {children}
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </div>
    </div>
  );
}

/** Saves on blur or Enter; Escape restores the saved value. */
function SavedInput({
  value,
  onSave,
  ...props
}: { value: string; onSave: (v: string) => void } & Omit<
  React.ComponentProps<typeof Input>,
  "value" | "onChange"
>) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => draft !== value && onSave(draft);
  return (
    <Input
      {...props}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        if (e.key === "Escape") setDraft(value);
      }}
      className={cn("h-[34px]", props.className)}
    />
  );
}

function VatInput({
  value,
  onSave,
}: {
  value: number | null;
  onSave: (bp: number | null) => void;
}) {
  const shown = value === null ? "" : String(Number((value / 100).toFixed(2)));
  const [draft, setDraft] = useState(shown);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setDraft(shown), [shown]);
  const commit = () => {
    const t = draft.trim();
    if (t === shown) return;
    if (t === "") {
      setError(null);
      onSave(null);
      return;
    }
    if (!/^\d{1,3}(\.\d{1,2})?$/.test(t) || Number(t) > 100) {
      setError("Enter a percentage from 0 to 100, with up to 2 decimals.");
      return;
    }
    setError(null);
    onSave(Math.round(Number(t) * 100));
  };
  return (
    <>
      <div className="flex items-center gap-2">
        <Input
          id="vat-rate"
          inputMode="decimal"
          placeholder="Not set"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) =>
            e.key === "Enter" && (e.target as HTMLInputElement).blur()
          }
          className="h-[34px] w-[120px] text-right num"
          aria-invalid={!!error}
        />
        <span className="text-[13px] text-muted-foreground">%</span>
      </div>
      {error && (
        <p role="alert" className="text-[11px] text-destructive">
          {error}
        </p>
      )}
    </>
  );
}

function OcrStatus({ desktop }: { desktop: boolean }) {
  const { data, isPending, refetch } = useQuery({
    queryKey: ["ocr-info"],
    queryFn: () =>
      invoke<{ installed: boolean; languages: string[]; readSinhala: boolean }>(
        "ocr_info",
      ),
    enabled: desktop,
  });
  if (!desktop)
    return (
      <p className="text-[13px] text-muted-foreground">
        Text recognition runs in the desktop app.
      </p>
    );
  if (isPending) return <div className="skeleton h-4 w-64" />;
  const on = !!data?.installed;
  const hasSinhala = !!data?.languages.includes("sin");
  return (
    <div className="flex flex-col gap-3 text-[13px]">
      <div className="flex items-center gap-2">
        {on ? (
          <CheckCircle2 className="size-4 text-success" aria-hidden />
        ) : (
          <CircleAlert className="size-4 text-warning" aria-hidden />
        )}
        <span className="font-medium">
          {on
            ? "Text recognition is installed"
            : "Text recognition isn't installed"}
        </span>
      </div>
      <p className="text-xs text-muted-foreground">
        {on
          ? "Photos and PDFs are read for the shop, date, time, receipt number, payment method, totals and line items, for you to check."
          : "Receipts still come in, but you'll type the details yourself. On a Mac, install it with: brew install tesseract, then restart Spendly."}
      </p>
      {on && (
        <label
          className={cn(
            "flex items-start gap-3 rounded-lg border p-3",
            !hasSinhala && "opacity-70",
          )}
        >
          <input
            type="checkbox"
            className="mt-0.5 size-4 accent-[var(--brand)]"
            checked={!!data?.readSinhala && hasSinhala}
            disabled={!hasSinhala}
            onChange={async (e) => {
              await invoke("set_read_sinhala", { on: e.target.checked });
              await refetch();
            }}
          />
          <span>
            <span className="block font-medium">Also read Sinhala</span>
            <span className="block text-xs text-muted-foreground">
              {hasSinhala
                ? "For receipts printed in Sinhala and English. Slightly slower."
                : "Needs the Sinhala language data: run brew install tesseract-lang, then restart Spendly."}
            </span>
          </span>
        </label>
      )}
      <p className="text-xs text-muted-foreground">
        Nothing is sent to online services: receipts are read on this computer.
      </p>
    </div>
  );
}

function AiAssist() {
  const { data, refetch } = useQuery({
    queryKey: ["ai-status"],
    queryFn: () => invoke<{ enabled: boolean; hasKey: boolean }>("ai_status"),
  });
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const saveKey = async () => {
    setBusy(true);
    setError(null);
    try {
      await invoke("ai_set_key", { key });
      setKey("");
      toast("API key checked and saved in the Keychain");
      await refetch();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-4 text-[13px]">
      <p className="text-muted-foreground">
        Claude reads receipts that the built-in rules find hard (crumpled
        photos, unusual layouts, misread numbers). It's off unless you turn it
        on.
      </p>
      <ul className="list-disc space-y-1 pl-5 text-xs text-muted-foreground">
        <li>
          Only the{" "}
          <span className="font-medium text-foreground">
            text read from a receipt
          </span>{" "}
          is sent to Anthropic's Claude API, never the photo, and only for
          receipts read while this is on.
        </li>
        <li>
          It needs an internet connection and your own Anthropic API key (usage
          is billed to your Anthropic account).
        </li>
        <li>
          The key is stored in the macOS Keychain, not in Spendly's files or
          backups.
        </li>
        <li>
          If the request fails or is declined, the built-in rules are used as
          before.
        </li>
      </ul>

      {!data?.hasKey ? (
        <div className="flex flex-col gap-2">
          <Label
            htmlFor="ai-key"
            className="text-xs font-normal text-muted-foreground"
          >
            Anthropic API key
          </Label>
          <div className="flex gap-2">
            <Input
              id="ai-key"
              type="password"
              autoComplete="off"
              placeholder="sk-ant-…"
              value={key}
              onChange={(e) => setKey(e.target.value)}
              className="h-[34px] max-w-[360px]"
            />
            <Button
              onClick={() => void saveKey()}
              disabled={busy || !key.trim()}
            >
              {busy ? "Checking…" : "Check and save"}
            </Button>
          </div>
          {error && (
            <p role="alert" className="text-[11px] text-destructive">
              {error}
            </p>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {!data.enabled && (
            <label className="flex items-start gap-3">
              <input
                type="checkbox"
                className="mt-0.5 size-4 accent-[var(--brand)]"
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
              />
              <span>
                I agree that the text of receipts I scan from now on is sent to
                Anthropic's Claude API to read them.
              </span>
            </label>
          )}
          <div className="flex flex-wrap gap-2">
            {data.enabled ? (
              <Button
                variant="outline"
                onClick={async () => {
                  await invoke("ai_set_enabled", { on: false });
                  await refetch();
                  toast("AI assist is off");
                }}
              >
                Turn off AI assist
              </Button>
            ) : (
              <Button
                disabled={!consent}
                onClick={async () => {
                  await invoke("ai_set_enabled", { on: true });
                  await refetch();
                  toast("AI assist is on for new receipts");
                }}
              >
                Turn on AI assist
              </Button>
            )}
            <Button
              variant="ghost"
              className="text-destructive hover:text-destructive"
              onClick={async () => {
                await invoke("ai_clear_key");
                await refetch();
                toast("API key removed");
              }}
            >
              Remove API key
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            {data.enabled
              ? "On: new receipts are read with AI assist."
              : "Key saved. AI assist is off."}
          </p>
        </div>
      )}
    </div>
  );
}

function DataSection() {
  const { data: settings } = useSettings();
  const { data: folder } = useQuery({
    queryKey: ["data-folder"],
    queryFn: () => invoke<string>("data_folder"),
    staleTime: Infinity,
  });
  const { data: auto } = useQuery({
    queryKey: ["auto-backups"],
    queryFn: autoBackups,
  });
  const fileRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<BackupFile | null>(null);
  const [busy, setBusy] = useState(false);

  const backup = async () => {
    if (!settings) return;
    setBusy(true);
    try {
      const b = await createBackup(settings);
      await saveFile(
        `spendly-backup-${new Date().toISOString().slice(0, 10)}.json`,
        JSON.stringify(b, null, 2),
        "application/json",
        describeBackup(b),
      );
    } catch (e) {
      toast.error("Couldn't create the backup.", { description: String(e) });
    } finally {
      setBusy(false);
    }
  };

  const pick = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 50 * 1024 * 1024) {
      toast.error("That file is too large to be a Spendly backup.");
      return;
    }
    const r = parseBackup(await file.text());
    if (!r.ok) toast.error(r.error);
    else setPending(r.backup);
    if (fileRef.current) fileRef.current.value = "";
  };

  const restore = async () => {
    if (!pending) return;
    setBusy(true);
    try {
      await restoreBackup(pending);
      await api.setSettings(pending.settings);
      localStorage.setItem("spendly.theme", pending.settings.theme);
      toast("Backup restored. Reloading…");
      setTimeout(() => window.location.reload(), 600);
    } catch (e) {
      toast.error("Couldn't restore the backup. Nothing was changed.", {
        description: String(e),
      });
      setBusy(false);
      setPending(null);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-[200px_1fr] items-start gap-4">
        <span className="pt-1 text-[13px]">Data folder</span>
        <div className="flex min-w-0 flex-col gap-1.5">
          <code
            className="truncate rounded-md bg-muted px-2 py-1 text-xs"
            title={folder}
          >
            {folder ?? "…"}
          </code>
          <div>
            <Button
              variant="outline"
              size="sm"
              className="h-7"
              disabled={!folder}
              onClick={() => void invoke("reveal_export", { path: folder })}
            >
              <FolderOpen className="size-3.5" aria-hidden />
              Show in folder
            </Button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-[200px_1fr] items-start gap-4">
        <span className="pt-1 text-[13px]">Automatic backups</span>
        <div className="flex flex-col gap-1.5">
          <p className="text-[13px]">
            {auto?.latest
              ? `Daily · last one ${formatDate(auto.latest)} · ${auto.count} kept`
              : "Daily, the first time Spendly opens each day"}
          </p>
          <div>
            <Button
              variant="outline"
              size="sm"
              className="h-7"
              disabled={!auto}
              onClick={() =>
                void invoke("reveal_export", { path: auto!.folder })
              }
            >
              <FolderOpen className="size-3.5" aria-hidden />
              Show backups
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            The last 7 days are kept. Restore one with "Restore from backup…"
            below.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-[200px_1fr] items-start gap-4">
        <span className="pt-1 text-[13px]">Backup</span>
        <div className="flex flex-col gap-2">
          <div className="flex gap-2">
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => void backup()}
            >
              <Download className="size-4" aria-hidden />
              Save a backup
            </Button>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => fileRef.current?.click()}
            >
              <Upload className="size-4" aria-hidden />
              Restore from backup…
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(e) => void pick(e.target.files?.[0])}
            />
          </div>
          <p className="text-xs text-muted-foreground">
            Saves everything you've entered or changed (expenses, income,
            categories, vendors, budgets and settings) to your Downloads folder.
            Paired phones aren't included; pair them again after restoring on
            another computer.
          </p>
        </div>
      </div>

      <AlertDialog
        open={!!pending}
        onOpenChange={(o) => !o && !busy && setPending(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="text-sm font-semibold">
              Restore this backup?
            </AlertDialogTitle>
            <AlertDialogDescription className="text-[13px]">
              From{" "}
              {pending?.createdAt
                ? formatDate(pending.createdAt.slice(0, 10))
                : "an unknown date"}
              : {pending ? describeBackup(pending) : ""}. It replaces everything
              you've entered on this computer, and the app reloads. Save a
              backup of the current data first if you might need it.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={busy}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={(e) => {
                e.preventDefault();
                void restore();
              }}
            >
              Replace and restore
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
