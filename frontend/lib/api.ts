const TOKEN_STORAGE_KEY = "firstpass_access_token";
const WORKSPACE_STORAGE_KEY = "firstpass_workspace_id";

export function getApiBaseUrl(): string {
  return (process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8000").replace(/\/+$/, "");
}

export function getStoredToken(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(TOKEN_STORAGE_KEY);
}

export function setStoredToken(token: string | null): void {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(WORKSPACE_STORAGE_KEY);
  if (token) {
    window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } else {
    window.localStorage.removeItem(TOKEN_STORAGE_KEY);
  }
}

export function setSelectedWorkspace(id: string | null) {
  if (typeof window === "undefined") return;
  if (id) window.localStorage.setItem(WORKSPACE_STORAGE_KEY, id);
  else window.localStorage.removeItem(WORKSPACE_STORAGE_KEY);
}

export function authenticatedHeaders(existing?: HeadersInit) {
  const headers = new Headers(existing);
  const token = getStoredToken();
  const workspace = typeof window !== "undefined" ? localStorage.getItem(WORKSPACE_STORAGE_KEY) : null;
  if (token && !headers.has("Authorization")) headers.set("Authorization", `Bearer ${token}`);
  if (token && workspace && !headers.has("X-Workspace-Id")) headers.set("X-Workspace-Id", workspace);
  return headers;
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = authenticatedHeaders(options.headers);
  const isFormData = typeof FormData !== "undefined" && options.body instanceof FormData;
  if (!isFormData && options.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const res = await fetch(`${getApiBaseUrl()}${path}`, {
    ...options,
    headers,
  });

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      if (data?.detail) {
        message = typeof data.detail === "string" ? data.detail : JSON.stringify(data.detail);
      }
    } catch {
      // ignore non-json body
    }
    throw new ApiError(res.status, message);
  }

  if (res.status === 204) {
    return undefined as T;
  }
  return res.json() as Promise<T>;
}

export async function downloadProtectedFile(path: string, filename: string): Promise<void> {
  const blob = await fetchProtectedFile(path);
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export async function fetchProtectedFile(path: string, signal?: AbortSignal): Promise<Blob> {
  const res = await fetch(`${getApiBaseUrl()}${path}`, {
    headers: authenticatedHeaders(),
    signal,
  });
  if (!res.ok) throw new ApiError(res.status, `Unable to read stored file (${res.status}).`);
  return res.blob();
}
