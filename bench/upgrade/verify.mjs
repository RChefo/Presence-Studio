// Checks signed packages without the app: node verify.mjs <folder> <public key or its file> <version>
//
// For every .sig: made with this key, over exactly this file, and bound to this version. Written apart
// from the updater's own library, so a mistake in one of them would show.
import { createHash, createPublicKey, verify } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const text = (base64) => Buffer.from(base64.trim(), "base64").toString("utf8").split("\n");

/** Throws if `signature` (the content of a .sig) does not fit. */
export function check(file, signature, key, version) {
  const pub = Buffer.from(text(key)[1], "base64");
  const [, line, comment, whole] = text(signature);
  const sig = Buffer.from(line, "base64");
  if (!sig.subarray(2, 10).equals(pub.subarray(2, 10))) throw new Error("made with another key");
  // The 12 bytes in front say that an Ed25519 key follows.
  const ed = createPublicKey({ key: Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), pub.subarray(10)]), format: "der", type: "spki" });
  const data = sig.subarray(0, 2).toString() === "ED" ? createHash("blake2b512").update(file).digest() : file;
  if (!verify(null, data, ed, sig.subarray(10))) throw new Error("the file was changed");
  const trusted = comment.replace(/^trusted comment: /, "");
  if (!verify(null, Buffer.concat([sig.subarray(10), Buffer.from(trusted)]), ed, Buffer.from(whole, "base64"))) throw new Error("the comment was changed");
  if (!trusted.split("\t").includes(`version:${version}`)) throw new Error(`not for ${version}: ${trusted}`);
  return trusted;
}

if (process.argv[1] === import.meta.filename) {
  const [, , folder, given, version] = process.argv;
  const key = existsSync(given) ? readFileSync(given, "utf8") : given;
  const names = readdirSync(folder).filter((n) => n.endsWith(".sig"));
  if (!names.length) throw new Error("no signatures");
  let bad = 0;
  for (const n of names) {
    try {
      console.log("ok  ", n.slice(0, -4), "|", check(readFileSync(join(folder, n.slice(0, -4))), readFileSync(join(folder, n), "utf8"), key, version).replaceAll("\t", " "));
    } catch (e) {
      bad++;
      console.log("FAIL", n, e.message);
    }
  }
  process.exit(bad ? 1 : 0);
}
