"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { parseBlocks, type DocBlock } from "@/lib/docs/blocks";

type SharedDoc = {
  title?: string;
  pages?: { id: string; title: string; bodyText: string }[];
};

function renderBlock(block: DocBlock, idx: number) {
  switch (block.type) {
    case "heading":
      if (block.level === 1) {
        return (
          <h3 key={idx} className="mt-4 text-lg font-bold text-cu-text">
            {block.text}
          </h3>
        );
      }
      if (block.level === 2) {
        return (
          <h4 key={idx} className="mt-3 text-base font-semibold text-cu-text">
            {block.text}
          </h4>
        );
      }
      return (
        <h5 key={idx} className="mt-2 text-sm font-semibold text-cu-text">
          {block.text}
        </h5>
      );
    case "bullet":
      return (
        <ul key={idx} className="list-disc pl-5 text-sm text-cu-text-secondary">
          <li>{block.text}</li>
        </ul>
      );
    case "number":
      return (
        <ol key={idx} className="list-decimal pl-5 text-sm text-cu-text-secondary">
          <li>{block.text}</li>
        </ol>
      );
    case "check":
      return (
        <div key={idx} className="flex items-center gap-2 text-sm text-cu-text-secondary">
          <input type="checkbox" readOnly checked={Boolean(block.checked)} className="accent-cu-accent" />
          <span className={block.checked ? "line-through text-cu-text-muted" : ""}>{block.text}</span>
        </div>
      );
    case "callout":
      return (
        <blockquote
          key={idx}
          className="rounded-lg border-l-4 border-cu-accent bg-cu-surface px-3 py-2 text-sm text-cu-text"
        >
          {block.text}
        </blockquote>
      );
    case "code":
      return (
        <pre
          key={idx}
          className="overflow-x-auto rounded-lg border border-cu-border bg-cu-surface p-3 font-mono text-xs text-cu-text"
        >
          <code>{block.text}</code>
        </pre>
      );
    case "toggle":
      return (
        <details key={idx} className="rounded-lg border border-cu-border bg-cu-surface px-3 py-2 text-sm">
          <summary className="cursor-pointer font-medium text-cu-text">{block.text}</summary>
          <p className="mt-1 text-cu-text-secondary">{block.content}</p>
        </details>
      );
    case "columns":
      return (
        <div key={idx} className="grid gap-3 sm:grid-cols-2">
          {(block.columns ?? []).map((col, cIdx) => (
            <div key={cIdx} className="rounded-lg border border-cu-border bg-cu-surface p-3 text-sm text-cu-text-secondary">
              {col}
            </div>
          ))}
        </div>
      );
    case "table":
      return (
        <div key={idx} className="overflow-x-auto">
          <table className="w-full border-collapse text-xs">
            <tbody>
              {(block.rows ?? []).map((row, rIdx) => (
                <tr key={rIdx}>
                  {row.map((cell, cIdx) => (
                    <td key={cIdx} className="border border-cu-border px-2 py-1.5 text-cu-text">
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case "latex":
      return (
        <div key={idx} className="rounded-lg border border-cu-border bg-cu-surface px-3 py-2 font-mono text-xs text-cu-text">
          {block.text}
        </div>
      );
    default:
      return (
        <p key={idx} className="whitespace-pre-wrap text-sm leading-relaxed text-cu-text-secondary">
          {"text" in block ? block.text : ""}
        </p>
      );
  }
}

export default function SharedDocPage() {
  const params = useParams();
  const token = typeof params.token === "string" ? params.token : "";
  const [payload, setPayload] = useState<SharedDoc | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!token) {
      setLoading(false);
      return;
    }
    const supabase = createClient();
    void (async () => {
      try {
        const { data } = await supabase.rpc("read_shared_doc", { p_token: token });
        setPayload((data as SharedDoc | null) ?? null);
      } finally {
        setLoading(false);
      }
    })();
  }, [token]);

  if (loading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-cu-page text-xs text-cu-text-muted">
        Loading shared document…
      </main>
    );
  }

  if (!payload) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center bg-cu-page p-6 text-center text-cu-text">
        <h1 className="text-base font-semibold">Shared doc unavailable</h1>
        <p className="mt-1 text-xs text-cu-text-muted">This shared doc link is disabled or invalid.</p>
      </main>
    );
  }

  return (
    <main data-testid="public-doc-view" className="min-h-screen bg-cu-page text-cu-text">
      <header className="flex h-12 items-center justify-between border-b border-cu-border bg-cu-surface px-6">
        <div className="flex items-center gap-2">
          <span className="rounded bg-cu-accent-soft px-2 py-0.5 text-[11px] font-semibold text-cu-accent-text">
            Shared Doc
          </span>
          <h1 className="text-sm font-semibold">{payload.title}</h1>
        </div>
        <span className="text-xs text-cu-text-muted">{(payload.pages ?? []).length} pages</span>
      </header>
      <article className="mx-auto max-w-3xl space-y-6 p-6">
        {(payload.pages ?? []).map((page) => {
          const blocks = parseBlocks(page.bodyText || "");
          return (
            <section key={page.id} className="space-y-2.5 rounded-xl border border-cu-border bg-cu-surface/40 p-5">
              <h2 className="border-b border-cu-border pb-2 text-base font-semibold text-cu-text">
                {page.title}
              </h2>
              {blocks.length === 0 ? (
                <p className="text-xs text-cu-text-muted">Empty page.</p>
              ) : (
                <div className="space-y-2">{blocks.map((b, i) => renderBlock(b, i))}</div>
              )}
            </section>
          );
        })}
      </article>
    </main>
  );
}
