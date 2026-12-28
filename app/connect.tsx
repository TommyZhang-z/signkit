"use client";
import { useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  Bot,
  Check,
  Copy,
  Plug,
  SquareTerminal,
  X,
} from "lucide-react";

import { version } from "../packages/cli/package.json";

export function ConnectAgent({ origin }: { origin: string }) {
  const modal = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button
        type="button"
        className="outline connect-trigger"
        onClick={() => modal.current?.showModal()}
      >
        <SquareTerminal />
        Connect agent
      </button>
      <dialog
        className="agent-dialog"
        ref={modal}
        aria-labelledby="connect-title"
        onClick={(e) => {
          if (e.target === modal.current) modal.current.close();
        }}
      >
        <div className="agent-panel">
          <div className="agent-top">
            <div className="agent-icon">
              <Plug />
            </div>
            <button aria-label="Close" onClick={() => modal.current?.close()}>
              <X />
            </button>
          </div>
          <AgentGuide origin={origin} />
        </div>
      </dialog>
    </>
  );
}
function CopyButton({
  label,
  value,
  variant = "primary wide",
}: {
  label: string;
  value: string;
  variant?: "primary wide" | "endpoint-copy" | "json-copy";
}) {
  const [feedback, setFeedback] = useState("");
  useEffect(() => {
    if (!feedback) return;
    const timer = setTimeout(() => setFeedback(""), 2500);
    return () => clearTimeout(timer);
  }, [feedback]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setFeedback("Copied");
    } catch {
      setFeedback("Select the text to copy it manually.");
    }
  }
  return (
    <>
      <button
        type="button"
        className={variant}
        onClick={copy}
        aria-live="polite"
        aria-label={feedback === "Copied" ? "Copied" : label}
        title={label}
      >
        {feedback === "Copied" ? <Check /> : <Copy />}
        {variant !== "endpoint-copy" &&
          (feedback === "Copied" ? "Copied" : label)}
      </button>
      {feedback && feedback !== "Copied" && (
        <small role="alert">{feedback}</small>
      )}
    </>
  );
}

function McpGuide({ origin }: { origin: string }) {
  const [useFile, setUseFile] = useState(false);
  const endpoint = origin + "/api/mcp";
  const args = ["--yes", origin + "/signkit-" + version + ".tgz", "mcp"];
  const config = JSON.stringify(
    {
      mcpServers: {
        signkit: {
          command: "npx",
          ...(useFile
            ? {
                args: [
                  ...args,
                  "--credentials",
                  "/absolute/path/to/signkit.txt",
                ],
              }
            : { args, env: { SIGNKIT_MCP_KEY: "sk_REPLACE_ME" } }),
        },
      },
    },
    null,
    2,
  );
  return (
    <div className="mcp-guide">
      <h3>Streamable HTTP</h3>
      <div className="mcp-endpoint">
        <code>{endpoint}</code>
        <CopyButton
          label="Copy endpoint"
          value={endpoint}
          variant="endpoint-copy"
        />
      </div>
      <p>
        Use your <strong>sk_</strong> key as the bearer token, or set the{" "}
        <strong>Authorization</strong> header to <strong>Bearer sk_…</strong>.
      </p>
      <div className="mcp-heading">
        <h3>Local server (stdio)</h3>
        <select
          aria-label="Credentials for stdio"
          value={useFile ? "file" : "key"}
          onChange={(e) => setUseFile(e.target.value === "file")}
        >
          <option value="key">API key</option>
          <option value="file">Private TXT</option>
        </select>
      </div>
      <div className="mcp-example">
        <code className="mcp-json">{config}</code>
        <CopyButton
          key={config}
          label="Copy JSON"
          value={config}
          variant="json-copy"
        />
      </div>
      <small>
        {useFile
          ? "Replace the example path with the absolute path to your private SignKit TXT."
          : "Replace sk_REPLACE_ME only in your client’s private settings. Keep keys out of chat and shared files."}{" "}
        Use Node.js 22.13+ for stdio. Verify with <strong>get_usage</strong>.
      </small>
    </div>
  );
}

const choices = [
  { label: "Agent", icon: Bot },
  { label: "MCP", icon: Plug },
  { label: "Terminal", icon: SquareTerminal },
] as const;
export function AgentGuide({ origin }: { origin: string }) {
  const [current, setCurrent] =
    useState<(typeof choices)[number]["label"]>("Agent");
  const prompt =
    "Read " +
    origin +
    "/install.md and connect SignKit via MCP for this client. Use the desktop installer only if supported. Stop after setup and show me how to sign in. Use native MCP attachments for chat files.";
  const command =
    "npx --yes --prefer-online " + origin + "/signkit-latest.tgz setup";
  return (
    <div className="agent-guide">
      <h2 id="connect-title">Connect your agent</h2>
      <div
        className="agent-options"
        role="group"
        aria-label="Connection method"
      >
        {choices.map(({ label, icon: Icon }) => (
          <button
            type="button"
            key={label}
            aria-pressed={label === current}
            onClick={() => setCurrent(label)}
          >
            <Icon />
            {label}
          </button>
        ))}
      </div>
      {current === "MCP" ? (
        <McpGuide origin={origin} />
      ) : (
        <>
          <p>
            {current === "Agent" ? (
              <>
                <strong>Recommended.</strong> Ask your agent to connect SignKit.
                Attach PDFs directly in supported chats or choose files in the
                SignKit panel.
              </>
            ) : (
              "Run in a terminal with Node.js 22.13 or newer. Choose Codex, Claude Code, Gemini CLI or all detected clients."
            )}
          </p>
          <code>{current === "Agent" ? prompt : command}</code>
          <CopyButton
            key={current}
            label={current === "Agent" ? "Copy prompt" : "Copy command"}
            value={current === "Agent" ? prompt : command}
          />
          <small>
            No key needed to install. Before first use, run{" "}
            <strong>~/.local/bin/signkit login</strong> in your terminal. Keep
            keys out of chat.
          </small>
        </>
      )}
      <a href="/install.md" target="_blank" rel="noreferrer">
        Desktop &amp; stdio guide <ArrowUpRight />
      </a>
    </div>
  );
}
