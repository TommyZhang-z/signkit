"use client";
import { useRef, useState } from "react";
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
export function AgentGuide({ origin }: { origin: string }) {
  const [current, setCurrent] = useState(0);
  const [feedback, setFeedback] = useState("");
  const choices = [
    {
      label: "Agent",
      icon: Bot,
      copy: "Copy prompt",
      help: "Paste this prompt into Codex or Claude Code to install the CLI, Skill and MCP connection.",
      value:
        "Read " +
        origin +
        "/install.md and install SignKit for me. Verify the connection without sending anything.",
    },
    {
      label: "Terminal",
      icon: SquareTerminal,
      copy: "Copy command",
      help: "Run in a terminal with Node.js 22.13 or newer. Choose Codex, Claude Code or both during setup.",
      value: "npx --yes " + origin + "/signkit-" + version + ".tgz setup",
    },
    {
      label: "MCP",
      icon: Plug,
      copy: "Copy endpoint",
      help: "Use this Streamable HTTP endpoint in a compatible client. Configure bearer authentication separately.",
      value: origin + "/api/mcp",
    },
  ];
  const choice = choices[current];
  async function copy() {
    try {
      await navigator.clipboard.writeText(choice.value);
      setFeedback("Copied");
      setTimeout(() => setFeedback(""), 2500);
    } catch {
      setFeedback("Select the text to copy it manually.");
    }
  }
  return (
    <div className="agent-guide">
      <h2 id="connect-title">Connect your agent</h2>
      <div
        className="agent-options"
        role="group"
        aria-label="Connection method"
      >
        {choices.map(({ label, icon: Icon }, i) => (
          <button
            type="button"
            key={label}
            aria-pressed={i === current}
            onClick={() => {
              setFeedback("");
              setCurrent(i);
            }}
          >
            <Icon />
            {label}
          </button>
        ))}
      </div>
      <p>{choice.help}</p>
      <code>{choice.value}</code>
      <button
        className="primary wide"
        type="button"
        onClick={copy}
        aria-live="polite"
      >
        {feedback === "Copied" ? (
          <>
            <Check />
            Copied
          </>
        ) : (
          <>
            <Copy />
            {choice.copy}
          </>
        )}
      </button>
      {feedback && feedback !== "Copied" && (
        <small role="alert">{feedback}</small>
      )}
      <small>
        <strong>SIGNKIT_MCP_KEY</strong> gives sender access. Set it in the
        client environment and keep it out of chat.
      </small>
      <a href="/install.md" target="_blank" rel="noreferrer">
        Installation guide <ArrowUpRight />
      </a>
    </div>
  );
}
