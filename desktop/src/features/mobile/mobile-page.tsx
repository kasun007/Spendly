import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { PairedDevice, ReceiptStage } from "@shared/src/mobile-api";
import { formatDistanceToNowStrict, parseISO } from "date-fns";
import { MonitorSmartphone, RefreshCw, ShieldCheck, Smartphone, TriangleAlert, Wifi, WifiOff } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { EmptyState, ErrorState, PageTitle, Panel } from "@/components/common";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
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
import { formatDate } from "@/lib/dates";
import { isTauri, mobile } from "@/lib/mobile";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";

export const mobileKeys = {
  info: ["mobile", "info"] as const,
  devices: ["mobile", "devices"] as const,
  uploads: ["mobile", "uploads"] as const,
  pairing: ["mobile", "pairing"] as const,
};

export function MobilePage() {
  if (!isTauri()) {
    return (
      <Page>
        <div className="rounded-xl border bg-card">
          <EmptyState
            icon={MonitorSmartphone}
            title="Mobile connectivity needs the desktop app"
            body="The Wi-Fi server runs in Spendly's desktop core. Start it with npm run tauri dev, not the browser preview."
          />
        </div>
      </Page>
    );
  }
  return <MobileDevices />;
}

function Page({ children, actions }: { children: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="mx-auto flex max-w-[1360px] flex-col gap-5 px-7 pt-6 pb-10">
      <PageTitle
        title="Mobile Devices"
        summary="Capture receipts on your phone and send them to this computer over Wi-Fi. Records are only created here, after you review them."
        actions={actions}
      />
      {children}
    </div>
  );
}

function MobileDevices() {
  const qc = useQueryClient();
  const info = useQuery({ queryKey: mobileKeys.info, queryFn: mobile.info });
  const running = info.data?.running ?? false;
  const devices = useQuery({ queryKey: mobileKeys.devices, queryFn: mobile.devices, refetchInterval: 15_000 });
  const uploads = useQuery({ queryKey: mobileKeys.uploads, queryFn: () => mobile.uploads(50) });

  const toggle = useMutation({
    mutationFn: () => (running ? mobile.disable() : mobile.enable()),
    onSuccess: (next) => {
      qc.setQueryData(mobileKeys.info, next);
      qc.removeQueries({ queryKey: mobileKeys.pairing });
      toast(next.running ? "Mobile connectivity is on" : "Mobile connectivity is off", {
        description: next.running ? `Listening on ${next.addresses.join(", ")} port ${next.port}` : "Phones can't reach this computer until you turn it back on.",
      });
    },
    onError: (e) => toast.error(String(e)),
  });

  return (
    <Page
      actions={
        <Button
          className={cn("h-[34px]", !running && "bg-brand text-brand-foreground hover:bg-brand/90")}
          variant={running ? "outline" : "default"}
          onClick={() => toggle.mutate()}
          disabled={toggle.isPending || info.isPending}
        >
          {running ? <WifiOff className="size-3.5" /> : <Wifi className="size-3.5" />}
          {toggle.isPending ? "Working…" : running ? "Turn off" : "Turn on mobile connectivity"}
        </Button>
      }
    >
      {info.error ? (
        <ErrorState error={info.error} onRetry={() => info.refetch()} />
      ) : (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-[1fr_380px]">
          <StatusPanel />
          <PairingPanel running={running} />
        </div>
      )}

      <Panel title="Paired devices" bodyClassName="p-0 pt-2">
        {devices.isPending ? (
          <div className="flex flex-col gap-2 p-4">
            <div className="skeleton h-11" />
            <div className="skeleton h-11" />
          </div>
        ) : devices.error ? (
          <div className="p-4">
            <ErrorState error={devices.error} onRetry={() => devices.refetch()} />
          </div>
        ) : devices.data.length === 0 ? (
          <EmptyState icon={Smartphone} title="No phones paired yet" body="Turn on mobile connectivity, then scan the pairing QR code from the Spendly mobile app." className="py-10" />
        ) : (
          <DevicesTable devices={devices.data} />
        )}
      </Panel>

      <Panel title="Upload history" bodyClassName="p-0 pt-2">
        {uploads.isPending ? (
          <div className="flex flex-col gap-2 p-4">
            <div className="skeleton h-11" />
          </div>
        ) : uploads.error ? (
          <div className="p-4">
            <ErrorState error={uploads.error} onRetry={() => uploads.refetch()} />
          </div>
        ) : uploads.data.length === 0 ? (
          <p className="px-[18px] py-8 text-center text-[13px] text-muted-foreground">Receipts sent from phones will appear here.</p>
        ) : (
          <table className="w-full text-[13px]">
            <thead className="bg-sidebar text-xs text-muted-foreground">
              <tr className="h-[38px] border-y">
                <th scope="col" className="pl-[18px] text-left font-medium">Received</th>
                <th scope="col" className="text-left font-medium">Device</th>
                <th scope="col" className="text-left font-medium">File</th>
                <th scope="col" className="text-left font-medium">Stage</th>
                <th scope="col" className="text-right font-medium">Total</th>
                <th scope="col" className="pr-[18px] text-right font-medium">Expense</th>
              </tr>
            </thead>
            <tbody>
              {uploads.data.map((u) => (
                <tr key={u.id} className="h-11 border-b last:border-b-0">
                  <td className="pl-[18px] text-muted-foreground num">{relative(u.receivedAt)}</td>
                  <td>{u.deviceName}</td>
                  <td className="max-w-[260px] truncate">
                    {u.fileName}
                    <span className="ml-2 text-xs text-muted-foreground num">{Math.round(u.sizeBytes / 1024)} KB</span>
                    {u.note && <span className="ml-2 text-xs text-muted-foreground">“{u.note}”</span>}
                  </td>
                  <td>
                    <StageBadge stage={u.stage} />
                  </td>
                  <td className="text-right num">{u.extracted?.totalMinor != null ? formatMoney(u.extracted.totalMinor, "LKR") : "—"}</td>
                  <td className="pr-[18px] text-right font-medium num">{u.expenseNumber ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>

      <SecurityNotes />
    </Page>
  );
}

function StatusPanel() {
  const { data } = useQuery({ queryKey: mobileKeys.info, queryFn: mobile.info });
  if (!data) return <div className="skeleton h-[260px] rounded-xl" />;
  const rows: [string, React.ReactNode][] = [
    [
      "Status",
      data.running ? (
        <span className="inline-flex items-center gap-2 font-medium">
          <span className="size-2 rounded-full bg-success" aria-hidden /> On · accepting phones on this network
        </span>
      ) : (
        <span className="inline-flex items-center gap-2 text-muted-foreground">
          <span className="size-2 rounded-full bg-muted-foreground/50" aria-hidden /> Off
        </span>
      ),
    ],
    ["This computer", data.desktopName],
    [
      "Local network address",
      data.running ? <span className="num">{data.addresses.map((a) => `${a}:${data.port}`).join(" · ") || "—"}</span> : "—",
    ],
    ["Discovery", data.running ? (data.mdns ? "Advertised on the network as _spendly._tcp" : "Not advertised (mDNS unavailable)") : "—"],
    [
      "Text recognition",
      data.ocrAvailable ? (
        "Tesseract installed"
      ) : (
        <span className="text-warning">
          Not installed. Receipts still arrive for manual entry. To enable OCR: <code className="rounded bg-muted px-1">brew install tesseract</code>
        </span>
      ),
    ],
  ];
  return (
    <Panel title="Connection">
      {data.error && (
        <Alert role="alert" className="mb-4 border-destructive/30">
          <TriangleAlert className="text-destructive" />
          <AlertTitle>Couldn't start mobile connectivity</AlertTitle>
          <AlertDescription>{data.error}</AlertDescription>
        </Alert>
      )}
      <dl className="grid grid-cols-[170px_1fr] gap-y-3 text-[13px]">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-muted-foreground">{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
    </Panel>
  );
}

function PairingPanel({ running }: { running: boolean }) {
  const qc = useQueryClient();
  const pairing = useQuery({ queryKey: mobileKeys.pairing, queryFn: mobile.newPairing, enabled: running, staleTime: Infinity, retry: false });
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const expiresIn = pairing.data ? Math.max(0, Math.round((Date.parse(pairing.data.payload.expiresAt) - now) / 1000)) : 0;
  const expired = !!pairing.data && expiresIn === 0;
  const regenerate = () => qc.invalidateQueries({ queryKey: mobileKeys.pairing });

  return (
    <Panel
      title="Pair a phone"
      action={
        running && (
          <Button variant="ghost" size="sm" className="h-7 gap-1.5 text-xs" onClick={regenerate}>
            <RefreshCw className="size-3" /> New code
          </Button>
        )
      }
    >
      {!running ? (
        <p className="py-10 text-center text-[13px] text-muted-foreground">Turn on mobile connectivity to show a pairing code.</p>
      ) : pairing.isPending ? (
        <div className="skeleton mx-auto size-[240px]" />
      ) : pairing.error ? (
        <ErrorState error={pairing.error} onRetry={regenerate} />
      ) : (
        <div className="flex flex-col items-center gap-3">
          <div className={cn("relative rounded-lg border bg-white p-2", expired && "opacity-20")}>
            <img
              src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(pairing.data.svg)}`}
              alt="Pairing QR code. Scan it with the Spendly mobile app."
              width={240}
              height={240}
            />
          </div>
          {expired ? (
            <Button size="sm" onClick={regenerate}>
              Code expired · show a new one
            </Button>
          ) : (
            <p className="text-xs text-muted-foreground num">
              Single use · expires in {Math.floor(expiresIn / 60)}:{String(expiresIn % 60).padStart(2, "0")}
            </p>
          )}
          <ol className="mt-1 list-decimal pl-5 text-xs leading-5 text-muted-foreground">
            <li>Connect your phone to the same Wi-Fi as this computer.</li>
            <li>Open Spendly on your phone and tap “Pair with desktop”.</li>
            <li>Scan this code. The phone appears under Paired devices.</li>
          </ol>
        </div>
      )}
    </Panel>
  );
}

function DevicesTable({ devices }: { devices: PairedDevice[] }) {
  const qc = useQueryClient();
  const [confirm, setConfirm] = useState<PairedDevice | null>(null);
  const revoke = useMutation({
    mutationFn: (id: string) => mobile.revoke(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: mobileKeys.devices });
      toast(`${confirm?.name ?? "Device"} disconnected`, { description: "Its access token no longer works. Pair again to reconnect." });
      setConfirm(null);
    },
    onError: (e) => toast.error(String(e)),
  });

  return (
    <>
      <table className="w-full text-[13px]">
        <thead className="bg-sidebar text-xs text-muted-foreground">
          <tr className="h-[38px] border-y">
            <th scope="col" className="pl-[18px] text-left font-medium">Device</th>
            <th scope="col" className="text-left font-medium">Status</th>
            <th scope="col" className="text-left font-medium">Paired</th>
            <th scope="col" className="text-left font-medium">Last seen</th>
            <th scope="col" className="text-left font-medium">Last sync</th>
            <th scope="col" className="text-right font-medium">Uploads</th>
            <th scope="col" className="pr-[18px] text-right font-medium">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {devices.map((d) => (
            <tr key={d.id} className="h-12 border-b last:border-b-0">
              <td className="pl-[18px]">
                <div className="flex items-center gap-2.5">
                  <Smartphone className="size-4 text-muted-foreground" strokeWidth={1.8} />
                  <div>
                    <div className="font-medium">{d.name}</div>
                    <div className="text-[11px] text-muted-foreground">{PLATFORM[d.platform] ?? "Other"}</div>
                  </div>
                </div>
              </td>
              <td>
                {d.connected ? (
                  <span className="inline-flex items-center gap-1.5 text-success">
                    <span className="size-1.5 rounded-full bg-success" aria-hidden /> Connected
                  </span>
                ) : (
                  <span className="text-muted-foreground">Not connected</span>
                )}
              </td>
              <td className="text-muted-foreground num">{formatDate(d.pairedAt.slice(0, 10))}</td>
              <td className="text-muted-foreground num">{d.lastSeenAt ? relative(d.lastSeenAt) : "—"}</td>
              <td className="text-muted-foreground num">{d.lastSyncAt ? relative(d.lastSyncAt) : "Never"}</td>
              <td className="text-right num">{d.uploadCount}</td>
              <td className="pr-[18px] text-right">
                <Button variant="outline" size="sm" className="h-7 text-destructive hover:text-destructive" onClick={() => setConfirm(d)}>
                  Revoke
                </Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <AlertDialog open={!!confirm} onOpenChange={(o) => !o && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="text-sm font-semibold">Revoke {confirm?.name}?</AlertDialogTitle>
            <AlertDialogDescription className="text-[13px]">
              The phone is disconnected immediately and can't send anything until it pairs again. Its {confirm?.uploadCount ?? 0} uploaded
              receipt{confirm?.uploadCount === 1 ? "" : "s"} stay on this computer. Receipts still queued on the phone stay there.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={(e) => {
                e.preventDefault();
                if (confirm) revoke.mutate(confirm.id);
              }}
            >
              Revoke device
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

const PLATFORM: Record<string, string> = { ios: "iOS", android: "Android", web: "Web", other: "Other" };

const STAGE: Record<ReceiptStage, { label: string; cls: string }> = {
  received: { label: "Received", cls: "bg-muted text-muted-foreground" },
  enhancing: { label: "Enhancing", cls: "bg-brand-soft text-brand" },
  ocr: { label: "Reading text", cls: "bg-brand-soft text-brand" },
  extracting: { label: "Extracting", cls: "bg-brand-soft text-brand" },
  ready_for_review: { label: "Ready for review", cls: "bg-warning-soft text-warning" },
  approved: { label: "Approved", cls: "bg-muted text-success" },
  rejected: { label: "Rejected", cls: "bg-muted text-muted-foreground" },
  failed: { label: "Failed", cls: "bg-muted text-destructive" },
};

export function StageBadge({ stage }: { stage: ReceiptStage }) {
  const s = STAGE[stage];
  return <span className={cn("inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium", s.cls)}>{s.label}</span>;
}

function relative(iso: string) {
  try {
    return `${formatDistanceToNowStrict(parseISO(iso))} ago`;
  } catch {
    return iso;
  }
}

function SecurityNotes() {
  return (
    <Panel title="Network and security">
      <ul className="grid grid-cols-1 gap-3 text-[13px] text-muted-foreground md:grid-cols-2">
        <li className="flex gap-2.5">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-success" />
          <span>
            Spendly only listens on this computer's private network addresses, never on the internet. Connections from outside the
            local network are refused.
          </span>
        </li>
        <li className="flex gap-2.5">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-success" />
          <span>Each phone gets its own access token from a single-use QR code. Revoke a phone here at any time.</span>
        </li>
        <li className="flex gap-2.5">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" />
          <span>
            Traffic on the local network isn't encrypted yet. Use it on home or office Wi-Fi you trust, not on public hotspots.
          </span>
        </li>
        <li className="flex gap-2.5">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-success" />
          <span>
            If your firewall asks, allow Spendly on <span className="font-medium text-foreground">private networks only</span>. On
            Windows, leave “Public networks” unchecked. Receipts are never sent to AI services unless you turn on AI assist.
          </span>
        </li>
      </ul>
    </Panel>
  );
}
