import { Monitor, Moon, Sun } from "lucide-react";
import { Kbd, PageTitle, Panel } from "@/components/common";
import { useTheme } from "@/hooks/use-theme";
import { useSettings } from "@/lib/queries";
import type { ThemePreference } from "@/lib/types";
import { cn } from "@/lib/utils";

const THEMES: { value: ThemePreference; label: string; icon: typeof Sun }[] = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "System", icon: Monitor },
];

export function SettingsPage() {
  const { preference, setPreference } = useTheme();
  const { data: settings } = useSettings();

  return (
    <div className="mx-auto flex max-w-[860px] flex-col gap-5 px-7 pt-6 pb-10">
      <PageTitle title="Settings" summary="Stored locally in app_settings." />

      <Panel title="Appearance" action={<Kbd keys="mod+shift+l" />}>
        <div role="radiogroup" aria-label="Theme" className="grid grid-cols-3 gap-3">
          {THEMES.map((t) => (
            <button
              key={t.value}
              role="radio"
              aria-checked={preference === t.value}
              onClick={() => setPreference(t.value)}
              className={cn(
                "flex h-20 flex-col items-center justify-center gap-2 rounded-lg border text-[13px] transition-colors hover:bg-muted",
                preference === t.value && "border-brand bg-brand-soft font-medium hover:bg-brand-soft",
              )}
            >
              <t.icon className="size-4" strokeWidth={1.8} />
              {t.label}
            </button>
          ))}
        </div>
      </Panel>

      <Panel title="Money and locale">
        <dl className="grid grid-cols-[180px_1fr] gap-y-2.5 text-[13px]">
          <dt className="text-muted-foreground">Default currency</dt>
          <dd className="font-medium">{settings?.currency ?? "LKR"}</dd>
          <dt className="text-muted-foreground">Date format</dt>
          <dd className="num">DD/MM/YYYY · 24-hour time</dd>
          <dt className="text-muted-foreground">VAT rate</dt>
          <dd className="text-warning">Not set · used when a receipt has no VAT line</dd>
        </dl>
        <p className="mt-4 text-xs text-muted-foreground">Editing currency, VAT, OCR languages and AI assist arrives in M2 with the local database.</p>
      </Panel>
    </div>
  );
}
