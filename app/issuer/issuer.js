// Page of the issuing application. It computes the fingerprints and asks the local
// server to do the rest.
import { $, el, facts, readPdf, REASONS, show } from "./ui.js";

let selected = []; // { name, fingerprint, status, note }
let batch = null; // number of the batch made of exactly these diplomas, if already issued

async function api(path, body) {
  let response;
  try {
    response = await fetch(path, body && {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error("The issuing application does not answer: is it still running in the terminal?");
  }
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
}

/** Disables the buttons while a transaction is running, then restores them. */
async function busy(box, message, action) {
  const controls = [...document.querySelectorAll("button, input, select")].filter((c) => !c.disabled);
  controls.forEach((c) => (c.disabled = true));
  show(box, "wait", message);
  try {
    await action();
  } catch (error) {
    show(box, "bad", "Not done", error.message);
  } finally {
    controls.forEach((c) => (c.disabled = false));
  }
}

const LABELS = { Unknown: "No individual record", Valid: "Issued", Revoked: "Revoked" };

function drawSelection() {
  $("selection").hidden = selected.length === 0;
  $("rows").replaceChildren(...selected.map(({ name, fingerprint, status, note }) =>
    el("tr", {},
      el("td", {}, name),
      el("td", {}, el("code", { title: fingerprint }, `${fingerprint.slice(0, 14)}…${fingerprint.slice(-6)}`)),
      el("td", {}, el("span", { className: `tag ${note ? "Valid" : status}` }, note ?? LABELS[status])))));
  const single = $("mode-single").checked;
  const count = `${selected.length} diploma${selected.length > 1 ? "s" : ""}`;
  $("issue").textContent = single ? `Issue ${count} one by one` : `Issue ${count} as a class`;
}

async function refreshStatuses() {
  const { statuses, batchId } = await api("/api/status", { fingerprints: selected.map((d) => d.fingerprint) });
  batch = batchId;
  statuses.forEach((status, i) => {
    selected[i].status = status;
    selected[i].note = batch && status === "Unknown" ? `Issued in batch ${batch}` : undefined;
  });
  drawSelection();
}

$("diplomas").addEventListener("change", async ({ target }) => {
  const box = $("issue-result");
  box.hidden = true;
  selected = [];
  try {
    const diplomas = await Promise.all([...target.files].map(readPdf));
    const names = new Map();
    for (const { name, fingerprint } of diplomas) {
      if (names.has(fingerprint)) throw new Error(`${name} and ${names.get(fingerprint)} are the same file`);
      names.set(fingerprint, name);
    }
    selected = diplomas;
    if (selected.length > 0) await refreshStatuses();
  } catch (error) {
    selected = [];
    target.value = "";
    show(box, "bad", "Selection refused", error.message);
  }
  drawSelection();
});

document.querySelectorAll("[name=mode]").forEach((input) => input.addEventListener("change", drawSelection));

function download({ name, content }) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(content, null, 2) + "\n"], { type: "application/json" }));
  el("a", { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function issueClass(box) {
  const diplomas = selected.map(({ name, fingerprint }) => ({ name, fingerprint }));
  const { batchId, root, transaction, folder, files } = await api("/api/issue-batch", { diplomas });
  await refreshStatuses().catch(() => {}); // the class is issued, whatever happens here
  show(box, "good",
    transaction ? `Class issued: batch ${batchId}` : `Already issued as batch ${batchId}: proof files recreated, no transaction sent`,
    facts([
      ["Merkle root", root],
      ...(transaction ? [["Block", transaction.blockNumber], ["Gas used", transaction.gasUsed.toLocaleString("en")], ["Transaction", transaction.transactionHash]] : []),
      ["Proof files saved in", folder],
    ]),
    el("p", {}, "Give each graduate their PDF and their proof file:"),
    el("ul", { className: "files" }, ...files.map((file) =>
      el("li", {}, el("button", { type: "button", className: "link", onclick: () => download(file) }, file.name)))));
}

async function issueOneByOne(box) {
  if (batch) throw new Error(`These diplomas are already issued as batch ${batch}`);
  let gas = 0;
  const waiting = selected.filter((d) => d.status === "Unknown");
  if (waiting.length === 0) throw new Error("These diplomas are already issued or revoked");
  for (const [i, diploma] of waiting.entries()) {
    show(box, "wait", `Waiting for a block: diploma ${i + 1} of ${waiting.length}…`);
    const { gasUsed, blockNumber } = await api("/api/issue", { fingerprint: diploma.fingerprint });
    gas += gasUsed;
    diploma.status = "Valid";
    diploma.note = `Issued in block ${blockNumber}`;
    drawSelection();
  }
  const skipped = selected.length - waiting.length;
  show(box, "good", `${waiting.length} diploma${waiting.length > 1 ? "s" : ""} issued individually`,
    ...(skipped ? [`${skipped} skipped: already issued or revoked.`] : []),
    facts([["Transactions", waiting.length], ["Total gas used", gas.toLocaleString("en")]]),
    "The PDF alone is enough to verify them.");
}

$("issue").addEventListener("click", () => {
  const box = $("issue-result");
  busy(box, "Waiting for a block…", () => ($("mode-single").checked ? issueOneByOne(box) : issueClass(box)));
});

$("reason").append(...REASONS.map((label, value) => el("option", { value }, label)));
$("revoked").addEventListener("change", ({ target }) => ($("revoke").disabled = target.files.length === 0));

$("revoke").addEventListener("click", () => {
  const box = $("revoke-result");
  const [pdf] = $("revoked").files;
  const [proof] = $("revoked-proof").files;
  const reason = Number($("reason").value);
  if (!confirm(`Revoke ${pdf.name}? This cannot be undone.`)) return;
  busy(box, "Waiting for a block…", async () => {
    const { fingerprint } = await readPdf(pdf);
    const { blockNumber, gasUsed, transactionHash } = await api("/api/revoke", {
      fingerprint, reason, proofFile: proof ? await proof.text() : null,
    });
    show(box, "good", `${pdf.name} is revoked`, facts([
      ["Reason", REASONS[reason]], ["Block", blockNumber], ["Gas used", gasUsed.toLocaleString("en")], ["Transaction", transactionHash],
    ]));
    if (selected.length > 0) await refreshStatuses().catch(() => {});
  });
});

api("/api/info").then(
  ({ network, chainId, contractAddress, account }) => $("network").replaceChildren(
    el("b", {}, network === "pow" ? "PoW network" : "PoA network"), ` chain ${chainId}`,
    el("br"), "Contract ", el("code", {}, contractAddress), el("br"), "Issuer ", el("code", {}, account)),
  (error) => ($("network").textContent = error.message),
);
