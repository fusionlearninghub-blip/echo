# Echo

A streaming AI chat assistant with markdown rendering and multi-conversation history.

**Live demo:** _add your deployed URL here — see the "Backend required" note below before deploying_
**Built by:** Kingsley Osayande

## Features
- Real token-by-token streaming from the Claude API, parsed by hand from the raw Server-Sent Events response
- A hand-written, sanitized markdown renderer (bold/italic/inline code/code blocks/lists/headers) — HTML is escaped before any markdown transform runs, so model output can never inject markup
- Multiple conversation threads, auto-titled from the first message, deletable
- Blinking cursor while streaming, auto-scroll, graceful error state on failed requests
- Dark/light theme toggle

## ⚠️ Backend required before deploying
This demo calls the Anthropic API directly from the browser, which only works in the sandboxed preview environment it was built in. **Once you deploy this yourself, that direct call will fail (or expose your API key), because API keys must never live in frontend code.**

Before going live, add a minimal backend that:
1. Receives the chat request from the frontend
2. Attaches your real API key server-side
3. Proxies the streamed response back to the browser

The simplest version is a single serverless function (Vercel Function, Netlify Function, or Cloudflare Worker). This is a good thing to mention in interviews — it shows you understand why secrets can't live in client code.

## Tech stack
- React 18
- Server-Sent Events (native `fetch` + `ReadableStream`, no SDK)
- Claude API (`claude-sonnet-4-6`)

## Getting started
```bash
npm create vite@latest echo -- --template react
cd echo
npm install lucide-react
```
Add a serverless function (example: `api/chat.js` on Vercel) that proxies to `https://api.anthropic.com/v1/messages` using an environment variable for the key, and point the frontend's `fetch` call at `/api/chat` instead of the Anthropic API directly.

## What I'd improve next
- Build the serverless proxy described above and wire it in
- Persist conversation history (localStorage or a database) so threads survive a refresh
- Add stop-generation and regenerate-response controls
- Swap the hand-written markdown renderer for a proper library (e.g. `react-markdown`) once dependencies aren't sandbox-constrained

## Notes on the code
The SSE parser buffers incomplete chunks across `reader.read()` calls and only processes complete `data: ...\n\n` frames — this avoids the classic bug of truncating JSON mid-stream when a chunk boundary lands inside an event.