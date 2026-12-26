// Names and version are repeated in packaging files that cannot read them from the code.
// This fails if they no longer agree: node scripts/check-names.mjs
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const read = (file) => readFileSync(resolve(root, file), "utf8");
const product = Object.fromEntries([...read("crates/link/src/product.rs").matchAll(/pub const (\w+): &str = "(.+)";/g)].map((m) => [m[1], m[2]]));
const version = /^version = "(.+)"/m.exec(read("Cargo.toml"))[1];
const tauri = JSON.parse(read("app/src-tauri/tauri.conf.json"));
const shared = JSON.parse(read("extensions/product.json"));

const wrong = [];
const same = (what, a, b) => a === b || wrong.push(`${what}: "${a}" instead of "${b}"`);
const contains = (file, text) => read(file).includes(text) || wrong.push(`${file} does not contain "${text}"`);

same("identifier in tauri.conf.json", tauri.identifier, product.IDENTIFIER);
same("productName in tauri.conf.json", tauri.productName, product.NAME);
if (tauri.version) same("version in tauri.conf.json", tauri.version, version);
same("version in app/package.json", JSON.parse(read("app/package.json")).version, version);
for (const [key, value] of Object.entries(shared)) {
  const known = { name: product.NAME, slug: product.SLUG, identifier: product.IDENTIFIER, nativeHost: product.NATIVE_HOST, repository: product.REPOSITORY }[key];
  if (known) same(`${key} in extensions/product.json`, value, known);
}
contains("PRIVACY.md", product.IDENTIFIER);
contains("docs/PROTOCOL.md", product.IDENTIFIER);

if (wrong.length) {
  console.error(wrong.join("\n"));
  process.exit(1);
}
console.log(`${product.NAME} ${version}: all names agree`);
