import { File, UploadType } from "expo-file-system";
import type {
  ApiErrorBody,
  Category,
  ExpenseTemplate,
  PairRequest,
  PairResponse,
  BudgetUse,
  DesktopData,
  ProjectRequest,
  ProjectResponse,
  QuickExpense,
  QuickExpenseRequest,
  QuickExpenseResponse,
  QuickIncome,
  QuickIncomeRequest,
  QuickIncomeResponse,
  ReceiptSummary,
  StatusResponse,
  SummaryResponse,
  UploadResponse,
  Vendor,
} from "../../../shared/src/mobile-api";

/**
 * Typed HTTP client for the desktop API (docs/mobile-companion.md §4).
 * Every call returns `{ status, body }` so the queue can tell network errors (status 0)
 * from rejections. Nothing here throws for HTTP errors.
 */

export interface HttpResult<T> {
  status: number;
  body: T | null;
  error: string | null;
}

const TIMEOUT_MS = 8_000;

export const baseUrl = (host: string, port: number) => `http://${host}:${port}/api/v1`;

async function request<T>(url: string, init: RequestInit & { timeoutMs?: number } = {}): Promise<HttpResult<T>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), init.timeoutMs ?? TIMEOUT_MS);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    const text = await res.text();
    let body: unknown = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      /* non-JSON */
    }
    const error = res.ok ? null : ((body as ApiErrorBody | null)?.error?.message ?? `Desktop returned ${res.status}`);
    return { status: res.status, body: res.ok ? (body as T) : null, error };
  } catch (e) {
    const aborted = e instanceof Error && e.name === "AbortError";
    return { status: 0, body: null, error: aborted ? "The desktop didn't answer in time." : "Can't reach the desktop on this network." };
  } finally {
    clearTimeout(timer);
  }
}

/** Find the first host that answers. An unauthenticated /status returns 401 when Spendly is listening. */
export async function probeHosts(hosts: string[], port: number): Promise<string | null> {
  const results = await Promise.all(
    hosts.map(async (h) => {
      const r = await request(`${baseUrl(h, port)}/status`, { timeoutMs: 3_000 });
      return r.status === 401 || r.status === 200 ? h : null;
    }),
  );
  return results.find((h) => h !== null) ?? null;
}

export function pair(host: string, port: number, body: PairRequest) {
  return request<PairResponse>(`${baseUrl(host, port)}/pair`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

export class DesktopClient {
  constructor(
    private host: string,
    private port: number,
    private token: string,
  ) {}

  get base() {
    return baseUrl(this.host, this.port);
  }

  get wsUrl() {
    return `ws://${this.host}:${this.port}/api/v1/ws`;
  }

  private auth(extra: Record<string, string> = {}) {
    return { authorization: `Bearer ${this.token}`, ...extra };
  }

  status = () => request<StatusResponse>(`${this.base}/status`, { headers: this.auth() });
  receipts = () => request<ReceiptSummary[]>(`${this.base}/receipts`, { headers: this.auth() });
  receipt = (id: string) => request<ReceiptSummary>(`${this.base}/receipts/${encodeURIComponent(id)}/status`, { headers: this.auth() });
  quickList = () => request<QuickExpense[]>(`${this.base}/expenses/quick`, { headers: this.auth() });
  categories = () => request<Category[]>(`${this.base}/categories`, { headers: this.auth() });
  vendors = () => request<Vendor[]>(`${this.base}/vendors`, { headers: this.auth() });
  summary = () => request<SummaryResponse>(`${this.base}/summary`, { headers: this.auth() });
  budgets = () => request<BudgetUse[]>(`${this.base}/budgets`, { headers: this.auth() });
  desktopData = (limit = 50) => request<DesktopData>(`${this.base}/desktop-data?limit=${limit}`, { headers: this.auth() });
  templates = () => request<ExpenseTemplate[]>(`${this.base}/templates`, { headers: this.auth() });
  incomeList = () => request<QuickIncome[]>(`${this.base}/income/quick`, { headers: this.auth() });

  createIncome = (body: QuickIncomeRequest) =>
    request<QuickIncomeResponse>(`${this.base}/income/quick`, {
      method: "POST",
      headers: this.auth({ "content-type": "application/json" }),
      body: JSON.stringify(body),
    });

  pushProject = (body: ProjectRequest) =>
    request<ProjectResponse>(`${this.base}/projects`, {
      method: "POST",
      headers: this.auth({ "content-type": "application/json" }),
      body: JSON.stringify(body),
    });

  createQuick = (body: QuickExpenseRequest) =>
    request<QuickExpenseResponse>(`${this.base}/expenses/quick`, {
      method: "POST",
      headers: this.auth({ "content-type": "application/json" }),
      body: JSON.stringify(body),
    });

  /**
   * Multipart upload of a local file with native progress. The uploadId doubles as the
   * idempotency key, so a retry after a dropped connection never creates a duplicate.
   */
  async uploadReceipt(
    fileUri: string,
    fields: { uploadId: string; note: string | null; capturedAt: string; attachTo?: string | null },
    onProgress: (fraction: number) => void,
  ): Promise<HttpResult<UploadResponse>> {
    const parameters: Record<string, string> = { uploadId: fields.uploadId, capturedAt: fields.capturedAt };
    if (fields.note) parameters.note = fields.note;
    if (fields.attachTo) parameters.attachTo = fields.attachTo;
    try {
      const task = new File(fileUri).createUploadTask(`${this.base}/receipts/upload`, {
        httpMethod: "POST",
        uploadType: UploadType.MULTIPART,
        fieldName: "file",
        mimeType: "image/jpeg",
        parameters,
        headers: this.auth({ "idempotency-key": fields.uploadId }),
        onProgress: ({ bytesSent, totalBytes }) => totalBytes > 0 && onProgress(Math.min(1, bytesSent / totalBytes)),
      });
      const res = await task.uploadAsync();
      let body: unknown = null;
      try {
        body = JSON.parse(res.body);
      } catch {
        /* ignore */
      }
      const ok = res.status === 200 || res.status === 201;
      return {
        status: res.status,
        body: ok ? (body as UploadResponse) : null,
        error: ok ? null : ((body as ApiErrorBody | null)?.error?.message ?? `Desktop returned ${res.status}`),
      };
    } catch {
      return { status: 0, body: null, error: "Can't reach the desktop on this network." };
    }
  }
}
