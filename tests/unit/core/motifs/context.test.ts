import { describe, expect, it } from "vitest";
import { METHODOLOGY_V1, withConfig } from "@/core/methodology/v1";
import { detectMotifs } from "@/core/motifs";
import { buildInput, fromSan, idsOf, mirrorCase, mirrorTag, tagsOf, type MotifCase } from "../../../helpers/motifs";

/** opening_deviation and time_trouble (the context tags), and how tags combine (AI_COACH_DESIGN §4.3). */

function mirrorAndMissing(id: string, positives: Record<string, MotifCase>) {
  describe(`${id}: mirror and missing input`, () => {
    it.each(Object.entries(positives))("mirror: %s gives the same tag for the other colour", (_name, spec) => {
      const tags = tagsOf(spec).filter((t) => t.id === id);
      const mirrored = tagsOf(mirrorCase(spec)).filter((t) => t.id === id);
      expect(tags).toHaveLength(1);
      expect(mirrored).toHaveLength(1);
      expect(mirrored[0]!.side).toBe(mirrorTag(tags[0]!).side);
    });
    it.each(Object.entries(positives))("%s: no tag when an evaluation is missing", (_name, spec) => {
      expect(idsOf({ ...spec, omit: "before" })).toEqual([]);
      expect(idsOf({ ...spec, omit: "after" })).toEqual([]);
      expect(idsOf({ ...spec, omit: "both" })).toEqual([]);
    });
  });
}

describe("opening_deviation", () => {
  const italian = fromSan("e4 e5 Nf3 Nc6 Bc4 a6");
  // 1.e4 e5 2.Nf3 Nc6 3.Bc4 is theory (5 plies); Black's 3...a6 leaves it. 3...Bc5 and 3...Nf6 are theory.
  const blackLeaves: MotifCase = { moves: italian, test: 5, bookPlies: 5, bookSiblings: ["f8c5", "g8f6"], openingName: ["C50", "Italian Game"], winLoss: 12, phase: "opening" };
  const whiteLeaves: MotifCase = { moves: fromSan("e4 e5 Nf3 Nc6 Bc4 Bc5 b4"), test: 6, bookPlies: 6, bookSiblings: ["c2c3", "d2d3"], openingName: ["C51", "Evans Gambit"], winLoss: 12, phase: "opening" };

  it("the owner's first move out of the book, with the opening it left and the book moves", () => {
    const [tag] = tagsOf(blackLeaves);
    expect(tag).toMatchObject({ id: "opening_deviation", side: "b", confidence: "high" });
    expect(tag!.evidence).toEqual({ moveSan: "a6", opening: { eco: "C50", name: "Italian Game" }, bookMoves: ["Bc5", "Nf6"] });
    expect(tagsOf(whiteLeaves)[0]).toMatchObject({ id: "opening_deviation", side: "w", evidence: { bookMoves: ["c3", "d3"] } });
  });
  it("leaves out the opening name when no named position was reached", () => {
    const { openingName, ...unnamed } = blackLeaves;
    void openingName;
    expect(tagsOf(unnamed)[0]!.evidence.opening).toBeUndefined();
  });
  it("not when the opponent left the book first", () => {
    expect(idsOf({ moves: fromSan("e4 e5 Nf3 a6 Nc3"), test: 4, bookPlies: 3, winLoss: 12, phase: "opening" })).toEqual([]);
  });
  it("not below 10% (9.99 no, 10 yes; 1.3.0 raised it from 5), nor outside the opening phase", () => {
    expect(idsOf({ ...blackLeaves, winLoss: 9.99 })).toEqual([]);
    expect(idsOf({ ...blackLeaves, winLoss: 10 })).toEqual(["opening_deviation"]);
    expect(idsOf({ ...blackLeaves, phase: "middlegame" })).toEqual([]);
  });
  it("not when the whole game is in the book, or when the move is Forced", () => {
    expect(idsOf({ moves: fromSan("e4 e5 Nf3"), test: 2, bookPlies: 3, winLoss: 12, phase: "opening" })).toEqual([]);
    expect(idsOf({ ...blackLeaves, label: "forced" })).toEqual([]);
  });
  mirrorAndMissing("opening_deviation", { "Black leaves the Italian": blackLeaves, "White leaves": whiteLeaves });
});

describe("time_trouble", () => {
  const live = (initialSeconds: number) => ({ kind: "live" as const, initialSeconds, incrementSeconds: 0 });
  const game = fromSan("e4 e5 Nf3 Nc6 Bc4 Nf6");
  // White's clock after 2.Nf3 (ply index 2) is 15 s: that is the time left when it plays 3.Bc4 (index 4).
  const lowClock: MotifCase = { moves: game, test: 4, clocks: [179, 179, 15, 170, 10], timeControl: live(180), winLoss: 12 };
  const tenPercent: MotifCase = { moves: game, test: 4, clocks: [599, 599, 59, 590, 50], timeControl: live(600), winLoss: 12 };

  it("a Mistake or worse with under 20 s left before the move", () => {
    const [tag] = tagsOf(lowClock);
    expect(tag).toMatchObject({ id: "time_trouble", side: "w", confidence: "high" });
    expect(tag!.evidence.secondsLeft).toBe(15);
    expect(tag!.evidence.clockShare).toBeCloseTo(15 / 180, 10);
  });
  it("or under 10% of the initial time (59 of 600 yes, 60 no)", () => {
    expect(idsOf(tenPercent)).toEqual(["time_trouble"]);
    expect(idsOf({ ...tenPercent, clocks: [599, 599, 60, 590, 50] })).toEqual([]);
  });
  it("the 20 s limit: 19.9 yes, 20 no (with an initial time where 10% is lower)", () => {
    expect(idsOf({ ...lowClock, clocks: [99, 99, 19.9, 90, 10], timeControl: live(100) })).toEqual(["time_trouble"]);
    expect(idsOf({ ...lowClock, clocks: [99, 99, 20, 90, 10], timeControl: live(100) })).toEqual([]);
  });
  it("uses the initial time before a side's first move", () => {
    expect(idsOf({ moves: ["e2e4"], test: 0, clocks: [14], timeControl: live(15), winLoss: 12 })).toEqual(["time_trouble"]);
    expect(idsOf({ moves: ["e2e4"], test: 0, clocks: [179], timeControl: live(180), winLoss: 12 })).toEqual([]);
  });
  it("not with plenty of time, nor below a Mistake (9.99 no, 10 yes)", () => {
    expect(idsOf({ ...lowClock, clocks: [179, 179, 100, 170, 90] })).toEqual([]);
    expect(idsOf({ ...lowClock, winLoss: 9.99 })).toEqual([]);
    expect(idsOf({ ...lowClock, winLoss: 10 })).toEqual(["time_trouble"]);
  });
  it("nothing for daily games, games without a clock, or a missing clock", () => {
    expect(idsOf({ ...lowClock, timeControl: { kind: "daily", secondsPerMove: 86_400 } })).toEqual([]);
    expect(idsOf({ ...lowClock, timeControl: undefined })).toEqual([]);
    expect(idsOf({ ...lowClock, clocks: [179, 179, 15, 170] })).toEqual([]); // no clock on the move itself
    expect(idsOf({ ...lowClock, clocks: [179, 179, undefined, 170, 10] })).toEqual([]); // none before it
  });
  mirrorAndMissing("time_trouble", { "15 s left": lowClock, "under 10%": tenPercent });
});

describe("how tags combine", () => {
  const loosened: MotifCase = { startFen: "4k3/8/1b6/8/3N4/4P3/8/4K3 w - - 0 1", moves: ["e3e4"], test: 0, refutation: ["b6d4", "e1d2", "d4b6"], winLoss: 30 };

  it("a move carries one tactical tag, then its context tags", () => {
    const spec: MotifCase = { ...loosened, clocks: [10], timeControl: { kind: "live", initialSeconds: 15, incrementSeconds: 0 } };
    expect(idsOf(spec)).toEqual(["hanging_piece", "time_trouble"]);
  });
  it("never tags a Book or Forced move, whatever it lost", () => {
    expect(idsOf({ ...loosened, label: "book" })).toEqual([]);
    expect(idsOf({ ...loosened, label: "forced" })).toEqual([]);
  });
  it("tags both colours' moves (the review does not depend on whose games they are)", () => {
    expect(tagsOf(loosened)[0]!.side).toBe("w");
    expect(tagsOf(mirrorCase(loosened))[0]!.side).toBe("b");
  });
  it("gives one array per ply, all empty when nothing is evaluated, and is deterministic", () => {
    const input = buildInput({ ...loosened, omit: "both" });
    const tags = detectMotifs(input);
    expect(tags).toHaveLength(input.plies.length);
    expect(tags.flat()).toEqual([]);
    const full = buildInput(loosened);
    expect(detectMotifs(full)).toEqual(detectMotifs(full));
  });
  it("reads its constants from the methodology config", () => {
    expect(idsOf({ ...loosened, config: withConfig(METHODOLOGY_V1, { motifs: { minLoss: 40 } }) })).toEqual([]);
    expect(idsOf({ ...loosened, config: withConfig(METHODOLOGY_V1, { motifs: { minLoss: 30 } }) })).toEqual(["hanging_piece"]);
    expect(idsOf({ ...loosened, config: withConfig(METHODOLOGY_V1, { motifs: { minSee: 4 } }) })).toEqual([]);
  });
});
