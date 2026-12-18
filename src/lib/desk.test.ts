import { test } from "node:test";
import assert from "node:assert/strict";
import {
  conflictingClassIds,
  conflictingClasses,
  hasScheduleOverlap,
  nextClass,
  overlappingClasses,
  scheduleForDay,
  validScheduleTime,
} from "./schedule.ts";
import {
  cleanDecimal,
  combinedGpa,
  listGpa,
  parseGpaInput,
  pointsTenths,
  targetGpaEstimate,
} from "./gpa.ts";
import { deskText, dayName } from "./desk-copy.ts";
import { dateFormatter } from "./date-formatters.ts";
import {
  backupFileName,
  beforeImportFileName,
  DESK_PRE_IMPORT_KEY,
  importUndoOffered,
  backupFileTooLarge,
  MAX_BACKUP_BYTES,
  parseDeskBackup,
  serializeDeskBackup,
  summarizeDeskState,
  writePreImportSnapshot,
  readPreImportSnapshot,
  clearPreImportSnapshot,
  type PersistedDeskLike,
} from "./desk-backup.ts";
import { sameOriginAppPath } from "./same-origin-path.ts";
import {
  asHm,
  parseBucket as parseBucketRaw,
  MAX_READ_TEXT,
  withStableIds,
} from "./desk-records.ts";

/** The loader fixes ids (`withStableIds`) before reading a bucket; tests read the same way. */
function parseBucket(value: unknown) {
  const keyed = withStableIds({ buckets: { uni: value } }) as { buckets: { uni: unknown } };
  return parseBucketRaw(keyed.buckets.uni);
}
import { DESK_LIMITS, DESK_READ_CAP } from "./desk-limits.ts";
import { asForecast } from "./forecast.ts";
import {
  k12CalendarSourceMeta,
  k12HasStoredDates,
  termExpiredByValidThrough,
  UO_VALID_THROUGH,
} from "./calendar-meta.ts";
import { deadlines as uniDeadlines, helpLinks } from "../data/guide.ts";
import { chartTicks } from "./chart-ticks.ts";
import { isDeskReplacedStorageEvent } from "./desk-replaced.ts";
import {
  deadlinesFor,
  FOURJ_ELEM_NO_SCHOOL,
  FOURJ_HALF_DAYS,
  FOURJ_NO_SCHOOL,
  FOURJ_YEAR,
  fourJBellLine,
  fourJEarlyReleaseToday,
  fourJHalfDayToday,
  halfDayLine,
  isFourJSchoolDay,
  releaseLine,
} from "../data/k12.ts";
import { deskBootScript, BOOT_HTML_LANG, BOOT_LEVELS } from "./boot-script.ts";
import { LEVEL_IDS, LEVELS, isLevel } from "./levels.ts";
import { DESK_STORAGE_VERSION } from "./desk-storage.ts";
import {
  PREFS_COOKIE,
  PREFS_LEVELS,
  formatPrefsValue,
  parsePrefsValue,
  prefsCookieString,
  readPrefsCookie,
  resolveHydratedLang,
  resolveHydratedLevel,
} from "./prefs-cookie.ts";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import esPack from "./i18n/es.json" with { type: "json" };
import koPack from "./i18n/ko.json" with { type: "json" };
import viPack from "./i18n/vi.json" with { type: "json" };
import jaPack from "./i18n/ja.json" with { type: "json" };
import type { ScheduleBlock } from "./store";
import { places } from "../data/places.ts";
import { PLACE_HOURS, placeHours } from "../data/place-hours.ts";
import { htmlLang } from "./text.ts";

const schedule: ScheduleBlock[] = [
  {
    id: "later",
    day: "mon",
    start: "13:00",
    end: "14:00",
    title: "Math",
    place: "",
    pinned: false,
  },
  {
    id: "early",
    day: "mon",
    start: "09:00",
    end: "10:00",
    title: "Writing",
    place: "",
    pinned: true,
  },
  {
    id: "other",
    day: "tue",
    start: "08:00",
    end: "09:00",
    title: "Science",
    place: "",
    pinned: false,
  },
];

test("schedule rejects equal, reversed and malformed times", () => {
  for (const [start, end] of [
    ["10:00", "09:00"],
    ["10:00", "10:00"],
    ["25:00", "26:00"],
    ["09:99", "10:00"],
    ["", "10:00"],
  ]) {
    assert.equal(validScheduleTime(start, end), false);
  }
  assert.equal(validScheduleTime("00:00", "23:59"), true);
});
test("daily ordering never mutates persisted data", () => {
  assert.deepEqual(
    scheduleForDay(schedule, "mon").map((row) => row.id),
    ["early", "later"],
  );
  assert.equal(schedule[0].id, "later");
});
test("next class includes ongoing lessons and excludes ended lessons", () => {
  assert.equal(nextClass(schedule, "mon", 480)?.id, "early");
  assert.equal(nextClass(schedule, "mon", 550)?.id, "early");
  assert.equal(nextClass(schedule, "mon", 600)?.id, "later");
  assert.equal(nextClass(schedule, "mon", 840), null);
});
test("weekends and empty schedules do not invent a next class", () => {
  assert.equal(nextClass(schedule, null, 600), null);
  assert.equal(nextClass([], "mon", 600), null);
});
test("invalid legacy classes stay editable but never become the next class", () => {
  const old = { ...schedule[0], start: "15:00", end: "14:00" };
  assert.equal(nextClass([old], "mon", 600), null);
  assert.equal(scheduleForDay([old], "mon").length, 1);
});
test("next-class scan keeps stable ties, blank IDs and the original array", () => {
  const first = Object.freeze({ ...schedule[1], id: "", title: "First tie" });
  const second = Object.freeze({ ...first, title: "Second tie", end: "11:00" });
  const rows = Object.freeze([schedule[0], first, second]);
  assert.equal(nextClass([...rows], "mon", 550), first);
  assert.equal(nextClass([...rows], "mon", 600), second);
  assert.deepEqual(rows, [schedule[0], first, second]);
});
test("next-class scan matches the old stable-sort result across legacy and boundary inputs", () => {
  let seed = 20261020;
  const random = (limit: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed % limit;
  };
  const times = ["00:00", "08:00", "09:00", "09:30", "10:00", "23:59", "25:00", "9:00", ""];
  const days = ["mon", "tue", "wed", "thu", "fri", null] as const;
  const legacy = (rows: ScheduleBlock[], day: (typeof days)[number], minutes: number) =>
    rows
      .filter((row) => row.day === day)
      .sort((a, b) => a.start.localeCompare(b.start))
      .find((row) => {
        const [h, m] = row.end.split(":").map(Number);
        return validScheduleTime(row.start, row.end) && h * 60 + m > minutes;
      }) ?? null;
  for (let round = 0; round < 100; round++) {
    const rows: ScheduleBlock[] = Array.from({ length: random(90) }, (_, i) => ({
      ...schedule[0],
      id: i % 3 ? "duplicate" : "",
      day: days[random(5)] as ScheduleBlock["day"],
      start: times[random(times.length)],
      end: times[random(times.length)],
    }));
    const original = structuredClone(rows);
    for (const day of days)
      for (const minute of [-Infinity, -1, 0, 480, 540, 600, 1439, Infinity, NaN])
        assert.equal(nextClass(rows, day, minute), legacy(rows, day, minute));
    assert.deepEqual(rows, original);
  }
});
test("date formatter reuse is bounded by language and preset, not by the date being shown", () => {
  const presets = ["clock", "when", "dateline", "eugeneWeekday", "weekday", "month"] as const;
  const instances = new Set<Intl.DateTimeFormat>();
  for (const lang of ["en", "zh", "es", "ko", "vi", "ja"] as const)
    for (const preset of presets) {
      const formatter = dateFormatter(lang, preset);
      instances.add(formatter);
      for (let month = 0; month < 12; month++) {
        assert.equal(dateFormatter(lang, preset), formatter);
        assert.ok(formatter.format(new Date(Date.UTC(2026, month, 1))));
      }
      assert.equal(
        formatter.resolvedOptions().timeZone,
        preset === "weekday" || preset === "month" ? "UTC" : "America/Los_Angeles",
      );
    }
  assert.equal(instances.size, 36);
});
test("overlap warning excludes edited row and adjacent lessons", () => {
  assert.equal(
    hasScheduleOverlap(schedule, { ...schedule[1], start: "09:30", end: "10:30" }),
    true,
  );
  assert.equal(
    hasScheduleOverlap(schedule, { ...schedule[1], start: "10:00", end: "11:00" }),
    false,
  );
  assert.equal(hasScheduleOverlap(schedule, schedule[1], "early"), false);
  assert.equal(hasScheduleOverlap(schedule, { ...schedule[1], day: "fri" }), false);
});
test("GPA validates the selected scale", () => {
  assert.equal(parseGpaInput("4.30", 430), 430);
  assert.equal(parseGpaInput("4.31", 430), null);
  assert.equal(parseGpaInput("4.01", 400), null);
  assert.equal(parseGpaInput("5.00", 500), 500);
  assert.equal(parseGpaInput("5.01", 500), null);
});
test("invalid decimal input is not silently converted to a different number", () => {
  assert.equal(parseGpaInput(cleanDecimal("-3", 4)), null);
  assert.equal(parseGpaInput(cleanDecimal("1e3", 4)), null);
  assert.equal(parseGpaInput(cleanDecimal("3..5", 4)), null);
});
test("GPA weights by credits and counts F as zero", () => {
  const result = listGpa(
    "uni",
    [
      { grade: "A", credits: 4, boost: false },
      { grade: "F", credits: 2, boost: false },
    ],
    false,
  );
  assert.deepEqual(result, { gpaHundredths: 267, creditHundredths: 600 });
});
test("high school boost never turns a failing grade into a passing one", () => {
  assert.equal(pointsTenths("high", { grade: "A", credits: 1, boost: true }, true), 50);
  assert.equal(pointsTenths("high", { grade: "F", credits: 1, boost: true }, true), 0);
});
test("prior GPA works without new courses and combines exactly", () => {
  assert.deepEqual(combinedGpa("uni", [], false, 350, 1600), {
    gpaHundredths: 350,
    creditHundredths: 1600,
  });
  assert.deepEqual(
    combinedGpa("uni", [{ grade: "A", credits: 4, boost: false }], false, 350, 1600),
    { gpaHundredths: 360, creditHundredths: 2000 },
  );
});
test("new controls and weekday names exist in all six languages", () => {
  for (const lang of ["en", "zh", "es", "ko", "vi", "ja"] as const) {
    assert.ok(deskText(lang, "save").length > 0);
    assert.ok(dayName(lang, "mon").length > 0);
    assert.ok(deskText(lang, "results", { n: 3 }).includes("3"));
    assert.ok(deskText(lang, "exportData").length > 0);
    assert.ok(deskText(lang, "saveAnyway").length > 0);
    assert.ok(deskText(lang, "dismissUndo").length > 0);
    assert.ok(deskText(lang, "importPreview", { notes: 1, classes: 2, grades: 3 }).length > 0);
  }
});
test("home guidance has direct translations and preserves browser-only backup advice", () => {
  for (const lang of ["en", "zh", "es", "ko", "vi", "ja"] as const) {
    for (const key of [
      "intro",
      "setup",
      "setupHint",
      "taskHint",
      "noTasks",
      "noFiltered",
      "noDay",
      "noClassHint",
      "privacy",
      "hostScript",
      "otherTabOpen",
    ] as const) {
      const text = deskText(lang, key);
      assert.ok(text.trim(), `${lang}/${key}: non-empty guidance`);
      assert.doesNotMatch(text, /\{\w+\}/, `${lang}/${key}: no unfilled placeholders`);
      if (lang !== "en") assert.notEqual(text, deskText("en", key));
    }
  }
  assert.match(deskText("en", "privacy"), /this browser, not the cloud/);
  for (const lang of ["en", "zh", "es", "ko", "vi", "ja"] as const)
    assert.match(deskText(lang, "hostScript"), /grok\.com/);
  assert.match(deskText("en", "privacy"), /Export a backup before switching devices/);
  assert.match(deskText("zh", "setupHint"), /各学段的数据分别保存/);
});
test("place counts use singular English and Spanish without changing other count formats", () => {
  for (const n of [1, "1"]) {
    assert.equal(deskText("en", "results", { n }), "1 place");
    assert.equal(deskText("es", "results", { n }), "1 lugar");
  }
  for (const n of [0, 2, 12]) {
    assert.equal(deskText("en", "results", { n }), `${n} places`);
    assert.equal(deskText("es", "results", { n }), `${n} lugares`);
  }
  for (const lang of ["zh", "ko", "vi", "ja"] as const) {
    for (const n of [0, 1, 2]) assert.ok(deskText(lang, "results", { n }).includes(String(n)));
  }
  assert.equal(deskText("en", "inMinutes", { n: 1 }), "In 1 min");
});
test("missing routes render a branded, translated 404 instead of bare Not Found", () => {
  for (const lang of ["en", "zh", "es", "ko", "vi", "ja"] as const) {
    for (const key of ["notFoundTitle", "notFoundBody", "notFoundHome"] as const) {
      assert.ok(deskText(lang, key).trim(), `${key} is empty in ${lang}`);
    }
    if (lang !== "en") {
      assert.notEqual(
        deskText(lang, "notFoundTitle"),
        deskText("en", "notFoundTitle"),
        `${lang} still falls back to English`,
      );
    }
  }
  const router = readFileSync(join(import.meta.dirname, "..", "router.tsx"), "utf8");
  assert.match(router, /defaultNotFoundComponent:\s*NotFoundPage/);
  const page = readFileSync(join(import.meta.dirname, "..", "components", "not-found.tsx"), "utf8");
  assert.match(page, /Link to="\/"/);
  assert.match(page, /aria-labelledby="not-found-heading"/);
  // The shell must not keep saying "Today" in the crumb/tab title on a 404.
  const shell = readFileSync(join(import.meta.dirname, "..", "components", "shell.tsx"), "utf8");
  assert.match(shell, /status === "notFound" \|\| match\._notFound/);
  assert.match(shell, /"404 · Eugene Desk"/);
});
test("campus bell copy follows the selected district", () => {
  for (const lang of ["en", "zh", "es", "ko", "vi", "ja"] as const) {
    assert.ok(deskText(lang, "districtBellHint").trim(), lang);
  }
  const campus = readFileSync(
    join(import.meta.dirname, "..", "components", "k12-campus.tsx"),
    "utf8",
  );
  assert.match(campus, /district === null \|\| district === "4j"/);
  assert.match(campus, /c\(lang, "districtBellHint"\)/);
  assert.match(campus, /fourJBellLine\(level, clock\)/);
  assert.match(campus, /k12CalendarSource\(district\)/);
});
test("overlap detection lists conflicting classes and ignores adjacent times", () => {
  const hits = overlappingClasses(schedule, {
    day: "mon",
    title: "Lab",
    place: "",
    start: "09:30",
    end: "10:30",
  });
  assert.deepEqual(
    hits.map((row) => row.id),
    ["early"],
  );
  assert.equal(
    overlappingClasses(schedule, {
      day: "mon",
      title: "Break",
      place: "",
      start: "10:00",
      end: "11:00",
    }).length,
    0,
  );
  assert.equal(overlappingClasses(schedule, schedule[1], "early").length, 0);
});
test("existing overlapping courses are marked as conflicts", () => {
  const crowded: ScheduleBlock[] = [
    ...schedule,
    {
      id: "clash",
      day: "mon",
      start: "09:30",
      end: "10:30",
      title: "Lab",
      place: "",
      pinned: false,
    },
  ];
  const ids = conflictingClassIds(crowded);
  assert.equal(ids.has("early"), true);
  assert.equal(ids.has("clash"), true);
  assert.equal(ids.has("later"), false);
  assert.equal(ids.has("other"), false);
  assert.equal(conflictingClassIds(schedule).size, 0);
});
test("conflict markers follow row identity, not a shared id", () => {
  const row = (id: string, start: string, end: string, title: string) => ({
    id,
    day: "mon" as const,
    start,
    end,
    title,
    place: "",
    pinned: false,
  });
  const first = row("dup", "09:00", "10:00", "First");
  const quiet = row("dup", "13:00", "14:00", "Quiet duplicate");
  const clash = row("other", "09:30", "10:30", "Clash");
  const rows = [first, quiet, clash];

  const marked = conflictingClasses(rows);
  assert.equal(marked.has(first), true);
  assert.equal(marked.has(clash), true);
  assert.equal(marked.has(quiet), false, "the quiet row shares an id with a conflict");

  // The draft preview has the same rule: exclude the edited row by identity, then
  // compare row objects instead of ids.
  const draft = { ...first, start: "09:45", end: "10:45" };
  const draftConflicts = overlappingClasses([quiet, clash], draft);
  assert.deepEqual(draftConflicts, [clash]);
  assert.equal(
    overlappingClasses(
      rows.filter((item) => item !== first),
      draft,
    ).some((item) => item === quiet),
    false,
  );
  const week = readFileSync(
    join(import.meta.dirname, "..", "components", "week-schedule.tsx"),
    "utf8",
  );
  assert.match(week, /conflictRows\.has\(row\)/);
  assert.match(week, /conflicts\.includes\(row\)/);
  assert.doesNotMatch(week, /conflictIds\.has/);
});

function blankBucket() {
  return {
    favs: [] as string[],
    notes: [] as { id: string; text: string; done: boolean }[],
    checks: [] as string[],
    grades: [] as {
      id: string;
      title: string;
      credits: number;
      grade: "A" | "B" | "C" | "D" | "F";
      boost: boolean;
    }[],
    priorGpa: "",
    priorWeighted: "",
    priorCredits: "",
    schedule: [] as ScheduleBlock[],
  };
}

function sampleState(): PersistedDeskLike {
  const buckets = {
    elem: blankBucket(),
    mid: blankBucket(),
    high: blankBucket(),
    uni: blankBucket(),
  };
  buckets.uni.notes = [{ id: "n1", text: "Review notes", done: false }];
  buckets.uni.schedule = [
    {
      id: "c1",
      day: "mon",
      start: "09:00",
      end: "10:00",
      title: "Writing",
      place: "PLC",
      pinned: false,
    },
  ];
  buckets.uni.grades = [{ id: "g1", title: "Chem", credits: 4, grade: "A", boost: false }];
  return {
    lang: "zh",
    langSet: true,
    level: "uni",
    levelSet: true,
    earlyStart: false,
    district: null,
    buckets,
  };
}

test("duplicate IDs import, because the save loader accepts them", () => {
  // The importer used to reject these while the loader kept them, so a desk could load and
  // export yet refuse its own backup. Duplicates are now the loader's problem (it
  // regenerates ids for new rows) and the round trip stays lossless.
  for (const stage of ["elem", "mid", "high", "uni"] as const) {
    for (const list of ["notes", "schedule", "grades"] as const) {
      const state = sampleState();
      const row = state.buckets.uni[list][0];
      Object.assign(state.buckets[stage], { [list]: [row, { ...row }] });
      const parsed = parseDeskBackup(JSON.stringify(serializeDeskBackup(state)));
      assert.equal(parsed.ok, true, `${stage}.${list}`);
      if (parsed.ok) assert.equal(parsed.backup.state.buckets[stage][list].length, 2);
    }
  }
});
test("anything the loader accepts survives export and import unchanged", () => {
  // The importer and the save loader now read records through the same functions, so this
  // is the property that keeps them honest: take a bucket shaped like a legacy or
  // hand-corrected save, parse it the way loading does, and check the export round-trips
  // byte-for-byte. Before the shared reader, the inverted range and the blank id below
  // loaded fine but made the file refuse to import.
  const legacy = {
    favs: ["knight-library", "knight-library"],
    notes: [
      { id: "", text: "空白 id 的旧待办", done: false },
      { id: "n1", text: "正常", done: true },
      { id: "n1", text: "重复 id", done: false },
      { id: "n2", text: "多余字段", done: "yes", extra: 1 },
    ],
    checks: ["c1", "c1"],
    grades: [
      { id: "", title: "旧成绩", credits: 4, grade: "A", boost: false },
      { id: "g1", title: "缺 boost", credits: 0.5, grade: "B" },
    ],
    priorGpa: " 3.90 ", // 需要 trim：算真实内容变化
    priorWeighted: 4.5, // 非字符串：与旧的 cleanDecimal 兜底一致，不算丢失
    priorCredits: "10",
    schedule: [
      {
        id: "s1",
        day: "mon",
        start: "10:00",
        end: "09:00",
        title: "时间倒置",
        place: "",
        pinned: false,
      },
      {
        id: "",
        day: "tue",
        start: "09:00",
        end: "10:00",
        title: "空白 id",
        place: "Knight",
        pinned: true,
      },
      {
        id: "s1",
        day: "wed",
        start: "09:00",
        end: "10:00",
        title: "重复 id",
        place: "",
        pinned: false,
      },
    ],
  };
  const { bucket, lossy } = parseBucket(legacy);
  assert.equal(lossy, true, "trimmed prior string is reported, nothing else is dropped");
  assert.equal(bucket.schedule.length, 3, "no record may be dropped");
  assert.equal(bucket.notes.length, 4);
  assert.equal(bucket.grades.length, 2);
  assert.equal(bucket.priorGpa, "3.90");
  assert.equal(bucket.priorWeighted, "", "a non-string prior reads as empty, as it always did");
  assert.equal(bucket.schedule[0].start, "10:00", "the inverted range is kept");

  const state = { ...sampleState() };
  state.buckets.uni = bucket;
  const parsed = parseDeskBackup(JSON.stringify(serializeDeskBackup(state)));
  assert.equal(parsed.ok, true, "a loadable desk must always import");
  if (parsed.ok) assert.deepEqual(parsed.backup.state.buckets.uni, bucket);
});

test("long legacy text is preserved, never silently truncated", () => {
  const long = "A".repeat(200);
  const padded = "  padded note  ";
  const raw = {
    notes: [
      { id: "n1", text: long, done: false },
      { id: "n2", text: padded, done: false },
    ],
    grades: [{ id: "g1", title: long, credits: 4, grade: "A", boost: false }],
    schedule: [
      {
        id: "s1",
        day: "mon",
        start: "09:00",
        end: "10:00",
        title: long,
        place: long,
        pinned: false,
      },
    ],
  };
  const parsed = parseBucket(raw);
  assert.equal(parsed.lossy, false);
  assert.equal(parsed.bucket.notes[0].text, long);
  assert.equal(parsed.bucket.notes[1].text, padded, "spacing is content, not noise");
  assert.equal(parsed.bucket.grades[0].title, long);
  assert.equal(parsed.bucket.schedule[0].title, long);
  assert.equal(parsed.bucket.schedule[0].place, long);

  const state = sampleState();
  state.buckets.uni = parsed.bucket;
  const imported = parseDeskBackup(JSON.stringify(serializeDeskBackup(state)));
  assert.equal(imported.ok, true);
  if (imported.ok) assert.deepEqual(imported.backup.state.buckets.uni, parsed.bucket);

  // Only the hard safety ceiling is unusable; that is reported as loss, not shortened.
  const over = parseBucket({ notes: [{ id: "n3", text: "x".repeat(MAX_READ_TEXT + 1) }] });
  assert.equal(over.lossy, true);
  assert.equal(over.bucket.notes.length, 0);
});

test("the same record ID in separate stages is valid", () => {
  const state = sampleState();
  state.buckets.high.notes = [...state.buckets.uni.notes];
  assert.equal(parseDeskBackup(JSON.stringify(serializeDeskBackup(state))).ok, true);
});
test("malformed bucket containers are rejected rather than imported as empty stages", () => {
  for (const invalid of [null, [], 0, true, "lost bucket"]) {
    assert.equal(parseBucket(invalid).lossy, true);
    const file = serializeDeskBackup(sampleState());
    Object.assign(file.state.buckets, { uni: invalid });
    assert.equal(parseDeskBackup(JSON.stringify(file)).ok, false);
  }
  assert.equal(parseBucket({}).lossy, false, "legacy objects may omit newer fields");
});

test("stored clocks validate real hours and minutes while normalizing legacy hours", () => {
  for (const value of ["25:00", "24:00", "99:99", "09:99", "12:60", "-1:00", "9:0", null, 900]) {
    assert.equal(asHm(value), null, String(value));
  }
  for (const [value, normalized] of [
    ["9:00", "09:00"],
    ["0:00", "00:00"],
    ["23:59", "23:59"],
    [" 9:05 ", "09:05"],
  ]) {
    assert.equal(asHm(value), normalized);
  }
});

test("legacy single-digit clocks survive loading and backup round trips", () => {
  const state = sampleState();
  state.buckets.uni.schedule[0].start = "9:00";
  const loaded = parseBucket(state.buckets.uni);
  assert.equal(loaded.lossy, false, "padding a legacy hour does not discard a class");
  assert.equal(loaded.bucket.schedule[0].start, "09:00");
  const parsed = parseDeskBackup(JSON.stringify(serializeDeskBackup(state)));
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.deepEqual(parsed.backup.state.buckets.uni, loaded.bucket);
  assert.deepEqual(
    parseDeskBackup(
      JSON.stringify(serializeDeskBackup(parsed.backup.state, parsed.backup.exportedAt)),
    ),
    parsed,
    "normalized exports still import unchanged",
  );
});

test("backup rejects out-of-range clocks as times without altering the original desk", () => {
  const original = sampleState();
  const before = structuredClone(original);
  for (const [start, end] of [
    ["25:00", "26:00"],
    ["09:99", "10:00"],
    ["09:00", "99:99"],
  ]) {
    const state = structuredClone(original);
    Object.assign(state.buckets.uni.schedule[0], { start, end });
    assert.equal(parseBucket(state.buckets.uni).lossy, true);
    assert.deepEqual(parseDeskBackup(JSON.stringify(serializeDeskBackup(state))), {
      ok: false,
      error: "times",
    });
    assert.deepEqual(original, before);
  }
});

test("accepted reversed or equal schedule ranges do not mask a grade error", () => {
  for (const end of ["09:00", "10:00"]) {
    const state = sampleState();
    Object.assign(state.buckets.uni.schedule[0], { start: "10:00", end });
    assert.equal(parseDeskBackup(JSON.stringify(serializeDeskBackup(state))).ok, true);
    Object.assign(state.buckets.uni.grades[0], { grade: "Z" });
    assert.deepEqual(parseDeskBackup(JSON.stringify(serializeDeskBackup(state))), {
      ok: false,
      error: "grades",
    });
  }
});

test("array stage containers report stages rather than the generic shape error", () => {
  for (const buckets of [[], { ...sampleState().buckets, uni: [] }]) {
    const file = serializeDeskBackup(sampleState());
    Object.assign(file.state, { buckets });
    assert.deepEqual(parseDeskBackup(JSON.stringify(file)), { ok: false, error: "stages" });
  }
});

test("weather rejects impossible upstream dates before Intl can crash the home page", () => {
  const forecast = {
    current: { temperature_2m: 67, weather_code: 3 },
    daily: {
      time: ["2026-10-17", "2026-10-18", "2026-10-19"],
      weather_code: [3, 0, 1],
      temperature_2m_max: [67, 63, 64],
      temperature_2m_min: [45, 43, 44],
    },
  };
  assert.equal(asForecast(forecast), forecast, "precipitation is optional and renders a dash");
  for (const date of ["2026-13-18", "2026-02-31", "2027-02-29", "not-a-day", null]) {
    assert.equal(
      asForecast({ ...forecast, daily: { ...forecast.daily, time: ["2026-10-17", date] } }),
      null,
    );
  }
  assert.ok(asForecast({ ...forecast, daily: { ...forecast.daily, time: ["2028-02-29"] } }));
  assert.equal(
    asForecast({ ...forecast, current: { temperature_2m: Infinity, weather_code: 0 } }),
    null,
  );
});
test("every place-hours hint has six translations and no silent English fallback", () => {
  for (const place of places) {
    if (!place.hours) continue;
    assert.ok(PLACE_HOURS[place.hours], place.hours);
    for (const lang of ["en", "zh", "es", "ko", "vi", "ja"] as const) {
      assert.ok(PLACE_HOURS[place.hours][lang].trim(), `${place.id}.${lang}`);
      if (lang !== "en") assert.notEqual(placeHours(lang, place.hours), place.hours);
    }
  }
});
test("save and recovery notices are available in all six languages", () => {
  for (const key of [
    "storageError",
    "storageOverflow",
    "otherTabOpen",
    "dismissNotice",
    "importSaveFailed",
    "classSaved",
    "classLimit",
    "classGone",
  ] as const) {
    for (const lang of ["en", "zh", "es", "ko", "vi", "ja"] as const)
      assert.ok(deskText(lang, key));
  }
});
test("desk backup serializes and parses a round trip", () => {
  const state = sampleState();
  const file = serializeDeskBackup(state, "2026-10-05T12:00:00.000Z");
  assert.equal(file.app, "Eugene Desk");
  assert.equal(file.formatVersion, 1);
  assert.equal(file.storageKey, "13th-desk-v1");
  assert.match(
    backupFileName(new Date("2026-10-05T12:00:00Z")),
    /eugene-desk-backup-2026-10-05\.json/,
  );
  const parsed = parseDeskBackup(JSON.stringify(file));
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.deepEqual(parsed.backup.state, state);
  assert.equal(parsed.summary.totalNotes, 1);
  assert.equal(parsed.summary.totalClasses, 1);
  assert.equal(parsed.summary.totalGrades, 1);
  assert.equal(summarizeDeskState(state).stages.uni.notes, 1);
});

test("desk backup rejects wrong version and corrupted JSON", () => {
  const broken = parseDeskBackup("{not-json");
  assert.equal(broken.ok, false);
  if (!broken.ok) assert.equal(broken.error, "json");
  const base = serializeDeskBackup(sampleState());
  const wrongVersion = { ...base, formatVersion: 99 };
  const badVersion = parseDeskBackup(JSON.stringify(wrongVersion));
  assert.equal(badVersion.ok, false);
  if (!badVersion.ok) assert.equal(badVersion.error, "version");
  const garbled = parseDeskBackup(JSON.stringify({ hello: "world" }));
  assert.equal(garbled.ok, false);
  if (!garbled.ok) assert.equal(garbled.error, "shape");
});

test("desk backup rejects bad times and missing stages", () => {
  const state = sampleState();
  state.buckets.uni.schedule[0] = {
    ...state.buckets.uni.schedule[0],
    start: "10:00",
    end: "09:00",
  };
  // An inverted range is kept and flagged in the week view; the importer must not reject a
  // desk the loader accepted (that asymmetry is what this round trip guards).
  const badTime = parseDeskBackup(JSON.stringify(serializeDeskBackup(state)));
  assert.equal(badTime.ok, true);

  const missing = serializeDeskBackup(sampleState());
  delete (missing.state.buckets as { mid?: unknown }).mid;
  const badStages = parseDeskBackup(JSON.stringify(missing));
  assert.equal(badStages.ok, false);
  if (!badStages.ok) assert.equal(badStages.error, "stages");
});

test("desk backup reports unknown stage keys without changing existing data", () => {
  const state = sampleState();
  const before = structuredClone(state);
  for (const key of ["future", "__proto__", "constructor"]) {
    const file = serializeDeskBackup({
      ...state,
      buckets: { ...state.buckets, [key]: blankBucket() },
    });
    assert.deepEqual(parseDeskBackup(JSON.stringify(file)), { ok: false, error: "stages" }, key);
    assert.deepEqual(state, before, "rejected files leave the original desk unchanged");
  }
});

test("import undo stays offered after other status messages", () => {
  assert.equal(importUndoOffered(true), true);
  assert.equal(importUndoOffered(false), false);
});

test("term expiry uses valid-through without inventing new dates", () => {
  assert.equal(termExpiredByValidThrough("2027-06-14", UO_VALID_THROUGH), false);
  assert.equal(termExpiredByValidThrough("2027-06-15", UO_VALID_THROUGH), true);
});

test("every university date falls inside the UO term window", () => {
  for (const item of uniDeadlines) {
    assert.ok(item.ymd <= UO_VALID_THROUGH, `${item.id} ${item.ymd} is after ${UO_VALID_THROUGH}`);
  }
  // The last stored date should close the window, so it never lingers past the data.
  assert.equal(
    uniDeadlines
      .map((item) => item.ymd)
      .sort()
      .at(-1),
    UO_VALID_THROUGH,
  );
});

test("every 4J date falls inside the stored 4J school year", () => {
  const inYear = (ymd: string) => ymd >= FOURJ_YEAR.start && ymd <= FOURJ_YEAR.end;
  for (const [from, to] of FOURJ_NO_SCHOOL) {
    assert.ok(inYear(from) && inYear(to) && from <= to, `${from}..${to}`);
  }
  for (const ymd of [...FOURJ_ELEM_NO_SCHOOL, ...FOURJ_HALF_DAYS]) {
    assert.ok(inYear(ymd), ymd);
  }
  for (const level of ["elem", "mid", "high"] as const) {
    for (const item of deadlinesFor(level)) {
      if (item.id === "k-early") continue; // senior college date, not a 4J calendar row
      // The grading day right after the last student day is the one stored row past it.
      if (item.id === "k-jun-grading") {
        assert.equal(item.ymd, "2027-06-17");
        continue;
      }
      assert.ok(
        inYear(item.ymd),
        `${level} ${item.id} ${item.ymd} is outside ${FOURJ_YEAR.start}..${FOURJ_YEAR.end}`,
      );
    }
  }
  // The last day closes the year, so 4J data never lingers past it.
  assert.equal(FOURJ_HALF_DAYS.at(-1), FOURJ_YEAR.end);
  assert.equal(isFourJSchoolDay("2027-06-17", 4, "high"), false);
  for (const lang of ["en", "zh", "es", "ko", "vi", "ja"] as const) {
    assert.ok((halfDayLine()[lang] ?? "").length > 0, lang);
  }
});

test("4J calendar titles are in all six languages", () => {
  for (const level of ["elem", "mid", "high"] as const) {
    for (const item of deadlinesFor(level)) {
      if (item.id === "k-early") continue;
      const packs = { es: esPack, ko: koPack, vi: viPack, ja: jaPack } as Record<
        "es" | "ko" | "vi" | "ja",
        Record<string, string>
      >;
      assert.ok(item.title.zh, `${item.id} title missing zh`);
      for (const lang of ["es", "ko", "vi", "ja"] as const) {
        const text = item.title[lang] ?? packs[lang][item.title.en];
        assert.ok(text && text !== item.title.en, `${item.id} title missing ${lang}`);
      }
    }
  }
});

test("only 4J (or unset) has stored K12 calendar rows", () => {
  assert.equal(k12HasStoredDates(null), true);
  assert.equal(k12HasStoredDates("4j"), true);
  assert.equal(k12HasStoredDates("bethel"), false);
  assert.equal(k12HasStoredDates("springfield"), false);
});

test("k12 calendar source follows district without inventing other-district dates", () => {
  const fourJ = k12CalendarSourceMeta("4j");
  assert.equal(fourJ.hasMatchingData, true);
  assert.equal(fourJ.name.en, "Eugene 4J");
  assert.equal(fourJ.name.zh, "尤金 4J");
  assert.match(fourJ.href ?? "", /4j\.lane\.edu/);

  const bethel = k12CalendarSourceMeta("bethel");
  assert.equal(bethel.hasMatchingData, false);
  assert.equal(bethel.name.zh, "参考校历");
  assert.equal(bethel.name.en, "Reference calendar");
  assert.equal(bethel.name.es, "Calendario de referencia");
  assert.equal(bethel.name.ko, "참고 학사일정");
  assert.equal(bethel.name.vi, "Lịch tham khảo");
  assert.equal(bethel.name.ja, "参考カレンダー");
  assert.equal(bethel.href, "https://www.bethel.k12.or.us/");
  assert.notEqual(bethel.href, fourJ.href);
});

test("before-import backup filename includes date and time", () => {
  assert.match(
    beforeImportFileName(new Date("2026-10-05T15:04:00")),
    /eugene-desk-before-import-2026-10-05-1504\.json/,
  );
});

test("pre-import snapshot round-trips under a separate storage key", () => {
  const memory = new Map();
  const storage = {
    getItem: (k: string) => (memory.has(k) ? memory.get(k) : null),
    setItem: (k: string, v: string) => {
      memory.set(k, String(v));
    },
    removeItem: (k: string) => {
      memory.delete(k);
    },
    clear: () => memory.clear(),
    key: (i: number) => [...memory.keys()][i] ?? null,
    get length() {
      return memory.size;
    },
  } as Storage;
  globalThis.localStorage = storage;
  // @ts-expect-error test shim for window
  globalThis.window = globalThis;
  const state = sampleState();
  assert.equal(writePreImportSnapshot(state), true);
  assert.ok(memory.has(DESK_PRE_IMPORT_KEY));
  assert.deepEqual(readPreImportSnapshot(), state);
  clearPreImportSnapshot();
  assert.equal(readPreImportSnapshot(), null);
});

test("content Copy strings have es/ko/vi/ja via pack or inline", () => {
  const packs: Record<"es" | "ko" | "vi" | "ja", Record<string, string>> = {
    es: esPack as Record<string, string>,
    ko: koPack as Record<string, string>,
    vi: viPack as Record<string, string>,
    ja: jaPack as Record<string, string>,
  };
  const langs = ["es", "ko", "vi", "ja"] as const;
  type Copy = { en: string; zh?: string; es?: string; ko?: string; vi?: string; ja?: string };
  const found = new Map<string, Copy>();

  function add(copy: Copy) {
    if (!copy.en) return;
    const prev = found.get(copy.en) ?? { en: copy.en };
    found.set(copy.en, {
      ...prev,
      ...Object.fromEntries(
        (["zh", ...langs] as const).filter((k) => copy[k] && !prev[k]).map((k) => [k, copy[k]]),
      ),
      zh: copy.zh ?? prev.zh,
    });
  }

  function walkFiles(dir: string, acc: string[] = []) {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) {
        if (name === "node_modules" || name === "i18n") continue;
        walkFiles(p, acc);
      } else if (
        /\.(tsx|ts)$/.test(name) &&
        !name.includes(".test.") &&
        !p.endsWith("desk-copy.ts")
      ) {
        acc.push(p);
      }
    }
    return acc;
  }

  function unescape(s: string) {
    try {
      return JSON.parse(`"${s}"`);
    } catch {
      return s;
    }
  }

  const root = join(import.meta.dirname, "..");
  for (const file of walkFiles(root)) {
    const text = readFileSync(file, "utf8");
    const re = /\ben:\s*"((?:\\.|[^"\\])*)"\s*,\s*zh:\s*"((?:\\.|[^"\\])*)"/gs;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
      const en = unescape(m[1]);
      const zh = unescape(m[2]);
      const window = text.slice(m.index, Math.min(text.length, m.index + 1200));
      const endRel = window.search(/\n\s*\}/);
      const obj = endRel >= 0 ? window.slice(0, endRel + 1) : window.slice(0, 400);
      const copy: Copy = { en, zh };
      for (const lang of langs) {
        const km = obj.match(new RegExp(`\\b${lang}:\\s*"((?:\\\\.|[^"\\\\])*)"`));
        if (km) copy[lang] = unescape(km[1]);
      }
      add(copy);
    }
  }

  const gaps: string[] = [];
  for (const [en, copy] of found) {
    for (const lang of langs) {
      if (!(copy[lang] || packs[lang][en])) gaps.push(`${lang}: ${en.slice(0, 80)}`);
    }
  }
  assert.equal(gaps.length, 0, gaps.slice(0, 12).join("\n"));
});

test("K12 releaseLine is available in all six languages", () => {
  for (const level of ["elem", "mid", "high"] as const) {
    for (const wednesday of [false, true]) {
      const copy = releaseLine(level, wednesday);
      for (const lang of ["en", "zh", "es", "ko", "vi", "ja"] as const) {
        assert.equal(typeof copy[lang], "string", `${level} wed=${wednesday} missing ${lang}`);
        assert.ok((copy[lang] ?? "").length > 0, `${level} wed=${wednesday} empty ${lang}`);
      }
    }
  }
});

function runBoot(stored: string | null, throws = false, userAgent = "") {
  const attrs: Record<string, string> = {};
  const root = {
    lang: "zh-CN",
    setAttribute(name: string, value: string) {
      attrs[name] = value;
    },
  };
  const localStorage = {
    getItem(key: string) {
      if (throws) throw new Error("blocked");
      return key === "13th-desk-v1" ? stored : null;
    },
  };
  new Function("localStorage", "document", "navigator", deskBootScript)(
    localStorage,
    { documentElement: root },
    { userAgent },
  );
  lastBootAttrs = attrs;
  return { lang: root.lang, setup: attrs["data-desk-setup"] ?? null };
}
let lastBootAttrs: Record<string, string> = {};

test("boot script sets <html lang> and setup flag from saved desk only", () => {
  const saved = (state: Record<string, unknown>) => JSON.stringify({ state, version: 0 });
  assert.deepEqual(runBoot(null), { lang: "zh-CN", setup: null });
  assert.deepEqual(runBoot(saved({ lang: "es", langSet: true, level: "high", levelSet: true })), {
    lang: "es",
    setup: "done",
  });
  // Legacy saves without levelSet still count when the level itself is valid.
  assert.deepEqual(runBoot(saved({ lang: "ja", langSet: true, level: "uni" })), {
    lang: "ja",
    setup: "done",
  });
  // Never picked a language: keep the default and keep showing the setup note.
  assert.deepEqual(runBoot(saved({ lang: "en", langSet: false, level: "uni", levelSet: true })), {
    lang: "zh-CN",
    setup: null,
  });
  assert.deepEqual(runBoot(saved({ lang: "xx", langSet: true, level: "uni" })), {
    lang: "zh-CN",
    setup: null,
  });
  // Picked a language but never a level: the default "uni" must not count as chosen.
  assert.deepEqual(runBoot(saved({ lang: "es", langSet: true, level: "uni", levelSet: false })), {
    lang: "es",
    setup: null,
  });
  assert.deepEqual(runBoot("{not json"), { lang: "zh-CN", setup: null });
  assert.deepEqual(runBoot("null"), { lang: "zh-CN", setup: null });
  assert.deepEqual(runBoot(null, true), { lang: "zh-CN", setup: null });
});

test("boot script trims Apple/Windows font names only on Android, Linux and ChromeOS", () => {
  const lean = (ua: string, stored: string | null = null) => {
    runBoot(stored, false, ua);
    return lastBootAttrs["data-desk-fonts"] ?? null;
  };
  const android =
    "Mozilla/5.0 (Linux; Android 11; moto g power (2022)) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0 Mobile Safari/537.36";
  assert.equal(lean(android), "lean");
  assert.equal(
    lean("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/129.0 Safari/537.36"),
    "lean",
  );
  assert.equal(
    lean("Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 Chrome/129.0"),
    "lean",
  );
  // Saved desks and the setup flag still work alongside it.
  assert.equal(
    lean(android, JSON.stringify({ state: { lang: "es", langSet: true, level: "high" } })),
    "lean",
  );
  assert.equal(lastBootAttrs["data-desk-setup"], "done");
  for (const ua of [
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/129.0 Safari/537.36",
    "",
  ]) {
    assert.equal(lean(ua), null, ua);
  }
  // The CSS override keeps the exact fallback order minus the Apple/Windows names.
  const css = readFileSync(join(import.meta.dirname, "..", "styles.css"), "utf8");
  const block = css.match(/html\[data-desk-fonts="lean"\]\s*\{([^}]*)\}/);
  assert.ok(block, "lean font override missing");
  assert.match(block[1], /--font-sans:\s*"Outfit",\s*system-ui,\s*sans-serif;/);
  assert.match(block[1], /--font-display:\s*"Fraunces",\s*serif;/);
  assert.match(
    css,
    /--font-sans:\s*"Outfit",\s*"PingFang SC",\s*"Hiragino Sans",\s*"Malgun Gothic",\s*system-ui,\s*sans-serif;/,
  );
});

test("Vietnamese weekdays are pinned so server HTML matches the browser", () => {
  assert.deepEqual(
    ["mon", "tue", "wed", "thu", "fri"].map((d) => dayName("vi", d)),
    ["Thứ 2", "Thứ 3", "Thứ 4", "Thứ 5", "Thứ 6"],
  );
  const time = readFileSync(join(import.meta.dirname, "time.ts"), "utf8");
  assert.match(time, /VI_SHORT_WEEKDAYS\[/);
  assert.match(time, /lang !== "vi" \|\| preset !== "when"/);
});

test("first-screen font faces are preloaded", () => {
  const root = readFileSync(join(import.meta.dirname, "..", "routes/__root.tsx"), "utf8");
  for (const face of [
    "outfit-latin-400",
    "outfit-latin-500",
    "fraunces-latin-500",
    "fraunces-latin-600",
  ]) {
    assert.ok(root.includes(`${face}-normal.woff2?url`), `${face} not preloaded`);
  }
  assert.match(root, /\.\.\.FONT_PRELOADS/);
});

test("Today section kickers exist in all six languages", () => {
  for (const key of ["eyebrowTasks", "eyebrowWeek", "eyebrowAround", "eyebrowCalendar"] as const) {
    const seen = new Set<string>();
    for (const lang of ["en", "zh", "es", "ko", "vi", "ja"] as const) {
      const text = deskText(lang, key);
      assert.ok(text.trim().length > 0, `${key} empty for ${lang}`);
      seen.add(text);
    }
    assert.ok(seen.size >= 5, `${key} looks untranslated`);
  }
});

test("bundle guards: language packs and Recharts stay code-split", () => {
  const src = join(import.meta.dirname, "..");
  const text = readFileSync(join(src, "lib/text.ts"), "utf8");
  assert.doesNotMatch(
    text,
    /^import\s+\w+\s+from\s+["'][^"']*i18n\//m,
    "text.ts must not statically import packs",
  );
  for (const lang of ["es", "ko", "vi", "ja"]) {
    assert.match(
      text,
      new RegExp(`import\\(["']\\./i18n/${lang}\\.json["']\\)`),
      `${lang} pack is lazy`,
    );
  }
  const rechartsUsers: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (
        /\.(tsx|ts)$/.test(name) &&
        /from\s+["']recharts["']/.test(readFileSync(p, "utf8"))
      ) {
        rechartsUsers.push(p.slice(src.length + 1));
      }
    }
  };
  walk(src);
  // The GPA chart is plain SVG now; no chart library ships to the client.
  assert.deepEqual(rechartsUsers, []);
  const pkg = JSON.parse(readFileSync(join(src, "../package.json"), "utf8")) as {
    dependencies: Record<string, string>;
  };
  assert.equal(pkg.dependencies.recharts, undefined);
  const gpa = readFileSync(join(src, "routes/gpa.tsx"), "utf8");
  assert.match(gpa, /const loadGpaChart = \(\) => import\("@\/components\/gpa-chart"\);/);
  assert.match(gpa, /useRetryableLazy\(loadGpaChart\)/);
});

test("a never-chosen language falls back to English (new visitors see English)", () => {
  const store = readFileSync(join(import.meta.dirname, "store.ts"), "utf8");
  assert.match(store, /export const DEFAULT_LANG: Lang = "en";/);
  // No Accept-Language sniffing: without a cookie or saved choice, SSR and the
  // client both land on DEFAULT_LANG, so hydration cannot disagree.
  assert.doesNotMatch(store, /accept-language|navigator\.languages?/i);
  const root = readFileSync(join(import.meta.dirname, "..", "routes/__root.tsx"), "utf8");
  assert.match(root, /hint\.lang \?\? DEFAULT_LANG/);
  assert.doesNotMatch(root, /accept-language/i);
  const merge = store.slice(store.indexOf("merge: (persisted, current)"));
  assert.match(merge, /langSet && isLang\(raw\.lang\)\s*\?\s*raw\.lang\s*:\s*DEFAULT_LANG/);
  // levelSet: false with the default level must stay unset (only legacy saves fall back).
  assert.match(merge, /typeof raw\.levelSet !== "boolean" && isLevel\(raw\.level\)/);
});

test("prefs cookie mirrors only explicit language/level choices", () => {
  assert.equal(PREFS_COOKIE, "eugene-desk-prefs");
  assert.equal(
    formatPrefsValue({ lang: "es", langSet: true, level: "high", levelSet: true }),
    "es.high",
  );
  assert.equal(
    formatPrefsValue({ lang: "ja", langSet: true, level: "uni", levelSet: false }),
    "ja.-",
  );
  assert.equal(
    formatPrefsValue({ lang: "zh", langSet: false, level: "mid", levelSet: true }),
    "-.mid",
  );
  // Nothing chosen (or junk): clear the cookie rather than store defaults.
  assert.equal(
    formatPrefsValue({ lang: "zh", langSet: false, level: "uni", levelSet: false }),
    null,
  );
  assert.equal(
    formatPrefsValue({ lang: "xx", langSet: true, level: "nope", levelSet: true }),
    null,
  );
});

test("prefs cookie parsing never trusts unexpected values", () => {
  assert.deepEqual(parsePrefsValue("es.high"), { lang: "es", level: "high" });
  assert.deepEqual(parsePrefsValue("ko.-"), { lang: "ko", level: null });
  assert.deepEqual(parsePrefsValue("-.elem"), { lang: null, level: "elem" });
  assert.deepEqual(parsePrefsValue("xx.uni"), { lang: null, level: "uni" });
  for (const bad of [
    "",
    "garbage",
    "es.high.x",
    "<script>.uni",
    "es%2Ehigh%2Eextra",
    "x".repeat(40),
  ]) {
    assert.deepEqual(parsePrefsValue(bad), { lang: null, level: null }, bad);
  }
  // Malformed percent-encoding must not throw a URIError.
  assert.deepEqual(parsePrefsValue("%E0%A4%A"), { lang: null, level: null });
  assert.deepEqual(readPrefsCookie("a=1; eugene-desk-prefs=vi.mid; b=2"), {
    lang: "vi",
    level: "mid",
  });
  assert.deepEqual(readPrefsCookie("other-eugene-desk-prefs=vi.mid"), { lang: null, level: null });
  assert.deepEqual(readPrefsCookie(undefined), { lang: null, level: null });
  assert.deepEqual(readPrefsCookie("eugene-desk-prefs=%E0%A4%A"), { lang: null, level: null });
});

test("prefs cookie is first-party, Lax, site-wide, one year", () => {
  assert.equal(
    prefsCookieString("es.high", true),
    "eugene-desk-prefs=es.high; Max-Age=31536000; Path=/; SameSite=Lax; Secure",
  );
  assert.equal(
    prefsCookieString(null, false),
    "eugene-desk-prefs=; Max-Age=0; Path=/; SameSite=Lax",
  );
});

test("cookie-aware HTML is private, varies on Cookie, and the server store is never mutated", () => {
  const src = join(import.meta.dirname, "..");
  const root = readFileSync(join(src, "routes/__root.tsx"), "utf8");
  assert.match(root, /setResponseHeader\("Cache-Control", "private, no-cache"\)/);
  assert.match(root, /setResponseHeader\("Vary", "Cookie"\)/);
  assert.match(root, /<DeskHintContext\.Provider value=\{hint\}>/);
  const store = readFileSync(join(src, "lib/store.ts"), "utf8");
  // Server render reads a per-request hinted snapshot, not a shared mutable store.
  assert.match(store, /\(\) => selector\(hintedInitialState\(hint\)\)/);
  assert.doesNotMatch(store, /useDesk\.setState\(\{\s*lang: hint/);
});

test("SSR function runs in a single region near Eugene (Hobby allows one)", () => {
  const repo = join(import.meta.dirname, "../..");
  const vercel = JSON.parse(readFileSync(join(repo, "vercel.json"), "utf8")) as {
    regions?: string[];
  };
  assert.deepEqual(vercel.regions, ["pdx1"]);
  const vite = readFileSync(join(repo, "vite.config.ts"), "utf8");
  // Other function options can change while the region list stays exactly pdx1.
  assert.match(vite, /vercel:\s*\{\s*functions:\s*\{[^}]*regions:\s*\["pdx1"\]/);
});

test("framing: one strict CSP for every host, no host-based relaxing", () => {
  const repo = join(import.meta.dirname, "../..");
  type Rule = {
    source: string;
    has?: unknown[];
    missing?: unknown[];
    headers: { key: string; value: string }[];
  };
  const vercel = JSON.parse(readFileSync(join(repo, "vercel.json"), "utf8")) as { headers: Rule[] };
  const cspOf = (rule: Rule) =>
    rule.headers.filter((h) => h.key.toLowerCase() === "content-security-policy");
  const withCsp = vercel.headers.filter((rule) => cspOf(rule).length > 0);
  assert.equal(withCsp.length, 1);
  const [rule] = withCsp;
  assert.equal(rule.source, "/(.*)");
  assert.equal(rule.has, undefined, "no host condition: a new domain gets the strict policy");
  assert.equal(rule.missing, undefined);
  const directive = (name: string) => {
    const found = cspOf(rule)[0]
      .value.split(";")
      .map((part) => part.trim())
      .find((part) => part.startsWith(`${name} `) || part === name);
    assert.ok(found, name);
    return found;
  };
  assert.equal(directive("frame-ancestors"), "frame-ancestors 'self'");
  assert.match(directive("script-src"), /'self'/);
  assert.match(directive("script-src"), /https:\/\/grok\.com/);
  // Production analytics load same-origin from /_vercel/insights; the debug CDN is dev-only.
  assert.doesNotMatch(directive("script-src"), /va\.vercel-scripts\.com/);
  assert.doesNotMatch(directive("script-src"), /\*/);
  assert.equal(directive("object-src"), "object-src 'none'");
  assert.equal(directive("base-uri"), "base-uri 'self'");
  assert.match(directive("connect-src"), /https:\/\/api\.open-meteo\.com/);
  const all = vercel.headers.flatMap((item) => item.headers);
  assert.ok(!all.some((h) => h.key.toLowerCase() === "x-frame-options"));
});

test("error page and empty search use the language already on the page", async () => {
  const { errorPageLang } = await import("./error-copy.ts");
  const packs = { es: esPack, ko: koPack, vi: viPack, ja: jaPack } as const;
  const empty = "Try another word, clear the search, or pin a place from Campus or Town first.";
  assert.equal(packs.es[empty].includes("Ciudad"), false);
  assert.equal(packs.es[empty].includes("Explorar Eugene"), true);
  assert.equal(packs.ko[empty].includes("Town"), false);
  assert.equal(packs.ko[empty].includes("캠퍼스"), true);
  assert.equal(packs.vi[empty].includes("Campus"), false);
  assert.equal(packs.vi[empty].includes("Khuôn viên"), true);
  assert.equal(packs.ja[empty].includes("Town"), false);
  assert.equal(packs.ja[empty].includes("キャンパス"), true);
  assert.equal(packs.vi["Campus"], "Khuôn viên");
  assert.equal(packs.vi["The campus clinic."].includes("campus"), false);
  const html = {
    lang: "en",
    cookie: "",
  };
  const prev = globalThis.document;
  globalThis.document = {
    documentElement: html,
    get cookie() {
      return html.cookie;
    },
  } as unknown as Document;
  try {
    html.lang = "zh-CN";
    assert.equal(errorPageLang(), "zh");
    html.lang = "";
    html.cookie = "eugene-desk-prefs=ja.uni";
    assert.equal(errorPageLang(), "ja");
    html.cookie = "";
    assert.equal(errorPageLang(), "en");
  } finally {
    if (prev) globalThis.document = prev;
    else delete (globalThis as { document?: unknown }).document;
  }
});

test("sign-in and sign-out only navigate to a same-origin path", () => {
  const origin = "https://eugene-desk.vercel.app";
  assert.equal(sameOriginAppPath("/guide?q=1#week", origin), "/guide?q=1#week");
  assert.equal(sameOriginAppPath("https://eugene-desk.vercel.app/gpa", origin), "/gpa");
  assert.equal(sameOriginAppPath("https://example.com/gpa", origin), null);
  assert.equal(sameOriginAppPath("//example.com/gpa", origin), null);
  assert.equal(sameOriginAppPath("javascript:alert(1)", origin), null);
  assert.equal(sameOriginAppPath("/\\evil.example", origin), null);
  assert.equal(sameOriginAppPath("", origin), null);
});

test("a list past the read cap is refused; a merged overflow still round-trips", () => {
  const notes = (count: number) =>
    Array.from({ length: count }, (_, i) => ({
      id: `n${i}`,
      text: "x",
      done: false,
    }));
  const overCap = sampleState();
  overCap.buckets.uni.notes = notes(DESK_READ_CAP + 1);
  assert.deepEqual(parseDeskBackup(JSON.stringify(serializeDeskBackup(overCap))), {
    ok: false,
    error: "overflow",
  });
  assert.equal(parseBucket({ notes: notes(DESK_READ_CAP + 1) }).lossy, true);
  const merged = sampleState();
  merged.buckets.uni.notes = notes(DESK_LIMITS.notes + 1);
  const parsed = parseDeskBackup(JSON.stringify(serializeDeskBackup(merged)));
  assert.equal(parsed.ok, true);
  assert.equal(parseBucket({ notes: notes(DESK_LIMITS.notes + 1) }).lossy, false);
  for (const lang of ["en", "zh", "es", "ko", "vi", "ja"] as const) {
    const line = deskText(lang, "importTooMany");
    assert.ok(line.length > 0 && !line.includes("importTooMany"), lang);
  }
});

test("import refuses files over 5 MB before reading; export warns backups are plain text", () => {
  assert.equal(MAX_BACKUP_BYTES, 5 * 1024 * 1024);
  assert.equal(backupFileTooLarge(0), false);
  assert.equal(backupFileTooLarge(MAX_BACKUP_BYTES), false);
  assert.equal(backupFileTooLarge(MAX_BACKUP_BYTES + 1), true);
  assert.equal(backupFileTooLarge(Number.NaN), true);
  for (const key of ["importTooLarge", "exportPlainNote"] as const) {
    const lines = (["en", "zh", "es", "ko", "vi", "ja"] as const).map((l) => deskText(l, key));
    assert.equal(new Set(lines).size, 6, key);
    assert.ok(
      lines.every((line) => line.length > 0 && !line.includes(key)),
      key,
    );
  }
  const ui = readFileSync(join(import.meta.dirname, "../components/desk-backup.tsx"), "utf8");
  assert.ok(ui.indexOf("backupFileTooLarge(file.size)") < ui.indexOf("new FileReader()"));
});

test("preview bridge stays mounted but only loads when framed", () => {
  const src = join(import.meta.dirname, "..");
  const root = readFileSync(join(src, "routes/__root.tsx"), "utf8");
  assert.match(root, /<PreviewHostBridge \/>/);
  const bridge = readFileSync(join(src, "components/preview-host-bridge.tsx"), "utf8");
  assert.doesNotMatch(bridge, /^import[^;]*from "@\/lib\/preview-host-bridge"/m);
  assert.match(bridge, /window\.parent === window\) return;/);
  assert.match(bridge, /import\("@\/lib\/preview-host-bridge"\)/);
});
test("SSR, boot script and client agree on <html lang> for every language", () => {
  for (const lang of ["en", "zh", "es", "ko", "vi", "ja"] as const) {
    assert.equal(htmlLang(lang), BOOT_HTML_LANG[lang]);
  }
  assert.equal(htmlLang("zh"), "zh-CN");
});

// ---- 2026-10-14 upgrade: palette, quick links, weather line, starters, .ics, lock screen ----
import { buildIcs, icsEscape, icsFold, icsUri, ICS_FILENAME } from "./ics.ts";
import { skyAdvice } from "./sky-advice.ts";
import { sampleSlots } from "./schedule-samples.ts";
import { quickLinks, ALL_QUICK_LINKS } from "../data/quick-links.ts";
import { daysBetween, isCalendarDay, soonDays } from "./days.ts";
import { wrap, lockLayout, MIN_CARD_H } from "./lock-screen.ts";

test("upgrade copy keys exist in all six languages", () => {
  const keys = [
    "quickLinks",
    "opensNewTab",
    "paletteOpen",
    "palettePlaceholder",
    "paletteEmpty",
    "palettePages",
    "palettePlaces",
    "paletteDates",
    "paletteSettings",
    "paletteLinks",
    "wednesdayRelease",
    "quickAdd",
    "fillSample",
    "sampleHint",
    "sampleClass",
    "exportIcs",
    "icsDone",
    "icsNone",
    "lockImage",
    "lockImageFailed",
    "lockImageSaved",
    "undoFailed",
    "weekTitle",
  ] as const;
  for (const key of keys) {
    const seen = new Set<string>();
    for (const lang of ["en", "zh", "es", "ko", "vi", "ja"] as const) {
      const text = deskText(lang, key, { n: 1 });
      assert.ok(text.trim(), `${key}.${lang}`);
      seen.add(text);
    }
    assert.ok(seen.size > 1, `${key} is not just English everywhere`);
  }
  assert.equal(deskText("zh", "fillSample"), "填入示例时段");
  assert.equal(deskText("en", "exportIcs"), "Export to calendar (.ics)");
  assert.equal(deskText("zh", "lockImage"), "导出锁屏图");
});

test("weather one-liners reuse existing es/ko/vi/ja pack entries", () => {
  const packs = [esPack, koPack, viPack, jaPack] as Record<string, string>[];
  for (const kind of ["clear", "rain", "storm", "fog", "snow"] as const) {
    for (const level of ["uni", "high"] as const) {
      const copy = skyAdvice(kind, level);
      assert.ok(copy?.zh, `${kind}/${level} has zh`);
      for (const pack of packs) assert.ok(pack[copy!.en], `pack has "${copy!.en}"`);
    }
  }
  assert.equal(skyAdvice("cloud", "uni"), null);
  assert.equal(skyAdvice("clear", "uni")?.en, "If this holds, the quad is actually usable.");
  assert.equal(skyAdvice("rain", "mid")?.en, "Grab a jacket. Don't stand in the rain.");
});

test("UO registration and grades use MyUO, while finals link to the registrar", () => {
  for (const links of [quickLinks("uni", null), helpLinks]) {
    const portal = links.find((link) => link.label.en === "MyUO");
    assert.equal(portal?.href, "https://my.uoregon.edu/");
  }
  for (const id of ["finals", "w-finals", "s-finals"]) {
    const exam = uniDeadlines.find((item) => item.id === id);
    assert.ok(exam, id);
    assert.equal(
      exam.source?.href,
      "https://registrar.uoregon.edu/dates-deadlines/final-exams",
      id,
    );
    assert.match(exam.detail.en, /syllabus/i);
  }
});

test("quick links follow level and district, https only", () => {
  assert.ok(quickLinks("uni", null).some((l) => l.href.startsWith("https://canvas.uoregon.edu")));
  assert.ok(quickLinks("elem", null).some((l) => l.id === "4j-calendar"));
  assert.deepEqual(
    quickLinks("mid", "bethel").map((l) => l.id),
    ["bethel"],
  );
  assert.ok(quickLinks("high", "4j").some((l) => l.id === "fafsa"));
  assert.ok(!quickLinks("mid", "4j").some((l) => l.id === "fafsa"));
  for (const link of ALL_QUICK_LINKS) {
    assert.match(link.href, /^https:\/\//);
    for (const lang of ["en", "zh", "es", "ko", "vi", "ja"] as const)
      assert.ok(link.label[lang], link.id);
  }
});

test("sample week: UO MWF 10:00-10:50 + TTh 10:00-11:20, valid K-12 slots, no overlaps", () => {
  const uni = sampleSlots("uni");
  assert.deepEqual(
    uni.map((s) => `${s.day} ${s.start}-${s.end}`),
    ["mon 10:00-10:50", "wed 10:00-10:50", "fri 10:00-10:50", "tue 10:00-11:20", "thu 10:00-11:20"],
  );
  for (const level of ["elem", "mid", "high", "uni"] as const) {
    const slots = sampleSlots(level);
    assert.ok(slots.length >= 2 && slots.length <= 6);
    for (const s of slots) assert.ok(validScheduleTime(s.start, s.end), `${level} ${s.start}`);
    const blocks = slots.map((s, i) => ({
      ...s,
      id: String(i),
      title: "x",
      place: "",
      pinned: false,
    }));
    assert.equal(conflictingClassIds(blocks).size, 0, level);
  }
});

test("soon badge window is today through seven days out", () => {
  assert.equal(soonDays("2026-10-14", "2026-10-14"), 0);
  assert.equal(soonDays("2026-10-14", "2026-10-21"), 7);
  assert.equal(soonDays("2026-10-14", "2026-10-22"), null);
  assert.equal(soonDays("2026-10-14", "2026-10-13"), null);
});

test("invalid calendar days never roll into a valid reminder", () => {
  for (const invalid of [
    "2026-02-29",
    "2026-02-31",
    "2026-13-01",
    "2026-1-01",
    "",
    "2026-10-17T00:00:00Z",
  ]) {
    assert.equal(isCalendarDay(invalid), false, invalid);
    assert.ok(Number.isNaN(daysBetween("2026-02-28", invalid)), invalid);
    assert.ok(Number.isNaN(daysBetween(invalid, "2026-03-01")), invalid);
    assert.equal(soonDays("2026-02-28", invalid), null, invalid);
  }
  assert.equal(isCalendarDay("2024-02-29"), true);
  assert.equal(isCalendarDay("2000-02-29"), true);
  assert.equal(isCalendarDay("1900-02-29"), false);
  assert.equal(daysBetween("2024-02-28", "2024-03-01"), 2);
  assert.equal(daysBetween("2026-03-07", "2026-03-09"), 2, "DST cannot change calendar-day math");
});

test("one level registry feeds UI, cookie, boot and every backup bucket", () => {
  assert.deepEqual(
    LEVELS.map((item) => item.id),
    LEVEL_IDS,
  );
  assert.equal(PREFS_LEVELS, LEVEL_IDS);
  assert.equal(BOOT_LEVELS, LEVEL_IDS);
  for (const id of LEVEL_IDS) assert.equal(isLevel(id), true);
  for (const id of ["future", "__proto__", null, []]) assert.equal(isLevel(id), false);
  assert.deepEqual(Object.keys(serializeDeskBackup(sampleState()).state.buckets), LEVEL_IDS);
  // Compatibility fence: adding/renaming a persisted level cannot silently retain v0.
  // A deliberate schema/version migration and its old-save fixtures must accompany it.
  const versionedLevelContracts = { 0: ["elem", "mid", "high", "uni"] };
  assert.deepEqual(
    LEVEL_IDS,
    versionedLevelContracts[DESK_STORAGE_VERSION],
    "level changes require an explicit schema migration",
  );
});

test(".ics export builds valid all-day and timed events", () => {
  const now = new Date("2026-10-14T23:00:00Z");
  const ics = buildIcs(
    [
      {
        id: "drop",
        ymd: "2026-11-08",
        title: "Last day to drop, with W; see notes",
        detail: "Line 1\nLine 2",
      },
      { id: "wait list", ymd: "2026-10-20", time: "09:00", title: "Waitlisting ends" },
      { id: "bad", ymd: "2026-13-40", title: "skip me" },
    ],
    now,
  );
  assert.equal(ICS_FILENAME, "eugene-desk-calendar.ics");
  assert.ok(ics.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n"));
  assert.ok(ics.endsWith("END:VCALENDAR\r\n"));
  assert.doesNotMatch(ics.replace(/\r\n/g, ""), /\n/);
  assert.equal(ics.match(/BEGIN:VEVENT/g)?.length, 2);
  assert.match(ics, /DTSTART;VALUE=DATE:20261108\r\nDTEND;VALUE=DATE:20261109/);
  assert.match(
    ics,
    /DTSTART;TZID=America\/Los_Angeles:20261020T090000\r\nDTEND;TZID=America\/Los_Angeles:20261020T093000/,
  );
  assert.match(ics, /BEGIN:VTIMEZONE/);
  assert.match(ics, /UID:wait-list-20261020@eugene-desk\.vercel\.app/);
  assert.match(ics, /DTSTAMP:20261014T230000Z/);
  assert.match(ics, /SUMMARY:Last day to drop\\, with W\\; see notes/);
  assert.match(ics, /DESCRIPTION:Line 1\\nLine 2/);
  assert.doesNotMatch(ics, /skip me/);
  // All-day only: no timezone block needed.
  assert.doesNotMatch(
    buildIcs([{ id: "a", ymd: "2026-11-26", title: "Thanksgiving" }], now),
    /VTIMEZONE/,
  );
  // A late timed event keeps its 30 minutes and rolls the end into the next day.
  const late = buildIcs([{ id: "late", ymd: "2026-11-08", time: "23:45", title: "Late" }], now);
  assert.match(
    late,
    /DTSTART;TZID=America\/Los_Angeles:20261108T234500\r\nDTEND;TZID=America\/Los_Angeles:20261109T001500/,
  );
  assert.equal(icsEscape("a\\b;c,d\ne"), "a\\\\b\\;c\\,d\\ne");
  const folded = icsFold("SUMMARY:" + "期末".repeat(40));
  for (const line of folded.split("\r\n")) assert.ok(new TextEncoder().encode(line).length <= 75);
  assert.equal(folded.split("\r\n ").join(""), "SUMMARY:" + "期末".repeat(40));
});

test("palette and lock-screen code stay out of the first-load bundle", () => {
  const src = join(import.meta.dirname, "..");
  const shell = readFileSync(join(src, "components/shell.tsx"), "utf8");
  assert.match(shell, /import\("@\/components\/command-palette"\)/);
  assert.doesNotMatch(shell, /^import .*command-palette/m);
  assert.doesNotMatch(shell, /from\s+["']cmdk["']/);
  const week = readFileSync(join(src, "components/week-schedule.tsx"), "utf8");
  assert.match(week, /await import\("@\/lib\/lock-screen"\)/);
  assert.doesNotMatch(week, /^import .*lock-screen/m);
  assert.doesNotMatch(week, /<canvas/);
  const cmdkUsers: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(tsx|ts)$/.test(name) && /from\s+["']cmdk["']/.test(readFileSync(p, "utf8"))) {
        cmdkUsers.push(p.slice(src.length + 1));
      }
    }
  };
  walk(src);
  assert.deepEqual(cmdkUsers, ["components/command-palette.tsx"]);
});

test(".ics skips days that do not exist on the calendar", () => {
  const ics = buildIcs(
    [
      { id: "ok", ymd: "2026-11-11", title: "Veterans Day" },
      { id: "bad", ymd: "2026-02-31", title: "Not a day" },
      { id: "bad2", ymd: "2027-02-29", title: "Not a leap day" },
      { id: "leap", ymd: "2028-02-29", title: "Real leap day" },
    ],
    new Date("2026-10-14T12:00:00Z"),
  );
  assert.match(ics, /DTSTART;VALUE=DATE:20261111/);
  assert.match(ics, /DTSTART;VALUE=DATE:20280229/);
  // Date.parse would have rolled these two into March and exported them.
  assert.doesNotMatch(ics, /2026-02-31|20260303|20270301/);
  assert.doesNotMatch(ics, /Not a day|Not a leap day/);
  assert.equal((ics.match(/BEGIN:VEVENT/g) ?? []).length, 2);
});

test("lock-screen wrap never drops a title tail without an ellipsis", () => {
  // Real text metrics are not available under node, so each glyph is one unit wide.
  const ctx = {
    measureText: (s: string) => ({ width: [...s].length }),
  } as unknown as CanvasRenderingContext2D;
  const width = 6;
  const maxLines = 2;

  // 11 glyphs fit in two six-wide lines: nothing may be dropped or marked.
  assert.deepEqual(wrap(ctx, "微观经济学原理研讨课程", width, maxLines), [
    "微观经济学原",
    "理研讨课程",
  ]);
  // 14 glyphs: the tail must be marked, never silently dropped.
  const cjk = wrap(ctx, "微观经济学原理研讨课程安排表", width, maxLines);
  assert.deepEqual(cjk, ["微观经济学原", "理研讨课程…"]);
  assert.ok(cjk.join("").endsWith("…"));

  const english = wrap(ctx, "Advanced Microeconomics Seminar Series", 12, maxLines);
  assert.equal(english.at(-1)?.endsWith("…"), true, JSON.stringify(english));
  assert.deepEqual(wrap(ctx, "Calculus", 12, maxLines), ["Calculus"]);

  // A title that fills the last line completely still gets its ellipsis.
  const filled = wrap(ctx, "数据结构与算法设计基础课表", width, maxLines);
  assert.equal(filled.at(-1)?.endsWith("…"), true, JSON.stringify(filled));
  assert.ok(filled.join("").replace("…", "").length <= width * maxLines);
});

test("lock-screen layout never squeezes cards below a readable height (audit 10-15 P2)", () => {
  const avail = 926; // gridBottom - gridTop - header on the 1080x1920 canvas
  const gap = 14;
  for (const count of [1, 3, 8, 10, 11, 15, 40]) {
    const { shown, more, cardH } = lockLayout(count, avail, gap);
    const slots = shown + (more > 0 ? 1 : 0);
    assert.equal(shown + more, count);
    assert.ok(cardH >= MIN_CARD_H, `count ${count}: cardH ${cardH}`);
    assert.ok(slots * cardH + (slots - 1) * gap <= avail + 0.001, `count ${count} overflows`);
  }
  assert.deepEqual(lockLayout(15, avail, gap).more > 0, true);
  assert.equal(lockLayout(3, avail, gap).more, 0);
});

test("a day that fits is never truncated against the busiest day", () => {
  const gap = 14;
  const avail = 10 * (MIN_CARD_H + gap) - gap; // exactly ten cards fit
  const busiest = lockLayout(11, avail, gap); // 11 classes on one day: 9 + "+2"
  assert.equal(busiest.fit, 10);
  assert.equal(busiest.shown, 9);
  // A different day with 10 classes is exactly at the limit, so it draws all ten and
  // must not borrow the busiest day's reduced budget.
  assert.ok(10 <= busiest.fit);
  assert.equal(11 > busiest.fit, true);
});

test("lock-screen wrap fills the line for a mixed Latin + CJK title", () => {
  // Roughly proportional to real text: a CJK glyph is about as wide as two Latin ones.
  const measure = (str: string) => ({
    width: [...str].reduce((sum, ch) => sum + (/\p{Script=Han}/u.test(ch) ? 28 : 14), 0),
  });
  const ctx = { measureText: measure } as unknown as CanvasRenderingContext2D;
  // 160px fits "BIOL 211 " plus one CJK glyph. Treating the whole CJK run as one
  // unbreakable token (the old behaviour) stopped the line at "BIOL 211" and left the
  // rest of the card empty; the run now continues on the current line.
  const lines = wrap(ctx, "BIOL 211 普通生物学", 160, 3);
  assert.deepEqual(lines, ["BIOL 211 普", "通生物学"]);
  for (const line of lines) assert.ok(measure(line).width <= 160, JSON.stringify(lines));
});

test("mixed-script lock-screen titles split an oversized Latin run before wrapping", () => {
  const ctx = {
    measureText: (text: string) => ({ width: [...text].length * 10 }),
  } as unknown as CanvasRenderingContext2D;
  for (const title of [
    "IntroductionToMicroeconomics学 Seminar",
    "학IntroductionToMicroeconomics Seminar",
  ]) {
    const lines = wrap(ctx, title, 147, 2);
    assert.equal(lines.length, 2);
    assert.ok(
      lines.every((line) => ctx.measureText(line).width <= 147),
      JSON.stringify(lines),
    );
    assert.ok(lines.at(-1)?.endsWith("…"));
  }
});

test("lock-screen wrap breaks a word wider than the card", () => {
  const ctx = {
    measureText: (s: string) => ({ width: s.length * 14 }),
  } as unknown as CanvasRenderingContext2D;
  const lines = wrap(ctx, "IntroductionToMicroeconomics Seminar", 147, 3);
  for (const line of lines) assert.ok(line.length * 14 <= 147, JSON.stringify(lines));
  assert.ok(lines.at(-1)!.endsWith("…"));
  assert.deepEqual(wrap(ctx, "Calculus", 147, 3), ["Calculus"]);
});

import { starterTasks, applicableChecks } from "./starter-tasks.ts";
import { k12Checks } from "../data/k12.ts";

test("4J dates follow the official 2026–27 district calendar", () => {
  const dates = (level: "elem" | "mid" | "high") => deadlinesFor(level).map((item) => item.ymd);
  for (const level of ["elem", "mid", "high"] as const) {
    const list = dates(level);
    // District-wide no-school days, including the two the old secondary-only list hid.
    for (const ymd of [
      "2026-10-09",
      "2026-11-06",
      "2027-02-01",
      "2027-02-02",
      "2027-02-03",
      "2027-02-15",
      "2027-04-16",
      "2027-05-31",
      "2027-06-17",
    ])
      assert.ok(list.includes(ymd), `${level} is missing ${ymd}`);
    assert.ok(!list.includes("2027-01-29"), `${level} still treats Jan 29 as a day off`);
    assert.equal(new Set(list).size, list.length, `${level} has duplicate dates`);
  }
  // June 11 is the one no-school day marked elementary-only on the PDF.
  assert.ok(dates("elem").includes("2027-06-11"));
  assert.ok(!dates("mid").includes("2027-06-11"));
  assert.ok(!dates("high").includes("2027-06-11"));

  const feb1 = deadlinesFor("mid").find((item) => item.ymd === "2027-02-01");
  const feb3 = deadlinesFor("mid").find((item) => item.ymd === "2027-02-03");
  assert.equal(feb1?.id, "k-semester");
  assert.equal(feb3?.id, "k-second");
  assert.match(feb1?.detail.en ?? "", /First semester ends/);
  assert.match(feb3?.detail.en ?? "", /Second semester begins/);

  const midSem = k12Checks.mid.find((item) => item.id === "sem");
  const highGrade = k12Checks.high.find((item) => item.id === "grade");
  const highSem = k12Checks.high.find((item) => item.id === "sem");
  assert.equal(midSem?.until, "2027-02-03");
  assert.equal(highSem?.until, "2027-02-03");
  assert.equal(highGrade?.until, "2027-02-01");
  assert.match(midSem?.label.en ?? "", /February 3/);
  assert.match(highGrade?.label.en ?? "", /February 1/);
  assert.doesNotMatch(highGrade?.label.en ?? "", /January 29/);
});
import {
  placeSearchWithQuery,
  placeSearchWithCategory,
  placeSelectionSearch,
  validatePlaceSearch,
  parsePlaceSearch,
  effectivePlaceCategory,
} from "./place-search-state.ts";

test("weighted-only historical GPA keeps its scale when a class is added or removed", () => {
  const prior = { gpa: null, weighted: 450, credits: 1000 };
  const estimate = (rows: Parameters<typeof targetGpaEstimate>[1]) =>
    targetGpaEstimate("high", rows, prior, "4.50", "0.5");
  assert.deepEqual(estimate([]), { weighted: true, ceiling: 5, needed: 4.5, met: true });
  assert.deepEqual(estimate([{ grade: "A", credits: 0.5, boost: true }]), {
    weighted: true,
    ceiling: 5,
    needed: 4,
    met: true,
  });
  assert.deepEqual(estimate([]), { weighted: true, ceiling: 5, needed: 4.5, met: true });
  assert.equal(targetGpaEstimate("high", [], prior, "5.01", "0.5").needed, null);
});
test("an already-met target reports met, not a smaller required average", () => {
  const rows = [{ grade: "B" as const, credits: 4, boost: false }];
  const prior = { gpa: 380, weighted: null, credits: 1000 };
  const met = targetGpaEstimate("uni", rows, prior, "3.50", "1");
  assert.equal(met.met, true);
  assert.equal(met.needed, 2.5);
  const unmet = targetGpaEstimate("uni", rows, prior, "4.20", "1");
  assert.equal(unmet.met, false);
  assert.equal(unmet.needed, 13);
  assert.ok((unmet.needed ?? 0) > unmet.ceiling);
  const empty = targetGpaEstimate(
    "uni",
    [],
    { gpa: null, weighted: null, credits: null },
    "3.5",
    "1",
  );
  assert.equal(empty.met, false);
  assert.equal(empty.needed, null);
});
test("target GPA never mixes weighted history into an unweighted or university scale", () => {
  const rows = [{ grade: "A" as const, credits: 1, boost: true }];
  assert.deepEqual(
    targetGpaEstimate("high", rows, { gpa: 350, weighted: 450, credits: 1000 }, "3.50", "1"),
    { weighted: false, ceiling: 4, needed: 3, met: true },
  );
  assert.equal(
    targetGpaEstimate("high", rows, { gpa: 350, weighted: 450, credits: 1000 }, "4.50", "1").needed,
    null,
  );
  assert.deepEqual(
    targetGpaEstimate("uni", rows, { gpa: 350, weighted: null, credits: 1000 }, "3.50", "1"),
    { weighted: false, ceiling: 4.3, needed: 3, met: true },
  );
  assert.equal(
    targetGpaEstimate("mid", [], { gpa: null, weighted: null, credits: null }, "3.5", "1").needed,
    null,
  );
});
test("a lone AP course puts the target estimator on the weighted scale too", () => {
  // The result card shows a 0-5 average for an AP course with no history entered, so the
  // estimator has to use the same scale; capping the target at 4.0 there contradicted the
  // card above it, so a 4.60 target reported "unreachable".
  const rows = [{ grade: "A" as const, credits: 1, boost: true }];
  const none = { gpa: null, weighted: null, credits: null };
  const estimated = targetGpaEstimate("high", rows, none, "4.60", "1");
  assert.equal(estimated.weighted, true);
  assert.equal(estimated.ceiling, 5);
  assert.ok(estimated.needed != null && estimated.needed > 4, `needed=${estimated.needed}`);

  // An unweighted choice still wins, and a plain course keeps the 4.0 scale.
  assert.equal(
    targetGpaEstimate("high", rows, { gpa: 390, weighted: 450, credits: 1000 }, "3.50", "1")
      .weighted,
    false,
  );
  assert.equal(
    targetGpaEstimate("high", [{ ...rows[0], boost: false }], none, "4.60", "1").weighted,
    false,
  );
  // University stays on the 4.3 scale whatever the course is.
  assert.equal(targetGpaEstimate("uni", rows, none, "4.00", "1").ceiling, 4.3);
});

test("full guide uses the same district/date applicability as starters without changing stored completion IDs", () => {
  for (const level of ["elem", "mid", "high"] as const) {
    const original = structuredClone(k12Checks[level]);
    for (const district of ["4j", "bethel", "springfield", null] as const) {
      const list = applicableChecks(k12Checks[level], district, "2026-10-15");
      assert.deepEqual(list.slice(0, 3), starterTasks(level, district, "2026-10-15"));
      if (district && district !== "4j") assert.ok(list.every((item) => item.district !== "4j"));
    }
    assert.deepEqual(k12Checks[level], original);
  }
  const hasGrade = (date: string) =>
    applicableChecks(k12Checks.mid, "4j", date).some((item) => item.id === "grade");
  assert.equal(hasGrade("2026-11-05"), true);
  assert.equal(hasGrade("2026-11-06"), true);
  assert.equal(hasGrade("2026-11-07"), false);
  const source = readFileSync(join(import.meta.dirname, "../components/k12-guide.tsx"), "utf8");
  assert.match(source, /applicableChecks\(k12Checks\[level\], district, clock\?\.ymd \?\? null\)/);
  assert.match(source, /const done = list\.filter/);
});
test("typing keeps the category but an explicit palette pick clears it", () => {
  const filtered = validatePlaceSearch({ q: "old", cat: "dining" }, "campus", "uni");
  assert.deepEqual(placeSearchWithQuery(filtered, "Knight Library"), {
    q: "Knight Library",
    cat: "dining",
  });
  const selected = placeSelectionSearch("Knight Library");
  assert.deepEqual(selected, { q: "Knight Library" });
  assert.deepEqual(placeSearchWithCategory(selected, "dining"), {
    q: "Knight Library",
    cat: "dining",
  });
  assert.equal(placeSearchWithCategory(filtered, "all").cat, undefined);
  assert.equal(placeSearchWithQuery(filtered, "").cat, "dining");
  assert.deepEqual(validatePlaceSearch({ cat: "coffee" }, "campus", "uni"), {});
  assert.deepEqual(validatePlaceSearch({ cat: "study" }, "town", "uni"), {});
  // ?cat= only accepts chips the page shows for that level (town has no coffee chip for K-8).
  assert.deepEqual(validatePlaceSearch({ cat: "coffee" }, "town", "mid"), {});
  assert.deepEqual(validatePlaceSearch({ cat: "coffee" }, "town", "elem"), {});
  assert.deepEqual(validatePlaceSearch({ cat: "coffee" }, "town", "uni"), { cat: "coffee" });
  assert.deepEqual(validatePlaceSearch({ cat: "coffee" }, "town", "high"), { cat: "coffee" });
  assert.deepEqual(validatePlaceSearch({ cat: "study" }, "town", "mid"), {});
  assert.deepEqual(validatePlaceSearch({ cat: "coffee" }, "campus", "high"), {});
  // The route parse is level-independent (SSR has no saved level); the page narrows it.
  assert.deepEqual(parsePlaceSearch({ cat: "coffee", q: "x" }, "town"), { q: "x", cat: "coffee" });
  assert.deepEqual(parsePlaceSearch({ cat: "bogus" }, "town"), {});
  assert.deepEqual(parsePlaceSearch({ cat: "coffee" }, "campus"), {});
  assert.equal(effectivePlaceCategory("coffee", "town", "mid"), undefined);
  assert.equal(effectivePlaceCategory("coffee", "town", "elem"), undefined);
  assert.equal(effectivePlaceCategory("coffee", "town", "uni"), "coffee");
  assert.equal(effectivePlaceCategory("eat", "town", "mid"), "eat");
  assert.equal(effectivePlaceCategory("all", "town", "uni"), undefined);
  assert.equal(effectivePlaceCategory(undefined, "campus", "uni"), undefined);
  const browser = readFileSync(
    join(import.meta.dirname, "../components/place-browser.tsx"),
    "utf8",
  );
  assert.doesNotMatch(browser, /useState/);
  for (const route of ["campus", "town"]) {
    const source = readFileSync(join(import.meta.dirname, `../routes/${route}.tsx`), "utf8");
    assert.match(source, /category=\{cat\}/);
    assert.match(source, /onCategoryChange=\{setCategory\}/);
    assert.match(source, /parsePlaceSearch\(search, "/);
    assert.doesNotMatch(source, /getState\(\)\.level/);
    assert.match(source, /usePlaceCategoryGuard\("\//);
    assert.match(source, /effectivePlaceCategory\(rawCat/);
  }
});
test("starter tasks drop past dates and 4J-only items for other districts (audit 10-15 P2)", () => {
  const ids = (
    level: Parameters<typeof starterTasks>[0],
    district: Parameters<typeof starterTasks>[1],
    ymd: string | null,
  ) => starterTasks(level, district, ymd).map((t) => t.id);
  assert.deepEqual(ids("uni", null, "2026-10-02"), ["schedule", "knight", "bus"]);
  assert.deepEqual(ids("uni", null, "2026-10-03"), ["schedule", "knight", "bus"]); // still the day itself
  assert.ok(!ids("uni", null, "2026-10-15").includes("schedule"));
  assert.equal(ids("uni", null, "2026-10-15").length, 3);
  for (const level of ["elem", "mid", "high"] as const) {
    for (const district of ["bethel", "springfield"] as const) {
      const picked = starterTasks(level, district, "2026-10-15");
      assert.ok(
        picked.every((t) => t.district !== "4j"),
        `${level}/${district}`,
      );
      assert.equal(picked.length, 3);
    }
  }
  assert.ok(ids("mid", "4j", "2026-10-15").includes("wed"));
  assert.ok(ids("mid", null, "2026-10-15").includes("wed"));
  assert.ok(!ids("mid", "bethel", "2026-10-15").includes("wed"));
  assert.ok(!ids("mid", "bethel", "2026-10-15").includes("grade"));
});
test("Wednesday pickup line says 3:40 rides arrive late, in all six languages (audit 10-15 P3)", async () => {
  const fs = await import("node:fs");
  const k12 = fs.readFileSync(new URL("../data/k12.ts", import.meta.url), "utf8");
  assert.match(k12, /Rides that assume 3:40 will be late\./);
  assert.match(k12, /会晚到/);
  assert.doesNotMatch(k12, /3:40 will be early|会早到/);
  for (const l of ["es", "ko", "vi", "ja"]) {
    const pack = JSON.parse(fs.readFileSync(new URL(`./i18n/${l}.json`, import.meta.url), "utf8"));
    assert.ok(pack["Wednesday release is 2:35. Rides that assume 3:40 will be late."], l);
  }
});

test("the place search lives in the route, so ?q= can pre-fill twice", () => {
  const src = join(import.meta.dirname, "..");
  const shared = readFileSync(join(src, "lib/place-search.ts"), "utf8");
  assert.match(shared, /export function usePlaceQueryWriter/);
  // Writes replace the history entry: typing must not fill the back button.
  assert.match(shared, /replace: true/);
  for (const [route, path, to] of [
    ["town", "town.tsx", "/town"],
    ["campus", "campus.tsx", "/campus"],
  ] as const) {
    const text = readFileSync(join(src, "routes", path), "utf8");
    assert.match(text, new RegExp(`usePlaceQueryWriter\\("${to}"\\)`), `${route} writes ?q=`);
    assert.match(
      text,
      /<PlaceBrowser[\s\S]*?query=\{q \?\? ""\}/,
      `${route} drives the box from ?q=`,
    );
    // The key is what made a same-URL pick a no-op: the box stayed empty because the
    // component never remounted and the parameter had already been consumed.
    assert.doesNotMatch(text, /key=\{(?:`\$\{level\}:)?q/, `${route} must not key on ?q=`);
  }
  const browser = readFileSync(join(src, "components/place-browser.tsx"), "utf8");
  assert.match(browser, /onQueryChange: \(next: string\) => void/);
  assert.doesNotMatch(browser, /useState\(initialQuery\)/, "the box is controlled by the route");
});

import { canRestore, DESK_LIMITS as LIMITS } from "./desk-limits.ts";
test("undo still restores when the list is back at its limit; only over-limit or duplicates refuse", () => {
  const list = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `n${i}` }));
  assert.equal(canRestore(list(LIMITS.notes), "gone", "notes"), true);
  assert.equal(canRestore(list(LIMITS.notes - 1), "gone", "notes"), true);
  assert.equal(canRestore(list(LIMITS.notes + 1), "gone", "notes"), false);
  assert.equal(canRestore(list(3), "n1", "notes"), false);
  assert.equal(canRestore(list(LIMITS.schedule), "gone", "schedule"), true);
  assert.equal(canRestore(list(LIMITS.schedule + 1), "gone", "schedule"), false);
  const store = readFileSync(join(import.meta.dirname, "store.ts"), "utf8");
  assert.match(store, /canRestoreRow\(bucket\.notes, removed, "notes"\)/);
  assert.match(store, /canRestoreRow\(bucket\.schedule, removed, "schedule"\)/);
  // Adding keeps the >= check.
  assert.match(store, /bucket\.notes\.length >= DESK_LIMITS\.notes/);
  assert.match(store, /bucket\.schedule\.length >= DESK_LIMITS\.schedule/);
});

test("hydration level: explicit save wins, else a valid cookie level, else the default", () => {
  const unsaved = { level: "uni", levelSet: false };
  assert.deepEqual(
    resolveHydratedLevel(unsaved, readPrefsCookie("eugene-desk-prefs=-.mid"), "uni"),
    { level: "mid", levelSet: true },
  );
  assert.deepEqual(
    resolveHydratedLevel(unsaved, readPrefsCookie("eugene-desk-prefs=zh.high"), "uni"),
    { level: "high", levelSet: true },
  );
  assert.deepEqual(
    resolveHydratedLevel(
      { level: "uni", levelSet: true },
      readPrefsCookie("eugene-desk-prefs=-.mid"),
      "uni",
    ),
    { level: "uni", levelSet: true },
  );
  assert.deepEqual(
    resolveHydratedLevel(unsaved, readPrefsCookie("eugene-desk-prefs=zh.-"), "uni"),
    { level: "uni", levelSet: false },
  );
  assert.deepEqual(resolveHydratedLevel(unsaved, { lang: null, level: "phd" as never }, "uni"), {
    level: "uni",
    levelSet: false,
  });
  // The adopted level round-trips into the same cookie value, so it is not cleared.
  const kept = resolveHydratedLevel(unsaved, readPrefsCookie("eugene-desk-prefs=-.mid"), "uni");
  assert.equal(formatPrefsValue({ lang: "en", langSet: false, ...kept }), "-.mid");
});

test("hydration language: saved choice wins, else cookie, else unchosen defaults like level", () => {
  const unsaved = { lang: "zh", langSet: false, level: "uni", levelSet: false };
  const resolve = (saved: typeof unsaved, cookie: string) => {
    const hint = readPrefsCookie(cookie);
    return {
      ...resolveHydratedLang(saved, hint, "zh"),
      ...resolveHydratedLevel(saved, hint, "uni"),
    };
  };
  assert.deepEqual(resolve(unsaved, "eugene-desk-prefs=es.high"), {
    lang: "es",
    langSet: true,
    level: "high",
    levelSet: true,
  });
  assert.deepEqual(resolve({ ...unsaved, langSet: true }, "eugene-desk-prefs=es.high"), {
    lang: "zh",
    langSet: true,
    level: "high",
    levelSet: true,
  });
  assert.deepEqual(resolve(unsaved, ""), unsaved);
  for (const lang of ["en", "zh", "es", "ko", "vi", "ja"] as const) {
    const result = resolve(unsaved, `eugene-desk-prefs=${lang}.high`);
    assert.equal(result.lang, lang);
    assert.equal(formatPrefsValue(result), `${lang}.high`);
  }
  assert.deepEqual(resolveHydratedLang(unsaved, { lang: "xx" as never, level: null }, "zh"), {
    lang: "zh",
    langSet: false,
  });
});

import { editedGrade, insertAt, type GradeRow } from "./desk-records.ts";
test("GPA undo: a deleted class goes back where it was, within the same restore limits", () => {
  const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `g${i}` }));
  assert.equal(canRestore(rows(LIMITS.grades), "gone", "grades"), true);
  assert.equal(canRestore(rows(LIMITS.grades + 1), "gone", "grades"), false);
  assert.equal(canRestore(rows(3), "g1", "grades"), false);
  assert.deepEqual(insertAt(["a", "c"], "b", 1), ["a", "b", "c"]);
  assert.deepEqual(insertAt(["a"], "b", 0), ["b", "a"]);
  assert.deepEqual(insertAt(["a"], "b", 9), ["a", "b"], "an index past the end appends");
  assert.deepEqual(insertAt(["a"], "b", -1), ["b", "a"]);
  assert.deepEqual(insertAt(["a"], "b", Number.NaN), ["a", "b"]);
  const store = readFileSync(join(import.meta.dirname, "store.ts"), "utf8");
  assert.match(store, /canRestoreRow\(bucket\.grades, removed, "grades"\)/);
  assert.match(store, /insertAt\(bucket\.grades, removed\.row, removed\.index\)/);
  assert.match(store, /bucket\.grades\.length >= DESK_LIMITS\.grades/, "adding keeps >=");
  const page = readFileSync(join(import.meta.dirname, "../routes/gpa.tsx"), "utf8");
  assert.match(page, /restoreGrade\(deleted\.removed, deleted\.level\)/);
  assert.match(page, /setMessage\("undoFailed"\)/);
});

test("GPA inline edit keeps id and title and uses the add rules for grade and credits", () => {
  const row: GradeRow = {
    id: "x",
    title: "Bio",
    credits: 4,
    grade: "B",
    boost: false,
  };
  assert.deepEqual(editedGrade(row, { grade: "A-", credits: 3, boost: false }, "uni"), {
    id: "x",
    title: "Bio",
    credits: 3,
    grade: "A-",
    boost: false,
  });
  assert.equal(editedGrade(row, { grade: "Q", credits: 3, boost: false }, "uni"), null);
  assert.equal(editedGrade(row, { grade: "A", credits: 1.25, boost: false }, "uni"), null);
  assert.equal(editedGrade(row, { grade: "A", credits: 0, boost: false }, "uni"), null);
  assert.equal(editedGrade(row, { grade: "A", credits: 1, boost: true }, "uni")?.boost, false);
  assert.equal(editedGrade(row, { grade: "A", credits: 1, boost: true }, "high")?.boost, true);
  // An edited row is still a valid stored row (13th-desk-v1 shape unchanged).
  const edited = editedGrade(row, { grade: "C+", credits: 0.5, boost: true }, "high");
  assert.deepEqual(parseBucket({ grades: [edited] }).lossy, false);
});

test("writes wait for hydration on every page that saves (GPA, guide checklists, pins)", () => {
  const read = (path: string) => readFileSync(join(import.meta.dirname, path), "utf8");
  const gpa = read("../routes/gpa.tsx");
  // Add, clear, edit, remove, and the three prior-transcript inputs.
  assert.ok((gpa.match(/disabled=\{!hydrated\}/g) ?? []).length >= 7);
  for (const path of ["../routes/guide.tsx", "../components/k12-guide.tsx"]) {
    assert.match(
      read(path),
      /disabled=\{!hydrated\}\s+onClick=\{\(\) => toggleCheck\(item\.id\)\}/,
    );
  }
  assert.match(
    read("../components/place-browser.tsx"),
    /aria-pressed=\{saved\}\s+disabled=\{!hydrated\}/,
  );
});

test("guides share one past-deadline rule and filter expired checklist items alike", () => {
  const read = (path: string) => readFileSync(join(import.meta.dirname, path), "utf8");
  for (const path of ["../routes/guide.tsx", "../components/k12-guide.tsx"]) {
    const src = read(path);
    assert.doesNotMatch(src, /function isPast/);
    assert.match(src, /deadlinePassed\(item, clock\)/);
  }
  assert.match(
    read("../routes/guide.tsx"),
    /applicableChecks\(checklist, null, clock\?\.ymd \?\? null\)/,
  );
  const live = applicableChecks(checklist, null, "2026-10-06");
  assert.ok(live.length < checklist.length);
  assert.ok(live.every((item) => !item.until || item.until >= "2026-10-06"));
  assert.equal(applicableChecks(checklist, null, null).length, checklist.length);
  assert.doesNotMatch(read("time.ts"), /WEEKDAY_INDEX/);
});

import { DISTRICTS, isDistrict as isDistrictId } from "../data/districts.ts";
import { DISTRICT_POLYGONS, districtAt } from "../data/district-shapes.ts";
import { checklist } from "../data/guide.ts";
test("district and language ids have one source; backup validation reads it", () => {
  // The 14 ids the backup importer used to keep as its own copy.
  assert.deepEqual(
    DISTRICTS.map((item) => item.id),
    [
      "4j",
      "bethel",
      "springfield",
      "creswell",
      "crow",
      "fern",
      "harrisburg",
      "junction",
      "lowell",
      "marcola",
      "monroe",
      "pleasant",
      "southlane",
      "sweethome",
    ],
  );
  assert.equal(isDistrictId("4j"), true);
  assert.equal(isDistrictId("nope"), false);
  assert.equal(isDistrictId(4), false);
  // Polygons live in their own lazily loaded module, one entry per district.
  assert.deepEqual(
    Object.keys(DISTRICT_POLYGONS),
    DISTRICTS.map((item) => item.id),
  );
  const bar = readFileSync(join(import.meta.dirname, "../components/district-bar.tsx"), "utf8");
  assert.match(bar, /import\("@\/data\/district-shapes"\)/);
  assert.doesNotMatch(bar, /from "@\/data\/district-shapes"/);
  const backup = readFileSync(join(import.meta.dirname, "desk-backup.ts"), "utf8");
  assert.doesNotMatch(backup, /const DISTRICT_IDS|function isDistrict|function isLang/);
  assert.match(backup, /import \{ isDistrict, type DistrictId \} from "\.\.\/data\/districts\.ts"/);
  assert.match(backup, /import \{ isLang, type Lang \} from "\.\/text\.ts"/);
});

test("Creswell's city and high school are not auto-assigned to Pleasant Hill", () => {
  // Creswell High School and the city center, both inside Creswell School District.
  assert.equal(districtAt(-122.864, 43.916)?.id, "creswell");
  assert.equal(districtAt(-122.8623, 43.9179)?.id, "creswell");
  // The Pleasant Hill area and central Eugene keep their own districts.
  assert.equal(districtAt(-122.9, 43.96)?.id, "pleasant");
  assert.equal(districtAt(-123.0726, 44.0448)?.id, "4j");
});

test("print hides the toolbars, links and actions that make no sense on paper", () => {
  const css = readFileSync(join(import.meta.dirname, "../styles.css"), "utf8");
  const block = /@media print \{([\s\S]*?)\n\}/.exec(css)?.[1] ?? "";
  for (const name of [
    "district-toolbar",
    "quick-links",
    "ics-export",
    "panel-actions",
    "welcome-note",
    "tab-notice",
  ]) {
    assert.match(block, new RegExp(`\\.${name}[,\\s]`), name);
  }
  assert.match(block, /display: none !important/);
});

test("weather card reuses a fresh forecast on remount instead of refetching", () => {
  const src = readFileSync(join(import.meta.dirname, "../components/weather.tsx"), "utf8");
  assert.match(src, /const WEATHER_CACHE_MS = 15 \* 60 \* 1000/);
  assert.match(src, /useState<Forecast \| null>\(\(\) => cachedForecast\(\)\)/);
  assert.match(src, /if \(attempt === 0 && cachedForecast\(\)\) return;/);
  // Only validated forecasts are cached.
  assert.match(src, /if \(!forecast\) throw new Error\("shape"\);\s+lastForecast = /);
});

test("editor state cannot outlive a replaced desk or point at the wrong slice", () => {
  const read = (path: string) => readFileSync(join(import.meta.dirname, path), "utf8");
  const hook = read("desk-replaced.ts");
  assert.match(hook, /DESK_PRE_IMPORT_EVENT/);
  assert.match(hook, /isDeskReplacedStorageEvent\(event\.key\)/);
  assert.equal(isDeskReplacedStorageEvent("13th-desk-v1:pre-import"), true);
  assert.equal(isDeskReplacedStorageEvent(null), true);
  // An ordinary save in another tab must not close this tab's open editors.
  assert.equal(isDeskReplacedStorageEvent("13th-desk-v1"), false);
  for (const path of ["../components/week-schedule.tsx", "../routes/gpa.tsx"]) {
    assert.match(read(path), /if \(editing && !rowAt\((schedule|grades), editing\)\)/, path);
  }
  for (const path of [
    "../components/home-dashboard.tsx",
    "../components/week-schedule.tsx",
    "../routes/gpa.tsx",
  ]) {
    assert.match(read(path), /useDeskReplaced\(/, path);
  }

  // A cross-tab level change must close the clear dialog that describes the old list.
  assert.match(read("../routes/gpa.tsx"), /<AlertDialog\.Root key=\{level\}>/);
  // Undo reveals the restored class on its own weekday.
  assert.match(read("../components/week-schedule.tsx"), /setDay\(deleted\.removed\.row\.day\)/);
  // Quick add under a completed filter must become visible.
  assert.match(read("../components/home-dashboard.tsx"), /setFilter\("all"\)/);
  // Acknowledging setup fills only choices that were never made.
  const store = read("store.ts");
  assert.match(store, /if \(!cur\.langSet\) \{/);
  assert.match(store, /if \(!cur\.levelSet\) \{/);
});

test("closing the week form also clears the row being edited", () => {
  const week = readFileSync(join(import.meta.dirname, "../components/week-schedule.tsx"), "utf8");
  assert.match(
    week,
    /function closeForm\(\) \{\s*setOpen\(false\);\s*setEditing\(null\);\s*setAwaitConfirm\(false\);\s*\}/,
  );
  assert.equal([...week.matchAll(/onClick=\{closeForm\}/g)].length, 2);
});

test("theme-color matches the paper background", () => {
  const root = readFileSync(join(import.meta.dirname, "../routes/__root.tsx"), "utf8");
  assert.match(root, /\{ name: "theme-color", content: "#f5f3ed" \}/);
  const css = readFileSync(join(import.meta.dirname, "../styles.css"), "utf8");
  assert.match(css, /--color-paper:\s*#f5f3ed/);
});

test("unused early-start setter and before-import copy are gone; default-language comments match English", () => {
  const store = readFileSync(join(import.meta.dirname, "store.ts"), "utf8");
  assert.doesNotMatch(store, /setEarlyStart/);
  assert.match(store, /earlyStart: boolean/);
  assert.doesNotMatch(store, /Chinese-first/);
  const copy = readFileSync(join(import.meta.dirname, "desk-copy.ts"), "utf8");
  assert.doesNotMatch(copy, /beforeImportSaved/);
  const readme = readFileSync(join(import.meta.dirname, "../../README.md"), "utf8");
  assert.doesNotMatch(readme, /TanStack Query|Start \/ Query/);
  assert.match(readme, /\*\*TanStack\*\* Router \/ Start/);
});

import { canRestoreRow, refOf, removeRow, rowAt, updateRow, type RemovedRow } from "./row-ref.ts";
/** Notes as the loader sees them: through the one identity migration. */
function loadedNotes(notes: { id: string; text: string; done: boolean }[]) {
  const desk = withStableIds({ buckets: { uni: { notes } } });
  return desk.buckets.uni.notes;
}
test("duplicate and blank IDs: after loading, edits, toggles and deletes hit exactly one row", () => {
  for (const [id, expected] of [
    ["", ["row~1", "row~2", "u"]],
    ["dup", ["dup", "dup~1", "u"]],
  ] as const) {
    const rows = loadedNotes([
      { id, text: "a", done: false },
      { id, text: "b", done: false },
      { id: "u", text: "c", done: false },
    ]);
    assert.deepEqual(
      rows.map((row) => row.id),
      expected,
    );
    const first = refOf(rows, rows[0])!;
    const second = refOf(rows, rows[1])!;
    const edited = updateRow(rows, first, (row) => ({ ...row, text: "A" }));
    assert.deepEqual(
      edited?.map((row) => row.text),
      ["A", "b", "c"],
      `${JSON.stringify(id)}: edit only the first`,
    );
    const toggled = updateRow(rows, second, (row) => ({ ...row, done: !row.done }));
    assert.deepEqual(
      toggled?.map((row) => row.done),
      [false, true, false],
      `${JSON.stringify(id)}: toggle only one`,
    );
    const result = removeRow(rows, second);
    assert.ok(result);
    assert.deepEqual(
      result.list.map((row) => row.text),
      ["a", "c"],
      `${JSON.stringify(id)}: delete only one`,
    );
    assert.deepEqual(result.removed, { row: rows[1], index: 1 });
    // Undo restores the very row at its original position; a second undo is refused.
    assert.equal(canRestoreRow(result.list, result.removed, "notes"), true);
    const back = insertAt(result.list, result.removed.row, result.removed.index);
    assert.deepEqual(back, rows);
    assert.equal(canRestoreRow(back, result.removed, "notes"), false);
    // An id that no row holds (deleted elsewhere), or a blank one, is a no-op.
    assert.equal(
      updateRow(rows, { key: "gone" }, (row) => row),
      null,
    );
    assert.equal(removeRow(rows, { key: "" }), null);
    assert.equal(rowAt(rows, null), null);
    assert.deepEqual(refOf(rows, rows[1]), { key: expected[1] });
    assert.equal(refOf(rows, { ...rows[1] }), null, "refs follow identity, not equality");
  }
});

test("audit repro: a stale edit never lands on the duplicate row that moved into its place", () => {
  // An old save holds two rows with id "x". This tab edits A while another tab deletes
  // A; B shifts into A's old position. Both tabs loaded the same ids (x, x~1), so the
  // edit's ref (x) matches nothing any more instead of matching B.
  const [a, b] = loadedNotes([
    { id: "x", text: "A", done: false },
    { id: "x", text: "B", done: false },
  ]);
  const editingA = refOf([a, b], a)!;
  const afterOtherTabDeleted = [b];
  assert.equal(rowAt(afterOtherTabDeleted, editingA), null);
  assert.equal(
    updateRow(afterOtherTabDeleted, editingA, (row) => ({ ...row, text: "A edited" })),
    null,
    "the edit is refused instead of overwriting B",
  );
  assert.deepEqual(afterOtherTabDeleted, [b]);
});

test("the identity migration: deterministic, unique per list, run once", async () => {
  const { parsePersistedDesk } = await import("./desk-backup.ts");
  const legacy = {
    buckets: {
      uni: {
        notes: [
          { id: "x", text: "A", done: false },
          { id: "x", text: "B", done: false },
          { id: "", text: "C", done: false },
          { id: " ", text: "D", done: false },
          // A genuine id that looks like a generated one keeps its id.
          { id: "x~1", text: "E", done: false },
        ],
        grades: [{ id: "x", title: "Chem", credits: 4, grade: "A", boost: false }],
      },
      high: { notes: [{ id: "x", text: "F", done: false }] },
    },
  };
  const once = withStableIds(structuredClone(legacy));
  assert.deepEqual(withStableIds(structuredClone(legacy)), once, "same input, same ids, any tab");
  assert.equal(withStableIds(once), once, "a migrated desk is returned untouched");
  assert.deepEqual(
    once.buckets.uni.notes.map((row) => row.id),
    ["x", "x~2", "row~1", "row~2", "x~1"],
  );
  assert.deepEqual(
    once.buckets.uni.notes.map((row) => row.text),
    ["A", "B", "C", "D", "E"],
    "nothing else changes, nothing is dropped or reordered",
  );
  // Ids only need to be unique within their own list.
  assert.equal(once.buckets.uni.grades[0].id, "x");
  assert.equal(once.buckets.high.notes[0].id, "x");
  assert.equal(withStableIds(legacy).buckets.uni.grades, legacy.buckets.uni.grades);
  // Versionless single-bucket saves are migrated too; non-string ids are left to the reader.
  const single = withStableIds({
    notes: [
      { id: "n", text: "t" },
      { id: "n", text: "u" },
      { id: 7, text: "v" },
    ],
  }) as { notes: { id: unknown }[] };
  assert.deepEqual(
    single.notes.map((row) => row.id),
    ["n", "n~1", 7],
  );
  // Backups and saves read through the shared reader get the same ids.
  const loaded = parsePersistedDesk(legacy, "stored")!;
  assert.deepEqual(
    loaded.buckets.uni.notes.map((row) => row.id),
    ["x", "x~2", "row~1", "row~2", "x~1"],
  );
});

test("unique IDs keep the old behavior: one row changes, undo refuses a row already back", () => {
  const rows = [{ id: "a" }, { id: "b" }, { id: "c" }];
  const result = removeRow(rows, { key: "b" });
  assert.ok(result);
  assert.deepEqual(result.list, [rows[0], rows[2]]);
  assert.equal(canRestoreRow(result.list, result.removed, "grades"), true);
  // Restored elsewhere (another tab) as a different object with the same id.
  const elsewhere = [{ id: "b" }, ...result.list];
  assert.equal(canRestoreRow(elsewhere, result.removed, "grades"), false);
  const over: RemovedRow<{ id: string }> = {
    row: { id: "z" },
    index: 0,
  };
  const full = Array.from({ length: LIMITS.grades }, (_, i) => ({ id: `g${i}` }));
  assert.equal(canRestoreRow(full, over, "grades"), true, "back at the limit still restores");
  assert.equal(canRestoreRow([...full, { id: "x" }], over, "grades"), false);
});

test("open editor follows its row when another row is deleted or restored", async () => {
  const { refOf, rowAt, removeRow, refAfterRemove } = await import("./row-ref.ts");
  const { insertAt } = await import("./desk-records.ts");
  for (const ids of [
    ["a", "b", "c"],
    ["x", "x", "x"],
    ["", "", ""],
  ]) {
    const list = loadedNotes(ids.map((id, n) => ({ id, text: String(n), done: false })));
    const editing = refOf(list, list[1])!;
    // Delete row 0: the editor's id still finds row 1.
    const out = removeRow(list, refOf(list, list[0])!)!;
    const moved = refAfterRemove(editing, out.removed)!;
    assert.equal(rowAt(out.list, moved), list[1]);
    // Undo puts row 0 back: still the same row.
    const back = insertAt(out.list, out.removed.row, out.removed.index);
    assert.equal(rowAt(back, moved), list[1]);
    // Deleting the edited row closes the editor.
    const own = removeRow(list, editing)!;
    assert.equal(refAfterRemove(editing, own.removed), null);
  }
  assert.equal(refAfterRemove(null, { row: { id: "k" }, index: 0 }), null);
  // Extra editor fields (the GPA draft) survive.
  const draft = { key: "k2", grade: "A" };
  assert.equal(refAfterRemove(draft, { row: { id: "k" }, index: 0 }), draft);
});

test("today's agenda marks the next class by row, not by id", () => {
  const src = readFileSync(
    join(import.meta.dirname, "..", "components", "home-dashboard.tsx"),
    "utf8",
  );
  assert.ok(!src.includes("next?.id === row.id"));
  assert.ok(src.includes('className={next === row ? "current" : ""}'));
});

test(".ics URL lines are valid RFC 5545 URIs: no TEXT escaping, no injected lines, folded", () => {
  assert.equal(icsUri("https://example.com/a?b=1,2;c"), "https://example.com/a?b=1,2;c");
  assert.equal(icsUri("https://example.com/a b"), "https://example.com/a%20b");
  assert.equal(icsUri("https://example.com/\r\nATTENDEE:x"), "https://example.com/ATTENDEE:x");
  assert.equal(icsUri("javascript:alert(1)"), null);
  assert.equal(icsUri("not a url"), null);
  const long = `https://example.com/${"x".repeat(200)}`;
  const text = buildIcs(
    [
      { id: "a", ymd: "2026-10-24", title: "T, ok; \\ \nnext", detail: "d,e", url: long },
      { id: "b", ymd: "2026-10-24", title: "Bad", url: "https://bad.example.com/\nEND:VCALENDAR" },
      { id: "c", ymd: "2026-10-24", title: "Bad", url: "data:text/html,hi" },
    ],
    new Date("2026-10-24T00:00:00Z"),
  );
  const physical = text.split("\r\n");
  assert.ok(physical.every((line) => new TextEncoder().encode(line).length <= 75));
  assert.ok(!/\r(?!\n)|(?<!\r)\n/.test(text), "only CRLF line breaks");
  const unfolded = text.replace(/\r\n /g, "");
  assert.ok(unfolded.includes(`URL:${long}\r\n`));
  assert.ok(unfolded.includes("SUMMARY:T\\, ok\\; \\\\ \\nnext\r\n"));
  assert.ok(unfolded.includes("DESCRIPTION:d\\,e\r\n"));
  assert.equal(unfolded.match(/^END:VCALENDAR$/gm)?.length, 1);
  assert.ok(!unfolded.includes("data:text"));
  assert.equal(unfolded.match(/^URL:/gm)?.length, 2);
});

test("4J early release only shows on Wednesdays with school", () => {
  const wed = (ymd: string) => fourJEarlyReleaseToday({ ymd, weekday: 3 }, "high");
  assert.equal(wed("2026-11-04"), true);
  for (const ymd of [
    "2026-11-11",
    "2026-11-25",
    "2026-12-23",
    "2026-12-30",
    "2027-03-24",
    "2027-07-07",
    "2026-09-02",
  ]) {
    assert.equal(wed(ymd), false, ymd);
  }
  // June 16, 2027 is the last-day half day, not a regular Wednesday early release.
  assert.equal(wed("2027-06-16"), false);
  for (const level of ["elem", "mid", "high"] as const) {
    const lastDay = { ymd: "2027-06-16", weekday: 3 };
    assert.equal(fourJHalfDayToday(lastDay, level), true, level);
    assert.deepEqual(fourJBellLine(level, lastDay), halfDayLine(), level);
    assert.ok(!/2:30|2:35|1:10|1:45/.test(fourJBellLine(level, lastDay).en ?? ""), level);
  }
  assert.equal(fourJHalfDayToday({ ymd: "2026-11-04", weekday: 3 }, "high"), false);
  assert.equal(fourJEarlyReleaseToday({ ymd: "2026-11-05", weekday: 4 }, "high"), false);
  assert.equal(isFourJSchoolDay("2027-06-11", 5, "elem"), false);
  assert.equal(isFourJSchoolDay("2027-06-11", 5, "mid"), true);
  // Every stored 4J no-school row is also a non-school day in the structured list.
  for (const level of ["elem", "mid", "high"] as const) {
    for (const item of deadlinesFor(level)) {
      if (
        !/^k-(oct9|midterm|veterans|conf|winter|mlk|semester|transition|presidents|spring|apr|memorial|jun-grading|elem-grading)$/.test(
          item.id,
        )
      )
        continue;
      const weekday = new Date(`${item.ymd}T12:00:00Z`).getUTCDay();
      assert.equal(isFourJSchoolDay(item.ymd, weekday, level), false, `${level} ${item.id}`);
    }
  }
});

test("GPA chart y-axis ticks are round and cover the tallest bar", () => {
  assert.deepEqual(chartTicks(0), [0, 1]);
  assert.deepEqual(chartTicks(4), [0, 1, 2, 3, 4]);
  assert.deepEqual(chartTicks(12), [0, 5, 10, 15]);
  assert.deepEqual(chartTicks(7.5), [0, 2, 4, 6, 8]);
  for (const max of [1, 3, 9, 17, 48, 120]) {
    const ticks = chartTicks(max);
    assert.ok(ticks.at(-1)! >= max, String(max));
    assert.ok(ticks.length >= 2 && ticks.length <= 6, String(max));
  }
});

test("robots.txt, sitemap and canonical links agree on the public pages", async () => {
  const { SITE_ORIGIN, SITE_PAGES } = await import("./site.ts");
  const repo = join(import.meta.dirname, "../..");
  const sitemap = readFileSync(join(repo, "public/sitemap.xml"), "utf8");
  const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.deepEqual(
    locs,
    SITE_PAGES.map((path) => `${SITE_ORIGIN}${path}`),
  );
  const robots = readFileSync(join(repo, "public/robots.txt"), "utf8");
  assert.match(robots, new RegExp(`Sitemap: ${SITE_ORIGIN}/sitemap\\.xml`));
  const routes: Record<string, string> = {
    "/": "index.tsx",
    "/guide": "guide.tsx",
    "/campus": "campus.tsx",
    "/town": "town.tsx",
    "/gpa": "gpa.tsx",
  };
  for (const path of SITE_PAGES) {
    const src = readFileSync(join(repo, "src/routes", routes[path]), "utf8");
    assert.ok(src.includes(`canonicalLink("${path}")`), path);
  }
  const channel = readFileSync(join(repo, "src/routes/$channel.tsx"), "utf8");
  assert.ok(channel.includes('canonicalLink("/")'), "channel entries canonicalize to home");
});

test("saved desks and backups share one top-level reader (audit: silent reset)", async () => {
  const { parsePersistedDesk } = await import("./desk-backup.ts");
  const good = sampleState();
  assert.ok(parsePersistedDesk(good, "stored"));
  assert.ok(parsePersistedDesk(good, "backup"));
  for (const [field, bad] of [
    ["lang", "klingon"],
    ["lang", 3],
    ["langSet", "yes"],
    ["level", "college"],
    ["levelSet", 1],
    ["earlyStart", "true"],
    ["district", "atlantis"],
    ["district", 4],
  ] as const) {
    const broken = { ...sampleState(), [field]: bad };
    assert.equal(parsePersistedDesk(broken, "stored"), null, `stored ${field}`);
    assert.equal(parsePersistedDesk(broken, "backup"), null, `backup ${field}`);
  }
  // Older saves simply lack newer fields: the loader fills defaults, a backup must have them.
  for (const field of ["lang", "langSet", "level", "levelSet", "earlyStart", "district"]) {
    const older: Record<string, unknown> = { ...sampleState() };
    delete older[field];
    assert.ok(parsePersistedDesk(older, "stored"), `stored without ${field}`);
    assert.equal(parsePersistedDesk(older, "backup"), null, `backup without ${field}`);
  }
  // `district: null` is "none picked", valid in both.
  assert.ok(parsePersistedDesk({ ...sampleState(), district: null }, "backup"));
  // The legacy single-bucket save still loads.
  const legacy = parsePersistedDesk({ notes: [{ id: "n", text: "old", done: false }] }, "stored");
  assert.equal(legacy?.buckets.uni.notes[0].text, "old");
});

test("backup picks: only the latest file fills the confirmation (audit: read race)", async () => {
  const { createLatestFileRead } = await import("./latest-file-read.ts");
  type TextReader = import("./latest-file-read.ts").TextReader;
  type Fake = {
    result: string | null;
    onload: (() => void) | null;
    onerror: (() => void) | null;
    aborted: boolean;
    readAsText: () => void;
    abort: () => void;
  };
  const readers: Fake[] = [];
  const read = createLatestFileRead(() => {
    const reader: Fake = {
      result: null,
      onload: null,
      onerror: null,
      aborted: false,
      readAsText() {},
      abort() {
        reader.aborted = true;
      },
    };
    readers.push(reader);
    return reader as unknown as TextReader;
  });
  const shown: string[] = [];
  const blob = new Blob([""]);
  read.read(blob, (outcome) => shown.push(outcome.ok ? outcome.text : "error"));
  read.read(blob, (outcome) => shown.push(outcome.ok ? outcome.text : "error"));
  assert.equal(readers[0].aborted, true, "picking again aborts the earlier read");
  // The big first file finishes after the second one: it must not replace it.
  readers[1].result = "B (picked last)";
  readers[1].onload!();
  readers[0].result = "A (picked first, slower)";
  readers[0].onload!();
  readers[0].onerror!();
  assert.deepEqual(shown, ["B (picked last)"]);
  // A refused pick (too large) cancels whatever was still being read.
  read.read(blob, (outcome) => shown.push(outcome.ok ? outcome.text : "error"));
  read.cancel();
  readers[2].result = "late";
  readers[2].onload!();
  assert.deepEqual(shown, ["B (picked last)"]);

  const ui = readFileSync(join(import.meta.dirname, "../components/desk-backup.tsx"), "utf8");
  assert.match(ui, /disabled=\{!hydrated \|\| reading\}/, "Import is disabled while reading");
  assert.match(ui, /importFileName", \{ name: pending\.fileName \}/, "confirm shows the file");
});

test("an open weather card refreshes after the 15-minute cache, and on return to the tab", async () => {
  const { watchForecastAge, forecastIsStale } = await import("./forecast-age.ts");
  const TTL = 15 * 60 * 1000;
  let now = 1_000_000;
  let visible = true;
  const timers: { run: () => void; ms: number }[] = [];
  const wakes: (() => void)[] = [];
  let stale = 0;
  const stop = watchForecastAge(now, TTL, () => stale++, {
    now: () => now,
    setTimer: (run, ms) => timers.push({ run, ms }),
    clearTimer: () => {},
    visible: () => visible,
    onWake: (run) => {
      wakes.push(run);
      return () => wakes.splice(wakes.indexOf(run), 1);
    },
  });
  assert.equal(timers.length, 1);
  assert.ok(timers[0].ms >= TTL && timers[0].ms < TTL + 1000, "timer for the remaining TTL");
  // Focus inside the window: still fresh, no request.
  now += 5 * 60 * 1000;
  wakes.forEach((wake) => wake());
  assert.equal(stale, 0);
  // The deadline passes while the tab is hidden: wait for the visitor.
  now += TTL;
  visible = false;
  timers[0].run();
  assert.equal(stale, 0);
  visible = true;
  wakes.forEach((wake) => wake());
  assert.equal(stale, 1, "coming back to the tab refreshes");
  timers[0].run();
  assert.equal(stale, 2, "a visible deadline refreshes too");
  stop();
  assert.equal(wakes.length, 0, "listeners are removed");
  assert.equal(forecastIsStale(10, 5, TTL), true, "a clock moved backwards counts as stale");

  const src = readFileSync(join(import.meta.dirname, "../components/weather.tsx"), "utf8");
  assert.match(src, /\}, \[attempt, refresh, gate\]\);/);
  assert.match(src, /watchForecastAge\(fetchedAt, WEATHER_CACHE_MS/);
});

test("2026-11-28 P2-03: one weather refresh per wake, and °C from the unrounded °F", async () => {
  const { createRefreshGate, fahrenheitToCelsius } = await import("./forecast-age.ts");
  const gate = createRefreshGate();
  let started = 0;
  const wake = () => {
    if (gate.open()) started++;
  };
  // focus + visibilitychange + the cache timer, all on one return to the tab.
  wake();
  wake();
  wake();
  assert.equal(started, 1);
  assert.equal(gate.pending, true);
  gate.close();
  wake();
  assert.equal(started, 2, "a later wake (e.g. after a failure) tries again");
  // 50.5 °F is 10.28 °C. Rounding to 51 °F first used to show 11 °C.
  assert.equal(fahrenheitToCelsius(50.5), 10);
  assert.equal(fahrenheitToCelsius(32), 0);
  assert.equal(fahrenheitToCelsius(-40), -40);
  const ui = readFileSync(join(import.meta.dirname, "../components/weather.tsx"), "utf8");
  assert.doesNotMatch(ui, /Math\.round\(\(\((hi|lo) - 32\)/, "daily highs/lows convert unrounded");
  assert.match(ui, /if \(gate\.open\(\)\) setRefresh/);
});

test("2026-11-28 P2-04: the GPA chart tooltip stays inside the chart", async () => {
  const { tooltipLeft } = await import("./chart-ticks.ts");
  assert.equal(tooltipLeft(200, 100, 400), 150, "centred over the bar");
  assert.equal(tooltipLeft(20, 100, 400), 0, "not past the left edge");
  assert.equal(tooltipLeft(390, 100, 400), 300, "not past the right edge");
  assert.equal(tooltipLeft(100, 300, 200), 0, "wider than the chart: pinned left");
  const ui = readFileSync(join(import.meta.dirname, "../components/gpa-chart.tsx"), "utf8");
  assert.doesNotMatch(ui, /role="img"\s+aria-label=\{summary\}/, "no focusable bars inside an img");
  assert.match(ui, /role="group"/);
  assert.match(ui, /tabIndex=\{0\}\s+role="img"/);
});

test("2026-11-28 P2-09: one DeskBackup is mounted once the layout is known", async () => {
  const { backupSlots, COMPACT_QUERY } = await import("./compact-layout.ts");
  assert.deepEqual(backupSlots(null), { sidebar: true, footer: true }, "SSR/hydration: CSS picks");
  assert.deepEqual(backupSlots(false), { sidebar: true, footer: false }, "desktop: sidebar only");
  assert.deepEqual(backupSlots(true), { sidebar: false, footer: true }, "phone: footer only");
  const css = readFileSync(join(import.meta.dirname, "../styles.css"), "utf8");
  const width = COMPACT_QUERY.match(/max-width: (\d+)px/)?.[1];
  // The compact copy is shown, and the sidebar hidden, at exactly this breakpoint.
  const block = css.slice(css.indexOf(`@media (max-width: ${width}px)`));
  assert.match(
    block.slice(0, block.indexOf("\n}\n")),
    /\.desk-backup-compact \{\s*display: inline-flex;/,
  );
  const shell = readFileSync(join(import.meta.dirname, "../components/shell.tsx"), "utf8");
  assert.match(shell, /\{slots\.sidebar && <DeskBackup \/>\}/);
  assert.match(shell, /\{slots\.footer && <DeskBackup compact \/>\}/);
});
