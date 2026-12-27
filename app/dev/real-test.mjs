// The whole way of an ordinary user with nothing pretended: the packaged app, the real picture host
// and the Discord client that runs on this computer.
//   node dev/real-test.mjs            uploads two made-up pictures, shows them, checks, and clears again
//   node dev/real-test.mjs hold 300   leaves the activity up for so many seconds, to look at it in Discord
//
// It publishes the two made-up pictures at the host and shows a made-up activity under the account that
// is signed in to Discord. Run it only when that is wanted. It has its own data folder.
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { open, root, sleep } from "./packaged.mjs";

const hold = process.argv[2] === "hold" ? Number(process.argv[3] ?? 300) : 0;
const out = join(root, "target/real");
mkdirSync(out, { recursive: true });
const file = (name) => join(import.meta.dirname, name);
/** The photo with a camera's notes in it, as a phone would write them. */
const photo = () => {
  const jpeg = readFileSync(file("look-photo.jpg"));
  const notes = Buffer.from("Exif\0\0MM\0*\0\0\0\x08\0\0 made-up place 51.1 N 4.4 E", "latin1");
  const head = Buffer.from([0xff, 0xe1, 0, notes.length + 2]);
  return { name: "home address.jpg", mimeType: "image/jpeg", buffer: Buffer.concat([jpeg.subarray(0, 2), head, notes, jpeg.subarray(2)]) };
};
let failed = 0;
const check = (ok, what, more = "") => (console.log(ok ? "ok  " : "FAIL", what, more), ok || failed++);
const until = async (test, ms = 60_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(200)) if (await test()) return true;
  return false;
};

const { page, call, close } = await open({ discord: "real" });
const shot = (name) => page.screenshot({ path: join(out, `${name}.png`) });
const state = async () => (await call("load")).state;
const button = (name, scope = page) => scope.getByRole("button", { name, exact: true });
const requests = [];
page.on("request", (r) => /img402|pixhost/.test(r.url()) && requests.push(r.url()));
try {
  // 2. Open the application. Nobody is asked for an application, an account or a key.
  check(await button("Open the studio").waitFor().then(() => true, () => false), "the first start goes straight to the studio");
  await shot("1-start");
  await button("Open the studio").click();
  await page.locator(".cut-stage").waitFor();
  check(await until(async () => (await state()).connection.type === "connected"), "connected to the real Discord with the built-in application", (await state()).connection.type);

  // 3. Select an image from the computer.
  for (const [slot, picture] of [["large", photo()], ["small", file("look-moving.gif")]]) {
    await page.locator(`.cut-pair [data-slot=${slot}]`).click();
    await page.locator(".picture-library input[type=file]").setInputFiles(picture);
    await page.locator(".crop-window").waitFor();
    await button("Use picture").click();
    await page.locator(".picture-library").waitFor({ state: "detached" });
  }
  // 4. Customize the activity.
  await page.locator("#edit-name").fill("Presence Studio test");
  await page.locator(".cut-line[data-line=details] input").fill("Made-up activity");
  await page.locator(".cut-line[data-line=state] input").fill("Only a test, back soon");
  await sleep(800);
  await shot("2-draft");
  check(!requests.length && !(await state()).rendered, "nothing was sent before Apply");

  // 5. Click Apply.
  await page.locator("#go-live").click();
  await button("Agree and upload").waitFor();
  await shot("3-question");
  check(!requests.length, "nothing was sent before the answer");
  await button("Agree and upload").click();
  const done = await until(async () => !(await page.locator(".picture-upload").count()) || (await page.locator(".picture-upload [role=alert]").count()), 90_000);
  check(done && !(await page.locator(".picture-upload").count()), "both pictures are uploaded", await page.locator(".picture-upload [role=alert]").allTextContents().then((x) => x.join()));

  // 6. See the activity and images on Discord.
  check(await until(async () => (await state()).confirmed, 30_000), "Discord confirmed the activity");
  const now = await state();
  const { large, small, name, details } = now.rendered ?? {};
  check(name === "Presence Studio test" && details === "Made-up activity", "with its own name and text");
  check(!now.droppedImages.length && !now.refused, "Discord kept both pictures", JSON.stringify(now.droppedImages));
  for (const image of [large, small]) {
    const r = await fetch(image.src);
    const bytes = new Uint8Array(await r.arrayBuffer());
    console.log("    ", image.src, r.status, r.headers.get("content-type"), bytes.length);
    check(r.ok && /^image\//.test(r.headers.get("content-type")), "the picture is public");
    check(!/Exif|made-up place|home address/.test(new TextDecoder("latin1").decode(bytes) + image.src), "without its file name or hidden camera data");
  }
  check(small?.src.endsWith(".gif"), "the badge is still a GIF, so it can move");
  await sleep(1000);
  await shot("4-applied");
  console.log("the button says:", (await page.locator("#go-live").textContent()).trim());
  check(/live/i.test(await page.locator("#go-live").textContent()), "and the app says so");

  if (hold) {
    console.log(`The activity stays on Discord for ${hold} s.`);
    await sleep(hold * 1000);
  }
  await call("clear").catch(() => call("pause", { minutes: null }));
  check(await until(async () => !(await state()).rendered, 25_000), "and it is gone again");
  await sleep(1500);
} finally {
  await close();
}
console.log(failed ? `${failed} failed` : "everything passed");
process.exit(failed ? 1 : 0);
