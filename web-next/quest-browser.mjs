// Device hint only. WebXR availability and active input sources are checked separately.
export function isQuestBrowser(ua) {
  return typeof ua === "string" && /OculusBrowser|QuestBrowser|Meta Quest|HorizonBrowser|\bQuest(?: [23]S?)?\b/i.test(ua);
}
