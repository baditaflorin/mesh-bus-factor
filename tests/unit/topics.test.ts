import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { DEFAULT_TOPICS, topicList } from "../../src/features/busfactor/topics";

const read = (doc: Y.Doc) =>
  topicList(doc.getArray<string>("topics").toArray(), (t) => doc.getMap("removedTopics").has(t));

describe("topicList", () => {
  it("shows the eight topics once, however many phones join", () => {
    const phones = [new Y.Doc(), new Y.Doc(), new Y.Doc()];
    phones[0]!.getArray("topics").push(["ovens"]);
    phones[1]!.getArray("topics").push(["ovens"]);
    for (const from of phones) {
      for (const to of phones) Y.applyUpdate(to, Y.encodeStateAsUpdate(from));
    }
    for (const phone of phones) expect(read(phone)).toEqual([...DEFAULT_TOPICS, "ovens"]);
  });

  it("does not bring a removed topic back when somebody joins late", () => {
    const first = new Y.Doc();
    first.getMap("removedTopics").set("auth", true);
    const late = new Y.Doc();
    expect(read(late)).toContain("auth");
    Y.applyUpdate(late, Y.encodeStateAsUpdate(first));
    Y.applyUpdate(first, Y.encodeStateAsUpdate(late));
    expect(read(late)).not.toContain("auth");
    expect(read(first)).not.toContain("auth");
  });
});
