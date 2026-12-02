/**
 * Audit 2026-11-27: multi-day breaks (P2-02), the weather error after an expired cache
 * (P2-03), the home "Saved" card (P2-05) and the target GPA planner (P2-06).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { deadlinePassed, lastDayOf } from "./deadline-days.ts";
import { buildIcs } from "./ics.ts";
import { deadlines as uniDeadlines } from "../data/guide.ts";
import { deadlinesFor } from "../data/k12.ts";
import { places, savedPlacesFor } from "../data/places.ts";
import { formatGpa, formatNeededGpa, targetGpaEstimate, targetOutlook } from "./gpa.ts";
import { targetGpaScaleNote, weightedScaleHint } from "./gpa-scale-note.ts";
import { LANGS } from "./text.ts";
import { weatherFailureShown } from "./forecast-age.ts";

const clock = (ymd: string, minutes = 12 * 60) => ({ ymd, minutes });
const vevents = (ics: string) => ics.split("BEGIN:VEVENT").slice(1);
const field = (event: string, name: string) =>
  new RegExp(`^${name}[^:]*:(.+)$`, "m").exec(event)?.[1]?.trim();

test("P2-02: Thanksgiving exports both days and stays listed through November 27", () => {
  const thanks = uniDeadlines.find((item) => item.id === "thanks")!;
  assert.equal(thanks.ymd, "2026-11-26");
  assert.equal(thanks.endYmd, "2026-11-27", "UO registrar: November 26–27");
  const [event] = vevents(
    buildIcs([{ id: thanks.id, ymd: thanks.ymd, endYmd: thanks.endYmd, title: "T" }]),
  );
  assert.equal(field(event, "DTSTART"), "20261126");
  assert.equal(field(event, "DTEND"), "20261128", "all-day DTEND is exclusive (RFC 5545)");
  for (const day of ["2026-11-25", "2026-11-26", "2026-11-27"]) {
    assert.equal(deadlinePassed(thanks, clock(day)), false, day);
    assert.ok(
      uniDeadlines
        .filter((item) => !deadlinePassed(item, clock(day)))
        .some((item) => item.id === "thanks"),
      day,
    );
  }
  assert.equal(deadlinePassed(thanks, clock("2026-11-28")), true);
  assert.ok(
    !uniDeadlines
      .filter((item) => !deadlinePassed(item, clock("2026-11-28")))
      .some((item) => item.id === "thanks"),
  );
});

test("P2-02: single days, a month boundary and a year boundary", () => {
  // Single-day milestone: unchanged semantics.
  const single = { id: "x", ymd: "2026-10-05", title: "Add" };
  const [one] = vevents(buildIcs([single]));
  assert.equal(field(one, "DTEND"), "20261006");
  assert.equal(lastDayOf(single), "2026-10-05");
  assert.equal(deadlinePassed(single, clock("2026-10-06")), true);
  // Timed single day still ends at its time.
  assert.equal(
    deadlinePassed({ ymd: "2026-09-30", time: "09:00" }, clock("2026-09-30", 9 * 60)),
    true,
  );
  // Month boundary.
  const [month] = vevents(
    buildIcs([{ id: "m", ymd: "2026-11-30", endYmd: "2026-12-01", title: "M" }]),
  );
  assert.equal(field(month, "DTEND"), "20261202");
  // 4J winter break crosses the year.
  const winter = deadlinesFor("high").find((item) => item.id === "k-winter")!;
  assert.equal(winter.endYmd, "2027-01-04");
  const [year] = vevents(
    buildIcs([{ id: winter.id, ymd: winter.ymd, endYmd: winter.endYmd, title: "W" }]),
  );
  assert.equal(field(year, "DTSTART"), "20261221");
  assert.equal(field(year, "DTEND"), "20270105");
  assert.equal(deadlinePassed(winter, clock("2027-01-04")), false, "last day still listed");
  assert.equal(deadlinePassed(winter, clock("2027-01-05")), true);
  // A bad or reversed end day falls back to the single day.
  const [bad] = vevents(
    buildIcs([{ id: "b", ymd: "2026-11-26", endYmd: "2026-11-20", title: "B" }]),
  );
  assert.equal(field(bad, "DTEND"), "20261127");
});

test("P2-02: every multi-day break is marked with its last day", () => {
  const spans = [
    ...uniDeadlines.filter((item) => item.endYmd),
    ...deadlinesFor("high").filter((item) => item.endYmd),
  ].map((item) => `${item.id}:${item.ymd}..${item.endYmd}`);
  assert.deepEqual(spans.sort(), [
    "k-conf:2026-11-23..2026-11-27",
    "k-spring:2027-03-22..2027-03-29",
    "k-winter:2026-12-21..2027-01-04",
    "thanks:2026-11-26..2026-11-27",
    "w-spring:2027-03-20..2027-03-28",
  ]);
  for (const item of [...uniDeadlines, ...deadlinesFor("elem")]) {
    if (item.endYmd) assert.ok(item.endYmd > item.ymd, item.id);
  }
});

test("P2-03: an expired cache never hides the weather error and its retry button", () => {
  assert.equal(weatherFailureShown(false), true, "nothing on screen: show error + Try again");
  assert.equal(weatherFailureShown(true), false, "a shown forecast stays on a failed refresh");
  const source = readFileSync(join(import.meta.dirname, "../components/weather.tsx"), "utf8");
  assert.match(source, /weatherFailureShown\(shownRef\.current\)/);
  assert.doesNotMatch(source, /!gone && !lastForecast\) setFailed/);
});

test("P2-05: the home Saved count and the Saved list cover the same places", () => {
  const campus = places.find((place) => place.page === "campus" && place.name.includes("Knight"))!;
  const town = places.find((place) => place.page === "town")!;
  assert.ok(campus && town);
  assert.deepEqual(
    savedPlacesFor([campus.id], "uni").map((p) => p.id),
    [campus.id],
    "campus only",
  );
  assert.deepEqual(
    savedPlacesFor([town.id], "uni").map((p) => p.id),
    [town.id],
    "town only",
  );
  assert.equal(savedPlacesFor([campus.id, town.id], "uni").length, 2, "mixed");
  assert.equal(savedPlacesFor([], "uni").length, 0, "empty");
  assert.equal(savedPlacesFor(["no-such-place"], "uni").length, 0, "stale ids are not counted");
  const home = readFileSync(join(import.meta.dirname, "../components/home-dashboard.tsx"), "utf8");
  assert.match(home, /savedPlacesFor\(bucket\.favs, level\)\.length/);
  assert.match(home, /search=\{savedCount > 0 \? \{ cat: "saved" \} : \{\}\}/);
  const browser = readFileSync(
    join(import.meta.dirname, "../components/place-browser.tsx"),
    "utf8",
  );
  assert.match(browser, /cat === "saved"\s*\?\s*savedPlacesFor\(favs, level\)/);
});

test("P2-06: meeting the target now still shows what the next credits need", () => {
  const prior = { gpa: null, weighted: null, credits: null };
  // 4 credits of A, 4 more credits, target 3.50: at least 3.00 on the next credits.
  const met = targetGpaEstimate(
    "uni",
    [{ grade: "A", credits: 4, boost: false }],
    prior,
    "3.50",
    "4",
  );
  assert.equal(met.met, true);
  assert.equal(met.needed, 3);
  assert.equal(targetOutlook(met), "keep-min");
  // Exactly at the target: the next credits must match it.
  const exact = targetGpaEstimate(
    "uni",
    [{ grade: "B", credits: 4, boost: false }],
    prior,
    "3.00",
    "4",
  );
  assert.equal(exact.met, true);
  assert.equal(targetOutlook(exact), "keep-min");
  assert.equal(exact.needed, 3);
  // Far above with few future credits: any grade keeps it.
  const easy = targetGpaEstimate(
    "uni",
    Array.from({ length: 5 }, () => ({ grade: "A" as const, credits: 5, boost: false })),
    prior,
    "0.50",
    "1",
  );
  assert.equal(targetOutlook(easy), "keep-any");
  // Out of reach.
  const hard = targetGpaEstimate(
    "uni",
    Array.from({ length: 5 }, () => ({ grade: "D" as const, credits: 5, boost: false })),
    prior,
    "4.00",
    "1",
  );
  assert.equal(targetOutlook(hard), "out-of-reach");
  // Weighted high school.
  const weighted = targetGpaEstimate(
    "high",
    [{ grade: "A", credits: 1, boost: true }],
    prior,
    "4.50",
    "1",
  );
  assert.equal(weighted.weighted, true);
  assert.equal(targetOutlook(weighted), "keep-min");
  assert.equal(targetOutlook({ ceiling: 4, needed: null, met: false }), "unknown");
  const page = readFileSync(join(import.meta.dirname, "../routes/gpa.tsx"), "utf8");
  assert.match(page, /whatIfMet && whatIfHint != null/);
  assert.match(page, /targetOutlook\(estimate\) === "keep-any"/);
});

test("a weighted prior GPA picks the 0-5 scale even before its credits are filled in", () => {
  const rows = [{ grade: "A" as const, credits: 1, boost: false }];
  // Target 4.50 is above the unweighted ceiling; it used to be capped at 4 with needed = null.
  const noCredits = targetGpaEstimate(
    "high",
    rows,
    { gpa: null, weighted: 480, credits: null },
    "4.50",
    "1",
  );
  assert.equal(noCredits.weighted, true);
  assert.equal(noCredits.ceiling, 5);
  // The prior GPA is not counted without credits: only the current A (4.0) is averaged.
  assert.equal(noCredits.met, false);
  assert.equal(noCredits.needed, 5);
  // With no current classes and no prior credits there is nothing to average yet.
  assert.equal(
    targetGpaEstimate("high", [], { gpa: null, weighted: 480, credits: null }, "4.50", "1").needed,
    null,
  );
  // The normal case (weighted GPA plus credits) still folds the history in.
  assert.deepEqual(
    targetGpaEstimate("high", rows, { gpa: null, weighted: 480, credits: 1000 }, "4.50", "1"),
    { weighted: true, ceiling: 5, needed: 2, met: true },
  );
  // An entered unweighted GPA still wins over a weighted one, credits or not.
  assert.equal(
    targetGpaEstimate("high", rows, { gpa: 350, weighted: 480, credits: null }, "3.50", "1")
      .weighted,
    false,
  );
  // Other levels never use the weighted scale.
  assert.equal(
    targetGpaEstimate("mid", rows, { gpa: null, weighted: 480, credits: null }, "3.50", "1")
      .weighted,
    false,
  );
  const page = readFileSync(join(import.meta.dirname, "../routes/gpa.tsx"), "utf8");
  assert.match(page, /targetGpaScaleNote\(lang,/);
});

test("the 0-5 scale hint names the reason that actually applies", () => {
  assert.equal(
    weightedScaleHint({ hasBoost: true, priorWeighted: false, priorCredits: false }),
    "courses",
  );
  assert.equal(
    weightedScaleHint({ hasBoost: false, priorWeighted: true, priorCredits: false }),
    "prior-no-credits",
  );
  assert.equal(
    weightedScaleHint({ hasBoost: false, priorWeighted: true, priorCredits: true }),
    "prior-with-credits",
  );
  assert.equal(
    weightedScaleHint({ hasBoost: true, priorWeighted: true, priorCredits: false }),
    "both-no-credits",
  );
  assert.equal(
    weightedScaleHint({ hasBoost: true, priorWeighted: true, priorCredits: true }),
    "both-with-credits",
  );
  assert.equal(
    weightedScaleHint({ hasBoost: false, priorWeighted: false, priorCredits: true }),
    null,
  );

  const langs = LANGS.map((item) => item.id);
  const courses = { weighted: true, hasBoost: true, priorWeighted: false, priorCredits: false };
  const priorOpen = { weighted: true, hasBoost: false, priorWeighted: true, priorCredits: false };
  const priorIn = { weighted: true, hasBoost: false, priorWeighted: true, priorCredits: true };
  const bothOpen = { weighted: true, hasBoost: true, priorWeighted: true, priorCredits: false };
  const bothIn = { weighted: true, hasBoost: true, priorWeighted: true, priorCredits: true };
  const unweighted = { weighted: false, hasBoost: true, priorWeighted: true, priorCredits: true };

  // Chinese is the reported wording; the other five languages keep the same distinctions.
  assert.equal(
    targetGpaScaleNote("zh", courses),
    "按加权 GPA（0–5）估算，因为当前课程含 AP、IB 或 College Now。",
  );
  assert.equal(
    targetGpaScaleNote("zh", priorOpen),
    "按加权 GPA（0–5）估算。填写历史加权 GPA 对应的学分后，才会计入。",
  );
  assert.equal(
    targetGpaScaleNote("zh", priorIn),
    "按加权 GPA（0–5）估算，包含已填的历史加权 GPA 和学分。",
  );
  assert.equal(
    targetGpaScaleNote("zh", bothOpen),
    "按加权 GPA（0–5）估算，因为当前课程含 AP、IB 或 College Now。填写历史加权 GPA 对应的学分后，才会计入。",
  );
  assert.equal(
    targetGpaScaleNote("zh", bothIn),
    "按加权 GPA（0–5）估算，因为当前课程含 AP、IB 或 College Now，并已计入历史加权 GPA 和学分。",
  );
  assert.equal(
    targetGpaScaleNote("zh", unweighted),
    "按未加权 GPA（0–4）估算，不混用历史加权 GPA。",
  );

  for (const lang of langs) {
    const courseNote = targetGpaScaleNote(lang, courses);
    const priorOpenNote = targetGpaScaleNote(lang, priorOpen);
    const priorInNote = targetGpaScaleNote(lang, priorIn);
    const bothOpenNote = targetGpaScaleNote(lang, bothOpen);
    const bothInNote = targetGpaScaleNote(lang, bothIn);
    assert.match(courseNote, /AP/);
    assert.doesNotMatch(
      courseNote,
      /prior|历史|previo|이전|trước đây|過去/,
      `${lang}: courses-only hint must not mention a prior GPA`,
    );
    assert.match(priorOpenNote, /0–5|0-5/);
    assert.doesNotMatch(
      priorOpenNote,
      /AP/,
      `${lang}: prior-only hint must not cite current AP courses`,
    );
    assert.notEqual(
      priorOpenNote,
      priorInNote,
      `${lang}: filling credits changes the prior-only hint`,
    );
    assert.match(bothOpenNote, /AP/);
    assert.ok(bothOpenNote.includes(courseNote) || bothOpenNote.length > courseNote.length);
    assert.notEqual(
      bothOpenNote,
      bothInNote,
      `${lang}: filling credits changes the both-reasons hint`,
    );
    assert.match(bothInNote, /AP/);
    assert.equal(targetGpaScaleNote(lang, unweighted).length > 0, true);
    // Every language has its own string, not a fall-back to English (except English itself).
    if (lang !== "en") {
      assert.notEqual(courseNote, targetGpaScaleNote("en", courses), `${lang} courses copy`);
      assert.notEqual(
        priorOpenNote,
        targetGpaScaleNote("en", priorOpen),
        `${lang} prior-open copy`,
      );
      assert.notEqual(priorInNote, targetGpaScaleNote("en", priorIn), `${lang} prior-in copy`);
      assert.notEqual(bothOpenNote, targetGpaScaleNote("en", bothOpen), `${lang} both-open copy`);
      assert.notEqual(bothInNote, targetGpaScaleNote("en", bothIn), `${lang} both-in copy`);
    }
  }
});

test("displayed needed GPA rounds up to two decimals so threshold judgements match the number shown", () => {
  // Out-of-reach by < 0.005: prior 21 credits at 3.90, target 3.92 over 5 next credits -> needed = 4.004.
  const over = targetGpaEstimate(
    "high",
    [],
    { gpa: 390, weighted: null, credits: 2100 },
    "3.92",
    "5",
  );
  assert.equal(over.met, false);
  assert.equal(over.ceiling, 4);
  assert.equal(over.needed, 4.004);
  assert.equal(targetOutlook(over), "out-of-reach");
  assert.equal(formatNeededGpa(over.needed!), "4.01");

  // Already met with 0 < needed < 0.005: prior 20.5 credits at 3.98, target 3.20 over 5 next credits -> needed = 0.002.
  const tiny = targetGpaEstimate(
    "high",
    [],
    { gpa: 398, weighted: null, credits: 2050 },
    "3.20",
    "5",
  );
  assert.equal(tiny.met, true);
  assert.equal(tiny.needed, 0.002);
  assert.equal(targetOutlook(tiny), "keep-min");
  assert.equal(formatNeededGpa(tiny.needed!), "0.01");

  // Exact hundredths must not bump up due to IEEE-754 noise (e.g. 1.14 * 100 === 114.00000000000001).
  for (let k = 0; k <= 500; k += 1) {
    assert.equal(formatNeededGpa(k / 100), formatGpa(k), `exact hundredth ${k / 100}`);
  }
  assert.equal(formatNeededGpa(-0.5), "0.00");
  assert.equal(formatNeededGpa(Number.NaN), "0.00");
  assert.equal(formatNeededGpa(Number.POSITIVE_INFINITY), "0.00");
  assert.equal(formatNeededGpa(4.301), "4.31");
  assert.equal(formatNeededGpa(5.001), "5.01");

  const page = readFileSync(join(import.meta.dirname, "../routes/gpa.tsx"), "utf8");
  assert.match(page, /formatNeededGpa\(whatIfHint\)/);
  assert.doesNotMatch(page, /whatIfHint\.toFixed\(/);
});
