import { useSyncExternalStore } from "react";
import { activityOf, replacePicture } from "@/engine/draft";
import { get } from "@/engine/store";
import { type Host, type Picture, type Step, type UploadProblem, UploadError, chooseHost, isLocal, readPictures, reuse, tidyPictures, uploadedAs } from "@/lib/pictures";

/**
 * Pictures leave this computer here and nowhere else, after the user pressed Apply or Save. The
 * window over the page shows the state below: it asks once for each host, says how far the upload
 * is, and offers another try. The profile is only saved when every picture has its address.
 */
export type Phase =
  | { step: "asking" }
  | Step
  | { step: "failed"; problem: UploadProblem | "gone" | "service" | "profiles" };
export interface Job {
  pictures: Picture[];
  /** A picture that its host lost, in every profile that uses it. */
  repair: boolean;
  phase: Phase;
}

let job: Job | null = null;
let answer: ((host: Host | null) => void) | null = null;
let controller: AbortController | null = null;
const listeners = new Set<() => void>();
function show(next: Job | null) {
  job = next;
  for (const l of listeners) l();
}
export const useUpload = () => useSyncExternalStore((l) => (listeners.add(l), () => void listeners.delete(l)), () => job);

/** The user agreed to this host, or wants another try with it. */
export const goOn = (host: Host) => answer?.(host);
export function stopUpload() {
  controller?.abort();
  answer?.(null);
}

/** Gives every one of these pictures an address. False if the user stopped, or there is already an upload. */
export async function uploadPictures(srcs: string[], repair = false): Promise<boolean> {
  if (job) return false;
  controller = new AbortController();
  const { signal } = controller;
  // Before the first wait, so that a second press cannot start another one.
  show({ pictures: srcs.flatMap((src) => uploadedAs(src) ?? []), repair, phase: { step: "checking" } });
  const tell = (phase: Phase) => { if (job && !signal.aborted) show({ ...job, phase }); };
  const ask = (phase: Phase) => new Promise<Host | null>((done) => {
    answer = done;
    tell(phase);
  }).finally(() => { answer = null; });
  let left = srcs;
  try {
    const { host, agreed } = await readPictures();
    if (signal.aborted) return false;
    let choice = agreed.includes(host) ? host : await ask({ step: "asking" });
    while (choice && !signal.aborted) {
      let doing: "service" | "sending" | "profiles" = "service";
      try {
        tell({ step: "preparing" });
        await chooseHost(choice);
        while (left[0]) {
          doing = "sending";
          const item = uploadedAs(left[0]);
          if (!item) throw new Gone();
          const sent = await reuse(item.id, tell, signal);
          doing = "profiles";
          await replacePicture([left[0], item.url, ...item.was], sent.url);
          left = left.slice(1);
        }
        return !signal.aborted;
      } catch (e) {
        if (signal.aborted) return false;
        const problem = doing !== "sending" ? doing : e instanceof Gone ? "gone" : e instanceof UploadError ? e.problem : "refused";
        choice = await ask({ step: "failed", problem });
      }
    }
    return false;
  } finally {
    controller = null;
    show(null);
  }
}
class Gone extends Error {}

/** Before a profile is saved: its pictures that are only on this computer. */
export async function uploadDraft(id: string): Promise<boolean> {
  const a = activityOf(id);
  const srcs = [...new Set([a?.large.src, a?.small.src])].filter((src) => src && isLocal(src)) as string[];
  return !srcs.length || uploadPictures(srcs);
}

/** After the start, when no undo step can bring them back: pictures that no draft uses. */
export function tidyUnused() {
  const { profiles, drafts } = get().library;
  const used = [...profiles.map((p) => p.activity), ...Object.values(drafts)].flatMap((a) => (a ? [a.large.src, a.small.src] : []));
  void tidyPictures(used.filter(isLocal)).catch(() => {});
}
