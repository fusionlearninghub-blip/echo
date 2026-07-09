import React, { useState, useRef, useEffect, useCallback } from "react";
import {
  Sun,
  Moon,
  Send,
  Plus,
  MessageSquare,
  Sparkles,
  Trash2,
} from "lucide-react";

function escapeHtml(str) {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

// Minimal, safe markdown renderer: escapes HTML first, then applies a small
// set of markdown transforms. No dangerouslySetInnerHTML of raw model output.
function renderMarkdown(raw) {
  const escaped = escapeHtml(raw);
  const lines = escaped.split("\n");
  const html = [];
  let inCode = false;
  let codeBuffer = [];
  let listBuffer = [];

  const flushList = () => {
    if (listBuffer.length) {
      html.push(`<ul>${listBuffer.map((li) => `<li>${li}</li>`).join("")}</ul>`);
      listBuffer = [];
    }
  };

  for (const line of lines) {
    if (line.trim().startsWith("```")) {
      if (inCode) {
        html.push(`<pre><code>${codeBuffer.join("\n")}</code></pre>`);
        codeBuffer = [];
        inCode = false;
      } else {
        flushList();
        inCode = true;
      }
      continue;
    }
    if (inCode) {
      codeBuffer.push(line);
      continue;
    }
    if (/^\s*[-*]\s+/.test(line)) {
      listBuffer.push(line.replace(/^\s*[-*]\s+/, ""));
      continue;
    }
    flushList();
    if (/^###\s+/.test(line)) {
      html.push(`<h4>${line.replace(/^###\s+/, "")}</h4>`);
      continue;
    }
    if (/^##\s+/.test(line)) {
      html.push(`<h3>${line.replace(/^##\s+/, "")}</h3>`);
      continue;
    }
    if (line.trim() === "") {
      html.push("<br/>");
      continue;
    }
    let inline = line
      .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
      .replace(/\*(.+?)\*/g, "<em>$1</em>")
      .replace(/`(.+?)`/g, "<code>$1</code>");
    html.push(`<p>${inline}</p>`);
  }
  flushList();
  if (inCode && codeBuffer.length) {
    html.push(`<pre><code>${codeBuffer.join("\n")}</code></pre>`);
  }
  return html.join("");
}

function ThemeToggle({ theme, setTheme }) {
  const isDark = theme === "dark";
  return (
    <button className="theme-switch" onClick={() => setTheme(isDark ? "light" : "dark")} aria-label="Toggle color theme">
      <span className={`theme-track ${isDark ? "is-dark" : ""}`}>
        <span className="theme-thumb">{isDark ? <Moon size={11} /> : <Sun size={11} />}</span>
      </span>
    </button>
  );
}

let convCounter = 1;
function makeConversation() {
  convCounter += 1;
  return {
    id: `conv-${convCounter}`,
    title: "New conversation",
    messages: [],
  };
}

export default function Echo() {
  const [theme, setTheme] = useState("dark");
  const [conversations, setConversations] = useState(() => [
    { id: "conv-1", title: "New conversation", messages: [] },
  ]);
  const [activeId, setActiveId] = useState("conv-1");
  const [input, setInput] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const scrollRef = useRef(null);
  const textareaRef = useRef(null);

  const active = conversations.find((c) => c.id === activeId) || conversations[0];

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [active?.messages]);

  const updateActive = useCallback(
    (updater) => {
      setConversations((prev) =>
        prev.map((c) => (c.id === activeId ? updater(c) : c))
      );
    },
    [activeId]
  );

  const newConversation = () => {
    const c = makeConversation();
    setConversations((prev) => [c, ...prev]);
    setActiveId(c.id);
    setInput("");
  };

  const deleteConversation = (id, e) => {
    e.stopPropagation();
    setConversations((prev) => {
      const next = prev.filter((c) => c.id !== id);
      if (next.length === 0) {
        const fresh = makeConversation();
        setActiveId(fresh.id);
        return [fresh];
      }
      if (id === activeId) setActiveId(next[0].id);
      return next;
    });
  };

  const sendMessage = async () => {
    const text = input.trim();
    if (!text || isStreaming) return;
    setInput("");

    const userMsg = { role: "user", content: text };
    const assistantMsg = { role: "assistant", content: "" };

    updateActive((c) => ({
      ...c,
      title: c.messages.length === 0 ? text.slice(0, 40) : c.title,
      messages: [...c.messages, userMsg, assistantMsg],
    }));

    setIsStreaming(true);

    const history = [...active.messages, userMsg].map((m) => ({
      role: m.role,
      content: m.content,
    }));

    try {
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: "claude-sonnet-4-6",
          max_tokens: 1000,
          stream: true,
          system:
            "You are Echo, a concise, friendly assistant embedded in a portfolio demo. Keep answers helpful and reasonably short.",
          messages: history,
        }),
      });

      if (!res.ok || !res.body) throw new Error("Request failed");

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let fullText = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split("\n\n");
        buffer = parts.pop();
        for (const part of parts) {
          const line = part.trim();
          if (!line.startsWith("data:")) continue;
          const jsonStr = line.slice(5).trim();
          if (!jsonStr || jsonStr === "[DONE]") continue;
          try {
            const evt = JSON.parse(jsonStr);
            if (evt.type === "content_block_delta" && evt.delta?.text) {
              fullText += evt.delta.text;
              const snapshot = fullText;
              updateActive((c) => {
                const msgs = [...c.messages];
                const lastIdx = msgs.length - 1;
                msgs[lastIdx] = { ...msgs[lastIdx], content: snapshot };
                return { ...c, messages: msgs };
              });
            }
          } catch (e) {
            // ignore malformed chunk
          }
        }
      }
    } catch (err) {
      updateActive((c) => {
        const msgs = [...c.messages];
        const lastIdx = msgs.length - 1;
        msgs[lastIdx] = {
          ...msgs[lastIdx],
          content: "Something went wrong reaching the model. Please try again.",
        };
        return { ...c, messages: msgs };
      });
    } finally {
      setIsStreaming(false);
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  return (
    <div className={`echo-shell ${theme}`}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@500;600;700&family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@400;500&display=swap');

        .echo-shell {
          --bg: #FAFAF8; --surface: #FFFFFF; --surface-2: #F2F3F5;
          --ink: #12161F; --muted: #5B6472; --line: #E3E6EA;
          --accent: #2F5DFF; --accent-2: #0F9C88; --accent-soft: rgba(47,93,255,0.08);
          --danger: #D64545;
          --font-display: 'Space Grotesk', 'Segoe UI', sans-serif;
          --font-body: 'Inter', system-ui, sans-serif;
          --font-mono: 'JetBrains Mono', Menlo, monospace;
          background: var(--bg); color: var(--ink); font-family: var(--font-body);
          height: 100vh; transition: background 0.3s, color 0.3s;
          display: flex; flex-direction: column;
        }
        .echo-shell.dark {
          --bg: #0B0E14; --surface: #121722; --surface-2: #171D2A;
          --ink: #E7EAF0; --muted: #8992A3; --line: #232938;
          --accent: #6E93FF; --accent-2: #2FD9B9; --accent-soft: rgba(110,147,255,0.10);
          --danger: #FF6B6B;
        }
        .echo-shell * { box-sizing: border-box; }

        .echo-header { display: flex; align-items: center; justify-content: space-between; padding: 16px 20px; border-bottom: 1px solid var(--line); }
        .echo-title { font-family: var(--font-display); font-weight: 700; font-size: 17px; display: flex; align-items: center; gap: 8px; margin: 0; }
        .echo-eyebrow { font-family: var(--font-mono); font-size: 10px; color: var(--accent-2); letter-spacing: 0.1em; text-transform: uppercase; display: block; margin-bottom: 2px; }

        .theme-track { width: 40px; height: 21px; border-radius: 999px; background: var(--surface-2); border: 1px solid var(--line); position: relative; transition: background 0.25s; }
        .theme-track.is-dark { background: var(--accent-soft); }
        .theme-thumb { position: absolute; top: 1px; left: 2px; width: 17px; height: 17px; border-radius: 50%; background: var(--surface); border: 1px solid var(--line); display: flex; align-items: center; justify-content: center; color: var(--accent); transition: transform 0.28s cubic-bezier(.4,0,.2,1); }
        .theme-track.is-dark .theme-thumb { transform: translateX(19px); }
        .theme-switch { background: none; border: none; cursor: pointer; padding: 4px; }

        .echo-body { flex: 1; display: grid; grid-template-columns: 220px 1fr; min-height: 0; }
        @media (max-width: 700px) { .echo-body { grid-template-columns: 1fr; } .sidebar { display: none; } }

        .sidebar { border-right: 1px solid var(--line); padding: 14px; display: flex; flex-direction: column; gap: 10px; overflow-y: auto; }
        .new-conv-btn { display: flex; align-items: center; gap: 7px; justify-content: center; background: var(--accent); color: #fff; border: none; border-radius: 8px; padding: 10px; font-size: 13px; font-weight: 600; cursor: pointer; }
        .conv-item { display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 9px 10px; border-radius: 7px; cursor: pointer; font-size: 12.5px; color: var(--muted); }
        .conv-item.active { background: var(--surface-2); color: var(--ink); }
        .conv-item:hover { background: var(--surface-2); }
        .conv-item-label { display: flex; align-items: center; gap: 7px; overflow: hidden; }
        .conv-item-label span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .conv-delete { background: none; border: none; color: var(--muted); cursor: pointer; opacity: 0; padding: 2px; }
        .conv-item:hover .conv-delete { opacity: 1; }
        .conv-delete:hover { color: var(--danger); }

        .chat-col { display: flex; flex-direction: column; min-height: 0; }
        .messages { flex: 1; overflow-y: auto; padding: 22px; display: flex; flex-direction: column; gap: 16px; }
        .empty-state { margin: auto; text-align: center; color: var(--muted); max-width: 320px; }
        .empty-state .icon-wrap { width: 48px; height: 48px; border-radius: 12px; background: var(--accent-soft); color: var(--accent); display: flex; align-items: center; justify-content: center; margin: 0 auto 14px; }
        .empty-state h3 { font-family: var(--font-display); color: var(--ink); margin: 0 0 6px; }
        .empty-state p { font-size: 13px; margin: 0; }

        .bubble-row { display: flex; }
        .bubble-row.user { justify-content: flex-end; }
        .bubble { max-width: 72%; padding: 12px 15px; border-radius: 12px; font-size: 14px; line-height: 1.55; }
        .bubble.user { background: var(--accent); color: #fff; border-bottom-right-radius: 3px; }
        .bubble.assistant { background: var(--surface); border: 1px solid var(--line); border-bottom-left-radius: 3px; }
        .bubble p { margin: 0 0 6px; }
        .bubble p:last-child { margin-bottom: 0; }
        .bubble h3, .bubble h4 { font-family: var(--font-display); margin: 8px 0 4px; }
        .bubble code { font-family: var(--font-mono); background: var(--surface-2); padding: 1px 5px; border-radius: 4px; font-size: 12.5px; }
        .bubble.user code { background: rgba(255,255,255,0.2); }
        .bubble pre { background: var(--surface-2); border: 1px solid var(--line); border-radius: 8px; padding: 10px 12px; overflow-x: auto; margin: 8px 0; }
        .bubble pre code { background: none; padding: 0; font-size: 12.5px; }
        .bubble ul { margin: 6px 0; padding-left: 18px; }
        .cursor-blink { display: inline-block; width: 7px; height: 14px; background: var(--accent); margin-left: 2px; animation: blink 0.9s step-end infinite; vertical-align: middle; }
        @keyframes blink { 50% { opacity: 0; } }

        .composer { border-top: 1px solid var(--line); padding: 14px 20px 18px; }
        .composer-inner { display: flex; gap: 10px; align-items: flex-end; background: var(--surface); border: 1px solid var(--line); border-radius: 10px; padding: 8px 8px 8px 14px; }
        .composer-inner textarea { flex: 1; border: none; background: transparent; color: var(--ink); font-family: var(--font-body); font-size: 14px; resize: none; max-height: 120px; padding: 8px 0; }
        .composer-inner textarea:focus { outline: none; }
        .send-btn { background: var(--accent); color: #fff; border: none; border-radius: 8px; width: 38px; height: 38px; display: flex; align-items: center; justify-content: center; cursor: pointer; flex-shrink: 0; }
        .send-btn:disabled { opacity: 0.4; cursor: not-allowed; }
        .composer-note { font-family: var(--font-mono); font-size: 10.5px; color: var(--muted); margin-top: 8px; text-align: center; }
      `}</style>

      <div className="echo-header">
        <div>
          <span className="echo-eyebrow">AI assistant</span>
          <h1 className="echo-title"><Sparkles size={17} /> Echo</h1>
        </div>
        <ThemeToggle theme={theme} setTheme={setTheme} />
      </div>

      <div className="echo-body">
        <div className="sidebar">
          <button className="new-conv-btn" onClick={newConversation}>
            <Plus size={14} /> New chat
          </button>
          {conversations.map((c) => (
            <div
              key={c.id}
              className={`conv-item ${c.id === activeId ? "active" : ""}`}
              onClick={() => setActiveId(c.id)}
            >
              <span className="conv-item-label">
                <MessageSquare size={13} />
                <span>{c.title}</span>
              </span>
              <button className="conv-delete" onClick={(e) => deleteConversation(c.id, e)} aria-label="Delete conversation">
                <Trash2 size={13} />
              </button>
            </div>
          ))}
        </div>

        <div className="chat-col">
          <div className="messages" ref={scrollRef}>
            {active.messages.length === 0 && (
              <div className="empty-state">
                <div className="icon-wrap"><Sparkles size={22} /></div>
                <h3>Ask Echo anything</h3>
                <p>Responses stream in token-by-token, straight from the model.</p>
              </div>
            )}
            {active.messages.map((m, i) => (
              <div className={`bubble-row ${m.role}`} key={i}>
                <div
                  className={`bubble ${m.role}`}
                  dangerouslySetInnerHTML={{
                    __html:
                      m.content
                        ? renderMarkdown(m.content)
                        : m.role === "assistant" && isStreaming && i === active.messages.length - 1
                        ? '<span class="cursor-blink"></span>'
                        : "",
                  }}
                />
              </div>
            ))}
          </div>

          <div className="composer">
            <div className="composer-inner">
              <textarea
                ref={textareaRef}
                rows={1}
                placeholder="Message Echo…"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
              />
              <button className="send-btn" onClick={sendMessage} disabled={isStreaming || !input.trim()}>
                <Send size={16} />
              </button>
            </div>
            <p className="composer-note">Powered by the Claude API — streamed live, nothing cached.</p>
          </div>
        </div>
      </div>
    </div>
  );
}
