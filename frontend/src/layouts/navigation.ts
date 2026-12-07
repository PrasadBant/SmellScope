/** Seven workspaces. Existing routes are preserved and grouped as tabs inside a workspace. */
export interface WorkspaceTab {
  label: string;
  path: string;
  /** extra path prefixes (legacy redirects) that count as this tab */
  aliases?: string[];
}

export interface Workspace {
  id: string;
  name: string;
  path: string;
  tabs: WorkspaceTab[];
}

export const WORKSPACES: Workspace[] = [
  { id: "overview", name: "Overview", path: "/", tabs: [{ label: "Overview", path: "/", aliases: ["/home", "/overview"] }] },
  { id: "dataset", name: "Dataset", path: "/dataset", tabs: [{ label: "Dataset", path: "/dataset", aliases: ["/ingestion"] }] },
  {
    id: "audit",
    name: "Audit & Findings",
    path: "/audit",
    tabs: [
      { label: "Audit", path: "/audit" },
      { label: "Findings", path: "/findings", aliases: ["/heatmap", "/matrix", "/diagnostics"] },
    ],
  },
  {
    id: "improvement",
    name: "Improvement",
    path: "/improvement",
    tabs: [
      { label: "Recommendations", path: "/improvement" },
      { label: "Remediation (optional)", path: "/remediation" },
    ],
  },
  { id: "verification", name: "Verification", path: "/comparison", tabs: [{ label: "Before / After", path: "/comparison" }] },
  {
    id: "reports",
    name: "Reports & History",
    path: "/reports",
    tabs: [
      { label: "Reports", path: "/reports", aliases: ["/export", "/audit-log"] },
      { label: "History", path: "/history" },
    ],
  },
  { id: "settings", name: "Settings", path: "/settings", tabs: [{ label: "Settings", path: "/settings" }] },
];

const matches = (pathname: string, base: string) => base === "/" ? pathname === "/" : pathname === base || pathname.startsWith(base + "/");

export function tabMatches(pathname: string, tab: WorkspaceTab): boolean {
  return [tab.path, ...(tab.aliases ?? [])].some((p) => matches(pathname, p));
}

export function workspaceFor(pathname: string): Workspace | undefined {
  return WORKSPACES.find((w) => w.tabs.some((t) => tabMatches(pathname, t)));
}
