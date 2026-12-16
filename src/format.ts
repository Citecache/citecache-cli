/** Compact plain-text renderings, written to be cheap for an agent's context and readable in a terminal. */
import type { Hit, RequestResult, SearchResult } from "./api.js";

export function hitLine(h: Hit): string {
  const f = h.freshness;
  const age = `as of ${f.as_of} (${f.age_days} d)`;
  return [h.standing, `${h.confidence} confidence`, `${h.sources_count} sources`, age, f.stale ? "STALE" : null, h.seed ? "seed" : null].filter(Boolean).join(" · ");
}

export function formatSearch(r: SearchResult): string {
  const out: string[] = [];
  if (r.hits.length === 0) {
    out.push(`No cached brief for "${r.query}".`);
  } else {
    out.push(`${r.hits.length} brief${r.hits.length > 1 ? "s" : ""} for "${r.query}"${r.miss ? " (all stale)" : ""}:`);
    r.hits.forEach((h, i) => {
      out.push("", `${i + 1}. ${h.id}`, `   ${h.title}`, `   ${hitLine(h)}`, `   ${h.one_line}`);
    });
  }
  if (r.queued) out.push("", `Queued for research (${r.queued.reason}, asked ${r.queued.times_requested} time${r.queued.times_requested > 1 ? "s" : ""}).`);
  if (r.hits.length) out.push("", `Next: citecache get ${r.hits[0].id}`);
  else out.push("Not in the cache yet: say so, and use another source if an answer is needed now.");
  return out.join("\n");
}

export function formatRequest(r: RequestResult): string {
  return `Queued: "${r.query_norm}" (requested ${r.times_requested} time${r.times_requested > 1 ? "s" : ""}). The brief is produced by a later research run; do not wait for it.`;
}
