import { useUi } from "@/app/ui-state";
import { Kbd } from "@/components/common";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const GROUPS: { title: string; rows: [string, string][] }[] = [
  {
    title: "General",
    rows: [
      ["mod+k", "Command palette"],
      ["n", "New expense"],
      ["s", "Scan a receipt"],
      ["i", "Record income"],
      ["mod+,", "Settings"],
      ["mod+shift+l", "Toggle theme"],
      ["?", "Show shortcuts"],
      ["mod+b", "Collapse or expand the sidebar"],
      ["escape", "Close overlay or clear selection"],
    ],
  },
  {
    title: "Go to",
    rows: [
      ["g d", "Dashboard"],
      ["g e", "Expenses"],
      ["g i", "Income"],
      ["g o", "Projects"],
      ["g r", "Receipt Scanner"],
      ["g b", "Budgets"],
      ["g v", "Vendors"],
      ["g c", "Categories"],
      ["g p", "Reports"],
      ["g m", "Mobile Devices"],
    ],
  },
  {
    title: "Tables",
    rows: [
      ["/", "Focus search"],
      ["j", "Next row"],
      ["k", "Previous row"],
      ["x", "Select row"],
      ["enter", "Open row"],
      ["e", "Edit row"],
      ["delete", "Delete selection"],
      ["a", "Approve expense from phone"],
    ],
  },
  {
    title: "Receipt review",
    rows: [
      ["mod+enter", "Approve and save"],
      ["tab", "Next uncertain field"],
      ["+", "Zoom in on the receipt"],
      ["-", "Zoom out"],
      ["0", "Reset zoom"],
      ["r", "Rotate the receipt"],
    ],
  },
];

export function ShortcutsDialog() {
  const { shortcutsOpen, setShortcutsOpen } = useUi();
  return (
    <Dialog open={shortcutsOpen} onOpenChange={setShortcutsOpen}>
      <DialogContent className="sm:max-w-[640px]">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold">Keyboard shortcuts</DialogTitle>
          <DialogDescription className="text-xs">Single-key shortcuts are paused while you type in a field.</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-1 gap-x-8 gap-y-5 sm:grid-cols-2">
          {GROUPS.map((g) => (
            <section key={g.title}>
              <h3 className="mb-1.5 text-xs font-medium text-muted-foreground">{g.title}</h3>
              <ul className="flex flex-col">
                {g.rows.map(([keys, label]) => (
                  <li key={keys} className="flex h-7 items-center justify-between text-[13px]">
                    <span>{label}</span>
                    <span className="flex items-center gap-1">
                      {keys.includes(" ") ? (
                        <>
                          <Kbd keys={keys.split(" ")[0]} />
                          <span className="text-[11px] text-muted-foreground">then</span>
                          <Kbd keys={keys.split(" ")[1]} />
                        </>
                      ) : (
                        <Kbd keys={keys} />
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
