import { expect, test } from "vitest";
import { title } from "./picker";

test("an app without a name is called after its program", () => {
  expect(title("godot_v4.8-stable_win64.exe", "C:\\Games\\Godot_v4.8-stable_win64.exe")).toBe("Godot v4.8-stable win64");
  expect(title("windowsterminal.exe", "C:\\Apps\\WindowsTerminal.exe")).toBe("WindowsTerminal");
  expect(title("keepass.exe")).toBe("Keepass");
  expect(title("org.example.notes")).toBe("Notes");
});
