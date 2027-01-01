import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import * as Dialog from "@radix-ui/react-dialog";
import {
  COMMANDS,
  execute,
  setTerminalOpen,
  useTerminalLines,
  useTerminalOpen,
} from "@/lib/lab/terminal";
import { useLab } from "@/lib/lab/store";

/** The working command console. Used inline on the home page and in the global overlay. */
export function TerminalConsole({
  autoFocus = false,
  tall = false,
}: {
  autoFocus?: boolean;
  tall?: boolean;
}) {
  const lines = useTerminalLines();
  const history = useLab().history;
  const navigate = useNavigate();
  const [value, setValue] = useState("");
  const [cursor, setCursor] = useState(-1);
  const [pick, setPick] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const logRef = useRef<HTMLDivElement>(null);

  const first = value.trimStart().split(/\s+/)[0]?.toLowerCase() ?? "";
  const typingCommand = !/\s/.test(value.trimStart());
  const matches = useMemo(
    () =>
      typingCommand
        ? COMMANDS.filter((c) => c.name.startsWith(first))
        : COMMANDS.filter((c) => c.name === first),
    [first, typingCommand],
  );

  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lines]);

  const run = async (text: string) => {
    setValue("");
    setCursor(-1);
    setPick(0);
    await execute(text, (to) => {
      setTerminalOpen(false);
      if (typeof to === "string") void navigate({ to });
      else if ("daily" in to) void navigate({ to: "/daily", search: { case: to.daily } });
      else void navigate({ to: "/lab/$id", params: { id: to.lab } });
    });
  };

  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      void run(value);
    } else if (e.key === "Tab" && typingCommand && matches.length) {
      e.preventDefault();
      const m = matches[Math.min(pick, matches.length - 1)];
      if (m) setValue(`${m.name} `);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (typingCommand && value && matches.length > 1)
        return setPick((p) => (p - 1 + matches.length) % matches.length);
      const next = cursor < 0 ? history.length - 1 : Math.max(0, cursor - 1);
      if (history[next] != null) {
        setCursor(next);
        setValue(history[next] ?? "");
      }
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      if (typingCommand && value && matches.length > 1)
        return setPick((p) => (p + 1) % matches.length);
      if (cursor < 0) return;
      const next = cursor + 1;
      if (next >= history.length) {
        setCursor(-1);
        setValue("");
      } else {
        setCursor(next);
        setValue(history[next] ?? "");
      }
    }
  };

  return (
    <div
      className="flex min-h-0 flex-1 flex-col bg-terminal font-mono text-[13px] text-terminal-foreground"
      onClick={() => inputRef.current?.focus()}
    >
      <div
        ref={logRef}
        role="log"
        aria-live="polite"
        aria-label="Terminal output"
        className={`min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6 ${tall ? "" : "h-[340px] max-h-[55vh] flex-none"}`}
      >
        {lines.length === 0 ? (
          <p className="text-terminal-muted">
            ??? terminal. Type <span className="text-terminal-foreground">help</span> and press
            Enter, or start with <span className="text-terminal-foreground">new</span> followed by
            what you are trying to do.
          </p>
        ) : (
          lines.map((l, i) => (
            <div
              key={i}
              className={`whitespace-pre-wrap break-words leading-6 ${l.kind === "err" ? "text-signal" : l.kind === "ok" ? "text-sage" : l.kind === "head" ? "mt-2 text-terminal-muted uppercase tracking-[0.14em] text-[11px]" : l.kind === "in" ? "text-terminal-foreground" : "text-terminal-muted"}`}
            >
              {l.kind === "in" ? (
                <span className="text-signal">&gt; </span>
              ) : l.kind === "err" ? (
                "! "
              ) : (
                ""
              )}
              {l.text}
            </div>
          ))
        )}
      </div>
      {value.trim() !== "" && matches.length > 0 && (
        <ul
          role="listbox"
          aria-label="Matching commands"
          className="border-t border-terminal-rule px-4 py-2 sm:px-6"
        >
          {matches.slice(0, 5).map((m, i) => (
            <li key={m.name} role="option" aria-selected={typingCommand && i === pick}>
              <button
                type="button"
                className={`flex w-full gap-4 px-2 py-1 text-left ${typingCommand && i === pick ? "bg-terminal-rule text-terminal-foreground" : "text-terminal-muted"}`}
                onClick={() => {
                  setValue(`${m.name} `);
                  inputRef.current?.focus();
                }}
              >
                <span className="w-24 shrink-0">{m.name}</span>
                <span className="min-w-0 truncate">
                  {m.usage === m.name ? m.about : `${m.usage}`}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex items-center gap-3 border-t border-terminal-rule px-4 py-3 sm:px-6">
        <span className="text-signal" aria-hidden="true">
          &gt;
        </span>
        <input
          ref={inputRef}
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setPick(0);
          }}
          onKeyDown={onKey}
          autoFocus={autoFocus}
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
          aria-label="Terminal command"
          placeholder="type a command"
          className="min-w-0 flex-1 bg-transparent text-terminal-foreground caret-signal outline-hidden placeholder:text-terminal-muted/70"
        />
        <button
          type="button"
          onClick={() => void run(value)}
          disabled={!value.trim()}
          className="border border-terminal-rule px-3 py-1 text-[11px] uppercase tracking-[0.1em] text-terminal-foreground hover:border-signal hover:text-signal disabled:opacity-40"
        >
          Enter
        </button>
      </div>
    </div>
  );
}

export function TerminalOverlay() {
  const open = useTerminalOpen();
  return (
    <Dialog.Root open={open} onOpenChange={setTerminalOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[60] bg-terminal/70" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed inset-x-0 top-0 z-[61] mx-auto flex h-[min(640px,100dvh)] w-full max-w-4xl flex-col border-b border-terminal-rule bg-terminal shadow-(--shadow-photo) sm:top-[8vh] sm:border"
        >
          <div className="flex items-center justify-between border-b border-terminal-rule px-4 py-2.5 font-mono text-[11px] uppercase tracking-[0.14em] text-terminal-muted sm:px-6">
            <Dialog.Title className="font-medium">&gt;_ Terminal</Dialog.Title>
            <Dialog.Close className="flex items-center gap-2 hover:text-terminal-foreground">
              Close <span className="keycap">Esc</span>
            </Dialog.Close>
          </div>
          <TerminalConsole autoFocus tall />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
