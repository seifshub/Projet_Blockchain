// Small helpers shared by the two pages. Values always go through textContent, never
// innerHTML: a file name could contain HTML.
import { fingerprintOf } from "./proof.js";

export const $ = (id) => document.getElementById(id);

export const REASONS = ["Issued in error", "Fraud", "Administrative decision", "Other"];

/** Creates an element: el("p", { className: "note" }, "text", child, ...) */
export function el(tag, properties = {}, ...children) {
  const node = Object.assign(document.createElement(tag), properties);
  node.append(...children);
  return node;
}

/** Reads a PDF chosen by the user and returns its name and fingerprint. */
export async function readPdf(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (new TextDecoder("latin1").decode(bytes.subarray(0, 5)) !== "%PDF-") throw new Error(`${file.name} is not a PDF file`);
  return { name: file.name, fingerprint: await fingerprintOf(bytes) };
}

/** Disables the page's controls during an action, then restores them. */
export async function locked(action) {
  const controls = [...document.querySelectorAll("button, input, select")].filter((c) => !c.disabled);
  controls.forEach((c) => (c.disabled = true));
  try {
    await action();
  } finally {
    controls.forEach((c) => (c.disabled = false));
  }
}

/** Shows a message box: kind is "good", "bad", "neutral" or "wait". */
export function show(box, kind, title, ...details) {
  box.className = `result ${kind}`;
  box.replaceChildren(el("strong", {}, title), ...details.map((d) => (typeof d === "string" ? el("p", {}, d) : d)));
  box.hidden = false;
}

/** A list of label / value pairs. */
export function facts(entries) {
  return el("dl", {}, ...entries.flatMap(([label, value]) => [el("dt", {}, label), el("dd", {}, String(value))]));
}
