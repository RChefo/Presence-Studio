import { api } from "./api.ts";
import { patternsOf, siteOf } from "./hosts.ts";
import type { Command, Status } from "./protocol.ts";
import { viewOf } from "./view.ts";

const find = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const t = (key: string, ...values: string[]) => api.i18n.getMessage(key, values);

document.documentElement.lang = t("@@ui_locale").replace("_", "-");
document.documentElement.dir = t("@@bidi_dir");
for (const e of document.querySelectorAll<HTMLElement>("[data-text]")) e.textContent = t(e.dataset.text ?? "");

const siteSwitch = find<HTMLInputElement>("site-switch");
const pauseSwitch = find<HTMLInputElement>("pause");
const port = api.runtime.connect({ name: "popup" });
const tell = (command: Command) => port.postMessage(command);

let site: string | undefined;
let status: Status | undefined;
let shown = "";

/** Only write what changed, or a screen reader reads it again. */
function write(id: string, text: string): void {
  const e = find(id);
  if (e.textContent !== text) e.textContent = text;
}

function draw(): void {
  if (!status) return;
  const view = viewOf(status, site, document.documentElement.lang);
  find("status").dataset.tone = view.tone;
  write("status-title", t(view.title));
  write("status-detail", t(view.detail));

  find("site-row").hidden = !view.site;
  if (view.site) {
    write("site-name", view.site.name);
    siteSwitch.checked = view.site.on;
    siteSwitch.disabled = view.site.disabled;
    siteSwitch.setAttribute("aria-label", t("site_switch", view.site.name));
  }
  write("site-note", t(view.note, view.site?.name ?? ""));
  find("site-note").dataset.tone = view.noteTone ?? "";

  const list = JSON.stringify(view.sent);
  if (list !== shown) {
    shown = list;
    find("sent").replaceChildren(
      ...view.sent.flatMap(({ label, value }) => {
        const [name, content] = [document.createElement("dt"), document.createElement("dd")];
        name.textContent = t(`sent_${label}`);
        // A title may be written in the other direction, but it stays next to its name.
        const text = document.createElement("bdi");
        text.textContent = value;
        content.append(text);
        return [name, content];
      }),
    );
  }
  find("sent").hidden = !view.sent.length;
  find("sent-nothing").hidden = view.sent.length > 0;
  pauseSwitch.checked = status.paused;
}

siteSwitch.addEventListener("change", async () => {
  if (!site) return;
  if (!siteSwitch.checked) return tell({ type: "site", site, on: false });
  // Nothing may come before this call, or the browser no longer counts it as the user's click.
  const granted = await api.permissions.request({ origins: patternsOf(site) }).catch(() => false);
  if (granted) tell({ type: "site", site, on: true });
  else draw();
});
pauseSwitch.addEventListener("change", () => tell({ type: "pause", on: pauseSwitch.checked }));

port.onMessage.addListener((s: Status) => {
  status = s;
  draw();
});
void api.tabs.query({ active: true, currentWindow: true }).then(([tab]) => {
  site = siteOf(tab?.url);
  draw();
});
