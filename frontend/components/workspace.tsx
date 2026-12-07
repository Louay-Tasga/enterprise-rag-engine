"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  ArrowUp,
  BookOpen,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Database,
  Download,
  FileText,
  Folder,
  Layers,
  Loader2,
  LogOut,
  Menu,
  MessageSquare,
  Monitor,
  Moon,
  PanelLeftClose,
  Plus,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Square,
  Sun,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  Upload,
  Users,
  Wrench,
  X,
} from "lucide-react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Button, Modal } from "./ui";
import {
  request,
  readEvents,
  safeExternal,
  type Boot,
  type ChatMessage,
  type Doc,
  type KB,
  type Source,
} from "./api";

type Tab = "chat" | "documents" | "knowledge" | "settings" | "analytics";
type Health = {
  ready: boolean;
  generation: boolean;
  embedding: boolean;
  model: string;
  embedding_model: string;
};
const icons = [Wrench, SlidersHorizontal, RefreshCw, Layers, Users, FileText];
const promptLabels = [
  "Plan maintenance",
  "Compare equipment",
  "Understand changes",
  "Track projects",
  "Onboard your team",
  "Find the right supplier",
];

export function Workspace({ mode }: { mode: "demo" | "private" }) {
  const [boot, setBoot] = useState<Boot | null>(null),
    [health, setHealth] = useState<Health | null>(null),
    [tab, setTab] = useState<Tab>("chat");
  const [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [loading, setLoading] = useState(true),
    [loginNeeded, setLoginNeeded] = useState(false);
  const [docs, setDocs] = useState<Doc[]>([]),
    [history, setHistory] = useState<{ id: string; title: string }[]>([]),
    [messages, setMessages] = useState<ChatMessage[]>([]);
  const [cid, setCid] = useState<string | null>(null),
    [kb, setKb] = useState(""),
    [question, setQuestion] = useState(""),
    [busy, setBusy] = useState(false),
    [stage, setStage] = useState("");
  const [sources, setSources] = useState<Source[]>([]),
    [selected, setSelected] = useState<Source | null>(null),
    [preview, setPreview] = useState<Doc | null>(null);
  const [collapsed, setCollapsed] = useState(false),
    [dark, setDark] = useState(false),
    [mobileSources, setMobileSources] = useState(false),
    [deleteDoc, setDeleteDoc] = useState<Doc | null>(null);
  const controller = useRef<AbortController | null>(null),
    end = useRef<HTMLDivElement>(null),
    initialization = useRef<Promise<void> | null>(null);
  const api = useCallback(
    <T,>(path: string, options: RequestInit = {}) =>
      request<T>(path, mode, boot?.csrf || "", options),
    [mode, boot?.csrf],
  );
  const refresh = useCallback(async () => {
    const data = await request<Boot>("/bootstrap", mode);
    setBoot(data);
    const [d, h, svc] = await Promise.all([
      request<Doc[]>("/documents", mode),
      request<{ id: string; title: string }[]>("/conversations", mode),
      request<Health>("/health", mode),
    ]);
    setDocs(d);
    setHistory(h);
    setHealth(svc);
  }, [mode]);
  useEffect(() => {
    let alive = true;
    if (!initialization.current)
      initialization.current = (async () => {
        if (mode === "demo")
          await request("/auth/demo", mode, "", { method: "POST" });
        await refresh();
      })();
    initialization.current
      .catch((e) => {
        if (alive) {
          if (mode === "private") setLoginNeeded(true);
          else setError((e as Error).message);
        }
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
      controller.current?.abort();
    };
  }, [mode, refresh]);
  useEffect(() => {
    setDark(localStorage.getItem("meridian-theme") === "dark");
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    localStorage.setItem("meridian-theme", dark ? "dark" : "light");
  }, [dark]);
  useEffect(() => {
    if (!boot) return;
    const timer = setInterval(() => {
      request<Doc[]>("/documents", mode)
        .then(setDocs)
        .catch(() => {});
      request<Health>("/health", mode)
        .then(setHealth)
        .catch(() => {});
    }, 8000);
    return () => clearInterval(timer);
  }, [boot, mode]);
  useEffect(() => {
    end.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, stage]);
  const admin = boot?.role === "administrator" && !boot.demo;
  const fail = (e: unknown) =>
    setError(
      e instanceof Error
        ? e.message
        : "Something went wrong. Please try again.",
    );
  const action = async (fn: () => Promise<unknown>) => {
    setError("");
    try {
      await fn();
    } catch (e) {
      fail(e);
    }
  };
  function newChat() {
    if (busy) return;
    setTab("chat");
    setCid(null);
    setMessages([]);
    setSources([]);
    setSelected(null);
    setError("");
  }
  async function openChat(id: string) {
    if (busy) return;
    await action(async () => {
      const items = await api<ChatMessage[]>("/conversations/" + id);
      setCid(id);
      setMessages(items);
      setSources(
        items.filter((m) => m.role === "assistant").at(-1)?.sources || [],
      );
      setSelected(null);
      setTab("chat");
    });
  }
  async function send(text = question) {
    if (!text.trim() || busy || !boot) return;
    setError("");
    setQuestion("");
    setTab("chat");
    setBusy(true);
    setStage("Finding relevant sources");
    setSources([]);
    setSelected(null);
    setMessages((m) => [
      ...m,
      { role: "user", content: text },
      { role: "assistant", content: "", sources: [] },
    ]);
    const abort = new AbortController();
    controller.current = abort;
    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        signal: abort.signal,
        headers: {
          "content-type": "application/json",
          "x-workspace-mode": mode,
          "x-csrf-token": boot.csrf,
        },
        body: JSON.stringify({
          question: text,
          conversation_id: cid,
          kb_id: kb || null,
        }),
      });
      if (!response.ok) {
        const err = await response.json();
        throw new Error(err.detail || "Request failed.");
      }
      await readEvents(response, (kind, data) => {
        if (kind === "conversation") setCid((data as { id: string }).id);
        if (kind === "sources") {
          const s = data as Source[];
          setSources(s);
          setStage("Reading sources and checking citations");
          setMessages((m) =>
            m.map((v, i) => (i === m.length - 1 ? { ...v, sources: s } : v)),
          );
        }
        if (kind === "token") {
          setStage("Writing a grounded answer");
          setMessages((m) =>
            m.map((v, i) =>
              i === m.length - 1
                ? { ...v, content: v.content + String(data) }
                : v,
            ),
          );
        }
        if (kind === "done") {
          setMessages((m) =>
            m.map((v, i) =>
              i === m.length - 1
                ? { ...v, id: (data as { message_id: string }).message_id }
                : v,
            ),
          );
        }
        if (kind === "error")
          throw new Error((data as { detail: string }).detail);
      });
    } catch (e) {
      if ((e as Error).name === "AbortError")
        setNotice("Generation stopped. Partial text is not saved.");
      else fail(e);
    } finally {
      setBusy(false);
      setStage("");
      controller.current = null;
      await refresh().catch(() => {});
    }
  }
  function cite(id: string, messageSources: Source[]) {
    const source = messageSources.find((s) => s.id === id);
    if (source) {
      setSources(messageSources);
      setSelected(source);
      setMobileSources(true);
    }
  }
  async function copy(text: string) {
    await action(async () => {
      await navigator.clipboard.writeText(text);
      setNotice("Answer copied.");
    });
  }
  const indexed = docs.filter((d) => d.status === "indexed").length;
  const booking = safeExternal(boot?.booking_url || "");
  const config = boot?.workspace.config;
  if (loading)
    return (
      <div className="loading-screen">
        <div className="brand-symbol">
          m<span>·</span>
        </div>
        <Loader2 className="spin" size={22} />
        <p>Opening your workspace…</p>
      </div>
    );
  if (loginNeeded)
    return (
      <Login
        mode={mode}
        onLogin={async () => {
          await refresh();
          setLoginNeeded(false);
        }}
      />
    );
  if (!boot)
    return (
      <div className="loading-screen">
        <h1>Workspace unavailable</h1>
        <p>{error}</p>
        <Button onClick={() => location.reload()}>Try again</Button>
        <p className="muted">
          Initialize the local services using the setup guide.
        </p>
      </div>
    );
  return (
    <div
      className={`shell ${collapsed ? "collapsed" : ""}`}
      style={
        { "--brand-accent": config?.accent_color || "#26735c" } as React.CSSProperties
      }
    >
      <aside className="sidebar">
        <a
          className="brand"
          href={mode === "demo" ? "/demo" : "/app"}
          aria-label="Meridian home"
        >
          {config?.logo_url?.startsWith("/") &&
          !config.logo_url.startsWith("//") ? (
            <img
              className="company-logo"
              src={config.logo_url}
              alt={boot.workspace.name}
            />
          ) : (
            <>
              <div className="brand-symbol">
                m<span>·</span>
              </div>
              <span className="brand-word">
                {boot.demo ? "meridian" : boot.workspace.name}
                <span>DOCUMENT INTELLIGENCE</span>
              </span>
            </>
          )}
        </a>
        <button
          className="workspace-switch"
          onClick={() =>
            setNotice(
              `You are in ${boot.workspace.name}. Client deployments use their own workspace ID at sign-in.`,
            )
          }
        >
          <div className="workspace-monogram">
            {boot.workspace.name
              .split(" ")
              .map((w) => w[0])
              .slice(0, 2)
              .join("")}
          </div>
          <span>
            {boot.workspace.name}
            <small>
              {boot.demo ? "Demonstration workspace" : "Private workspace"}
            </small>
          </span>
          <ChevronDown size={15} />
        </button>
        <Button className="new-chat" onClick={newChat} disabled={busy}>
          <Plus size={18} />
          <span>New conversation</span>
          <kbd>＋</kbd>
        </Button>
        <nav aria-label="Main navigation">
          {(
            [
              ["chat", MessageSquare, "Assistant"],
              ["knowledge", BookOpen, "Knowledge bases"],
              ["documents", FileText, "Documents"],
              ...(admin ? [["analytics", Activity, "Overview"]] : []),
            ] as const
          ).map(([id, Icon, label]) => (
            <button
              key={id as string}
              className={`nav-item ${tab === id ? "active" : ""}`}
              onClick={() => setTab(id as Tab)}
            >
              <Icon size={18} />
              <span>{String(label)}</span>
              {id === "documents" && <small>{docs.length}</small>}
            </button>
          ))}
        </nav>
        <div className="history">
          <div className="eyebrow">RECENT CONVERSATIONS</div>
          {history.length ? (
            history.slice(0, 12).map((h) => (
              <button
                disabled={busy}
                className={`history-item ${cid === h.id ? "current" : ""}`}
                key={h.id}
                onClick={() => openChat(h.id)}
              >
                <MessageSquare size={14} />
                <span>{h.title}</span>
              </button>
            ))
          ) : (
            <p className="history-empty">
              Your conversations will appear here.
            </p>
          )}
        </div>
        <div className="sidebar-bottom">
          <div className="privacy-note">
            <ShieldCheck size={18} />
            <div>
              Knowledge stays yours
              <small>Local models. Traceable sources.</small>
            </div>
          </div>
          <button
            className={`nav-item ${tab === "settings" ? "active" : ""}`}
            onClick={() => setTab("settings")}
          >
            <Settings size={18} />
            <span>Settings</span>
          </button>
          <div className="profile">
            <div className="avatar">
              {boot.demo ? "DV" : boot.email.slice(0, 2).toUpperCase()}
            </div>
            <div>
              <strong>{boot.demo ? "Demo visitor" : boot.email}</strong>
              <small>{boot.demo ? "Explore Meridian" : boot.role}</small>
            </div>
            <button
              className="icon-button"
              aria-label={dark ? "Use light theme" : "Use dark theme"}
              onClick={() => setDark(!dark)}
            >
              {dark ? <Sun size={18} /> : <Moon size={18} />}
            </button>
          </div>
        </div>
      </aside>
      <section className="workspace-main">
        {boot.demo && (
          <div className="demo-banner">
            <span>
              <span className="demo-label">LIVE DEMO</span> A fictional company.
              Real document intelligence.
            </span>
            {booking ? (
              <a href={booking} target="_blank" rel="noreferrer">
                Book a personalized demo
              </a>
            ) : (
              <button
                onClick={() =>
                  setNotice(
                    "Booking is not configured for this local build. Set RAG_BOOKING_URL to enable scheduling.",
                  )
                }
              >
                Book a personalized demo
              </button>
            )}
          </div>
        )}
        <header className="topbar">
          <div className="topbar-left">
            <button
              className="icon-button"
              onClick={() => setCollapsed(!collapsed)}
              aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            >
              {collapsed ? <Menu size={19} /> : <PanelLeftClose size={19} />}
            </button>
            <span className="breadcrumb">Workspace</span>
            <span className="slash">/</span>
            <strong>
              {tab === "chat"
                ? history.find((h) => h.id === cid)?.title || "Assistant"
                : tab === "knowledge"
                  ? "Knowledge bases"
                  : tab === "analytics"
                    ? "Overview"
                    : tab[0].toUpperCase() + tab.slice(1)}
            </strong>
          </div>
          <div className="topbar-right">
            <span className={`service-state ${health?.ready ? "ready" : ""}`}>
              <span />
              {health?.ready ? "Local AI connected" : "Local AI unavailable"}
            </span>
            <button
              className="icon-button sources-toggle"
              onClick={() => setMobileSources(!mobileSources)}
              aria-label="Toggle sources"
            >
              <BookOpen size={19} />
            </button>
          </div>
        </header>
        {error && (
          <div className="alert error" role="alert">
            {error}
            <button aria-label="Dismiss error" onClick={() => setError("")}>
              <X size={16} />
            </button>
          </div>
        )}
        {notice && (
          <div className="alert notice" role="status">
            {notice}
            <button
              aria-label="Dismiss notification"
              onClick={() => setNotice("")}
            >
              <X size={16} />
            </button>
          </div>
        )}
        {tab === "chat" ? (
          <div className="chat-layout">
            <main className="chat-main">
              <div className="conversation-toolbar">
                <div>
                  <span className="tiny-mark">
                    <Layers size={15} />
                  </span>
                  <select
                    aria-label="Knowledge base"
                    value={kb}
                    onChange={(e) => setKb(e.target.value)}
                    disabled={busy}
                  >
                    <option value="">Company-wide knowledge</option>
                    {boot.knowledge_bases.map((k) => (
                      <option key={k.id} value={k.id}>
                        {k.name}
                      </option>
                    ))}
                  </select>
                </div>
                <span className="indexed-label">
                  {indexed} documents indexed
                </span>
              </div>
              <div className="conversation-scroll">
                {!messages.length ? (
                  <div className="welcome">
                    <div className="welcome-emblem">
                      <Layers size={29} strokeWidth={1.35} />
                    </div>
                    <div className="eyebrow">
                      YOUR PRIVATE KNOWLEDGE ASSISTANT
                    </div>
                    <h1>
                      {config?.welcome_message ||
                        "Your team's knowledge,<br/>within reach."}
                    </h1>
                    <p>
                      Ask a question. Find a clear answer.
                      <br />
                      Get back to work—with the sources to back it up.
                    </p>
                    <div className="suggestion-grid">
                      {(config?.suggested_questions || [])
                        .slice(0, 6)
                        .map((q, i) => {
                          const Icon = icons[i % icons.length];
                          return (
                            <button
                              className="suggestion"
                              key={q}
                              onClick={() => send(q)}
                              disabled={busy || !health?.ready}
                            >
                              <Icon size={19} />
                              <strong>{promptLabels[i]}</strong>
                              <span>{q}</span>
                            </button>
                          );
                        })}
                    </div>
                    <div className="welcome-foot">
                      <ShieldCheck size={14} />
                      Answers grounded in your documents, with verifiable
                      citations.
                    </div>
                  </div>
                ) : (
                  <div className="messages">
                    {messages.map((m, i) => (
                      <article key={m.id || i} className={`message ${m.role}`}>
                        <div
                          className={`message-avatar ${m.role === "assistant" ? "assistant-avatar" : ""}`}
                        >
                          {m.role === "assistant" ? (
                            <Layers size={18} />
                          ) : boot.demo ? (
                            "Y"
                          ) : (
                            boot.email[0].toUpperCase()
                          )}
                        </div>
                        <div className="message-body">
                          <div className="message-label">
                            {m.role === "assistant"
                              ? config?.assistant_name || "Meridian assistant"
                              : "You"}
                            {m.role === "assistant" && (
                              <span>GROUNDED IN YOUR DOCUMENTS</span>
                            )}
                          </div>
                          {m.content ? (
                            <div className="markdown">
                              <Markdown
                                remarkPlugins={[remarkGfm]}
                                components={{
                                  a: ({ href, children }) =>
                                    href?.startsWith("#source-") ? (
                                      <button
                                        className="citation"
                                        onClick={() =>
                                          cite(href.slice(8), m.sources || [])
                                        }
                                      >
                                        {children}
                                      </button>
                                    ) : (
                                      <span>{children}</span>
                                    ),
                                  img: () => null,
                                }}
                              >
                                {m.content.replace(
                                  /\[(S\d+)\]/g,
                                  "[$1](#source-$1)",
                                )}
                              </Markdown>
                            </div>
                          ) : busy && i === messages.length - 1 ? (
                            <div className="thinking">
                              <Loader2 size={16} className="spin" />
                              {stage}
                            </div>
                          ) : (
                            <p className="muted">
                              No answer was saved. Try the question again.
                            </p>
                          )}
                          {m.role === "assistant" && m.content && !busy && (
                            <div className="message-actions">
                              <button
                                aria-label="Copy answer"
                                onClick={() => copy(m.content)}
                              >
                                <Copy size={15} />
                              </button>
                              {m.id && (
                                <>
                                  <button
                                    className={m.feedback === 1 ? "chosen" : ""}
                                    aria-label="Helpful answer"
                                    onClick={() =>
                                      action(async () => {
                                        await api(
                                          "/messages/" + m.id + "/feedback",
                                          {
                                            method: "POST",
                                            body: JSON.stringify({ value: 1 }),
                                          },
                                        );
                                        setMessages((prev) =>
                                          prev.map((x) =>
                                            x.id === m.id
                                              ? { ...x, feedback: 1 }
                                              : x,
                                          ),
                                        );
                                      })
                                    }
                                  >
                                    <ThumbsUp size={15} />
                                  </button>
                                  <button
                                    className={
                                      m.feedback === -1 ? "chosen" : ""
                                    }
                                    aria-label="Unhelpful answer"
                                    onClick={() =>
                                      action(async () => {
                                        await api(
                                          "/messages/" + m.id + "/feedback",
                                          {
                                            method: "POST",
                                            body: JSON.stringify({ value: -1 }),
                                          },
                                        );
                                        setMessages((prev) =>
                                          prev.map((x) =>
                                            x.id === m.id
                                              ? { ...x, feedback: -1 }
                                              : x,
                                          ),
                                        );
                                      })
                                    }
                                  >
                                    <ThumbsDown size={15} />
                                  </button>
                                </>
                              )}
                              <button
                                onClick={() => {
                                  setSources(m.sources || []);
                                  setMobileSources(true);
                                }}
                              >
                                <BookOpen size={15} />
                                {m.sources?.length || 0} sources
                              </button>
                            </div>
                          )}
                        </div>
                      </article>
                    ))}
                    {!busy && messages.at(-1)?.content && (
                      <div className="follow-ups">
                        <button
                          onClick={() =>
                            send(
                              "What changed between versions 2.1 and 3.0 of the maintenance policy?",
                            )
                          }
                        >
                          Compare policy versions
                        </button>
                        <button
                          onClick={() =>
                            send(
                              "What training is required for new maintenance technicians?",
                            )
                          }
                        >
                          Explore training requirements
                        </button>
                        <button
                          onClick={() =>
                            send(
                              messages.filter((m) => m.role === "user").at(-1)
                                ?.content,
                            )
                          }
                        >
                          <RefreshCw size={13} />
                          Regenerate
                        </button>
                      </div>
                    )}
                    <div ref={end} />
                  </div>
                )}
              </div>
              <div className="composer-wrap">
                <form
                  className="composer"
                  onSubmit={(e) => {
                    e.preventDefault();
                    send();
                  }}
                >
                  <textarea
                    aria-label="Ask a question"
                    placeholder="Ask anything about your company’s documents…"
                    value={question}
                    maxLength={2000}
                    rows={2}
                    onChange={(e) => setQuestion(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        send();
                      }
                    }}
                  />
                  <div className="composer-bottom">
                    <span>
                      <Database size={14} />
                      {health?.model || "Local model"}
                      <span className="composer-divider" />
                      Private by design
                    </span>
                    {busy ? (
                      <button
                        type="button"
                        className="send-button"
                        onClick={() => controller.current?.abort()}
                        aria-label="Stop generation"
                      >
                        <Square size={15} />
                      </button>
                    ) : (
                      <button
                        className="send-button"
                        type="submit"
                        aria-label="Send question"
                        disabled={
                          !question.trim() ||
                          !health?.ready ||
                          (boot.demo && boot.questions_remaining === 0)
                        }
                      >
                        <ArrowUp size={19} />
                      </button>
                    )}
                  </div>
                </form>
                <div className="composer-caption">
                  <span>
                    {boot.demo
                      ? "Synthetic demonstration material. Not for real equipment operation."
                      : "AI can make mistakes. Verify important information against the source."}
                  </span>
                  {boot.demo && (
                    <span>{boot.questions_remaining} questions remaining</span>
                  )}
                </div>
              </div>
            </main>
            <aside
              className={`sources-panel ${mobileSources ? "mobile-open" : ""}`}
            >
              <div className="sources-heading">
                <div>
                  <BookOpen size={18} />
                  <strong>Sources</strong>
                  {sources.length > 0 && (
                    <span className="count">{sources.length}</span>
                  )}
                </div>
                <button
                  className="icon-button mobile-close"
                  onClick={() => setMobileSources(false)}
                  aria-label="Close sources"
                >
                  <X size={18} />
                </button>
              </div>
              {sources.length ? (
                <div className="source-list">
                  <p className="muted">The evidence behind your answer.</p>
                  {sources.map((s) => (
                    <button
                      key={s.id}
                      className={`source-card ${selected?.id === s.id ? "selected" : ""}`}
                      onClick={() => setSelected(s)}
                    >
                      <div className="source-card-top">
                        <span className="source-number">{s.id}</span>
                        <span>{s.category}</span>
                      </div>
                      <strong>{s.title}</strong>
                      <p>{s.excerpt.slice(0, 160)}…</p>
                      <small>
                        {s.page ? `Page ${s.page}` : s.section} · v{s.version}
                      </small>
                    </button>
                  ))}
                  {selected && (
                    <div className="source-excerpt">
                      <div className="eyebrow">
                        SELECTED PASSAGE · {selected.id}
                      </div>
                      <h3>{selected.title}</h3>
                      <p>{selected.excerpt}</p>
                      <Button
                        onClick={() => {
                          const d = docs.find(
                            (d) => d.id === selected.document_id,
                          );
                          if (d) setPreview(d);
                        }}
                      >
                        <FileText size={15} />
                        Open document
                        {selected.page ? ` · page ${selected.page}` : ""}
                      </Button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="source-empty">
                  <div className="source-stack">
                    <FileText size={30} strokeWidth={1.2} />
                  </div>
                  <h3>Every answer has a source.</h3>
                  <p>
                    Ask a question to see the documents, sections, and passages
                    behind your answer.
                  </p>
                  <div className="source-example">
                    <span />
                    <span />
                    <span />
                    <small>
                      <ShieldCheck size={13} />
                      Traceable. Verifiable. Yours.
                    </small>
                  </div>
                </div>
              )}
              <div className="sources-footer">
                <ShieldCheck size={15} />
                <span>
                  Source references are checked
                  <br />
                  before each paragraph is shown.
                </span>
              </div>
            </aside>
          </div>
        ) : (
          <main className="content-page">
            {tab === "documents" ? (
              <Documents
                docs={docs}
                kbs={boot.knowledge_bases}
                admin={!!admin}
                api={api}
                refresh={refresh}
                fail={fail}
                onPreview={setPreview}
                onDelete={setDeleteDoc}
              />
            ) : tab === "knowledge" ? (
              <Knowledge
                docs={docs}
                kbs={boot.knowledge_bases}
                admin={!!admin}
                api={api}
                refresh={refresh}
                fail={fail}
                onQuery={(id) => {
                  setKb(id);
                  newChat();
                }}
              />
            ) : tab === "settings" ? (
              <WorkspaceSettings
                boot={boot}
                health={health}
                api={api}
                refresh={refresh}
                fail={fail}
                logout={async () => {
                  await api("/auth/logout", { method: "POST" });
                  setLoginNeeded(true);
                  setBoot(null);
                }}
              />
            ) : (
              <Analytics api={api} fail={fail} />
            )}
          </main>
        )}
      </section>
      <Modal
        title="Delete document?"
        description="This permanently removes the source file and its indexed chunks. Prior answers using it will become unavailable."
        open={!!deleteDoc}
        onClose={() => setDeleteDoc(null)}
      >
        <p>{deleteDoc?.title}</p>
        <div className="modal-actions">
          <Button onClick={() => setDeleteDoc(null)}>Cancel</Button>
          <Button
            className="danger"
            onClick={() =>
              action(async () => {
                await api("/documents/" + deleteDoc?.id, { method: "DELETE" });
                setDeleteDoc(null);
                await refresh();
              })
            }
          >
            Delete document
          </Button>
        </div>
      </Modal>
      {preview && (
        <DocumentPreview
          doc={preview}
          page={selected?.document_id === preview.id ? selected.page : null}
          mode={mode}
          api={api}
          onClose={() => setPreview(null)}
        />
      )}
    </div>
  );
}

type Api = <T>(path: string, options?: RequestInit) => Promise<T>;
function Login({
  mode,
  onLogin,
}: {
  mode: string;
  onLogin: () => Promise<void>;
}) {
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  return (
    <div className="login-page">
      <a href="/demo" className="brand">
        <div className="brand-symbol">
          m<span>·</span>
        </div>
        <span className="brand-word">meridian</span>
      </a>
      <form
        className="login-card"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError("");
          const f = new FormData(e.currentTarget);
          try {
            await request("/auth/login", mode, "", {
              method: "POST",
              body: JSON.stringify(Object.fromEntries(f)),
            });
            await onLogin();
          } catch (e) {
            setError((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <ShieldCheck size={28} />
        <h1>Your private workspace.</h1>
        <p>Sign in to your company’s document intelligence platform.</p>
        <label>
          Workspace ID
          <input
            name="workspace"
            placeholder="acme"
            required
            autoComplete="organization"
          />
        </label>
        <label>
          Email address
          <input name="email" type="email" required autoComplete="username" />
        </label>
        <label>
          Password
          <input
            name="password"
            type="password"
            required
            autoComplete="current-password"
          />
        </label>
        {error && (
          <p role="alert" className="error-text">
            {error}
          </p>
        )}
        <Button className="primary" disabled={busy}>
          {busy ? "Signing in…" : "Sign in"}
        </Button>
        <a href="/demo">Try the live demo</a>
      </form>
      <small>Access is provisioned by your workspace administrator.</small>
    </div>
  );
}

function Documents({
  docs,
  kbs,
  admin,
  api,
  refresh,
  fail,
  onPreview,
  onDelete,
}: {
  docs: Doc[];
  kbs: KB[];
  admin: boolean;
  api: Api;
  refresh: () => Promise<void>;
  fail: (e: unknown) => void;
  onPreview: (d: Doc) => void;
  onDelete: (d: Doc) => void;
}) {
  const [search, setSearch] = useState(""),
    [category, setCategory] = useState(""),
    [type, setType] = useState(""),
    [uploading, setUploading] = useState(false),
    [destination, setDestination] = useState(kbs[0]?.id || "");
  const input = useRef<HTMLInputElement>(null);
  async function upload(files: FileList | null) {
    if (!files || !admin) return;
    setUploading(true);
    try {
      for (const file of Array.from(files)) {
        const form = new FormData();
        form.set("file", file);
        form.set("kb_id", destination);
        form.set(
          "category",
          kbs.find((k) => k.id === destination)?.name || "General",
        );
        await api("/documents", { method: "POST", body: form });
      }
      await refresh();
    } catch (e) {
      fail(e);
    } finally {
      setUploading(false);
      if (input.current) input.current.value = "";
    }
  }
  const filtered = docs.filter(
    (d) =>
      (d.title + " " + d.identifier)
        .toLowerCase()
        .includes(search.toLowerCase()) &&
      (!category || d.category === category) &&
      (!type || d.filename.endsWith(type)),
  );
  return (
    <>
      <div className="page-heading">
        <div className="eyebrow">YOUR SOURCE OF TRUTH</div>
        <div>
          <h1>Documents</h1>
          {admin && (
            <Button
              className="primary"
              onClick={() => input.current?.click()}
              disabled={uploading || !destination}
            >
              <Upload size={16} />
              {uploading ? "Uploading…" : "Upload documents"}
            </Button>
          )}
        </div>
        <p>A clear view of the knowledge behind every answer.</p>
      </div>
      {admin ? (
        <div
          className="upload-zone"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            upload(e.dataTransfer.files);
          }}
        >
          <Upload size={22} />
          <div>
            <strong>
              Drop documents here, or{" "}
              <button
                className="text-button"
                onClick={() => input.current?.click()}
              >
                browse files
              </button>
            </strong>
            <p>PDF, DOCX, TXT, Markdown, CSV, XLSX · up to 15 MB</p>
          </div>
          <select
            aria-label="Upload knowledge base"
            value={destination}
            onChange={(e) => setDestination(e.target.value)}
          >
            {kbs.map((k) => (
              <option value={k.id} key={k.id}>
                {k.name}
              </option>
            ))}
          </select>
          <input
            ref={input}
            type="file"
            multiple
            hidden
            accept=".pdf,.docx,.txt,.md,.csv,.xlsx"
            onChange={(e) => upload(e.target.files)}
          />
        </div>
      ) : (
        <div className="info-strip">
          <ShieldCheck size={16} />
          This demonstration library is read-only. Uploads are available in an
          authenticated administrator workspace.
        </div>
      )}
      <div className="filters">
        <label className="search-field">
          <Search size={17} />
          <input
            aria-label="Search documents"
            placeholder="Search documents…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <select
          aria-label="Category filter"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
        >
          <option value="">All categories</option>
          {Array.from(new Set(docs.map((d) => d.category)))
            .sort()
            .map((c) => (
              <option key={c}>{c}</option>
            ))}
        </select>
        <select
          aria-label="File type filter"
          value={type}
          onChange={(e) => setType(e.target.value)}
        >
          <option value="">All file types</option>
          {Array.from(
            new Set(docs.map((d) => "." + d.filename.split(".").at(-1))),
          ).map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
        <span className="muted">{filtered.length} documents</span>
      </div>
      <div className="table-wrap">
        <table className="documents-table">
          <thead>
            <tr>
              <th>Document name</th>
              <th>Category</th>
              <th>Status</th>
              <th>Added</th>
              <th>Size</th>
              <th>
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((d) => (
              <tr key={d.id}>
                <td>
                  <button
                    className="document-name"
                    onClick={() => onPreview(d)}
                  >
                    <div className="file-icon">
                      <FileText size={19} />
                    </div>
                    <span>
                      <strong>{d.title}</strong>
                      <small>
                        {d.identifier ||
                          d.filename.split(".").at(-1)?.toUpperCase()}{" "}
                        · Version {d.version}
                      </small>
                    </span>
                  </button>
                </td>
                <td>
                  <span className="category-tag">{d.category}</span>
                </td>
                <td>
                  <span className={`status ${d.status}`}>
                    {d.status === "indexed" ? (
                      <Check size={12} />
                    ) : d.status === "processing" ? (
                      <Loader2 className="spin" size={12} />
                    ) : null}
                    {d.status}
                    {d.status === "processing" ? ` ${d.progress}%` : ""}
                  </span>
                  {d.error && <small className="error-text">{d.error}</small>}
                </td>
                <td>
                  {new Date(d.created * 1000).toLocaleDateString("en-US", {
                    month: "short",
                    day: "numeric",
                  })}
                </td>
                <td>{(d.size / 1024).toFixed(1)} KB</td>
                <td>
                  {admin && (
                    <div className="row-actions">
                      <button
                        className="icon-button"
                        title="Re-index document"
                        aria-label={`Re-index ${d.title}`}
                        disabled={["processing", "uploaded"].includes(d.status)}
                        onClick={async () => {
                          try {
                            await api("/documents/" + d.id + "/reindex", {
                              method: "POST",
                            });
                            await refresh();
                          } catch (e) {
                            fail(e);
                          }
                        }}
                      >
                        <RefreshCw size={15} />
                      </button>
                      <button
                        className="icon-button"
                        title="Move to knowledge base"
                        aria-label={`Move ${d.title}`}
                        onClick={async () => {
                          const name = window.prompt(
                            "Enter destination knowledge base name:\n" +
                              kbs.map((k) => k.name).join(", "),
                          );
                          if (!name) return;
                          const k = kbs.find(
                            (k) => k.name.toLowerCase() === name.toLowerCase(),
                          );
                          if (!k) {
                            fail(new Error("Knowledge base not found."));
                            return;
                          }
                          try {
                            await api("/documents/" + d.id, {
                              method: "PATCH",
                              body: JSON.stringify({ kb_id: k.id }),
                            });
                            await refresh();
                          } catch (e) {
                            fail(e);
                          }
                        }}
                      >
                        <Folder size={15} />
                      </button>
                      <button
                        className="icon-button"
                        aria-label={`Delete ${d.title}`}
                        onClick={() => onDelete(d)}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!filtered.length && (
          <div className="empty-state">
            <FileText size={28} />
            <h3>No documents found</h3>
            <p>
              {docs.length
                ? "Try a different search or filter."
                : "Upload your first document to get started."}
            </p>
          </div>
        )}
      </div>
    </>
  );
}

function Knowledge({
  docs,
  kbs,
  admin,
  api,
  refresh,
  fail,
  onQuery,
}: {
  docs: Doc[];
  kbs: KB[];
  admin: boolean;
  api: Api;
  refresh: () => Promise<void>;
  fail: (e: unknown) => void;
  onQuery: (id: string) => void;
}) {
  const [editing, setEditing] = useState<KB | null>(null),
    [open, setOpen] = useState(false);
  return (
    <>
      <div className="page-heading">
        <div className="eyebrow">ORGANIZED FOR YOUR TEAM</div>
        <div>
          <h1>Knowledge bases</h1>
          {admin && (
            <Button
              className="primary"
              onClick={() => {
                setEditing(null);
                setOpen(true);
              }}
            >
              <Plus size={16} />
              Create knowledge base
            </Button>
          )}
        </div>
        <p>Give every question the right context.</p>
      </div>
      <div className="knowledge-grid">
        {kbs.map((k) => {
          const items = docs.filter((d) => d.kb_id === k.id);
          return (
            <article className="knowledge-card" key={k.id}>
              <div className="knowledge-icon">
                <Folder size={23} />
              </div>
              <h2>{k.name}</h2>
              <p>
                {items.length} documents ·{" "}
                {items.filter((d) => d.status === "indexed").length} indexed
              </p>
              <div className="knowledge-roles">
                <ShieldCheck size={14} />
                {k.roles.filter((r) => r !== "administrator").join(" · ") ||
                  "Administrators only"}
              </div>
              <div className="knowledge-actions">
                <Button onClick={() => onQuery(k.id)}>
                  <MessageSquare size={15} />
                  Ask this knowledge base
                </Button>
                {admin && (
                  <button
                    className="icon-button"
                    aria-label={`Manage ${k.name}`}
                    onClick={() => {
                      setEditing(k);
                      setOpen(true);
                    }}
                  >
                    <Settings size={17} />
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>
      {!kbs.length && (
        <div className="empty-state">
          No knowledge bases are available for your account.
        </div>
      )}
      <Modal
        title={editing ? "Manage knowledge base" : "Create knowledge base"}
        open={open}
        onClose={() => setOpen(false)}
      >
        <form
          className="form-stack"
          key={editing?.id || "new"}
          onSubmit={async (e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            try {
              await api(
                "/knowledge-bases" + (editing ? "/" + editing.id : ""),
                {
                  method: editing ? "PATCH" : "POST",
                  body: JSON.stringify({
                    name: f.get("name"),
                    roles: ["administrator", ...f.getAll("roles")],
                    archived: f.get("archived") === "on",
                  }),
                },
              );
              setOpen(false);
              await refresh();
            } catch (e) {
              fail(e);
            }
          }}
        >
          <label>
            Name
            <input
              name="name"
              defaultValue={editing?.name || ""}
              maxLength={80}
              required
            />
          </label>
          <fieldset>
            <legend>Who can access this knowledge base?</legend>
            {["employee", "viewer"].map((r) => (
              <label className="checkbox-label" key={r}>
                <input
                  type="checkbox"
                  name="roles"
                  value={r}
                  defaultChecked={!editing || editing.roles.includes(r)}
                />
                {r}
              </label>
            ))}
          </fieldset>
          {editing && (
            <label className="checkbox-label">
              <input type="checkbox" name="archived" />
              Archive and remove from retrieval
            </label>
          )}
          <Button className="primary">Save knowledge base</Button>
        </form>
      </Modal>
    </>
  );
}

function DocumentPreview({
  doc,
  page,
  mode,
  api,
  onClose,
}: {
  doc: Doc;
  page: number | null;
  mode: string;
  api: Api;
  onClose: () => void;
}) {
  const [chunks, setChunks] = useState<
      { id: string; text: string; page: number | null; section: string }[]
    >([]),
    [url, setUrl] = useState(""),
    [error, setError] = useState(""),
    [current, setCurrent] = useState(page || 1);
  useEffect(() => {
    let objectUrl = "",
      active = true;
    api<typeof chunks>("/documents/" + doc.id + "/preview")
      .then((v) => active && setChunks(v))
      .catch((e) => setError(e.message));
    fetch("/api/documents/" + doc.id + "/file", {
      headers: { "x-workspace-mode": mode },
    })
      .then(async (r) => {
        if (!r.ok) throw new Error("Source file is unavailable.");
        return r.blob();
      })
      .then((blob) => {
        objectUrl = URL.createObjectURL(blob);
        if (active) setUrl(objectUrl);
        else URL.revokeObjectURL(objectUrl);
      })
      .catch((e) => setError(e.message));
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [api, doc.id, mode]);
  return (
    <Modal
      title={doc.title}
      description={`${doc.category} · Version ${doc.version} · ${doc.identifier || doc.filename}`}
      open
      onClose={onClose}
    >
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
      <div className="preview-toolbar">
        <span>
          {doc.status === "indexed" ? "Indexed source document" : doc.status}
        </span>
        {url && (
          <a className="button" href={url} download={doc.filename}>
            <Download size={15} />
            Download original
          </a>
        )}
      </div>
      {doc.filename.endsWith(".pdf") && url ? (
        <>
          <div className="pdf-controls">
            <button
              className="icon-button"
              aria-label="Previous page"
              disabled={current <= 1}
              onClick={() => setCurrent((p) => p - 1)}
            >
              <ChevronLeft size={16} />
            </button>
            <label>
              Page{" "}
              <input
                type="number"
                min={1}
                value={current}
                onChange={(e) =>
                  setCurrent(Math.max(1, Number(e.target.value)))
                }
              />
            </label>
            <button
              className="icon-button"
              aria-label="Next page"
              onClick={() => setCurrent((p) => p + 1)}
            >
              <ChevronRight size={16} />
            </button>
          </div>
          <iframe
            className="pdf-viewer"
            title={doc.title}
            src={`${url}#page=${current}`}
          />
        </>
      ) : (
        <div className="document-preview">
          {chunks.length ? (
            chunks.map((c) => (
              <section key={c.id}>
                <div className="eyebrow">
                  {c.page ? `Page ${c.page}` : c.section}
                </div>
                <Markdown
                  remarkPlugins={[remarkGfm]}
                  components={{
                    img: () => null,
                    a: ({ children }) => <span>{children}</span>,
                  }}
                >
                  {c.text}
                </Markdown>
              </section>
            ))
          ) : (
            <div className="empty-state">
              {doc.error ||
                "A text preview is available after successful indexing. You can download the original file above."}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}

function WorkspaceSettings({
  boot,
  health,
  api,
  refresh,
  fail,
  logout,
}: {
  boot: Boot;
  health: Health | null;
  api: Api;
  refresh: () => Promise<void>;
  fail: (e: unknown) => void;
  logout: () => Promise<void>;
}) {
  const admin = boot.role === "administrator" && !boot.demo;
  const [users, setUsers] = useState<
      { id: string; email: string; role: string; active: boolean }[]
    >([]),
    [adding, setAdding] = useState(false),
    [saved, setSaved] = useState("");
  const [employees, setEmployees] = useState(20),
    [minutes, setMinutes] = useState(20),
    [cost, setCost] = useState(45),
    [savings, setSavings] = useState(25);
  const loadUsers = useCallback(
    () => api<typeof users>("/users").then(setUsers).catch(fail),
    [api, fail],
  );
  useEffect(() => {
    if (admin)
      api<typeof users>("/users")
        .then(setUsers)
        .catch(() => {});
  }, [admin, api]);
  return (
    <>
      <div className="page-heading">
        <div className="eyebrow">MAKE IT YOURS</div>
        <h1>Workspace settings</h1>
        <p>Branding, access, and local AI configuration.</p>
      </div>
      <div className="settings-grid">
        <section className="settings-card">
          <h2>
            <Layers size={19} />
            Workspace
          </h2>
          <form
            className="form-stack"
            onSubmit={async (e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              try {
                await api("/workspace", {
                  method: "PATCH",
                  body: JSON.stringify(Object.fromEntries(f)),
                });
                await refresh();
                setSaved("Workspace settings saved.");
              } catch (e) {
                fail(e);
              }
            }}
          >
            <label>
              Company name
              <input
                name="name"
                defaultValue={boot.workspace.name}
                disabled={!admin}
                required
              />
            </label>
            <label>
              Assistant name
              <input
                name="assistant_name"
                defaultValue={boot.workspace.config.assistant_name}
                disabled={!admin}
                required
              />
            </label>
            <label>
              Welcome message
              <input
                name="welcome_message"
                defaultValue={boot.workspace.config.welcome_message}
                disabled={!admin}
                required
                maxLength={200}
              />
            </label>
            <label>
              Accent color
              <input
                name="accent_color"
                type="color"
                defaultValue={boot.workspace.config.accent_color || "#26735c"}
                disabled={!admin}
              />
            </label>
            {admin && <Button className="primary">Save changes</Button>}
            {saved && <p role="status">{saved}</p>}
          </form>
        </section>
        <section className="settings-card">
          <h2>
            <Monitor size={19} />
            Local AI services
          </h2>
          <div className="setting-row">
            <span>
              Generation model<strong>{health?.model || "Unavailable"}</strong>
            </span>
            <span
              className={`status ${health?.generation ? "indexed" : "failed"}`}
            >
              {health?.generation ? "Available" : "Unavailable"}
            </span>
          </div>
          <div className="setting-row">
            <span>
              Embedding model
              <strong>{health?.embedding_model || "Unavailable"}</strong>
            </span>
            <span
              className={`status ${health?.embedding ? "indexed" : "failed"}`}
            >
              {health?.embedding ? "Available" : "Unavailable"}
            </span>
          </div>
          {health?.model.startsWith("llama") && (
            <p className="muted">Built with Llama.</p>
          )}
          <p className="muted">
            Models run on your local inference service. Model changes are
            managed by the deployment administrator and require re-indexing when
            the embedding model changes.
          </p>
          <div className="setting-row">
            <span>
              Workspace ID<strong>{boot.workspace.id}</strong>
            </span>
            <span className="category-tag">
              {boot.demo ? "Read-only demo" : "Private"}
            </span>
          </div>
          <p className="muted">
            {boot.demo
              ? "All company records in this workspace are synthetic."
              : "Your role: " + boot.role}
          </p>
          {!boot.demo && (
            <Button onClick={() => logout().catch(fail)}>
              <LogOut size={16} />
              Sign out
            </Button>
          )}
        </section>
      </div>
      {admin && (
        <section className="settings-card users-card">
          <div className="section-heading">
            <h2>
              <Users size={19} />
              People and access
            </h2>
            <Button onClick={() => setAdding(true)}>
              <Plus size={15} />
              Add user
            </Button>
          </div>
          {users.map((u) => (
            <div className="setting-row" key={u.id}>
              <span>
                {u.email}
                <small>
                  {u.role} · {u.active ? "Active" : "Disabled"}
                </small>
              </span>
              {u.email !== boot.email && (
                <div className="row-actions">
                  <select
                    aria-label={`Role for ${u.email}`}
                    value={u.role}
                    onChange={async (e) => {
                      try {
                        await api("/users/" + u.id, {
                          method: "PATCH",
                          body: JSON.stringify({
                            role: e.target.value,
                            active: u.active,
                          }),
                        });
                        await loadUsers();
                      } catch (e) {
                        fail(e);
                      }
                    }}
                  >
                    {["administrator", "employee", "viewer"].map((r) => (
                      <option key={r}>{r}</option>
                    ))}
                  </select>
                  <Button
                    onClick={async () => {
                      try {
                        await api("/users/" + u.id, {
                          method: "PATCH",
                          body: JSON.stringify({
                            role: u.role,
                            active: !u.active,
                          }),
                        });
                        await loadUsers();
                      } catch (e) {
                        fail(e);
                      }
                    }}
                  >
                    {u.active ? "Disable" : "Enable"}
                  </Button>
                </div>
              )}
            </div>
          ))}
        </section>
      )}
      {boot.workspace.config.features?.roi_calculator !== false && (
        <section className="settings-card roi-card">
          <h2>Estimate the value of easier access</h2>
          <p className="muted">
            Use your own assumptions. These are estimates, not measured or
            guaranteed savings.
          </p>
          <div className="roi-inputs">
            {(
              [
                ["Employees", employees, setEmployees],
                ["Search minutes / day", minutes, setMinutes],
                ["Hourly cost ($)", cost, setCost],
                ["Expected time saved (%)", savings, setSavings],
              ] as const
            ).map(([label, value, set]) => (
              <label key={label}>
                {label}
                <input
                  type="number"
                  min={0}
                  max={label.includes("%") ? 100 : 100000}
                  value={value}
                  onChange={(e) =>
                    set(
                      Math.max(
                        0,
                        Math.min(
                          label.includes("%") ? 100 : 100000,
                          Number(e.target.value),
                        ),
                      ),
                    )
                  }
                />
              </label>
            ))}
          </div>
          <div className="roi-result">
            <strong>
              {new Intl.NumberFormat("en-US", {
                style: "currency",
                currency: "USD",
                maximumFractionDigits: 0,
              }).format(
                ((((employees * minutes) / 60) * cost * savings) / 100) * 22,
              )}
            </strong>
            <span>estimated monthly time value · assumes 22 workdays</span>
          </div>
        </section>
      )}
      <Modal
        title="Add a workspace user"
        description="Share the initial password securely. Password reset is managed by the deployment administrator."
        open={adding}
        onClose={() => setAdding(false)}
      >
        <form
          className="form-stack"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await api("/users", {
                method: "POST",
                body: JSON.stringify(
                  Object.fromEntries(new FormData(e.currentTarget)),
                ),
              });
              setAdding(false);
              await loadUsers();
            } catch (e) {
              fail(e);
            }
          }}
        >
          <label>
            Email
            <input name="email" type="email" required />
          </label>
          <label>
            Initial password
            <input
              name="password"
              type="password"
              minLength={12}
              required
              autoComplete="new-password"
            />
          </label>
          <label>
            Role
            <select name="role">
              <option>employee</option>
              <option>viewer</option>
              <option>administrator</option>
            </select>
          </label>
          <Button className="primary">Create user</Button>
        </form>
      </Modal>
    </>
  );
}

function Analytics({ api, fail }: { api: Api; fail: (e: unknown) => void }) {
  const [data, setData] = useState<Record<
    string,
    number | Record<string, number>
  > | null>(null);
  useEffect(() => {
    api<Record<string, number | Record<string, number>>>("/metrics")
      .then(setData)
      .catch(fail);
  }, [api]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <div className="page-heading">
        <div className="eyebrow">OPERATIONS AT A GLANCE</div>
        <h1>Workspace overview</h1>
        <p>Measured application activity. No sample analytics.</p>
      </div>
      {!data ? (
        <p>Loading metrics…</p>
      ) : (
        <>
          <div className="metric-grid">
            {[
              ["Indexed documents", "indexed"],
              ["Indexed chunks", "chunks"],
              ["Active accounts", "active_users"],
              ["Questions attempted", "questions"],
              ["Average response (ms)", "latency_ms"],
              ["Average retrieval (ms)", "retrieval_ms"],
              ["Model first token (ms)", "first_token_ms"],
              ["Tokens / second", "tokens_per_second"],
              ["Failed requests", "failed_requests"],
              ["Source storage (bytes)", "source_bytes"],
            ].map(([label, key]) => (
              <div className="metric-card" key={key}>
                <span>{label}</span>
                <strong>{String(data[key])}</strong>
              </div>
            ))}
          </div>
          <div className="settings-grid">
            {["categories", "ingestion"].map((key) => (
              <section className="settings-card" key={key}>
                <h2>
                  {key === "categories"
                    ? "Documents by category"
                    : "Ingestion status"}
                </h2>
                {Object.entries(data[key] as Record<string, number>).map(
                  ([k, v]) => (
                    <div className="setting-row" key={k}>
                      <span>{k}</span>
                      <strong>{v}</strong>
                    </div>
                  ),
                )}
              </section>
            ))}
          </div>
          {data.questions === 0 && (
            <div className="info-strip">
              Ask your first question to begin measuring retrieval and response
              performance.
            </div>
          )}
        </>
      )}
    </>
  );
}
