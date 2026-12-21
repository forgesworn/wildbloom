import "./style.css";
import "./marketing.css";
import "./marketing.js";
import "./films.js";
import { mountNodeServices } from "./services-ui.js";
import { mountHealth, reference } from "./pool-health.js";
import { checkPool, extendPool, fetchPool, parsePoolNodes, preparePool, preparePoolRepair, resolvePoolReceipt, signPool, uploadPool, type PoolReceipt, type PreparedPool, type PoolReport } from "./core/pool.js";
import { buildBlossomUri, fetchVerifiedBlob, inspectFile, uploadToBlossom } from "./core/blossom.js";
import { decryptPrivacyEnvelope, encryptPrivacyEnvelope, type EncryptedEnvelope } from "./core/crypto.js";
import {existingEncryptedFile} from './core/stored-envelope.js';
import { buildFileEvent, buildTorrentEvent, MAX_SIGNED_EVENT_JSON_BYTES, parseSignedEventJson, resolveFileEventJson, signEventExactly } from "./core/nostr.js";
import { publishToRelays, resolveFromRelays } from "./core/relay.js";
import {
  assertHex64,
  normaliseBlossomServer,
  normaliseRelayUrl,
  normaliseTrackerUrl,
  parseEndpointList,
  safeDiagnostic,
} from "./core/security.js";
import { downloadFromSwarm, startBrowserSeeding } from "./core/swarm.js";
import { createHybridTorrent } from "./core/torrent.js";
import type {
  BlobDescriptor,
  EventTemplate,
  HybridPublication,
  InspectedFile,
  NetworkProfile,
  ResolvedHybridEvent,
  SignedNostrEvent,
  SignerPort,
  StopHandle,
  TorrentPlan,
} from "./core/types.js";

declare global {
  interface Window {
    nostr?: SignerPort;
  }
}

function element<T extends HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (!found) throw new Error(`Missing required element: ${id}`);
  return found as T;
}

const storageMode = element<HTMLSelectElement>("storage-mode");
const storeExistingEnvelope = element<HTMLInputElement>('store-existing-envelope');
const downloadEncryptedPool = element<HTMLInputElement>('download-encrypted-pool');
const poolNodes = element<HTMLTextAreaElement>("pool-nodes");
const poolCopies = element<HTMLInputElement>("pool-copies");
const poolRequired = element<HTMLInputElement>("pool-required");
const poolTotal = element<HTMLInputElement>("pool-total");
const repairPoolButton = element<HTMLButtonElement>("repair-pool");
const repairPoolConsent = element<HTMLInputElement>("pool-repair-consent");
const poolReplacements = element<HTMLTextAreaElement>("pool-replacements");
const checkPoolButton = element<HTMLButtonElement>("check-pool");
const stopCheck = element<HTMLButtonElement>("stop-check");
const recoverButton = element<HTMLButtonElement>("recover-now");
const poolCheckPanel = element<HTMLElement>("pool-check");
const health = mountHealth(poolCheckPanel, element("check-history"));
const receiptButton = element<HTMLButtonElement>("sign-receipt");
const receiptSaved = element<HTMLInputElement>("receipt-saved");
const receiptLinks = element<HTMLDivElement>("receipt-links");
let privateTask = false;
let publicTemplates: EventTemplate[] = [];
let preparedPool: PreparedPool | null = null;
let publishedPool: PoolReceipt | null = null;
let resolvedPool: PoolReceipt | null = null;
let poolUploadComplete = false;

const blossomInput = element<HTMLInputElement>("blossom-server");
const relayInput = element<HTMLTextAreaElement>("relay-urls");
const trackerInput = element<HTMLTextAreaElement>("tracker-urls");
const trackerField = element<HTMLElement>("tracker-field");
const iceBoundary = element<HTMLElement>("ice-boundary");
const torBoundary = element<HTMLElement>("tor-boundary");
const torConsentField = element<HTMLElement>("tor-consent-field");
const torConsent = element<HTMLInputElement>("tor-consent");
const connectSignerButton = element<HTMLButtonElement>("connect-signer");
const signerStatus = element<HTMLOutputElement>("signer-status");
const externalSignerIdentity = element<HTMLElement>("external-signer-identity");
const externalPubkeyInput = element<HTMLInputElement>("external-signer-pubkey");
const externalSigningPanel = element<HTMLElement>("external-signing-panel");
const externalSigningPurpose = element<HTMLElement>("external-signing-purpose");
const externalUnsignedEvent = element<HTMLTextAreaElement>("external-unsigned-event");
const externalSignedEvent = element<HTMLTextAreaElement>("external-signed-event");
const externalSigningLinks = element<HTMLDivElement>("external-signing-links");
const acceptExternalSignatureButton = element<HTMLButtonElement>("accept-external-signature");
const cancelExternalSignatureButton = element<HTMLButtonElement>("cancel-external-signature");
const publishStatus = element<HTMLOutputElement>("publish-status");
const retrieveStatus = element<HTMLOutputElement>("retrieve-status");
const fileInput = element<HTMLInputElement>("publish-file");
const protectFile = element<HTMLInputElement>("protect-file");
const eventIdInput = element<HTMLInputElement>("event-id");
const savedEventInput = element<HTMLTextAreaElement>("saved-event-json");
const savedEventFileInput = element<HTMLInputElement>("saved-event-file");
const verifySavedEventButton = element<HTMLButtonElement>("verify-saved-event");
const replicaInput = element<HTMLInputElement>("replica-server");
const fileFacts = element<HTMLDListElement>("file-facts");
const resolvedFacts = element<HTMLDListElement>("resolved-facts");
const publishLinks = element<HTMLDivElement>("publish-links");
const signedEventLinks = element<HTMLDivElement>("signed-event-links");
const resolvedEventLinks = element<HTMLDivElement>("resolved-event-links");
const recoveryLinks = element<HTMLDivElement>("recovery-links");
const retrieveLinks = element<HTMLDivElement>("retrieve-links");
const recoveryKeyPanel = element<HTMLElement>("recovery-key-panel");
const recoveryKeyOutput = element<HTMLInputElement>("recovery-key-output");
const toggleRecoveryKey = element<HTMLButtonElement>("toggle-recovery-key");
const recoveryKeyField = element<HTMLElement>("recovery-key-field");
const recoveryKeyInput = element<HTMLInputElement>("recovery-key-input");
const uploadConsentCopy = element<HTMLElement>("upload-consent-copy");
const signEventCopy = element<HTMLElement>("sign-event-copy");
const seedGate = element<HTMLElement>("seed-gate");

const uploadConsent = element<HTMLInputElement>("upload-consent");
const keySavedConsent = element<HTMLInputElement>("key-saved-consent");
const seedConsent = element<HTMLInputElement>("seed-consent");
const publishConsent = element<HTMLInputElement>("publish-consent");
const swarmConsent = element<HTMLInputElement>("download-swarm-consent");

const uploadButton = element<HTMLButtonElement>("upload-file");
const cancelUploadButton = element<HTMLButtonElement>("cancel-upload");
const seedButton = element<HTMLButtonElement>("start-seeding");
const stopSeedButton = element<HTMLButtonElement>("stop-seeding");
const signButton = element<HTMLButtonElement>("sign-events");
const publishButton = element<HTMLButtonElement>("publish-events");
const resolveButton = element<HTMLButtonElement>("resolve-event");
const blossomFetchButton = element<HTMLButtonElement>("fetch-blossom");
const swarmFetchButton = element<HTMLButtonElement>("fetch-swarm");
const cancelDownloadButton = element<HTMLButtonElement>("cancel-download");

let pubkey: string | null = null;
// True only while a pool repair transfer is active, so replacement edits
// cancel in-progress repairs without aborting an unrelated plain fetch.
let poolRepairInProgress = false;
let sourceInspected: InspectedFile | null = null;
let inspected: InspectedFile | null = null;
let protectedEnvelope: EncryptedEnvelope | null = null;
let descriptor: BlobDescriptor | null = null;
let torrentPlan: TorrentPlan | null = null;
let signedEvents: SignedNostrEvent[] = [];
let seedSession: StopHandle | null = null;
let downloadSession: StopHandle | null = null;
let uploadController: AbortController | null = null;
let inspectionController: AbortController | null = null;
let lookupController: AbortController | null = null;
let publishController: AbortController | null = null;
let downloadController: AbortController | null = null;
let seedController: AbortController | null = null;
let resolved: ResolvedHybridEvent | null = null;
let downloadTransport: "blossom" | "swarm" | null = null;
let retrievalAttempts = 0;
const pendingPeerStops = { seed: 0, retrieval: 0 };
let publicationRevision = 0;
let resolutionRevision = 0;
let profileRevision = 0;
let pageSessionEnded = false;
let nodeServices: ReturnType<typeof mountNodeServices> | undefined;
const objectUrls = new Set<string>();
const SAFE_DOWNLOAD_MIME_TYPE = "application/octet-stream";
type SigningMethod = "nip07" | "external";

class SupersededSigningError extends Error {}

interface ExternalSigningRequest {
  readonly template: EventTemplate;
  readonly expectedPubkey: string;
  readonly resolve: (event: SignedNostrEvent) => void;
  readonly reject: (error: Error) => void;
}

let externalSigningRequest: ExternalSigningRequest | null = null;

function profile(): NetworkProfile {
  const selected = document.querySelector<HTMLInputElement>('input[name="network-profile"]:checked');
  return selected?.value === "tor" ? "tor" : "direct";
}

function signingMethod(): SigningMethod {
  const selected = document.querySelector<HTMLInputElement>('input[name="signing-method"]:checked');
  return selected?.value === "external" ? "external" : "nip07";
}

function assertTorReady(): void {
  if (profile() === "tor" && !torConsent.checked) {
    throw new Error("Confirm that the entire browser is configured through Tor before any Tor-only action.");
  }
}

function signer(): SignerPort {
  if (signingMethod() === "external") return externalSigner;
  if (!window.nostr) throw new Error("No NIP-07 signer is available in this browser.");
  return window.nostr;
}

function relays(): string[] {
  const selectedProfile = profile();
  const result = parseEndpointList(relayInput.value, (value) => normaliseRelayUrl(value, selectedProfile));
  if (result.length === 0) throw new Error("Provide at least one Nostr relay.");
  return result;
}

function trackers(): string[] {
  if (profile() === "tor") throw new Error("WebTorrent is disabled in Tor-only mode.");
  return parseEndpointList(trackerInput.value, (value) => normaliseTrackerUrl(value));
}

function setStatus(target: HTMLOutputElement, message: string, error = false): void {
  target.textContent = message;
  target.classList.toggle("error", error);
}

class PeerCleanupError extends Error {}

async function confirmPeerStopped(session: StopHandle): Promise<void> {
  try {
    await session.stop();
  } catch (error) {
    throw new PeerCleanupError(
      `Peer cleanup could not be confirmed. Close this tab to force browser peer teardown. ${safeDiagnostic(error)}`,
    );
  }
}

// While an earlier session may still be a peer, no new session of the same
// kind may join, and an unconfirmed teardown withdraws that kind of consent.
async function stopPeerSession(session: StopHandle, kind: keyof typeof pendingPeerStops): Promise<void> {
  pendingPeerStops[kind] += 1;
  refreshPeerStartButton(kind);
  try {
    await confirmPeerStopped(session);
  } catch (error) {
    (kind === "seed" ? seedConsent : swarmConsent).checked = false;
    throw error;
  } finally {
    pendingPeerStops[kind] -= 1;
    refreshPeerStartButton(kind);
  }
}

function refreshPeerStartButton(kind: keyof typeof pendingPeerStops): void {
  if (kind === "seed") seedButton.disabled = !seedStartAllowed();
  else updateRetrievalButtons();
}

function confirmPeerStoppedInBackground(
  session: StopHandle,
  target: HTMLOutputElement,
  kind: keyof typeof pendingPeerStops,
): void {
  void stopPeerSession(session, kind).catch((error) => setStatus(target, safeDiagnostic(error), true));
}

function showFacts(target: HTMLDListElement, entries: ReadonlyArray<readonly [string, string]>): void {
  target.replaceChildren();
  for (const [term, description] of entries) {
    const dt = document.createElement("dt");
    const dd = document.createElement("dd");
    dt.textContent = term;
    dd.textContent = description;
    target.append(dt, dd);
  }
}

function clearDownloads(target: HTMLDivElement): void {
  for (const anchor of target.querySelectorAll<HTMLAnchorElement>("a[href^='blob:']")) {
    URL.revokeObjectURL(anchor.href);
    objectUrls.delete(anchor.href);
  }
  target.replaceChildren();
}

function addDownload(target: HTMLDivElement, blob: Blob, fileName: string, label: string): void {
  const anchor = document.createElement("a");
  // Blob URLs inherit this application's origin. Keep even a signed, verified
  // HTML or SVG payload inert if a browser navigates instead of downloading it.
  const inertBlob = new Blob([blob], { type: SAFE_DOWNLOAD_MIME_TYPE });
  const url = URL.createObjectURL(inertBlob);
  objectUrls.add(url);
  anchor.href = url;
  anchor.download = fileName;
  anchor.rel = "noopener noreferrer";
  anchor.textContent = label;
  anchor.addEventListener("click", () => window.setTimeout(() => {
    URL.revokeObjectURL(url);
    objectUrls.delete(url);
  }, 30_000), { once: true });
  target.append(anchor);
}

function addFileEventDownload(target: HTMLDivElement, event: SignedNostrEvent): void {
  // Export the signed canonical fields only, never relay extras or local keys.
  const { id, pubkey, sig, kind, created_at, tags, content } = event;
  const json = `${JSON.stringify({ id, pubkey, sig, kind, created_at, tags, content })}\n`;
  addDownload(target, new Blob([json], { type: "application/json" }), `wildbloom-file-event-${id}.json`, "Save signed file event");
}

function externalSigningLabel(template: EventTemplate): string {
  if (template.kind === 24242) return "Blossom upload authorisation";
  if (template.kind === 27235) return "Private HTTP request authorisation (do not publish to relays)";
  if (template.kind === 10063) return "Public Blossom server-list replacement";
  if (template.kind === 1063) return "NIP-94 file event";
  if (template.kind === 2003) return "NIP-35 torrent index";
  return `Nostr kind ${template.kind} event`;
}

function clearExternalSigningPanel(): void {
  externalSigningPanel.hidden = true;
  externalSigningPurpose.textContent = "";
  externalUnsignedEvent.value = "";
  externalSignedEvent.value = "";
  clearDownloads(externalSigningLinks);
}

function abandonExternalSigning(message = "External signing was superseded."): void {
  const pending = externalSigningRequest;
  externalSigningRequest = null;
  clearExternalSigningPanel();
  pending?.reject(new SupersededSigningError(message));
}

function requestExternalSignature(template: EventTemplate): Promise<SignedNostrEvent> {
  if (externalSigningRequest) throw new Error("Finish or cancel the current external signing request first.");
  const expectedPubkey = assertHex64(externalPubkeyInput.value.trim(), "External signer public key");
  const label = externalSigningLabel(template);
  const unsignedJson = `${JSON.stringify(template, null, 2)}\n`;
  externalSigningPurpose.textContent = `${label}. Transfer only this unsigned event to the signer, then return its complete signed-event JSON.`;
  externalUnsignedEvent.value = unsignedJson;
  externalSignedEvent.value = "";
  acceptExternalSignatureButton.textContent = template.kind === 24242
    ? "Accept signature and continue upload"
    : "Accept exact signature";
  externalSigningPanel.hidden = false;
  clearDownloads(externalSigningLinks);
  addDownload(
    externalSigningLinks,
    new Blob([unsignedJson], { type: "application/json" }),
    `wildbloom-unsigned-${template.kind}.json`,
    `Download unsigned ${template.kind} event`,
  );
  setStatus(
    publishStatus,
    `${label} is waiting for an external signature. Nothing was sent to the signer or the network by Wildbloom.`,
  );
  externalSignedEvent.focus();
  return new Promise((resolve, reject) => {
    externalSigningRequest = { template: structuredClone(template), expectedPubkey, resolve, reject };
  });
}

const externalSigner: SignerPort = {
  async getPublicKey() {
    return assertHex64(externalPubkeyInput.value.trim(), "External signer public key");
  },
  async signEvent(template) {
    return requestExternalSignature(template);
  },
};

function resetPublicationAfterInspection(): void {
  nodeServices?.reset();
  publicationRevision += 1;
  if (resolvedPool && downloadController) {
    downloadController.abort();
    repairPoolConsent.checked = false;
  }
  abandonExternalSigning();
  inspectionController?.abort();
  inspectionController = null;
  uploadController?.abort();
  uploadController = null;
  publishController?.abort();
  publishController = null;
  cancelUploadButton.disabled = true;
  descriptor = null;
  publishedPool = null;
  publicTemplates = [];
  element("public-preview").hidden = true;
  element("public-events").textContent = "";
  receiptSaved.checked = false;
  receiptSaved.disabled = true;
  receiptButton.disabled = true;
  clearDownloads(receiptLinks);
  poolUploadComplete = false;
  torrentPlan = null;
  signedEvents = [];
  seedController?.abort();
  seedController = null;
  if (seedSession) confirmPeerStoppedInBackground(seedSession, publishStatus, "seed");
  seedSession = null;
  stopSeedButton.disabled = true;
  uploadConsent.checked = false;
  keySavedConsent.checked = false;
  seedConsent.checked = false;
  publishConsent.checked = false;
  uploadButton.disabled = true;
  seedButton.disabled = true;
  signButton.disabled = true;
  publishButton.disabled = true;
  clearDownloads(publishLinks);
  clearDownloads(signedEventLinks);
}

function resetInspection(): void {
  inspectionController?.abort();
  inspectionController = null;
  resetPublicationAfterInspection();
  preparedPool = null;
  sourceInspected = null;
  inspected = null;
  protectedEnvelope = null;
  recoveryKeyOutput.type = "password";
  toggleRecoveryKey.textContent = "Reveal recovery key";
  recoveryKeyOutput.value = "";
  recoveryKeyPanel.hidden = true;
  clearDownloads(recoveryLinks);
  fileFacts.replaceChildren();
}

function resetResolution(): void {
  nodeServices?.reset();
  if (resolvedPool && downloadController) abandonExternalSigning("Pool recovery was superseded.");
  resolutionRevision += 1;
  lookupController?.abort();
  lookupController = null;
  resolveButton.disabled = false;
  verifySavedEventButton.disabled = false;
  downloadController?.abort();
  downloadController = null;
  downloadTransport = null;
  poolRepairInProgress = false;
  cancelDownloadButton.disabled = true;
  if (downloadSession) confirmPeerStoppedInBackground(downloadSession, retrieveStatus, "retrieval");
  downloadSession = null;
  resolved = null;
  resolvedPool = null;
  poolCheckPanel.hidden = true;
  stopCheck.hidden = true;
  repairPoolConsent.checked = false;
  poolReplacements.value = "";
  repairPoolButton.disabled = true;
  element<HTMLElement>("pool-repair-panel").hidden = true;
  replicaInput.disabled = false;
  swarmConsent.checked = false;
  recoveryKeyInput.value = "";
  recoveryKeyField.hidden = true;
  downloadEncryptedPool.checked = false;
  element<HTMLElement>('encrypted-pool-download-field').hidden = true;
  blossomFetchButton.disabled = true;
  swarmFetchButton.disabled = true;
  resolvedFacts.replaceChildren();
  clearDownloads(retrieveLinks);
  clearDownloads(resolvedEventLinks);
}

function showResolvedEvent(nextResolved: ResolvedHybridEvent): void {
  resolved = nextResolved;
  showFacts(resolvedFacts, [
    ["Event ID", nextResolved.event.id],
    ["Author", nextResolved.event.pubkey],
    ["Public name", nextResolved.name],
    ["Public bytes", String(nextResolved.size)],
    ["SHA-256", nextResolved.sha256],
    ["Blossom", nextResolved.url],
    ["Protection", nextResolved.encryption ?? "None"],
    ["Publication", "A signature alone cannot tell you whether this record was announced."],
    ["Info hash", nextResolved.infoHash ?? "Not advertised"],
  ]);
  addFileEventDownload(resolvedEventLinks, nextResolved.event);
  recoveryKeyField.hidden = !nextResolved.encryption;
  updateRetrievalButtons();
  setStatus(retrieveStatus, nextResolved.encryption
    ? "Signed event verified. Enter the separately received recovery key when downloading."
    : "Signed event verified. The advertised payload is plaintext; no file has been downloaded.");
}

function updateUploadButton(): void {
  const keyReady = !protectedEnvelope || keySavedConsent.checked;
  receiptButton.disabled = !preparedPool || !pubkey || !!publishedPool || !!uploadController || !!downloadController;
  receiptSaved.disabled = !publishedPool;
  const recordReady = storageMode.value === "single" ? !privateTask : !!publishedPool && receiptSaved.checked;
  uploadButton.disabled = !(recordReady && uploadConsent.checked && inspected && pubkey && keyReady && !descriptor && !poolUploadComplete && !uploadController && !downloadController);
}

function seedStartAllowed(): boolean {
  return !!(seedConsent.checked && inspected && torrentPlan && !seedSession && !seedController
    && pendingPeerStops.seed === 0 && profile() === "direct");
}

function updateRetrievalButtons(): void {
  const busy = downloadController !== null;
  checkPoolButton.disabled = recoverButton.disabled = busy || uploadController !== null || !resolvedPool;
  blossomFetchButton.disabled = busy || (!resolved && !resolvedPool);
  repairPoolButton.disabled = busy || uploadController !== null || !resolvedPool || !repairPoolConsent.checked
    || pubkey !== resolvedPool.event.pubkey;
  swarmFetchButton.disabled = busy || pendingPeerStops.retrieval > 0 || !(profile() === "direct" && swarmConsent.checked && resolved?.magnetUri);
  cancelDownloadButton.disabled = !busy;
}

function updateSigningCopy(): void {
  if (storageMode.value !== "single") {
    signEventCopy.textContent = "Sign and save your private receipt before upload. Relay publication and swarm seeding are unavailable for this layout.";
    return;
  }
  if (signingMethod() === "external") {
    signEventCopy.textContent = profile() === "tor"
      ? "External signing hands off one exact encrypted NIP-94 event without installing a Tor Browser add-on. The signer still learns the public event and identity."
      : "External signing hands off the exact NIP-94 file event without giving Wildbloom a private key. Configured trackers also add a NIP-35 torrent index.";
    return;
  }
  signEventCopy.textContent = profile() === "tor"
    ? "NIP-07 signing creates one encrypted NIP-94 file event locally. A Tor Browser add-on can alter its fingerprint."
    : "NIP-07 signing creates a NIP-94 file event locally. Configured trackers also add a NIP-35 torrent index.";
}

function applySigningMethod(): void {
  const external = signingMethod() === "external";
  externalSignerIdentity.hidden = !external;
  externalPubkeyInput.disabled = !external;
  connectSignerButton.textContent = external ? "Use external signer public key" : "Connect NIP-07 signer";
  updateSigningCopy();
}

function applyProfile(): void {
  const tor = profile() === "tor";
  torBoundary.hidden = !tor;
  torConsentField.hidden = !tor;
  iceBoundary.hidden = tor;
  trackerField.hidden = tor;
  trackerInput.disabled = tor;
  seedGate.hidden = tor;
  if (tor) {
    trackerInput.value = "";
    seedConsent.checked = false;
    seedButton.disabled = true;
    blossomInput.placeholder = "http://<56-character-v3-address>.onion";
    replicaInput.placeholder = "http://<56-character-v3-address>.onion";
    relayInput.placeholder = "ws://<56-character-v3-address>.onion";
  } else {
    torConsent.checked = false;
    blossomInput.placeholder = "https://cdn.example.com";
    replicaInput.placeholder = "https://replica.example.com";
    relayInput.placeholder = "wss://relay.example.com";
  }
  const pool = storageMode.value !== "single";
  element("direct-explanation").textContent = pool
    ? "Store encrypted parts on the servers you choose. Those servers see your IP address."
    : "Nostr and Blossom, with optional WebTorrent peers. Services and peers see your IP address.";
  iceBoundary.hidden = tor || pool;
  element("audience-summary").textContent = pool
    ? "Only me. Anyone with the recovery key and enough parts can open this file. Your storage providers see your signing identity, the part sizes and your connection. No public announcement."
    : "Choose Keep for a private backup or Publish to prepare a public record. A saved signature alone does not announce a file.";
  element("preparation-guide").textContent = pool
    ? "Inspect locally, save your key separately and sign and save the receipt. Only then approve storage. Keep an independent backup of irreplaceable files."
    : "Inspect your file, save its recovery key, then approve the upload. Keep the signed file event for recovery.";
  element<HTMLElement>("storage-layout-summary").textContent = storageMode.value === "erasure"
    ? "Each node receives one encrypted part. Choose how many parts recovery needs and how many to store. Extra parts protect against node loss."
    : storageMode.value === "replicas"
      ? "Each node holds a complete encrypted copy. Any one verified copy can recover the file. Use separate failure groups."
      : "One node holds the file. This layout has no redundancy. Keep a separate backup.";
  element<HTMLElement>("pool-settings").hidden = !pool;
  element("receipt-step").hidden = !pool;
  element("public-signing").hidden = pool;
  element("public-release").hidden = pool;
  element("publish-heading").textContent = pool ? "Keep a private file" : "Publish a file";
  element<HTMLElement>("pool-copies-field").hidden = storageMode.value !== "replicas";
  element<HTMLElement>("pool-required-field").hidden = storageMode.value !== "erasure";
  element<HTMLElement>("pool-total-field").hidden = storageMode.value !== "erasure";
  blossomInput.disabled = pool;
  protectFile.disabled = pool;
  trackerField.hidden = tor || pool;
  seedGate.hidden = tor || pool;
  if (pool) {
    uploadConsentCopy.textContent = "I approve sending encrypted data to the selected locations and reading it back to check each part. No file announcement will be published.";
    updateSigningCopy();
    return;
  }
  updateSigningCopy();
  uploadConsentCopy.textContent = protectFile.checked
    ? "I understand this sends encrypted bytes and visible transfer metadata to the chosen Blossom server."
    : "I understand this sends the plaintext file, filename and MIME type to the chosen Blossom server.";
}

function guard(target: HTMLOutputElement, action: () => Promise<void>): void {
  void action().catch((error) => {
    if (!(error instanceof SupersededSigningError)) setStatus(target, safeDiagnostic(error), true);
  });
}

toggleRecoveryKey.addEventListener("click", () => {
  const reveal = recoveryKeyOutput.type === "password";
  recoveryKeyOutput.type = reveal ? "text" : "password";
  toggleRecoveryKey.textContent = reveal ? "Hide recovery key" : "Reveal recovery key";
});

for (const input of document.querySelectorAll<HTMLInputElement>('input[name="network-profile"]')) {
  input.addEventListener("change", () => {
    profileRevision += 1;
    health.clear();
    if (storageMode.value !== "single") resetInspection();
    resetPublicationAfterInspection();
    resetResolution();
    pubkey = null;
    externalPubkeyInput.value = "";
    signerStatus.textContent = "Signer not connected for this network profile";
    blossomInput.value = "";
    replicaInput.value = "";
    relayInput.value = "";
    trackerInput.value = "";
    savedEventInput.value = "";
    savedEventFileInput.value = "";
    applyProfile();
    setStatus(publishStatus, "Network profile changed. Re-enter endpoints and repeat every network consent.");
  });
}

for (const input of document.querySelectorAll<HTMLInputElement>('input[name="signing-method"]')) {
  input.addEventListener("change", () => {
    if (resolvedPool && downloadController) downloadController.abort();
    resetPublicationAfterInspection();
    pubkey = null;
    externalPubkeyInput.value = "";
    signerStatus.textContent = "Signer not connected";
    applySigningMethod();
    setStatus(publishStatus, "Signing method changed. Reconnect the signer and repeat every network consent.");
  });
}

externalPubkeyInput.addEventListener("input", () => {
  if (pubkey === null && !descriptor && !externalSigningRequest) return;
  resetPublicationAfterInspection();
  if (resolvedPool && downloadController) downloadController.abort();
  pubkey = null;
  signerStatus.textContent = "External signer public key not confirmed";
  setStatus(publishStatus, "External signer public key changed. Confirm it again before any upload authority is requested.");
});

torConsent.addEventListener("change", () => {
  if (torConsent.checked || profile() !== "tor") return;
  profileRevision += 1;
  pubkey = null;
  externalPubkeyInput.value = "";
  signerStatus.textContent = "Signer not connected for this network profile";
  resetPublicationAfterInspection();
  resetResolution();
  setStatus(publishStatus, "Tor confirmation withdrawn. Active work was cancelled and every network consent was cleared.");
  setStatus(retrieveStatus, "Tor confirmation withdrawn. Resolve the signed event again before downloading.");
});

for (const input of [storageMode, poolNodes, poolCopies, poolRequired, poolTotal]) {
  input.addEventListener("input", () => {
    if (privateTask && storageMode.value === "single") storageMode.value = "erasure";
    if (input === storageMode && (storageMode.value === "single" || element("pool-settings").hidden)) {
      fileInput.value = "";
      storeExistingEnvelope.checked = false;
      protectFile.checked = true;
      trackerInput.value = "";
    }
    if (storageMode.value !== "single") protectFile.checked = true;
    resetInspection();
    resetResolution();
    applyProfile();
    setStatus(publishStatus, "Storage layout changed. Inspect again and renew consent before uploading.");
  });
}

fileInput.addEventListener("change", () => {
  resetInspection();
  setStatus(publishStatus, "File selection changed. Inspect locally before enabling any network action.");
});

for (const input of [blossomInput, relayInput, trackerInput, replicaInput]) {
  input.addEventListener("input", () => {
    resetPublicationAfterInspection();
    resetResolution();
    setStatus(publishStatus, "Network endpoints changed. Repeat every network consent before publishing.");
    setStatus(retrieveStatus, "Network endpoints changed. Resolve the signed event again before downloading.");
  });
}

eventIdInput.addEventListener("input", () => {
  resetResolution();
  setStatus(retrieveStatus, "Event ID changed. Resolve the signed event again before downloading.");
});

savedEventInput.addEventListener("input", () => {
  resetResolution();
  savedEventFileInput.value = "";
  setStatus(retrieveStatus, "Saved event changed. Verify it locally before downloading.");
});

savedEventFileInput.addEventListener("change", () => guard(retrieveStatus, async () => {
  resetResolution();
  savedEventInput.value = "";
  const file = savedEventFileInput.files?.[0];
  setStatus(retrieveStatus, "Choose a saved event or paste its JSON, then verify it locally.");
  if (!file) return;
  if (file.size > MAX_SIGNED_EVENT_JSON_BYTES) {
    savedEventFileInput.value = "";
    throw new Error("The signed-event file exceeds the 128 KiB limit.");
  }
  const expectedRevision = resolutionRevision;
  verifySavedEventButton.disabled = true;
  try {
    const json = await file.text();
    if (resolutionRevision !== expectedRevision) return;
    savedEventInput.value = json;
    setStatus(retrieveStatus, "Saved event loaded locally. Choose Verify saved event locally before downloading.");
  } catch (error) {
    if (resolutionRevision === expectedRevision) throw error;
  } finally {
    if (resolutionRevision === expectedRevision) verifySavedEventButton.disabled = false;
  }
}));

verifySavedEventButton.addEventListener("click", () => guard(retrieveStatus, async () => {
  // Local validation needs neither a signer, Tor connection nor relay consent.
  // The selected profile still constrains every endpoint in the signed event.
  resetResolution();
  const expectedId = eventIdInput.value.trim();
  if (savedEventInput.value.length > MAX_SIGNED_EVENT_JSON_BYTES) throw new Error("Saved event is too large.");
  const raw: unknown = JSON.parse(savedEventInput.value);
  if (raw && typeof raw === "object" && "kind" in raw && raw.kind === 30078) {
    showResolvedPool(resolvePoolReceipt(savedEventInput.value, profile(), expectedId || undefined));
  } else showResolvedEvent(resolveFileEventJson(savedEventInput.value, profile(), expectedId || undefined));
}));

protectFile.addEventListener("change", () => {
  resetInspection();
  applyProfile();
  setStatus(publishStatus, "Protection choice changed. Inspect the file again before any network action.");
});
storeExistingEnvelope.addEventListener('change', () => {
  resetInspection(); applyProfile();
  setStatus(publishStatus, 'Encrypted-file storage choice changed. Inspect again and renew upload consent.');
});
downloadEncryptedPool.addEventListener('change', () => {
  downloadController?.abort();
  clearDownloads(retrieveLinks);
  recoveryKeyField.hidden = downloadEncryptedPool.checked;
  updateRetrievalButtons();
});

acceptExternalSignatureButton.addEventListener("click", () => guard(publishStatus, async () => {
  const pending = externalSigningRequest;
  if (!pending) throw new Error("There is no external signing request to complete.");
  let signed: SignedNostrEvent;
  try {
    signed = parseSignedEventJson(pending.template, externalSignedEvent.value, pending.expectedPubkey);
  } catch (error) {
    externalSignedEvent.focus();
    throw error;
  }
  externalSigningRequest = null;
  clearExternalSigningPanel();
  pending.resolve(signed);
  if (pending.template.kind === 24242 && resolvedPool && downloadController) cancelDownloadButton.focus();
  else if (pending.template.kind === 24242) cancelUploadButton.focus();
  else if (pending.template.kind === 27235 || pending.template.kind === 10063) element<HTMLButtonElement>("cancel-node-service").focus();
  else signButton.focus();
}));

cancelExternalSignatureButton.addEventListener("click", () => {
  if (!externalSigningRequest) return;
  uploadController?.abort();
  if (resolvedPool) downloadController?.abort();
  abandonExternalSigning("External signing was cancelled.");
  setStatus(publishStatus, "External signing cancelled. Nothing was signed or sent by Wildbloom.");
});

connectSignerButton.addEventListener("click", () => guard(publishStatus, async () => {
  assertTorReady();
  const expectedProfileRevision = profileRevision;
  const expectedPublicationRevision = publicationRevision;
  const selectedSigningMethod = signingMethod();
  const selectedSigner = signer();
  setStatus(publishStatus, "Waiting for the signer connection…");
  const candidate = assertHex64(await selectedSigner.getPublicKey(), "Signer public key");
  if (profileRevision !== expectedProfileRevision
    || publicationRevision !== expectedPublicationRevision
    || signingMethod() !== selectedSigningMethod) return;
  pubkey = candidate;
  signerStatus.textContent = candidate;
  updateUploadButton();
  updateRetrievalButtons();
  if (signingMethod() === "external") {
    setStatus(
      publishStatus,
      "External signer public key confirmed. Wildbloom will show unsigned JSON for manual transfer; it will not contact the signer.",
    );
  } else {
    setStatus(publishStatus, profile() === "tor"
      ? "Signer connected. A Tor Browser add-on can still alter your fingerprint; nothing has been signed or published."
      : "Signer connected. No event has been signed or published.");
  }
}));

element<HTMLButtonElement>("inspect-file").addEventListener("click", () => guard(publishStatus, async () => {
  const file = fileInput.files?.[0];
  if (!file) throw new Error("Choose a file first.");
  resetInspection();
  const controller = new AbortController();
  inspectionController = controller;
  const expectedRevision = publicationRevision;
  setStatus(publishStatus, "Hashing the source locally…");
  try {
    const nextSource = await inspectFile(file, "source", controller.signal);
    let nextEnvelope: EncryptedEnvelope | null = null;
    let existingEnvelope: File | null = null;
    let nextInspected = nextSource;
    if (storageMode.value !== 'single' && storeExistingEnvelope.checked) {
      existingEnvelope = await existingEncryptedFile(file, controller.signal);
      nextInspected = await inspectFile(existingEnvelope, 'transfer', controller.signal);
    } else if (protectFile.checked) {
      setStatus(publishStatus, "Encrypting and padding locally. No bytes have left this browser…");
      nextEnvelope = await encryptPrivacyEnvelope(file, controller.signal);
      nextInspected = await inspectFile(nextEnvelope.file, "transfer", controller.signal);
    }
    let nextPool: PreparedPool | null = null;
    if (storageMode.value !== "single") {
      const encrypted = nextEnvelope?.file ?? existingEnvelope;
      if (!encrypted) throw new Error("Pool storage requires encryption.");
      setStatus(publishStatus, "Preparing the encrypted pool layout locally…");
      nextPool = await preparePool(encrypted, storageMode.value === "erasure" ? "erasure" : "replicas",
        parsePoolNodes(poolNodes.value, profile()), Number(poolRequired.value), Number(poolTotal.value), Number(poolCopies.value), profile(), controller.signal);
    }
    if (controller.signal.aborted
      || inspectionController !== controller
      || publicationRevision !== expectedRevision
      || fileInput.files?.[0] !== file) return;

    preparedPool = nextPool;
    sourceInspected = nextSource;
    protectedEnvelope = nextEnvelope;
    inspected = nextInspected;
    if (nextEnvelope) {
      recoveryKeyOutput.value = nextEnvelope.recoveryKey;
      recoveryKeyPanel.hidden = false;
      const match = reference(nextInspected.sha256);
      const keyDocument = new Blob([
        "WILDBLOOM RECOVERY KEY: KEEP SECRET\n",
        `${nextEnvelope.recoveryKey}\n\n`,
        `File reference ${match}\nWildbloom cannot recover this key. Keep it separate from your signed record.\n`,
      ], { type: "text/plain" });
      addDownload(recoveryLinks, keyDocument, `wildbloom-key-${match}.txt`, "Download recovery key");
      showFacts(fileFacts, [
        ["File reference", match],
        ["Source name", nextSource.name],
        ["Source bytes", String(nextSource.size)],
        ["Source SHA-256", nextSource.sha256],
        [nextPool ? "Encrypted payload" : "Public payload", nextInspected.name],
        [nextPool ? "Encrypted bytes" : "Public bytes", String(nextInspected.size)],
        [nextPool ? "Encrypted SHA-256" : "Public SHA-256", nextInspected.sha256],
        ["Protection", nextEnvelope.scheme],
      ]);
    } else if (existingEnvelope) {
      showFacts(fileFacts, [['Stored bytes', String(nextInspected.size)], ['Ciphertext SHA-256', nextInspected.sha256],
        ['Protection', 'Existing FSWNENC2 file. Authentication and recovery must be checked in the original app.']]);
    } else {
      showFacts(fileFacts, [
        ["Name", nextInspected.name],
        ["Bytes", String(nextInspected.size)],
        ["MIME", nextInspected.type],
        ["SHA-256", nextInspected.sha256],
        ["Protection", "None - plaintext metadata and content will be public"],
      ]);
    }
    if (nextPool) {
      const layout = nextPool.manifest;
      const label = document.createElement("dt");
      label.textContent = "Private storage";
      const value = document.createElement("dd");
      const bytes = layout.parts.reduce((n, part) => n + part.size * layout.copies, 0);
      value.textContent = [`${bytes.toLocaleString("en-GB")} bytes across the requested layout. Locations that share power or disks may fail together.`,
        ...layout.parts.map(part => `Part ${part.index + 1} · ${part.targets.map(node => node.origin + " (" + node.failure_group + ")").join(", ")}`)].join("\n");
      fileFacts.append(label, value);
      element<HTMLElement>("pool-layout-help").textContent = nextPool.manifest.mode === "erasure"
        ? `${nextPool.manifest.total} parts on separate failure groups; any ${nextPool.manifest.required} recover the ciphertext. Up to ${nextPool.manifest.total - nextPool.manifest.required} part losses are recoverable. Stored bytes: ${nextPool.manifest.parts.reduce((sum, part) => sum + part.size, 0)} before extra copies. Save the receipt and the recovery key or original app’s recovery words.`
        : `${nextPool.manifest.copies} complete encrypted copies on separate failure groups. Save the signed receipt and the recovery key or original app’s recovery words.`;
    }
    applyProfile();
    updateUploadButton();
    setStatus(publishStatus, existingEnvelope ? 'Existing encrypted file prepared without another key. Save the private pool receipt when uploading, and keep the original app’s recovery words or key.' : nextEnvelope
      ? "Encrypted transfer payload prepared locally. Save the recovery key before enabling upload."
      : "Plaintext inspection complete. No bytes have left this browser.");
  } catch (error) {
    if (!controller.signal.aborted) throw error;
  } finally {
    if (inspectionController === controller) inspectionController = null;
  }
}));

receiptButton.addEventListener("click", () => guard(publishStatus, async () => {
  if (!preparedPool || !pubkey || publishedPool || uploadController || downloadController) return;
  assertTorReady();
  const prepared = preparedPool;
  const revision = publicationRevision;
  const controller = new AbortController();
  uploadController = controller;
  updateUploadButton();
  updateRetrievalButtons();
  cancelUploadButton.disabled = false;
  try {
    setStatus(publishStatus, "Waiting for the private receipt signature…");
    const receipt = await signPool(prepared.manifest, signer(), pubkey);
    if (controller.signal.aborted || publicationRevision !== revision || preparedPool !== prepared) return;
    publishedPool = receipt;
    savePoolReceipt(receiptLinks, receipt);
    setStatus(publishStatus, "Private receipt ready. Save it before uploading. No storage contacted.");
    receiptLinks.querySelector("a")?.focus();
  } finally {
    if (uploadController === controller) {
      uploadController = null;
      cancelUploadButton.disabled = true;
      updateUploadButton();
      updateRetrievalButtons();
    }
  }
}));
receiptSaved.addEventListener("change", () => {
  if (!receiptSaved.checked) {
    uploadController?.abort();
    abandonExternalSigning("Receipt acknowledgement withdrawn.");
  }
  updateUploadButton();
});

uploadConsent.addEventListener("change", () => {
  if (!uploadConsent.checked) {
    uploadController?.abort();
    abandonExternalSigning("Upload consent was withdrawn.");
  }
  updateUploadButton();
});
keySavedConsent.addEventListener("change", () => {
  if (!keySavedConsent.checked) {
    uploadController?.abort();
    abandonExternalSigning("Recovery-key acknowledgement was withdrawn.");
  }
  updateUploadButton();
});

uploadButton.addEventListener("click", () => guard(publishStatus, async () => {
  if (!inspected || !pubkey || !uploadConsent.checked) throw new Error("Prepare the file, connect a signer and acknowledge the upload first.");
  if (protectedEnvelope && !keySavedConsent.checked) throw new Error("Save and acknowledge the recovery key before upload.");
  assertTorReady();
  if (uploadController || downloadController) throw new Error("A transfer is already in progress.");
  if (storageMode.value !== "single") {
    await uploadPreparedPool();
    return;
  }
  if (privateTask) throw new Error("Choose Publish and prepare a new file to publish.");
  const expectedRevision = publicationRevision;
  const selectedInspected = inspected;
  const selectedPubkey = pubkey;
  const selectedProfile = profile();
  const selectedSigningMethod = signingMethod();
  const selectedSigner = signer();
  const server = normaliseBlossomServer(blossomInput.value, selectedProfile);
  const selectedTrackers = selectedProfile === "direct" ? trackers() : [];
  const controller = new AbortController();
  uploadController = controller;
  updateUploadButton();
  cancelUploadButton.disabled = false;
  try {
    setStatus(publishStatus, "Requesting a short-lived, server-and-hash-scoped upload signature…");
    const nextDescriptor = await uploadToBlossom(selectedInspected, server, selectedSigner, selectedPubkey, {
      fetchImpl: fetch,
      profile: selectedProfile,
      signal: controller.signal,
      ...(selectedSigningMethod === "external" ? { authorisationLifetimeSeconds: 300 } : {}),
    });
    if (controller.signal.aborted || publicationRevision !== expectedRevision || inspected !== selectedInspected) return;
    let nextTorrentPlan: TorrentPlan | null = null;
    if (selectedTrackers.length > 0) {
      setStatus(publishStatus, "Blossom accepted the exact payload. Building torrent metadata locally…");
      nextTorrentPlan = await createHybridTorrent(selectedInspected, nextDescriptor.url, selectedTrackers);
    }
    if (controller.signal.aborted || publicationRevision !== expectedRevision || inspected !== selectedInspected) return;
    const publication: HybridPublication = {
      inspected: selectedInspected,
      descriptor: nextDescriptor,
      ...(nextTorrentPlan ? { torrent: nextTorrentPlan } : {}),
      ...(protectedEnvelope ? { encryption: protectedEnvelope.scheme } : {}),
    };
    publicTemplates = [buildFileEvent(publication)];
    if (nextTorrentPlan) publicTemplates.push(buildTorrentEvent(selectedInspected, nextTorrentPlan));
    element("public-events").textContent = JSON.stringify(
      publicTemplates.map(event => ({ ...event, pubkey: selectedPubkey })), null, 2);
    element("public-preview").hidden = false;
    descriptor = nextDescriptor;
    torrentPlan = nextTorrentPlan;
    const facts: Array<readonly [string, string]> = [
      ["Public payload", selectedInspected.name],
      ["Public bytes", String(selectedInspected.size)],
      ["Public SHA-256", selectedInspected.sha256],
      ["Blossom", nextDescriptor.url],
      ["Blossom URI", buildBlossomUri(selectedInspected, server, selectedPubkey, selectedProfile)],
    ];
    if (nextTorrentPlan) facts.push(["Info hash", nextTorrentPlan.infoHash], ["Magnet", nextTorrentPlan.magnetUri]);
    showFacts(fileFacts, facts);
    clearDownloads(publishLinks);
    if (nextTorrentPlan) {
      addDownload(publishLinks, nextTorrentPlan.torrentBlob, `${selectedInspected.name}.torrent`, "Download .torrent metadata");
      seedButton.disabled = !seedStartAllowed();
    }
    signButton.disabled = false;
    setStatus(publishStatus, torrentPlan
      ? "Encrypted hybrid metadata is staged. Nothing has been seeded or published to Nostr."
      : selectedProfile === "tor"
        ? "Tor-only Blossom metadata is staged. No clearnet fallback or torrent metadata was created."
        : "Blossom metadata is staged. No torrent metadata was created or Nostr event published.");
  } catch (error) {
    if (!(controller.signal.aborted && publicationRevision !== expectedRevision)) throw error;
  } finally {
    if (uploadController === controller) {
      uploadController = null;
      cancelUploadButton.disabled = true;
      updateUploadButton();
    }
  }
}));

cancelUploadButton.addEventListener("click", () => {
  if (!uploadController) return;
  uploadController.abort();
  abandonExternalSigning("The Blossom upload was cancelled.");
  cancelUploadButton.disabled = true;
  setStatus(publishStatus, "Cancelling the Blossom upload…");
});

seedConsent.addEventListener("change", () => {
  if (!seedConsent.checked) {
    seedController?.abort();
    seedController = null;
    if (seedSession) {
      const session = seedSession;
      seedSession = null;
      confirmPeerStoppedInBackground(session, publishStatus, "seed");
    }
    stopSeedButton.disabled = true;
  }
  seedButton.disabled = !seedStartAllowed();
});

seedButton.addEventListener("click", () => guard(publishStatus, async () => {
  if (!inspected || !torrentPlan || !seedConsent.checked) throw new Error("Build the torrent and acknowledge swarm visibility first.");
  if (seedController || seedSession) throw new Error("WebTorrent is already starting or seeding.");
  if (pendingPeerStops.seed > 0) throw new Error("Wait for the previous seeding session to stop.");
  const controller = new AbortController();
  seedController = controller;
  setStatus(publishStatus, "Joining the WebTorrent swarm…");
  seedButton.disabled = true;
  stopSeedButton.disabled = false;
  try {
    seedSession = await startBrowserSeeding(inspected, torrentPlan, profile(), undefined, controller.signal);
    if (seedController === controller) seedController = null;
    stopSeedButton.disabled = false;
    setStatus(publishStatus, `Seeding ${torrentPlan.infoHash}. Keep this tab open to remain a peer.`);
  } catch (error) {
    // A cancelled attempt must not reset controls or status that now belong to
    // a newer one; cleanup failures are still reported.
    if (seedController === controller) {
      seedController = null;
      stopSeedButton.disabled = true;
      seedButton.disabled = !seedStartAllowed();
    } else if ((seedController || seedSession) && controller.signal.aborted
      && error instanceof Error && error.message === "WebTorrent seeding cancelled.") {
      return;
    }
    throw error;
  }
}));

stopSeedButton.addEventListener("click", () => guard(publishStatus, async () => {
  if (seedController) {
    seedController.abort();
    stopSeedButton.disabled = true;
    setStatus(publishStatus, "Cancelling WebTorrent startup…");
    return;
  }
  if (!seedSession) return;
  const session = seedSession;
  seedSession = null;
  stopSeedButton.disabled = true;
  await stopPeerSession(session, "seed");
  setStatus(publishStatus, "Peer seeding stopped. Blossom and published relay events are unchanged.");
}));

signButton.addEventListener("click", () => guard(publishStatus, async () => {
  if (!inspected || !descriptor || !pubkey) throw new Error("Complete the Blossom stage first.");
  assertTorReady();
  const expectedRevision = publicationRevision;
  const [fileTemplate, torrentTemplate] = publicTemplates;
  if (!fileTemplate || privateTask || storageMode.value !== "single") throw new Error("Prepare a new public record first.");
  const selectedPubkey = pubkey;
  const selectedProfile = profile();
  const selectedSigningMethod = signingMethod();
  const selectedSigner = signer();
  signButton.disabled = true;
  setStatus(publishStatus, "Waiting for approval of the file-recovery record in your signer…");
  try {
    const fileEvent = await signEventExactly(fileTemplate, selectedSigner, selectedPubkey);
    if (publicationRevision !== expectedRevision || profile() !== selectedProfile) return;
    const nextSignedEvents = [fileEvent];
    if (torrentTemplate) {
      const torrentEvent = await signEventExactly(
        torrentTemplate,
        selectedSigner,
        selectedPubkey,
      );
      if (publicationRevision !== expectedRevision || profile() !== selectedProfile) return;
      nextSignedEvents.push(torrentEvent);
    }
    signedEvents = nextSignedEvents;
    clearDownloads(signedEventLinks);
    addFileEventDownload(signedEventLinks, fileEvent);
    publishButton.disabled = !publishConsent.checked || storageMode.value !== "single";
    const identifiers = signedEvents.map((event) => `${event.kind}: ${event.id}`).join("\n");
    setStatus(
      publishStatus,
      `${selectedSigningMethod === "external" ? "Exact external signatures accepted" : "Signed locally through NIP-07"}.\n${identifiers}\nNo relay publication yet.`,
    );
  } finally {
    if (publicationRevision === expectedRevision) signButton.disabled = false;
  }
}));

publishConsent.addEventListener("change", () => {
  if (!publishConsent.checked) publishController?.abort();
  publishButton.disabled = !(publishConsent.checked && signedEvents.length > 0);
});

publishButton.addEventListener("click", () => guard(publishStatus, async () => {
  if (!publishConsent.checked || signedEvents.length === 0) throw new Error("Review, sign and acknowledge public relay publication first.");
  assertTorReady();
  if (publishController) throw new Error("Relay publication is already in progress.");
  const expectedRevision = publicationRevision;
  const selectedProfile = profile();
  const targets = relays();
  const events = [...signedEvents];
  const controller = new AbortController();
  publishController = controller;
  publishButton.disabled = true;
  const lines: string[] = [];
  try {
    for (const event of events) {
      const results = await publishToRelays(targets, event, selectedProfile, controller.signal);
      if (controller.signal.aborted || publicationRevision !== expectedRevision || profile() !== selectedProfile) return;
      for (const result of results) lines.push(`${event.kind} ${result.relay}: ${result.ok ? "accepted" : "failed"} - ${result.message}`);
    }
    const accepted = lines.filter((line) => line.includes(": accepted -")).length;
    setStatus(publishStatus, `Relay publication finished (${accepted}/${lines.length} acknowledgements).\n${lines.join("\n")}`, accepted === 0);
  } finally {
    if (publishController === controller) publishController = null;
  }
}));

resolveButton.addEventListener("click", () => guard(retrieveStatus, async () => {
  assertTorReady();
  const eventId = assertHex64(eventIdInput.value.trim(), "Event ID");
  const selectedProfile = profile();
  const targets = relays();
  resetResolution();
  const controller = new AbortController();
  lookupController = controller;
  const expectedRevision = resolutionRevision;
  resolveButton.disabled = true;
  setStatus(retrieveStatus, "Querying the chosen relays and verifying the returned signature…");
  try {
    const nextResolved = await resolveFromRelays(targets, eventId, selectedProfile, controller.signal);
    if (controller.signal.aborted
      || lookupController !== controller
      || resolutionRevision !== expectedRevision
      || profile() !== selectedProfile
      || eventIdInput.value.trim().toLowerCase() !== eventId) return;
    showResolvedEvent(nextResolved);
  } catch (error) {
    if (!controller.signal.aborted) throw error;
  } finally {
    if (lookupController === controller) {
      lookupController = null;
      resolveButton.disabled = false;
    }
  }
}));

function poolReportText(report: PoolReport): string {
  const counts = report.verified.join(", ");
  return report.protected
    ? `Requested layout verified at ${new Date(report.observedAt).toISOString()}. Verified copies per part: ${counts}. Save the signed pool receipt and recovery key or original app’s recovery words. Future retention depends on the nodes.`
    : `Storage deficit: verified copies per part ${counts}. ${report.recoverable ? "Enough parts were verified to recover now." : "The recovery threshold has not been verified."} Keep the receipt; retry upload or repair when nodes are available.`;
}

function savePoolReceipt(target: HTMLDivElement, receipt: PoolReceipt): void {
  addDownload(target, new Blob([JSON.stringify(receipt.event, null, 2)], { type: "application/json" }),
    `wildbloom-pool-${reference(receipt.manifest.payload.sha256)}-${receipt.event.id}.json`, "Download private signed pool receipt");
}

function showResolvedPool(receipt: PoolReceipt): void {
  resolvedPool = receipt;
  health.open(receipt);
  const m = receipt.manifest;
  showFacts(resolvedFacts, [
    ["Receipt ID", receipt.event.id], ["Author", receipt.event.pubkey], ["Storage", m.mode],
    ["Recovery", `${m.required} of ${m.total} parts; ${m.copies} configured copies per part`],
    ["Ciphertext SHA-256", m.payload.sha256], ["Ciphertext bytes", String(m.payload.size)],
    ["Approved nodes", m.parts.map((part) => `Part ${part.index + 1}: ${part.targets.map((node) => `${node.origin} (${node.failure_group})`).join(", ")}`).join("\n")],
  ]);
  savePoolReceipt(resolvedEventLinks, receipt);
  recoveryKeyField.hidden = downloadEncryptedPool.checked;
  element<HTMLElement>('encrypted-pool-download-field').hidden = false;
  replicaInput.disabled = true;
  element<HTMLElement>("pool-repair-panel").hidden = false;
  updateRetrievalButtons();
  setStatus(retrieveStatus, "Pool receipt verified locally. Check the author and approved nodes above. Enter its recovery key to decrypt here, or choose an encrypted download to open in the original app. A receipt is not evidence of current storage.");
}

async function uploadPreparedPool(): Promise<void> {
  if (!preparedPool || !pubkey) throw new Error("Inspect the pool layout and connect its signer first.");
  const prepared = preparedPool, owner = pubkey, selectedSigner = signer();
  const revision = publicationRevision;
  const controller = new AbortController();
  uploadController = controller;
  updateUploadButton();
  updateRetrievalButtons();
  cancelUploadButton.disabled = false;
  try {
    const receipt = publishedPool;
    if (!receipt || !receiptSaved.checked) throw new Error("Sign and save your private receipt first.");
    const result = await uploadPool(prepared, receipt, selectedSigner, owner, {
      profile: profile(), signal: controller.signal,
      ...(signingMethod() === "external" ? { authorisationLifetimeSeconds: 300 } : {}),
      progress: (message) => { if (!controller.signal.aborted) setStatus(publishStatus, `${message} The signed receipt is available above.`); },
    });
    if (controller.signal.aborted || publicationRevision !== revision) return;
    poolUploadComplete = result.protected;
    setStatus(publishStatus, poolReportText(result), !result.protected);
  } finally {
    if (uploadController === controller) {
      uploadController = null;
      cancelUploadButton.disabled = true;
      updateUploadButton();
      updateRetrievalButtons();
    }
  }
}

stopCheck.addEventListener("click", () => cancelDownloadButton.click());
checkPoolButton.addEventListener("click", () => guard(retrieveStatus, async () => {
  const receipt = resolvedPool;
  if (!receipt || uploadController || downloadController) return;
  assertTorReady();
  const controller = new AbortController();
  const { signal } = controller;
  downloadController = controller;
  stopCheck.hidden = false;
  updateRetrievalButtons();
  updateUploadButton();
  try {
    const result = await checkPool(receipt, { profile: profile(), signal,
      progress: message => { if (!signal.aborted) setStatus(retrieveStatus, message); } });
    if (signal.aborted || receipt !== resolvedPool) return;
    health.open(receipt, result);
    setStatus(retrieveStatus, "Storage check complete. Review the time and results above.");
  } catch (error) {
    if (!signal.aborted) throw error;
    if (receipt === resolvedPool) setStatus(retrieveStatus, "Check interrupted. No new result. Previous checks keep their original times.");
  } finally {
    if (downloadController === controller) {
      downloadController = null;
      stopCheck.hidden = true;
    }
    updateRetrievalButtons();
    updateUploadButton();
  }
}));
recoverButton.addEventListener("click", () => {
  if (!downloadEncryptedPool.checked && !recoveryKeyInput.value.trim()) {
    recoveryKeyInput.focus();
    setStatus(retrieveStatus, "Enter the matching key saved separately from the receipt.");
    return;
  }
  guard(retrieveStatus, () => retrievePool(false));
});

async function retrievePool(repair: boolean): Promise<void> {
  if (!resolvedPool) throw new Error("Verify a pool receipt first.");
  assertTorReady();
  if (downloadController || uploadController) throw new Error("A transfer is already in progress.");
  let receipt = resolvedPool;
  const revision = resolutionRevision;
  if (repair && (!repairPoolConsent.checked || pubkey !== receipt.event.pubkey)) throw new Error("Connect the receipt author’s signer and approve repair first.");
  const key = recoveryKeyInput.value.trim();
  const keepEncrypted = downloadEncryptedPool.checked;
  if (!repair && !keepEncrypted && !key) throw new Error("Enter the separately received recovery key, or choose to download the encrypted file.");
  const controller = new AbortController();
  downloadController = controller;
  downloadTransport = "blossom";
  poolRepairInProgress = repair;
  updateRetrievalButtons();
  updateUploadButton();
  clearDownloads(retrieveLinks);
  const options = { profile: profile(), signal: controller.signal,
    progress: (message: string) => { if (!controller.signal.aborted) setStatus(retrieveStatus, message); },
    ...(signingMethod() === "external" ? { authorisationLifetimeSeconds: 300 } : {}),
  };
  try {
    if (repair) {
      if (poolReplacements.value.trim()) {
        const next = extendPool(receipt.manifest, poolReplacements.value);
        receipt = await signPool(next, signer(), receipt.event.pubkey);
        controller.signal.throwIfAborted();
        if (resolutionRevision !== revision) return;
        clearDownloads(resolvedEventLinks);
        showResolvedPool(receipt);
        poolReplacements.value = "";
      }
      const prepared = await preparePoolRepair(receipt, options);
      controller.signal.throwIfAborted();
      const result = await uploadPool(prepared, receipt, signer(), receipt.event.pubkey, options);
      if (!controller.signal.aborted && resolutionRevision === revision) setStatus(retrieveStatus, poolReportText(result), !result.protected);
    } else {
      const ciphertext = await fetchPool(receipt, options);
      if (keepEncrypted) {
        if (controller.signal.aborted || resolutionRevision !== revision) return;
        addDownload(retrieveLinks, ciphertext, 'recovered-encrypted.fswnenc', 'Save verified encrypted file');
        setStatus(retrieveStatus, 'Pool parts and reconstructed ciphertext hash verified. Open this encrypted file in the app that made it to authenticate and restore it.');
        return;
      }
      const file = await decryptPrivacyEnvelope(ciphertext, key, controller.signal);
      if (controller.signal.aborted || resolutionRevision !== revision) return;
      recoveryKeyInput.value = "";
      addDownload(retrieveLinks, file, file.name, `Save verified ${file.name}`);
      setStatus(retrieveStatus, "Pool parts, reconstructed ciphertext and AES-GCM authentication verified. Save the locally decrypted file.");
    }
  } finally {
    if (downloadController === controller) { downloadController = null; downloadTransport = null; poolRepairInProgress = false; }
    updateRetrievalButtons();
    updateUploadButton();
  }
}

repairPoolConsent.addEventListener("change", () => {
  if (!repairPoolConsent.checked) { downloadController?.abort(); abandonExternalSigning("Repair consent was withdrawn."); }
  updateRetrievalButtons();
});
poolReplacements.addEventListener("input", () => {
  if (poolRepairInProgress) {
    downloadController?.abort();
    abandonExternalSigning("Replacement destinations changed.");
  }
  repairPoolConsent.checked = false;
  updateRetrievalButtons();
});
repairPoolButton.addEventListener("click", () => guard(retrieveStatus, () => retrievePool(true)));

async function revealPayload(blob: Blob, event: ResolvedHybridEvent, signal: AbortSignal): Promise<File | Blob> {
  if (!event.encryption) return blob;
  const key = recoveryKeyInput.value.trim();
  if (!key) throw new Error("Enter the separately received recovery key.");
  const decrypted = await decryptPrivacyEnvelope(blob, key, signal);
  if (signal.aborted) throw new Error("Local decryption cancelled.");
  recoveryKeyInput.value = "";
  return decrypted;
}

blossomFetchButton.addEventListener("click", () => guard(retrieveStatus, async () => {
  if (resolvedPool) {
    await retrievePool(false);
    return;
  }
  if (!resolved) throw new Error("Resolve a signed event first.");
  assertTorReady();
  if (downloadController) throw new Error("A download is already in progress.");
  const selectedResolved = resolved;
  const selectedProfile = profile();
  const selectedReplica = replicaInput.value.trim();
  const expectedRevision = resolutionRevision;
  const controller = new AbortController();
  downloadController = controller;
  retrievalAttempts += 1;
  downloadTransport = "blossom";
  updateRetrievalButtons();
  clearDownloads(retrieveLinks);
  try {
    setStatus(retrieveStatus, "Downloading from Blossom and verifying signed size and SHA-256…");
    const verified = await fetchVerifiedBlob(selectedResolved, {
      fetchImpl: fetch,
      profile: selectedProfile,
      signal: controller.signal,
      replicaServer: selectedReplica,
    });
    const payload = await revealPayload(verified, selectedResolved, controller.signal);
    if (controller.signal.aborted
      || resolutionRevision !== expectedRevision
      || resolved !== selectedResolved
      || profile() !== selectedProfile) return;
    const downloadName = payload instanceof File ? payload.name : selectedResolved.name;
    addDownload(retrieveLinks, payload, downloadName, `Save verified ${downloadName}`);
    setStatus(retrieveStatus, selectedResolved.encryption
      ? "Ciphertext and AES-GCM authentication verified. The save link points to locally decrypted bytes."
      : "Blossom download verified. The save link points to the checked local bytes.");
  } catch (error) {
    if (!(controller.signal.aborted && resolutionRevision !== expectedRevision)) throw error;
  } finally {
    if (downloadController === controller) {
      downloadController = null;
      downloadTransport = null;
    }
    updateRetrievalButtons();
  }
}));

swarmConsent.addEventListener("change", () => {
  if (!swarmConsent.checked) {
    if (downloadTransport === "swarm") {
      setStatus(retrieveStatus, "Leaving the WebTorrent swarm…");
      downloadController?.abort();
    }
    if (downloadSession) {
      const session = downloadSession;
      const expectedRevision = resolutionRevision;
      downloadSession = null;
      setStatus(retrieveStatus, "Leaving the WebTorrent swarm…");
      void stopPeerSession(session, "retrieval").then(
        () => {
          if (resolutionRevision === expectedRevision && !swarmConsent.checked) {
            setStatus(retrieveStatus, "Swarm participation stopped. Previously received local bytes are unchanged.");
          }
        },
        (error) => setStatus(retrieveStatus, safeDiagnostic(error), true),
      );
    }
  }
  updateRetrievalButtons();
});

swarmFetchButton.addEventListener("click", () => guard(retrieveStatus, async () => {
  if (!resolved || !resolved.magnetUri || !swarmConsent.checked) throw new Error("Resolve a torrent event and acknowledge swarm visibility first.");
  if (downloadController) throw new Error("A download is already in progress.");
  if (pendingPeerStops.retrieval > 0) throw new Error("Wait for the previous swarm session to stop.");
  const selectedResolved = resolved;
  const selectedProfile = profile();
  const expectedRevision = resolutionRevision;
  const expectedAttempts = retrievalAttempts;
  if (downloadSession) {
    const previousSession = downloadSession;
    downloadSession = null;
    setStatus(retrieveStatus, "Leaving the previous WebTorrent swarm session…");
    await stopPeerSession(previousSession, "retrieval");
    // Consent, the event or another download may have changed during cleanup.
    if (!swarmConsent.checked
      || downloadController
      || retrievalAttempts !== expectedAttempts
      || resolved !== selectedResolved
      || resolutionRevision !== expectedRevision
      || profile() !== selectedProfile) {
      if (!downloadController && retrievalAttempts === expectedAttempts && resolutionRevision === expectedRevision) {
        setStatus(retrieveStatus, "Previous swarm session stopped. No new swarm download was started.");
      }
      return;
    }
  }
  const controller = new AbortController();
  downloadController = controller;
  retrievalAttempts += 1;
  downloadTransport = "swarm";
  updateRetrievalButtons();
  clearDownloads(retrieveLinks);
  let provisionalSession: StopHandle | null = null;
  let cleanupError: unknown;
  try {
    setStatus(retrieveStatus, "Joining the swarm. Waiting for verified bytes…");
    const result = await downloadFromSwarm(selectedResolved, (progress, speed) => {
      if (!controller.signal.aborted && resolutionRevision === expectedRevision && resolved === selectedResolved) {
        setStatus(retrieveStatus, `Swarm download ${(progress * 100).toFixed(1)}% · ${(speed / 1024).toFixed(1)} KiB/s`);
      }
    }, selectedProfile, undefined, controller.signal);
    provisionalSession = result.session;
    if (controller.signal.aborted
      || resolutionRevision !== expectedRevision
      || resolved !== selectedResolved
      || profile() !== selectedProfile) return;
    const payload = await revealPayload(result.blob, selectedResolved, controller.signal);
    if (controller.signal.aborted
      || resolutionRevision !== expectedRevision
      || resolved !== selectedResolved
      || profile() !== selectedProfile) return;
    const downloadName = payload instanceof File ? payload.name : selectedResolved.name;
    addDownload(retrieveLinks, payload, downloadName, `Save verified ${downloadName}`);
    downloadSession = result.session;
    provisionalSession = null;
    setStatus(retrieveStatus, selectedResolved.encryption
      ? "Swarm ciphertext, SHA-256 and AES-GCM authentication verified."
      : "Swarm download verified against the signed SHA-256.");
  } catch (error) {
    if (error instanceof PeerCleanupError
      || !(controller.signal.aborted && (resolutionRevision !== expectedRevision || !swarmConsent.checked))) throw error;
  } finally {
    if (provisionalSession) {
      try {
        await confirmPeerStopped(provisionalSession);
      } catch (error) {
        cleanupError = error;
      }
    }
    if (downloadController === controller) {
      downloadController = null;
      downloadTransport = null;
    }
    if (cleanupError) swarmConsent.checked = false;
    updateRetrievalButtons();
    if (!cleanupError && controller.signal.aborted && !swarmConsent.checked
      && resolutionRevision === expectedRevision) {
      setStatus(retrieveStatus, "Swarm participation stopped. No peer session was retained.");
    }
    if (cleanupError) throw cleanupError;
  }
}));

cancelDownloadButton.addEventListener("click", () => {
  if (!downloadController) return;
  downloadController.abort();
  if (resolvedPool) abandonExternalSigning("Pool recovery or repair was cancelled.");
  cancelDownloadButton.disabled = true;
  setStatus(retrieveStatus, "Cancelling the active download…");
});

function endPageSession(): void {
  if (pageSessionEnded) return;
  pageSessionEnded = true;
  health.clear();
  profileRevision += 1;
  const peerSessions = [seedSession, downloadSession].filter((session): session is StopHandle => session !== null);
  seedSession = null;
  downloadSession = null;
  resetInspection();
  resetResolution();
  pubkey = null;
  fileInput.value = "";
  poolNodes.value = "";
  storageMode.value = "single";
  poolCopies.value = "2";
  poolRequired.value = "2";
  poolTotal.value = "4";
  blossomInput.value = "";
  replicaInput.value = "";
  relayInput.value = "";
  trackerInput.value = "";
  eventIdInput.value = "";
  savedEventInput.value = "";
  savedEventFileInput.value = "";
  externalPubkeyInput.value = "";
  torConsent.checked = false;
  signerStatus.textContent = "Signer not connected; the previous page session ended";
  for (const url of objectUrls) URL.revokeObjectURL(url);
  objectUrls.clear();
  applyProfile();
  applySigningMethod();
  setStatus(publishStatus, "Previous page session cleared during navigation. Re-enter the file, endpoints and signer to begin again.");
  setStatus(retrieveStatus, "Previous page session cleared during navigation. Resolve the signed event again to begin a new retrieval.");
  for (const session of peerSessions) void session.stop().catch(() => undefined);
}

window.addEventListener("pagehide", endPageSession);
nodeServices = mountNodeServices({
  profile, ready: assertTorReady, relays,
  buyer: () => { if (!pubkey || pageSessionEnded) throw new Error("Connect your signer first."); return { signer: signer(), pubkey }; },
  origin: () => blossomInput.value,
  selectOrigin: (origin) => { blossomInput.value = origin; blossomInput.dispatchEvent(new Event("input", { bubbles: true })); },
  resolved: () => resolved, pool: () => resolvedPool,
  cancelSigning: () => abandonExternalSigning("Service action cancelled."),
});
window.addEventListener("pageshow", (event) => {
  // A restored page would otherwise keep the old JavaScript heap. Recreate the
  // document after clearing it so a BFCache return always starts a new session.
  if (event.persisted) window.location.reload();
});

applyProfile();
applySigningMethod();

// The client is a separate view reached only by an explicit link, so the
// overview never presents itself as an upload service. Fragments never reach
// the server, so this needs no extra route.
const overviewView = element<HTMLDivElement>("overview");
const clientView = element<HTMLDivElement>("client");

function showRequestedView(moveFocus: boolean): void {
  const choosingStorage = location.hash === "#client-keep" || location.hash === "#client-public";
  const sharing = location.hash === "#client-share";
  if (choosingStorage || sharing) {
    privateTask = location.hash === "#client-keep";
    resetInspection();
    resetResolution();
    trackerInput.value = "";
    fileInput.value = "";
    storeExistingEnvelope.checked = false;
    protectFile.checked = true;
    storageMode.value = privateTask ? "erasure" : "single";
    storageMode.querySelector<HTMLOptionElement>('option[value="single"]')!.disabled = privateTask;
    applyProfile();
    setStatus(publishStatus, privateTask ? "Keep a private file. Choose your storage and prepare a file." : "Choose a new file. Review what will be public before signing.");
  }
  // The explicit Publish route can only create a new public record.
  // The legacy setup route still exposes every supported layout.
  storageMode.disabled = location.hash === "#client-public";
  for (const id of ["client-setup", "client-publish", "client-retrieve"]) element(id).hidden = sharing;
  element("public-endpoints").hidden = location.hash === "#client-keep";
  element("client-services").hidden = sharing || location.hash === "#client-keep";
  element("client-share").hidden = !sharing;
  const destinations: Record<string, string> = {
    "#client-keep": "connection-heading",
    "#client-public": "connection-heading",
    "#client-share": "share-heading",
    "#client-setup": "connection-heading",
    "#client-publish": "publish-heading",
    "#client-retrieve": "retrieve-heading",
    "#client-services": "node-services-heading",
  };
  const headingId = destinations[location.hash];
  const showClient = location.hash === "#client" || Boolean(headingId);
  overviewView.hidden = showClient;
  clientView.hidden = !showClient;
  if (showClient) {
    document.querySelector<HTMLVideoElement>("#recovery-film")?.pause();
    document.querySelectorAll<HTMLAnchorElement>(".workspace-nav a").forEach((link) => {
      if (link.hash === location.hash) link.setAttribute("aria-current", "location");
      else link.removeAttribute("aria-current");
    });
    if (headingId) {
      if (location.hash === "#client-retrieve") element<HTMLDetailsElement>("saved-recovery").open = true;
      element<HTMLElement>(choosingStorage ? "client-setup" : location.hash.slice(1)).scrollIntoView();
    } else window.scrollTo(0, 0);
    if (moveFocus) element<HTMLHeadingElement>(headingId ?? "client-heading").focus({ preventScroll: true });
    return;
  }
  const target = location.hash.length > 1 ? document.getElementById(location.hash.slice(1)) : null;
  if (target && overviewView.contains(target)) target.scrollIntoView();
}

window.addEventListener("hashchange", () => showRequestedView(true));
showRequestedView(false);
