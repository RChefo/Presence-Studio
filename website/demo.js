const $ = selector => document.querySelector(selector);

// Use only the platform the browser already provides. Keep the chooser on phones.
function suggestDownload() {
  const hints = navigator.userAgentData;
  const platform = hints?.platform || navigator.platform || "";
  if (hints?.mobile || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
      (/Mac/i.test(platform) && navigator.maxTouchPoints > 1)) return;

  const system = /^Win/i.test(platform) ? "Windows"
    : /^Mac/i.test(platform) ? "macOS"
    : /^Linux/i.test(platform) ? "Linux" : null;
  if (!system) return;

  const link = document.querySelector(`[data-system="${system}"]`);
  const arm = /arm64|aarch64/i.test(platform + " " + navigator.platform);
  const alternate = arm && system !== "macOS" ? $(`#${system.toLowerCase()}-arm`) : null;
  $("#download").href = (alternate || link).href;
  $("#download-label").textContent = `Download for ${system}`;
  $("#download-format").textContent = alternate
    ? link.dataset.format.replace("x64", "ARM64")
    : link.dataset.format;
  $("#download-format").hidden = false;
  link.hidden = true;
  $("#more-builds").hidden = false;
}

function startDemo() {
  // Each template owns its draft. Only Apply copies it to the friends' view.
  const profiles = {
    coding: { title: "Atlas", details: "Refactoring the parser", state: "Two tests to go", kind: "Playing" },
    designing: { title: "Welcome flow", details: "Onboarding, third pass", state: "Moving one line for an hour", kind: "Playing" },
    studying: { title: "Exam prep", details: "Linear algebra, chapter 6", state: "Back at eight", kind: "Playing" },
    music: { title: "Longwave", details: "Slow Tide", state: "On repeat since noon", kind: "Listening to" },
  };
  const keys = document.querySelectorAll("[data-profile]");
  const fields = { details: $("#draft-details"), state: $("#draft-state") };
  const apply = $("#go");
  const status = $("#said");
  let draft = "coding";
  let shown = { ...profiles.designing };

  function updateButton() {
    const same = Object.keys(shown).every(key => profiles[draft][key] === shown[key]);
    // Keep the button focused when its action becomes unavailable.
    apply.setAttribute("aria-disabled", String(same));
    apply.querySelector("span").textContent = same ? "Applied" : "Apply";
  }

  function showDraft() {
    const profile = profiles[draft];
    for (const key of keys) key.setAttribute("aria-pressed", String(key.dataset.profile === draft));
    $("#draft-image").src = `art/${draft}.png`;
    $("#draft-kind").textContent = profile.kind;
    $("#draft-title").textContent = profile.title;
    for (const [key, input] of Object.entries(fields)) input.value = profile[key];
    updateButton();
  }

  function showResult(image) {
    $("#live-image").src = `art/${image}.png`;
    for (const [key, value] of Object.entries(shown)) $(`#live-${key}`).textContent = value;
  }

  for (const key of keys) {
    key.addEventListener("click", () => {
      draft = key.dataset.profile;
      showDraft();
      status.textContent = `Editing ${profiles[draft].title}. Friends’ view still shows ${shown.title}.`;
    });
  }

  for (const [key, input] of Object.entries(fields)) {
    input.addEventListener("input", () => {
      profiles[draft][key] = input.value.trim();
      updateButton();
    });
    input.addEventListener("keydown", event => {
      if (event.key === "Enter" && !event.isComposing) apply.click();
    });
  }

  apply.addEventListener("click", () => {
    if (apply.getAttribute("aria-disabled") === "true") return;
    shown = { ...profiles[draft] };
    showResult(draft);
    updateButton();
    status.textContent = ["Applied in the demo", shown.kind + " " + shown.title, shown.details, shown.state]
      .filter(Boolean).join(". ");
    if (matchMedia("(prefers-reduced-motion: no-preference)").matches) {
      $(".result .activity").animate?.(
        [{ opacity: 0.6, transform: "translateY(5px)" }, { opacity: 1, transform: "none" }],
        { duration: 200, easing: "ease-out" }
      );
    }
  });

  showResult("designing");
  showDraft();
  $("#demo-intro").textContent = "Pick a profile, edit the two lines and press Apply. This demo stays on this page.";
  $("#playground").hidden = false;
}

suggestDownload();
startDemo();

// Follow the browser's picture selection, including changes to the system theme.
for (const link of document.querySelectorAll(".enlarge")) {
  const image = link.querySelector("img");
  function useCurrentImage() {
    if (image.currentSrc) link.href = image.currentSrc;
  }
  image.addEventListener("load", useCurrentImage);
  useCurrentImage();
}
