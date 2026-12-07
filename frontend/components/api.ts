export type Source = {
  id: string;
  chunk_id: string;
  document_id: string;
  title: string;
  filename: string;
  page: number | null;
  section: string;
  excerpt: string;
  category: string;
  version: string;
  identifier: string;
  score: number;
};
export type Doc = {
  id: string;
  title: string;
  filename: string;
  category: string;
  version: string;
  identifier: string;
  kb_id: string;
  size: number;
  status: string;
  progress: number;
  error: string | null;
  created: number;
};
export type KB = { id: string; name: string; roles: string[] };
export type Boot = {
  workspace: {
    id: string;
    name: string;
    config: {
      assistant_name?: string;
      welcome_message?: string;
      accent_color?: string;
      logo_url?: string;
      suggested_questions?: string[];
      features?: Record<string, boolean>;
    };
  };
  role: string;
  email: string;
  csrf: string;
  demo: boolean;
  questions_remaining: number | null;
  booking_url: string;
  marketing_url: string;
  knowledge_bases: KB[];
};
export type ChatMessage = {
  id?: string;
  role: string;
  content: string;
  sources?: Source[];
  feedback?: number;
};
export function safeExternal(url: string) {
  try {
    const u = new URL(url);
    return ["http:", "https:"].includes(u.protocol) ? u.href : "";
  } catch {
    return "";
  }
}
export async function request<T>(
  path: string,
  mode: string,
  csrf = "",
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers);
  headers.set("x-workspace-mode", mode);
  if (csrf) headers.set("x-csrf-token", csrf);
  if (options.body && !(options.body instanceof FormData))
    headers.set("content-type", "application/json");
  const response = await fetch("/api" + path, { ...options, headers });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(
      typeof body.detail === "string"
        ? body.detail
        : `Request failed (${response.status}).`,
    );
  }
  return response.json();
}
export async function readEvents(
  response: Response,
  onEvent: (kind: string, data: unknown) => void,
) {
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Streaming is not available.");
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    buffer += decoder.decode(value, { stream: !done });
    let boundary;
    while ((boundary = buffer.indexOf("\n\n")) >= 0) {
      const frame = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      const kind = frame.match(/^event: (.+)$/m)?.[1];
      const data = frame.match(/^data: (.+)$/m)?.[1];
      if (kind && data) onEvent(kind, JSON.parse(data));
    }
    if (done) break;
  }
}
