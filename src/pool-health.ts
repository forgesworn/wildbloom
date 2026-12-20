import type { PoolCheck, PoolReceipt } from "./core/pool.js";

export function coverage(receipt: PoolReceipt, check: PoolCheck): string {
  const { required, total, copies, mode } = receipt.manifest;
  const replicas = mode === "replicas";
  const count = replicas ? check.verified[0]! : check.verified.filter((n) => n > 0).length;
  const noun = replicas ? "copies" : "parts";
  const summary = `${count} of ${replicas ? copies : total} ${noun} verified.`;
  if (!check.recoverable)
    return (
      summary +
      " Too few verified to recover. Keep your receipt and key. Retry unavailable locations or look for another copy."
    );
  if (check.protected)
    return summary + " All requested storage verified at this check. Practise recovery with your saved material.";
  const margin = count - required;
  if (!margin) return summary + " You have enough to recover. Save a copy now.";
  const singular = replicas ? "copy" : "part";
  return summary + ` You can lose ${margin} more ${margin === 1 ? singular : noun}. Restore missing protection.`;
}

export function reference(hash: string): string {
  return hash.slice(0, 12);
}

/** Only the last completed observation for each of up to 16 opened receipts.
 * No key, file, saved receipt or server address is retained in the history. */
export function mountHealth(panel: HTMLElement, history: HTMLElement) {
  const estimate = panel.querySelector<HTMLElement>("#check-estimate")!;
  const last = panel.querySelector<HTMLElement>("#check-result")!;
  const detail = panel.querySelector<HTMLElement>("#check-locations")!;
  const entries = new Map<string, string>();
  function renderHistory() {
    history.hidden = !entries.size;
    history.querySelector("ul")!.replaceChildren(
      ...Array.from(entries.values(), (text) => {
        const row = document.createElement("li");
        row.textContent = text;
        return row;
      }).reverse()
    );
  }
  return {
    clear() {
      entries.clear();
      renderHistory();
      panel.hidden = true;
      detail.replaceChildren();
      estimate.textContent = last.textContent = "";
    },
    open(receipt: PoolReceipt, result?: PoolCheck) {
      const { manifest, event } = receipt;
      const key = event.id;
      const bytes = manifest.parts.reduce((n, part) => n + part.size * part.targets.length, 0);
      panel.hidden = false;
      estimate.textContent = `Reads the approved locations above, up to ${bytes.toLocaleString(
        "en-GB"
      )} bytes of file data including spares. No key, signing or uploads. You can recover without running this check.`;
      const previous = entries.get(key);
      entries.delete(key);
      const summary = result
        ? `${new Date(result.observedAt).toISOString()} · ${coverage(receipt, result)}`
        : "Unchecked";
      const line = `File ${reference(manifest.payload.sha256)} · Receipt ${reference(key)} · ${summary}`;
      if (entries.size >= 16) entries.delete(entries.keys().next().value!);
      entries.set(key, result ? line : previous ?? line);
      last.textContent = entries.get(key)!;
      detail.replaceChildren(
        ...(result?.locations ?? []).map((location) => {
          const row = document.createElement("li");
          row.textContent = `Part ${location.part} · ${location.origin} · ${location.state}`;
          return row;
        })
      );
      renderHistory();
    },
  };
}
