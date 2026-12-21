import landscape from "./assets/valley.svg?raw";
import { decryptPrivacyEnvelope, encryptPrivacyEnvelope } from "./core/crypto.js";
import { decodeParts, encodeParts } from "./core/erasure.js";

// A fixed, bundled picture only. No client inputs, network, persisted key or receipt.
export async function recoverSample(available: readonly number[]): Promise<string> {
  const original = new File([landscape], "valley.svg", { type: "image/svg+xml" });
  const { file, recoveryKey } = await encryptPrivacyEnvelope(original);
  const parts = await encodeParts(file, 2, 4);
  const pair = available.slice(0, 2).map(index => ({ index, blob: parts[index]! }));
  const rebuilt = await decodeParts(pair, 2, 4, file.size);
  const restored = await decryptPrivacyEnvelope(rebuilt, recoveryKey);
  const picture = await restored.text();
  if (picture !== landscape) throw new Error("Sample mismatch.");
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(picture)}`;
}
