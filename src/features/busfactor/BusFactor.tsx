import { useEffect, useMemo, useState } from "react";
import { createRoomSync, type RoomSync } from "../sync/yjsRoom";
import { maybeFetchTurnCredentials } from "../sync/iceConfig";
import { topicList } from "./topics";

type Coverage = { knows: string[]; wantsToLearn: string[] };

type Props = {
  roomId: string;
  peerId: string;
};

export function BusFactor({ roomId, peerId }: Props) {
  const [armed, setArmed] = useState(false);
  const [topics, setTopics] = useState<string[]>([]);
  const [coverage, setCoverage] = useState<Map<string, Coverage>>(new Map());
  const [phones, setPhones] = useState(1);
  const [copied, setCopied] = useState(false);

  const room = useMemo<RoomSync | null>(() => {
    if (!armed) return null;
    return createRoomSync(roomId);
  }, [armed, roomId]);

  useEffect(() => {
    if (!armed) return;
    void maybeFetchTurnCredentials();
  }, [armed]);

  useEffect(() => {
    return () => {
      room?.provider?.destroy();
    };
  }, [room]);

  const shared = useMemo(
    () =>
      room && {
        doc: room.doc,
        added: room.doc.getArray<string>("topics"),
        removed: room.doc.getMap<boolean>("removedTopics"),
        coverage: room.doc.getMap<Coverage>("coverage"),
      },
    [room],
  );

  useEffect(() => {
    if (!room || !shared) return;
    const { added, removed, coverage: yCoverage } = shared;

    const refreshTopics = () => setTopics(topicList(added.toArray(), (t) => removed.has(t)));
    const refreshCoverage = () => setCoverage(new Map(yCoverage.entries()));
    refreshTopics();
    refreshCoverage();
    added.observe(refreshTopics);
    removed.observe(refreshTopics);
    yCoverage.observe(refreshCoverage);

    const awareness = room.provider?.awareness;
    const countPhones = () => setPhones(awareness ? awareness.getStates().size : 1);
    awareness?.on("change", countPhones);
    countPhones();

    return () => {
      added.unobserve(refreshTopics);
      removed.unobserve(refreshTopics);
      yCoverage.unobserve(refreshCoverage);
      awareness?.off("change", countPhones);
    };
  }, [room, shared]);

  // This phone's own ticks are read from the room too, so they always agree with the counts.
  const mine = coverage.get(peerId);
  const knows = new Set(mine?.knows);
  const wants = new Set(mine?.wantsToLearn);

  function toggle(field: keyof Coverage, topic: string) {
    if (!shared) return;
    const now = shared.coverage.get(peerId) ?? { knows: [], wantsToLearn: [] };
    const next = now[field].includes(topic)
      ? now[field].filter((t) => t !== topic)
      : [...now[field], topic];
    shared.coverage.set(peerId, { ...now, [field]: next });
  }

  function addTopic(raw: string) {
    const t = raw.trim();
    if (!shared || !t || topics.includes(t)) return;
    shared.doc.transact(() => {
      shared.removed.delete(t);
      shared.added.push([t]);
    });
  }
  function removeTopic(topic: string) {
    if (!shared) return;
    shared.doc.transact(() => {
      shared.removed.set(topic, true);
      shared.coverage.forEach((v, k) => {
        if (v.knows.includes(topic) || v.wantsToLearn.includes(topic)) {
          shared.coverage.set(k, {
            knows: v.knows.filter((x) => x !== topic),
            wantsToLearn: v.wantsToLearn.filter((x) => x !== topic),
          });
        }
      });
    });
  }
  function clearCoverage() {
    shared?.coverage.clear();
  }

  // Aggregates
  const aggregates = useMemo(() => {
    const knowsCount = new Map<string, number>();
    const wantsCount = new Map<string, number>();
    for (const t of topics) {
      knowsCount.set(t, 0);
      wantsCount.set(t, 0);
    }
    coverage.forEach((v) => {
      for (const t of v.knows) knowsCount.set(t, (knowsCount.get(t) ?? 0) + 1);
      for (const t of v.wantsToLearn) wantsCount.set(t, (wantsCount.get(t) ?? 0) + 1);
    });
    const rows = topics.map((t) => ({
      topic: t,
      knows: knowsCount.get(t) ?? 0,
      wants: wantsCount.get(t) ?? 0,
    }));
    rows.sort((a, b) => a.knows - b.knows || a.topic.localeCompare(b.topic));
    return rows;
  }, [topics, coverage]);

  const maxKnows = Math.max(1, ...aggregates.map((r) => Math.max(r.knows, r.wants)));

  async function copyMarkdown() {
    const lines = [
      `# Bus factor — room \`${roomId}\``,
      "",
      `Snapshot taken with ${count(coverage.size, "response")}.`,
      "",
      "| Topic | Can carry | Want to learn |",
      "|---|---|---|",
      ...aggregates.map((r) => `| ${r.topic} | ${r.knows} | ${r.wants} |`),
    ];
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore
    }
  }

  if (!armed) {
    return (
      <div className="busfactor-arm">
        <h1>mesh-bus-factor</h1>
        <p>
          A 2-hour team exercise. Tick which systems you could carry alone. The page shows the room
          only the counts, never who ticked what. The shortest bars are at the top. A red bar means
          that only one person, or nobody, can do it.
        </p>
        <button type="button" className="busfactor-arm-button" onClick={() => setArmed(true)}>
          Connect
        </button>
        <p className="busfactor-hint">
          Room <code>{roomId}</code>
        </p>
      </div>
    );
  }

  return (
    <div className="busfactor-stage">
      <div className="busfactor-hud">
        <span>{count(phones, "phone")}</span>
        <span>·</span>
        <span>{count(coverage.size, "response")}</span>
        <span>·</span>
        <span>{count(topics.length, "topic")}</span>
      </div>

      <section className="busfactor-chart" aria-label="coverage chart">
        {aggregates.length === 0 ? (
          <p className="busfactor-empty">No topics yet. Add some below.</p>
        ) : (
          aggregates.map((row) => {
            const atRisk = row.knows <= 1;
            return (
              <div className="busfactor-row" key={row.topic}>
                <div className="busfactor-label" title={row.topic}>
                  {row.topic}
                </div>
                <div className="busfactor-bars">
                  <div
                    className={`busfactor-bar busfactor-bar-knows${atRisk ? " busfactor-bar-risk" : ""}`}
                    style={{ width: `${(row.knows / maxKnows) * 100}%` }}
                  >
                    <span className="busfactor-bar-num">{row.knows}</span>
                  </div>
                  {row.wants > 0 && (
                    <div
                      className="busfactor-bar busfactor-bar-wants"
                      style={{ width: `${(row.wants / maxKnows) * 100}%` }}
                    >
                      <span className="busfactor-bar-num">{row.wants} want</span>
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </section>

      <section className="busfactor-self">
        <h2>Your private ticks</h2>
        <p className="busfactor-self-help">
          The other phones receive your ticks under a random number, without a name. The page shows
          only the counts.
        </p>
        {topics.map((t) => {
          const k = knows.has(t);
          const w = wants.has(t);
          return (
            <div className="busfactor-self-row" key={t}>
              <span className="busfactor-self-topic">{t}</span>
              <label className={`busfactor-check${k ? " busfactor-check-on" : ""}`}>
                <input
                  type="checkbox"
                  checked={k}
                  onChange={() => toggle("knows", t)}
                  aria-label={`I can carry ${t}`}
                />
                <span>can carry</span>
              </label>
              <label
                className={`busfactor-check busfactor-check-want${w ? " busfactor-check-on" : ""}`}
              >
                <input
                  type="checkbox"
                  checked={w}
                  onChange={() => toggle("wantsToLearn", t)}
                  aria-label={`I want to learn ${t}`}
                />
                <span>want to learn</span>
              </label>
            </div>
          );
        })}

        <AddTopicInline onAdd={addTopic} />

        <details className="busfactor-manage">
          <summary>Manage topics</summary>
          <ul>
            {topics.map((t) => (
              <li key={t}>
                <span>{t}</span>
                <button type="button" onClick={() => removeTopic(t)} aria-label={`Remove ${t}`}>
                  ×
                </button>
              </li>
            ))}
          </ul>
          <button type="button" className="busfactor-danger" onClick={clearCoverage}>
            Clear all coverage in this room
          </button>
        </details>

        <button type="button" className="busfactor-copy" onClick={copyMarkdown}>
          {copied ? "Copied!" : "Copy as markdown"}
        </button>
      </section>
    </div>
  );
}

function count(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

function AddTopicInline({ onAdd }: { onAdd: (t: string) => void }) {
  const [v, setV] = useState("");
  return (
    <form
      className="busfactor-add"
      onSubmit={(e) => {
        e.preventDefault();
        onAdd(v);
        setV("");
      }}
    >
      <input
        placeholder="Add a topic…"
        value={v}
        onChange={(e) => setV(e.target.value)}
        aria-label="Add a topic"
      />
      <button type="submit">Add</button>
    </form>
  );
}
