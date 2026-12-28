// Creates fictional diplomas to try the application: 10 for a class, 2 to issue alone.
// Usage: node scripts/make-diplomas.js <new folder>
//
// Every run gives new diplomas, since a fingerprint can only be issued once per network.
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import PDFDocument from "pdfkit";

const NAMES = [
  "Nour Sample", "Karim Example", "Lina Specimen", "Omar Placeholder", "Sara Example", "Adam Sample",
  "Maya Specimen", "Elias Example", "Ines Placeholder", "Yanis Sample", "Hana Example", "Rayan Specimen",
];
const CLASS_SIZE = 10;

const folder = process.argv[2];
if (!folder || existsSync(folder)) {
  console.error(folder ? `${folder} already exists: choose a new folder` : "Usage: node scripts/make-diplomas.js <new folder>");
  process.exit(1);
}

/** Returns the PDF file as bytes. */
function diploma(name, serial) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", layout: "landscape", margin: 70, info: { Title: "Fictional diploma" } });
    const chunks = [];
    doc.on("data", (chunk) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const { width, height } = doc.page;
    const line = (text, y, size, font = "Times-Roman", colour = "#1f2937") =>
      doc.font(font).fontSize(size).fillColor(colour).text(text, 70, y, { width: width - 140, align: "center" });
    doc.lineWidth(3).strokeColor("#1e3a5f").rect(30, 30, width - 60, height - 60).stroke();
    line("Fictional University", 85, 22, "Times-Bold", "#1e3a5f");
    line("Engineering degree", 145, 38, "Times-Bold", "#1e3a5f");
    line("awarded to", 225, 16);
    line(name, 255, 32, "Times-BoldItalic");
    line("in Software Engineering", 310, 16);
    line(`Diploma number ${serial}`, 385, 12, "Courier");
    line("SPECIMEN - fictional person and university, for demonstration only", 470, 11, "Times-Roman", "#b91c1c");
    doc.end();
  });
}

for (const [i, name] of NAMES.entries()) {
  // The number is random and long: with a predictable content, anyone could compute the
  // fingerprint of a diploma from the student's name and look it up on the blockchain.
  const serial = randomBytes(16).toString("hex");
  const directory = join(folder, i < CLASS_SIZE ? "class" : "single");
  mkdirSync(directory, { recursive: true });
  writeFileSync(join(directory, `diploma-${String(i + 1).padStart(2, "0")}.pdf`), await diploma(name, serial));
}
console.log(`${CLASS_SIZE} diplomas in ${join(folder, "class")}, ${NAMES.length - CLASS_SIZE} in ${join(folder, "single")}`);
