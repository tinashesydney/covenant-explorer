import { assert, boolean, integer, property } from "fast-check";
import { expect, test } from "vitest";
import { allPassages, passagePool, stateFromHash } from "../src/lib/explore";
import { parseStudyPayload } from "../src/lib/osf";

test("topic-less passages stay attached to a topic that contains them", async () => {
  await assert(
    property(
      integer({ min: 1, max: 500 }),
      integer({ min: 0, max: 12 }),
      boolean(),
      (topicLess, realCount, collide) => {
        const passages: Array<Record<string, string>> = [];
        for (let index = 0; index < topicLess; index += 1) {
          const passage: Record<string, string> = {
            id: `loose-${index}`,
            reference: `Genesis ${index + 1}:1`,
            book: "Genesis",
            text: `Loose passage ${index}`,
          };
          if (index === 1) passage.topic_id = "missing-topic";
          passages.push(passage);
        }
        const topicId = collide ? "unassigned" : "real-topic";
        const topics = realCount > 0 || collide ? [{ id: topicId, number: "01", title: "Real" }] : [];
        for (let index = 0; index < realCount; index += 1) {
          passages.push({
            id: `real-${index}`,
            topic_id: topicId,
            reference: `Exodus ${index + 1}:1`,
            book: "Exodus",
            text: `Real passage ${index}`,
          });
        }
        const raw = {
          osf_version: "1.0",
          id: "property-study",
          title: "Property study",
          passages,
          topics,
        };
        const before = JSON.stringify(raw);
        const study = parseStudyPayload(raw);
        expect(JSON.stringify(raw)).toBe(before);
        const topicIds = study.topics.map((topic) => topic.id);
        expect(new Set(topicIds).size).toBe(topicIds.length);
        for (const passage of allPassages(study)) {
          const topic = study.topics.find((item) => item.id === passage.topicId);
          expect(topic?.passages.some((item) => item.id === passage.id)).toBe(true);
        }
        const opened = stateFromHash(study, "");
        expect(passagePool(study, opened).length).toBeGreaterThan(0);
        if (collide && realCount > 0) {
          expect(study.topics.find((topic) => topic.id === "unassigned")?.passages.every((passage) => passage.id.startsWith("real-"))).toBe(true);
          expect(study.topics.some((topic) => topic.id === "unassigned-2" && topic.passages.every((passage) => passage.id.startsWith("loose-")))).toBe(true);
        }
      },
    ),
    { numRuns: 25 },
  );
});
