// The draft and live screens of the landing page. Without this script they show a fixed example.
const profiles = {
  coding: { name: "Coding", title: "Atlas", details: "Refactoring the parser", state: "Two tests to go", kind: "Playing" },
  music: { name: "Music", title: "Longwave", details: "Slow Tide", state: "On repeat since noon", kind: "Listening to" },
  studying: { name: "Studying", title: "Exam prep", details: "Linear algebra, chapter 6", state: "Back at eight", kind: "Playing" },
  designing: { name: "Designing", title: "Welcome flow", details: "Onboarding, third pass", state: "Moving one line for an hour", kind: "Playing" },
};
const $ = (s) => document.querySelector(s);
const fields = { details: $("#draft-details"), state: $("#draft-state") };
let draft = "coding";
let live = "designing";
let shown = { ...profiles.designing };

function draw() {
  const p = profiles[draft];
  $("#draft-image").src = `art/${draft}.png`;
  $("#draft-kind").textContent = p.kind;
  $("#draft-title").textContent = p.title;
  $("#live-image").src = `art/${live}.png`;
  $("#live-kind").textContent = shown.kind;
  for (const k of ["title", "details", "state"]) $(`#live-${k}`).textContent = shown[k];
  const same = draft === live && ["details", "state"].every((k) => p[k] === shown[k]);
  $("#go").setAttribute("aria-disabled", same);
  $("#go").textContent = same ? "This is live" : draft === live ? "Update live" : "Go live";
  for (const b of document.querySelectorAll("[data-profile]")) {
    b.setAttribute("aria-pressed", b.dataset.profile === draft);
    b.classList.toggle("live", b.dataset.profile === live);
  }
}
for (const b of document.querySelectorAll("[data-profile]"))
  b.addEventListener("click", () => {
    draft = b.dataset.profile;
    for (const [k, input] of Object.entries(fields)) input.value = profiles[draft][k];
    draw();
  });
for (const [k, input] of Object.entries(fields)) {
  input.readOnly = false;
  input.addEventListener("input", () => {
    profiles[draft][k] = input.value;
    draw();
  });
}
$("#go").addEventListener("click", () => {
  if ($("#go").getAttribute("aria-disabled") === "true") return;
  live = draft;
  shown = { ...profiles[draft] };
  $("#said").textContent = `${profiles[draft].name} is live in this example`;
  draw();
});
for (const [k, input] of Object.entries(fields)) input.value = profiles[draft][k];
draw();
