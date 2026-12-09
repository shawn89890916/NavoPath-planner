import { describe, expect, it } from "vitest";
import { createMemoryStorage } from "../workspaceEnvironment";
import { readProjectFolds } from "./projectFoldPreferences";

describe("local project fold preferences", () => {
  it("restores only saved IDs and keeps list and tree scopes distinct", () => {
    const storage = createMemoryStorage();
    storage.setItem("candidate", JSON.stringify(["project-1", "__unassigned__", "project-1", "", 1, null]));
    storage.setItem("tree", JSON.stringify(["project-2"]));
    expect([...readProjectFolds(storage, "candidate")]).toEqual(["project-1", "__unassigned__"]);
    expect([...readProjectFolds(storage, "tree")]).toEqual(["project-2"]);
  });

  it("uses the initial fallback only for missing or invalid storage, not an explicitly expanded list", () => {
    const storage = createMemoryStorage();
    expect([...readProjectFolds(storage, "tree", ["demo"])]).toEqual(["demo"]);
    storage.setItem("tree", "invalid");
    expect([...readProjectFolds(storage, "tree", ["demo"])]).toEqual(["demo"]);
    storage.setItem("tree", "[]");
    expect([...readProjectFolds(storage, "tree", ["demo"])]).toEqual([]);
  });
});
