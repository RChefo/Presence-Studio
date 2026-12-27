import type { Locator, Page } from "@playwright/test";
import type { Host, UploadProblem } from "../src/lib/pictures";
import { expect, goLive, test } from "./studio";

type Controls = { fail?: UploadProblem; ms?: number; agreed?: Host[]; lost?: boolean };

function configure(page: Page, options: Controls = {}) {
  return page.evaluate((pictureTest) => { Object.assign(window, { pictureTest }); }, { ms: 90, ...options });
}

const library = (page: Page) => page.locator(".picture-library");
const large = (page: Page) => page.locator(".cut-pair [data-slot=large]");
const small = (page: Page) => page.locator(".cut-pair [data-slot=small]");
const button = (scope: Page | Locator, name: string) => scope.getByRole("button", { name, exact: true });
const crop = (page: Page) => library(page).locator("canvas.crop-window");
/** The question before the first upload, then its progress. */
const upload = (page: Page) => page.locator(".picture-upload");
const use = async (page: Page) => {
  await button(library(page), "Use picture").click();
  await expect(library(page)).toBeHidden();
};
const first = "https://pictures.example/test-1.png";
const second = "https://pictures.example/test-2.png";

async function sample(page: Page) {
  const data = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 150;
    canvas.height = 100;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#247067";
    context.fillRect(0, 0, 86, 100);
    context.fillStyle = "#f8c85a";
    context.fillRect(60, 30, 75, 52);
    return canvas.toDataURL().split(",")[1]!;
  });
  return { name: "test-picture.png", mimeType: "image/png", buffer: Buffer.from(data, "base64") };
}

async function pick(page: Page) {
  await large(page).click();
  const dialog = library(page);
  await expect(button(dialog, "Choose picture")).toBeFocused();
  const chooser = page.waitForEvent("filechooser");
  await button(dialog, "Choose picture").click();
  await (await chooser).setFiles(await sample(page));
  await expect(crop(page)).toBeVisible();
}

async function transfer(page: Page, target: Locator, type: "paste" | "drop") {
  const file = await sample(page);
  await target.evaluate((element, data) => {
    const transfer = new DataTransfer();
    const image = Uint8Array.from(atob(data.bytes), (c) => c.charCodeAt(0));
    transfer.items.add(new File([image], "pasted.png", { type: "image/png" }));
    const init = { bubbles: true, cancelable: true };
    element.dispatchEvent(data.type === "paste"
      ? new ClipboardEvent("paste", { ...init, clipboardData: transfer })
      : new DragEvent("drop", { ...init, dataTransfer: transfer }));
  }, { type, bytes: file.buffer.toString("base64") });
  await expect(crop(page)).toBeVisible();
}

/** Every request to the stand-in host for pictures. */
async function served(page: Page) {
  const file = await sample(page);
  const requests: string[] = [];
  await page.route("https://pictures.example/**", (route) => {
    requests.push(route.request().url());
    return route.fulfill({ contentType: file.mimeType, body: file.buffer });
  });
  return requests;
}

test("a picture stays here until Apply, which asks once and then shows everything", async ({ studio: page, discord }) => {
  const requests = await served(page);
  await configure(page);
  await page.locator(".cut-line[data-line=details] input").fill("Evening session");
  await pick(page);
  await expect(library(page).getByText("Studio keeps this picture on your computer and uploads it when you press Apply.")).toBeVisible();
  await crop(page).press("+");
  await crop(page).press("ArrowLeft");
  await expect(library(page).getByRole("slider")).toHaveValue("1.1");
  await use(page);
  await expect(library(page)).toBeHidden();
  await expect(large(page)).toBeFocused();
  // Both the editor and the card show it, and it is part of the draft.
  await expect(large(page).locator("img")).toHaveAttribute("src", /^(blob|data):/);
  await expect(page.locator(".cut-proof img").first()).toHaveAttribute("src", /^(blob|data):/);
  await expect(page.locator(".cut-note")).toHaveAttribute("data-dirty", "true");
  expect(requests).toHaveLength(0);

  await expect(goLive(page)).toHaveText("Apply");
  await goLive(page).click();
  const dialog = upload(page);
  await expect(dialog.getByText(/Anyone with the link/)).toBeVisible();
  await expect(dialog.getByRole("link")).toHaveAttribute("href", "https://img402.dev/terms");
  expect(requests).toHaveLength(0);
  expect(JSON.stringify(discord.activity ?? null)).not.toContain("Evening session");
  await button(dialog, "Agree and upload").click();
  await expect(dialog).toBeHidden();
  await expect.poll(() => JSON.stringify(discord.activity)).toContain(first);
  expect(JSON.stringify(discord.activity)).toContain("Evening session");
  await expect.poll(() => page.evaluate(() => window.studio.get().state.confirmed)).toBeTruthy();
  await expect(goLive(page)).toHaveText("This is live");

  await transfer(page, small(page), "drop");
  await expect(library(page).locator(".picture-proof-pair > div").last()).toHaveCSS("width", "24px");
  await use(page);
  await goLive(page).click();
  await expect.poll(() => JSON.stringify(discord.activity)).toContain(second);
  expect(JSON.stringify(discord.activity)).toContain(first);
  await expect(dialog).toBeHidden();
});

test("saying no uploads nothing and keeps the draft, also after opening the window again", async ({ studio: page, server, discord }) => {
  const requests = await served(page);
  await configure(page);
  await pick(page);
  await use(page);
  for (const press of ["Control+Enter", "Control+s"]) {
    await page.keyboard.press(press);
    await button(upload(page), "Cancel").click();
    await expect(upload(page)).toBeHidden();
    await expect(page.locator(".cut-note")).toHaveAttribute("data-dirty", "true");
  }
  expect(requests).toHaveLength(0);
  expect(JSON.stringify(discord.activity ?? null)).not.toContain("local:");
  const { library: stored } = await page.evaluate(() => window.studio.call("load"));
  expect(JSON.stringify(stored.profiles)).not.toContain("local:");
  expect(JSON.stringify(stored.drafts)).toContain("local:");
  // Applying from another page asks too.
  await page.evaluate(() => window.studio.go("profiles"));
  await page.locator("[data-row]").first().getByRole("button", { name: /^Apply/ }).click();
  await expect(upload(page).getByText(/Anyone with the link/)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(upload(page)).toBeHidden();
  expect(server.url).toBeTruthy();
});

test("stage drop, explicit adult service choice and deletion", async ({ studio: page }) => {
  await served(page);
  await configure(page);
  await transfer(page, page.locator(".cut-stage"), "drop");
  await use(page);
  await goLive(page).click();
  const dialog = upload(page);
  await button(dialog, "Change service").click();
  await dialog.getByRole("radio", { name: "Pixhost" }).click();
  await expect(dialog.getByText(/Ages 18/)).toBeVisible();
  await button(dialog, "Agree and upload").click();
  await expect(dialog).toBeHidden();
  await large(page).click();
  await expect(library(page).locator("[data-upload-id] img")).toHaveAttribute("src", /^data:image\/png/);
  await button(library(page), "Manage uploads").click();
  const list = page.locator(".picture-uploads");
  await list.locator("[data-remove]").click();
  const warning = page.getByRole("alertdialog");
  await expect(warning).toContainText("1 profile uses this picture");
  await expect(warning).toContainText("link will stop working");
  await configure(page, { fail: "offline" });
  await button(warning, "Delete from Pixhost").click();
  await expect(warning.getByRole("alert")).toContainText("Couldn’t remove");
  await configure(page);
  await button(warning, "Delete from Pixhost").click();
  await expect(warning).toBeHidden();
  await expect(list).toContainText("No pictures uploaded yet");
});

test("a GIF plays before it is used, and says where it would stand still", async ({ studio: page }) => {
  await configure(page);
  await large(page).click();
  const dialog = library(page);
  // Two one-pixel frames with a half-second delay.
  const header = "47494638396101000100800000247067f8c85a";
  const frame = "21f90400320000002c0000000001000100000202";
  const buffer = Buffer.from(header + frame + "440100" + frame + "4c01003b", "hex");
  await dialog.locator('input[type="file"]').setInputFiles({ name: "blink.gif", mimeType: "image/gif", buffer });
  await button(dialog, "Play GIF").click();
  await expect(dialog.locator(".picture-proof-pair img")).toHaveAttribute("src", /^blob:/);
  await button(dialog, "Pause GIF").click();
  await use(page);
  await goLive(page).click();
  await button(upload(page), "Change service").click();
  await expect(upload(page).getByText("GIFs won’t play on Pixhost.")).toHaveCount(0);
  await upload(page).getByRole("radio", { name: "Pixhost" }).click();
  await expect(upload(page).getByText("GIFs won’t play on Pixhost.")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(upload(page)).toBeHidden();
  await goLive(page).click();
  // Looking at another service has not chosen it.
  await expect(upload(page).getByRole("link")).toHaveAttribute("href", "https://img402.dev/terms");
});

test("a narrow RTL window keeps the controls of both windows reachable", async ({ studio: page }) => {
  await page.setViewportSize({ width: 760, height: 520 });
  await page.emulateMedia({ reducedMotion: "reduce", forcedColors: "active" });
  // The window works out its own size classes after a resize. Those would replace the ones below.
  await page.evaluate(() => new Promise((done) => setTimeout(done, 200)));
  await page.evaluate(() => {
    const root = document.documentElement;
    root.dir = "rtl";
    root.dataset.theme = "light";
    root.dataset.tight = "";
    root.dataset.low = "";
    root.style.setProperty("--zoom", "2");
  });
  const fits = (dialog: Locator) => dialog.locator("[data-content]").evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
  await small(page).click();
  await library(page).locator('input[type="file"]').setInputFiles(await sample(page));
  await expect(crop(page)).toBeVisible();
  expect(await fits(library(page))).toBe(true);
  await use(page);
  await expect(small(page)).toBeFocused();
  await goLive(page).click();
  await expect(upload(page).getByRole("link")).toBeVisible();
  expect(await fits(upload(page))).toBe(true);
  await button(upload(page), "Cancel").scrollIntoViewIfNeeded();
  await button(upload(page), "Cancel").click();
  await expect(upload(page)).toBeHidden();
});

test("the title of the upload window casts a shadow only over what was scrolled away", async ({ studio: page }) => {
  await page.setViewportSize({ width: 760, height: 520 });
  await page.evaluate(() => document.documentElement.style.setProperty("--zoom", "2"));
  await pick(page);
  await use(page);
  await goLive(page).click();
  const content = upload(page).locator("[data-content]");
  await expect(upload(page).getByRole("link")).toBeVisible();
  await expect(upload(page)).toHaveCSS("opacity", "1");
  /** The colour of the first row beside the picture, against the one of the title above it. */
  const shaded = async (top: number) => {
    await content.evaluate((el, y) => { el.scrollTop = y; }, top);
    const box = (await content.boundingBox())!;
    const png = await page.screenshot({ clip: { x: box.x + 6, y: box.y - 6, width: 2, height: 8 } });
    return page.evaluate(async (data) => {
      const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
      const canvas = Object.assign(document.createElement("canvas"), { width: image.width, height: image.height }).getContext("2d")!;
      canvas.drawImage(image, 0, 0);
      const light = (y: number) => canvas.getImageData(0, y, 1, 1).data.slice(0, 3).reduce((a, b) => a + b);
      return light(1) - light(image.height - 1) > 12;
    }, png.toString("base64"));
  };
  expect(await shaded(0)).toBe(false);
  expect(await shaded(80)).toBe(true);
});

test.describe("after agreeing to img402", () => {
  // The picture store reads the list once, when the first slot subscribes.
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => { Object.assign(window, { pictureTest: { agreed: ["img402"] } }); });
  });

  test("Apply uploads without a question, and can be cancelled and tried again", async ({ studio: page, discord }) => {
    await served(page);
    await large(page).click();
    await library(page).getByRole("radio", { name: "Web address" }).click();
    await transfer(page, library(page).locator("#image-url"), "paste");
    await use(page);
    const dialog = upload(page);
    await configure(page, { agreed: ["img402"], ms: 1800 });
    await goLive(page).click();
    await expect(dialog.getByRole("progressbar", { name: "Uploading…" })).toBeVisible();
    await button(dialog, "Cancel").click();
    await expect(dialog).toBeHidden();
    await expect(large(page).locator("img")).toHaveAttribute("src", /^(blob|data):/);
    await configure(page, { agreed: ["img402"], fail: "offline" });
    await goLive(page).click();
    await expect(dialog.getByRole("alert")).toContainText("Check your internet connection");
    await configure(page, { agreed: ["img402"] });
    await button(dialog, "Try again").click();
    await expect(dialog).toBeHidden();
    await expect.poll(() => JSON.stringify(discord.activity)).toContain(first);
    await expect(large(page).locator("img")).toHaveAttribute("src", first);
  });

  test("Save uploads as well, and a recent picture is used without uploading it again", async ({ studio: page }) => {
    await served(page);
    await configure(page, { agreed: ["img402"] });
    await pick(page);
    await use(page);
    await page.keyboard.press("Control+s");
    await expect(large(page).locator("img")).toHaveAttribute("src", first);
    await expect(page.locator(".cut-note")).not.toHaveAttribute("data-dirty", "true");
    await large(page).click();
    await button(library(page), "Remove from profile").click();
    await expect(large(page).locator("img")).toHaveCount(0);
    await large(page).click();
    await library(page).locator("[data-upload-id]").click();
    await expect(library(page)).toBeHidden();
    await expect(large(page).locator("img")).toHaveAttribute("src", first);
    await large(page).click();
    await button(library(page), "Manage uploads").click();
    await page.locator(".picture-uploads [data-remove]").click();
    await expect(page.getByRole("alertdialog")).toContainText("online copy stays on img402.dev");
    await button(page.getByRole("alertdialog"), "Remove Studio’s copy").click();
    await expect(page.locator(".picture-uploads")).toContainText("No pictures uploaded yet");
  });

  test("upload again retries the original address when the service restores it", async ({ studio: page }) => {
    const file = await sample(page);
    let broken = true;
    await page.route("https://pictures.example/**", (r) => r.fulfill({
      body: broken ? Buffer.from("missing") : file.buffer, contentType: file.mimeType,
    }));
    await configure(page, { agreed: ["img402"] });
    await pick(page);
    await use(page);
    await goLive(page).click();
    await expect.poll(() => page.evaluate(() => window.studio.get().state.confirmed)).toBeTruthy();
    await expect(page.locator(".cut-image-error")).toContainText("Can’t load picture");
    broken = false;
    await button(page, "Upload again").click();
    await expect(page.locator(".cut-image-error")).toHaveCount(0);
    await expect(large(page).locator("img")).toHaveAttribute("src", first);
  });

  test("a lost picture comes back in every profile, draft and undo step", async ({ studio: page }) => {
    const file = await sample(page);
    const again = "https://pictures.example/test-1-again.png";
    await page.route("https://pictures.example/**", (r) => r.request().url() === again
      ? r.fulfill({ body: file.buffer, contentType: file.mimeType }) : r.fulfill({ status: 404 }));
    await configure(page, { agreed: ["img402"], lost: true });
    await pick(page);
    await use(page);
    await goLive(page).click();
    await expect.poll(() => page.evaluate(() => window.studio.get().state.confirmed)).toBeTruthy();
    // Another profile has it as the badge, in an edit that is not saved.
    const other = await page.evaluate(async (src) => {
      const { call, get, set } = window.studio;
      const now = get().library.profiles.find((p: { id: string }) => p.id === get().state.profile);
      const made = await call("saveProfile", { profile: { ...now, id: "", name: "Second" } });
      const draft = { ...made.activity, details: "Draft", small: { ...made.activity.small, src } };
      await call("setDraft", { id: made.id, activity: draft });
      const { library } = get();
      set({ library: { ...library, profiles: [...library.profiles.filter((p: { id: string }) => p.id !== made.id), made], drafts: { ...library.drafts, [made.id]: draft } } });
      return made.id as string;
    }, first);
    const details = page.locator(".cut-line[data-line=details] input");
    const before = await details.inputValue();
    await details.fill("One more edit");
    await button(page, "Upload again").click();
    await expect(page.locator(".cut-image-error")).toHaveCount(0);
    await expect(large(page).locator("img")).toHaveAttribute("src", again);
    await expect(details).toHaveValue("One more edit");
    // The window with the progress closes with a short movement, and has the keys until then.
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.keyboard.press("Control+z");
    await expect(details).toHaveValue(before);
    await expect(large(page).locator("img")).toHaveAttribute("src", again);
    // What the engine has stored, not only what the window shows.
    const { library: stored } = await page.evaluate(() => window.studio.call("load"));
    expect(JSON.stringify(stored)).not.toContain(first);
    expect(stored.drafts[other]).toMatchObject({ details: "Draft", small: { src: again }, large: { src: again } });
  });

  test("a corrupt file can be replaced, and a profile with a problem is not uploaded", async ({ studio: page, discord }) => {
    const file = await sample(page);
    await page.route("https://pictures.example/**", (r) => r.fulfill({ body: file.buffer, contentType: file.mimeType }));
    await configure(page, { agreed: ["img402"] });
    await page.locator("#open-more").click();
    await page.locator('.cut-more input[placeholder="https://"]').first().fill("invalid link");
    await expect(page.locator("#go-live-reason")).toBeVisible();
    await page.locator(".cut-back").click();
    await large(page).click();
    const dialog = library(page);
    const input = dialog.locator('input[type="file"]');
    await input.setInputFiles({ ...file, buffer: Buffer.from("invalid") });
    await expect(dialog.getByRole("alert")).toContainText("Couldn’t open");
    await input.setInputFiles(file);
    await use(page);
    await expect(page.locator("#go-live-reason")).toBeVisible();
    await goLive(page).click({ force: true });
    await expect(upload(page)).toBeHidden();
    await expect(large(page).locator("img")).toHaveAttribute("src", /^(blob|data):/);
    expect(JSON.stringify(discord.activity ?? null)).not.toContain(first);
  });
});
