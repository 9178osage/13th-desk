import { Suspense, useMemo, useState, type FormEvent } from "react";
import { LoadBoundary } from "@/components/load-boundary";
import { useRetryableLazy } from "@/lib/retryable-lazy";
import { canonicalLink } from "@/lib/site";
import { createFileRoute } from "@tanstack/react-router";
import * as AlertDialog from "@radix-ui/react-alert-dialog";
import { Button, Card, EmptyState, Input, SectionHeader, Stat } from "@/components/ui";
import {
  LETTERS,
  combinedGpa,
  targetGpaEstimate,
  creditChoices,
  defaultCredits,
  formatCredits,
  formatGpa,
  listGpa,
  parseCredits,
  parseGpaInput,
  pointsTenths,
  type GpaFigure,
  type GpaInput,
  targetOutlook,
} from "@/lib/gpa";
import type { Level } from "@/lib/levels";
import { refAfterRemove, rowAt, type RemovedRow } from "@/lib/row-ref";
import type { GradeRow } from "@/lib/store";
import { useDesk, useLang } from "@/lib/store";
import { useDeskReplaced } from "@/lib/desk-replaced";
import { deskText as c, type DeskCopyKey } from "@/lib/desk-copy";
import { tr, type Copy, type Lang } from "@/lib/text";

// The chart only downloads once there is something to chart.
const loadGpaChart = () => import("@/components/gpa-chart");

export const Route = createFileRoute("/gpa")({
  head: () => ({
    meta: [
      { title: "GPA · Eugene Desk" },
      {
        name: "description",
        content:
          "Free GPA calculator for UO, Lane Community College, and Oregon high school grades — add classes, combine with your current GPA, and try a target.",
      },
    ],
    links: [canonicalLink("/gpa")],
  }),
  component: GpaPage,
});

const INTRO: Record<Level, Copy> = {
  uni: {
    en: "Estimate your GPA using UO and Lane's scale: total grade points divided by GPA credits. A+ is worth 4.3. Pass/No Pass courses are excluded; F counts as 0. Your transcript is the official record.",
    zh: "适用于俄勒冈大学和莱恩社区学院：GPA = 总成绩点数 ÷ 计入 GPA 的总学分，A+ 计 4.3。P/NP 等非字母评分不计入，但 F 计 0 分。结果仅供估算，正式成绩以学校成绩单为准。",
    es: "Estima tu GPA según la escala de UO y Lane: puntos totales divididos entre créditos que cuentan para GPA. A+ vale 4.3. Pass/No Pass se excluyen; F cuenta como 0. El resultado oficial es el de tu expediente.",
    ko: "UO와 Lane의 기준으로 총 성적점을 GPA 반영 학점으로 나누어 계산해요. A+는 4.3점이며, Pass/No Pass는 제외하고 F는 0점으로 반영해요. 계산값은 참고용이며 공식 성적은 성적표를 확인하세요.",
    vi: "Ước tính GPA theo thang điểm của UO và Lane: tổng điểm chia cho số tín chỉ tính GPA. A+ được 4.3; môn Pass/No Pass không tính, F tính 0 điểm. Kết quả chính thức nằm trên bảng điểm.",
    ja: "UOとLaneの基準で、総成績点をGPA対象の単位数で割って計算します。A+は4.3、Pass/No Passは対象外、Fは0点です。計算結果は目安です。正式な成績は成績表をご確認ください。",
  },
  high: {
    en: "Estimate unweighted and weighted GPA using Eugene 4J's scale: A=4, B=3, C=2, D=1, F=0, with no adjustment for plus/minus. Only AP, IB, and College Now receive extra weight, not Honors. Check your transcript for both official GPAs.",
    zh: "按尤金 4J 标准估算普通与加权 GPA：A=4、B=3、C=2、D=1、F=0，加减号不改变点数。仅 AP、IB 和 College Now 课程加权，Honors 不加权。两种正式 GPA 均以成绩单为准。",
    es: "Estima el GPA sin ponderar y ponderado según 4J de Eugene: A=4, B=3, C=2, D=1, F=0, sin ajustes por +/−. Solo AP, IB y College Now reciben ponderación adicional; Honors no. Consulta ambos GPA oficiales en tu expediente.",
    ko: "유진 4J 기준으로 비가중·가중 GPA를 추정해요. A=4, B=3, C=2, D=1, F=0이며 +/−는 점수에 영향을 주지 않아요. AP, IB, College Now만 가중하고 Honors는 가중하지 않아요. 두 공식 GPA는 성적표를 확인하세요.",
    vi: "Ước tính GPA thường và có trọng số theo chuẩn 4J Eugene: A=4, B=3, C=2, D=1, F=0; dấu +/− không đổi điểm. Chỉ AP, IB và College Now được cộng trọng số, Honors thì không. Xem cả hai GPA chính thức trên bảng điểm.",
    ja: "ユージン4Jの基準で非加重・加重GPAを試算します。A=4、B=3、C=2、D=1、F=0で、+／−による点数の差はありません。加重対象はAP・IB・College Nowのみで、Honorsは対象外です。正式な両GPAは成績表をご確認ください。",
  },
  mid: {
    en: "Middle schools do not always report a GPA. This calculator estimates it using A=4, B=3, C=2, D=1, F=0, with no adjustment for plus/minus. Check your school's report card for official results.",
    zh: "初中成绩单不一定列出 GPA。这里按 A=4、B=3、C=2、D=1、F=0 估算，加减号不改变点数。正式成绩请以学校成绩单为准。",
    es: "No todas las escuelas intermedias incluyen un GPA. Aquí se estima con A=4, B=3, C=2, D=1, F=0, sin ajustes por +/−. Consulta las notas oficiales en tu boleta.",
    ko: "중학교 성적표에는 GPA가 없을 수 있어요. 여기서는 A=4, B=3, C=2, D=1, F=0으로 추정하며 +/−는 반영하지 않아요. 공식 성적은 학교 성적표를 확인하세요.",
    vi: "Học bạ cấp hai không phải lúc nào cũng có GPA. Công cụ này ước tính với A=4, B=3, C=2, D=1, F=0; dấu +/− không đổi điểm. Kết quả chính thức theo học bạ của trường.",
    ja: "中学校の成績表にはGPAが記載されない場合があります。ここではA=4、B=3、C=2、D=1、F=0で試算し、+／−は反映しません。正式な成績は学校の成績表をご確認ください。",
  },
  elem: {
    en: "Elementary schools usually do not use GPA. This is a personal estimate using A=4, B=3, C=2, D=1, F=0, not your school's grading formula.",
    zh: "小学通常不使用 GPA。这里按 A=4、B=3、C=2、D=1、F=0 提供个人估算，不代表学校的评分方式。",
    es: "Las escuelas primarias no suelen usar GPA. Esta es una estimación personal con A=4, B=3, C=2, D=1, F=0, no la fórmula de evaluación de tu escuela.",
    ko: "초등학교는 보통 GPA를 사용하지 않아요. A=4, B=3, C=2, D=1, F=0으로 계산한 개인 참고값이며, 학교의 평가 방식과는 달라요.",
    vi: "Trường tiểu học thường không dùng GPA. Đây là ước tính cá nhân với A=4, B=3, C=2, D=1, F=0, không phải cách đánh giá của trường.",
    ja: "小学校では通常GPAを使いません。ここではA=4、B=3、C=2、D=1、F=0で個人用の目安を計算します。学校の評価方法を示すものではありません。",
  },
};

function toInput(row: GradeRow): GpaInput {
  return { grade: row.grade, credits: row.credits, boost: row.boost };
}

function GpaPage() {
  const lang = useLang();
  const [GpaChart, retryChart] = useRetryableLazy(loadGpaChart);
  const level = useDesk((state) => state.level);
  const grades = useDesk((state) => state.buckets[state.level].grades);
  const priorGpa = useDesk((state) => state.buckets[state.level].priorGpa);
  const priorWeighted = useDesk((state) => state.buckets[state.level].priorWeighted);
  const priorCredits = useDesk((state) => state.buckets[state.level].priorCredits);
  const addGrade = useDesk((state) => state.addGrade);
  const removeGrade = useDesk((state) => state.removeGrade);
  const restoreGrade = useDesk((state) => state.restoreGrade);
  const updateGrade = useDesk((state) => state.updateGrade);
  const hydrated = useDesk((state) => state.hydrated);
  const clearGrades = useDesk((state) => state.clearGrades);
  const setGpaPrior = useDesk((state) => state.setGpaPrior);

  const [title, setTitle] = useState("");
  const [credits, setCredits] = useState(defaultCredits(level));
  const [grade, setGrade] = useState<(typeof LETTERS)[number]>("A");
  const [boost, setBoost] = useState(false);
  const [error, setError] = useState<Copy | null>(null);
  const [target, setTarget] = useState("3.50");
  const [whatIfCredits, setWhatIfCredits] = useState(defaultCredits(level));
  const [editing, setEditing] = useState<GradeDraft | null>(null);
  const [message, setMessage] = useState<DeskCopyKey | null>(null);
  const [deleted, setDeleted] = useState<{ removed: RemovedRow<GradeRow>; level: Level } | null>(
    null,
  );

  // An import (this tab or another) replaces the rows this undo/editor belong to.
  useDeskReplaced(() => {
    setEditing(null);
    setMessage(null);
    setDeleted(null);
  });

  // Another tab's save keeps the editor open unless the class it edits is gone.
  if (editing && !rowAt(grades, editing)) setEditing(null);

  // A level switch resets the form to that level's defaults. Adjusted during render
  // (React's "storing information from previous renders"), not in an effect.
  const [formLevel, setFormLevel] = useState(level);
  if (formLevel !== level) {
    setFormLevel(level);
    setCredits(defaultCredits(level));
    setWhatIfCredits(defaultCredits(level));
    setBoost(false);
    setError(null);
    setEditing(null);
    setMessage(null);
    setDeleted(null);
  }

  function startEdit(row: GradeRow) {
    setEditing({
      key: row.id,
      grade: row.grade,
      credits: String(row.credits),
      boost: row.boost,
    });
    setMessage(null);
    // The undo key belongs to an earlier delete, not to this edit.
    setDeleted(null);
  }

  function saveEdit(event: FormEvent) {
    event.preventDefault();
    if (!editing) return;
    const saved = updateGrade(
      { key: editing.key },
      {
        grade: editing.grade,
        credits: Number(editing.credits),
        boost: editing.boost,
      },
    );
    setEditing(null);
    setMessage(saved ? "gradeSaved" : "gradeGone");
    setDeleted(null);
  }

  function remove(row: GradeRow) {
    const removed = removeGrade({ key: row.id });
    if (!removed) return;
    setEditing((current) => refAfterRemove(current, removed));
    setDeleted({ removed, level });
    setMessage("deleted");
  }

  const choices = creditChoices(level);
  const rows = grades.map(toInput);
  const plain = listGpa(level, rows, false);
  const weighted = level === "high" ? listGpa(level, rows, true) : null;
  const priorCreditH = parseCredits(priorCredits, 40000);
  const priorGpaH = parseGpaInput(priorGpa, level === "uni" ? 430 : 400);
  const priorWeightedH = parseGpaInput(priorWeighted);
  const priorTouched =
    priorGpa.trim() !== "" ||
    priorCredits.trim() !== "" ||
    (level === "high" && priorWeighted.trim() !== "");
  const stillTyping = [priorGpa, priorCredits, level === "high" ? priorWeighted : ""].some((item) =>
    item.endsWith("."),
  );
  const priorBad =
    priorTouched &&
    !stillTyping &&
    (priorCreditH == null ||
      (priorGpa.trim() !== "" && priorGpaH == null) ||
      (level === "high" && priorWeighted.trim() !== "" && priorWeightedH == null) ||
      (level === "high" ? priorGpaH == null && priorWeightedH == null : priorGpaH == null));
  const combined =
    priorGpaH != null && priorCreditH != null
      ? combinedGpa(level, rows, false, priorGpaH, priorCreditH)
      : null;
  const combinedWeighted =
    level === "high" && priorWeightedH != null && priorCreditH != null
      ? combinedGpa(level, rows, true, priorWeightedH, priorCreditH)
      : null;

  const chartData = useMemo(() => {
    const buckets = new Map<string, number>();
    for (const row of grades) {
      const pts = pointsTenths(level, toInput(row), false) / 10;
      const key = pts.toFixed(1);
      buckets.set(key, (buckets.get(key) ?? 0) + row.credits);
    }
    return [...buckets.entries()]
      .map(([points, creditsSum]) => ({ points, credits: creditsSum }))
      .sort((a, b) => Number(a.points) - Number(b.points));
  }, [grades, level]);

  const estimate = targetGpaEstimate(
    level,
    rows,
    { gpa: priorGpaH, weighted: priorWeightedH, credits: priorCreditH },
    target,
    whatIfCredits,
  );
  const { needed: whatIfHint, ceiling: whatIfCeiling, met: whatIfMet } = estimate;

  function submit(event: FormEvent) {
    event.preventDefault();
    // Implicit Enter submission can reach the handler even while the visible Add button
    // is disabled; never write a grade into a desk that has not loaded yet.
    if (!hydrated) return;
    if (!choices.includes(credits)) {
      setError({
        en: "Pick a credit value from the list.",
        zh: "请从列表中选择课程学分。",
        es: "Elige los créditos de la lista.",
        ko: "학점은 목록에서 고르세요.",
        vi: "Hãy chọn tín chỉ trong danh sách.",
        ja: "単位は一覧から選んでください。",
      });
      return;
    }
    if (grades.length >= 40) {
      setError({
        en: "40 classes is the limit. Put an older GPA in the box below instead.",
        zh: "最多添加 40 门课程。之前的成绩可在下方填写历史 GPA 和对应学分。",
        es: "El límite es 40 clases. El GPA anterior va en el recuadro de abajo.",
        ko: "수업은 40개가 한도예요. 예전 GPA는 아래 칸에 적어요.",
        vi: "Tối đa 40 môn. GPA cũ điền vào ô bên dưới.",
        ja: "授業は 40 個までです。それより前の GPA は下の欄へ。",
      });
      return;
    }
    addGrade({ title, credits: Number(credits), grade, boost: level === "high" && boost });
    setTitle("");
    setError(null);
    setMessage(null);
    setDeleted(null);
  }

  return (
    <div className="gpa-page flex flex-col gap-8">
      <header className="border-b border-ink/80 pb-4">
        <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-muted">GPA</p>
        <h1 className="mt-1 font-display text-4xl text-ink md:text-5xl">
          {tr(lang, {
            en: "GPA calculator",
            zh: "绩点计算",
            es: "Calculadora de GPA",
            ko: "GPA 계산",
            vi: "Tính GPA",
            ja: "GPA 計算",
          })}
        </h1>
        <p className="mt-3 max-w-xl text-ink">{tr(lang, INTRO[level])}</p>
        {level === "uni" && (
          <div className="mt-3 flex flex-wrap gap-x-4 text-sm text-moss">
            <a
              className="inline-flex min-h-11 items-center"
              href="https://registrar.uoregon.edu/grades-records/grading-system"
              target="_blank"
              rel="noopener noreferrer"
            >
              UO ·{" "}
              {tr(lang, {
                en: "Grading system",
                zh: "评分标准",
                es: "Sistema de calificación",
                ko: "성적 기준",
                vi: "Thang điểm",
                ja: "成績評価基準",
              })}{" "}
              ↗
            </a>
            <a
              className="inline-flex min-h-11 items-center"
              href="https://lanecc.smartcatalogiq.com/en/current/lcc-catalog/policies/student-affairs/grades-and-gpa/grade-point-average-gpa"
              target="_blank"
              rel="noopener noreferrer"
            >
              Lane · GPA ↗
            </a>
          </div>
        )}
      </header>

      {plain ? (
        <Result
          lang={lang}
          level={level}
          plain={plain}
          weighted={weighted}
          label={tr(lang, {
            en: "These classes",
            zh: "当前课程 GPA",
            es: "Estas clases",
            ko: "이 수업들",
            vi: "Những môn này",
            ja: "この授業",
          })}
        />
      ) : (
        <EmptyState
          className="gpa-empty-state"
          title={tr(lang, { en: "No classes yet", zh: "还没有添加课程" })}
          body={tr(lang, {
            en: "Add a class and the number shows up here.",
            zh: "添加课程、学分和成绩后，这里会显示计算结果。",
            es: "Agrega una y el número aparece aquí.",
            ko: "하나 더하면 숫자가 여기 나와요.",
            vi: "Thêm một môn, số sẽ hiện ở đây.",
            ja: "一つ足すと、ここに数字が出ます。",
          })}
        />
      )}

      {chartData.length > 0 ? (
        <Card>
          <SectionHeader
            className="mb-3"
            kicker={tr(lang, { en: "Visual", zh: "图示" })}
            title={tr(lang, { en: "Grade points by credit", zh: "绩点分布（按学分）" })}
          />
          <div className="h-56 w-full">
            {/* The chart is optional: if its code fails, only this card says so. */}
            <LoadBoundary lang={lang} onRetry={retryChart}>
              <Suspense fallback={null}>
                <GpaChart data={chartData} lang={lang} />
              </Suspense>
            </LoadBoundary>
          </div>
        </Card>
      ) : null}

      {(plain || combined || combinedWeighted) && (
        <Card>
          <SectionHeader
            className="mb-3"
            kicker={tr(lang, { en: "What if", zh: "假如" })}
            title={tr(lang, { en: "Target GPA", zh: "目标 GPA" })}
          />
          {level === "high" && (
            <p className="mb-3 text-sm text-muted">
              {estimate.weighted && priorWeightedH != null && priorCreditH == null
                ? tr(lang, {
                    en: "Estimate uses weighted GPA (0–5). Add the credits behind your prior weighted GPA to count it.",
                    zh: "按加权 GPA（0–5）估算。填写历史加权 GPA 对应的学分后，才会计入。",
                    es: "Estimación con GPA ponderado (0–5). Añade los créditos de tu GPA ponderado previo para incluirlo.",
                    ko: "가중 GPA(0–5)로 계산해요. 이전 가중 GPA에 해당하는 학점을 적으면 반영돼요.",
                    vi: "Ước tính theo GPA có hệ số (0–5). Hãy điền tín chỉ của GPA có hệ số trước đây để tính vào.",
                    ja: "加重GPA（0–5）で計算します。過去の加重GPAに対応する単位を入力すると反映されます。",
                  })
                : estimate.weighted
                  ? tr(lang, {
                      en: "Estimate uses weighted GPA (0–5), including your prior weighted GPA and credits.",
                      zh: "按加权 GPA（0–5）估算，包含已填的历史加权 GPA 和学分。",
                      es: "Estimación con GPA ponderado (0–5), incluidos el GPA previo y sus créditos.",
                      ko: "이전 가중 GPA와 학점을 포함해 가중 GPA(0–5)로 계산해요.",
                      vi: "Ước tính theo GPA có hệ số (0–5), gồm GPA và tín chỉ trước đây.",
                      ja: "過去の加重GPAと単位を含め、加重GPA（0–5）で計算します。",
                    })
                  : tr(lang, {
                      en: "Estimate uses unweighted GPA (0–4). Prior weighted GPA is not mixed into this scale.",
                      zh: "按未加权 GPA（0–4）估算，不混用历史加权 GPA。",
                      es: "Estimación con GPA no ponderado (0–4), sin mezclar el GPA ponderado previo.",
                      ko: "비가중 GPA(0–4)로 계산하며 이전 가중 GPA를 섞지 않아요.",
                      vi: "Ước tính theo GPA không hệ số (0–4), không trộn GPA có hệ số trước đây.",
                      ja: "非加重GPA（0–4）で計算し、過去の加重GPAは混在させません。",
                    })}
            </p>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm font-medium text-ink">
              {tr(lang, { en: "Target GPA", zh: "目标 GPA" })}
              <Input
                inputMode="decimal"
                value={target}
                onChange={(e) => setTarget(e.target.value)}
                className="mt-1 tabular-nums"
                placeholder="3.50"
              />
            </label>
            <label className="block text-sm font-medium text-ink">
              {tr(lang, { en: "Next credits", zh: "后续课程学分" })}
              <select
                value={choices.includes(whatIfCredits) ? whatIfCredits : choices[0]}
                onChange={(e) => setWhatIfCredits(e.target.value)}
                className="mt-1 min-h-11 w-full rounded-md border border-line bg-card px-3 font-normal shadow-sm"
              >
                {choices.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {whatIfMet && whatIfHint != null ? (
            <div className="mt-3 text-sm text-ink" role="status">
              <p>
                {tr(lang, {
                  en: "Your current GPA already meets or beats that target.",
                  zh: "当前累计绩点已达到或超过该目标。",
                  es: "Tu GPA actual ya alcanza o supera ese objetivo.",
                  ko: "현재 누적 GPA가 이미 목표에 도달했거나 넘었어요.",
                  vi: "GPA tích lũy hiện tại đã đạt hoặc vượt mục tiêu này.",
                  ja: "現在の累積GPAはすでに目標に達しているか、上回っています。",
                })}
              </p>
              {targetOutlook(estimate) === "keep-any" ? (
                <p className="mt-1">
                  {tr(lang, {
                    en: "Even the lowest grades on the next credits would keep you at or above it.",
                    zh: "后续学分即使拿到最低成绩，累计绩点也不会低于目标。",
                    es: "Aunque saques las notas más bajas en los próximos créditos, seguirías en el objetivo o por encima.",
                    ko: "다음 학점에서 가장 낮은 성적을 받아도 목표 이상을 유지해요.",
                    vi: "Dù các tín chỉ sắp tới bị điểm thấp nhất, bạn vẫn giữ được mức mục tiêu trở lên.",
                    ja: "今後の単位が最低評点でも、目標以上を保てます。",
                  })}
                </p>
              ) : (
                <p className="mt-1">
                  {tr(lang, {
                    en: "To stay at or above it after the next credits, you’d need at least about",
                    zh: "若要修完后续学分后仍不低于目标，这些学分的平均绩点至少需要约",
                    es: "Para mantenerte en el objetivo o por encima tras los próximos créditos, necesitarías al menos unos",
                    ko: "다음 학점을 들은 뒤에도 목표 이상을 유지하려면 그 학점에서 최소 약",
                    vi: "Để vẫn đạt mục tiêu trở lên sau các tín chỉ sắp tới, bạn cần ít nhất khoảng",
                    ja: "今後の単位を終えても目標以上を保つには、その単位で少なくとも約",
                  })}{" "}
                  <span className="font-display text-xl text-moss tabular-nums">
                    {whatIfHint.toFixed(2)}
                  </span>{" "}
                  {tr(lang, { en: "GPA on those credits (estimate).", zh: "（估算）。" })}
                </p>
              )}
            </div>
          ) : whatIfHint != null ? (
            <p className="mt-3 text-sm text-ink" role="status">
              {tr(lang, {
                en: "To land near that target on the next credits, you’d need about",
                zh: "若要达到目标，后续课程的平均绩点需要约为",
              })}{" "}
              <span className="font-display text-xl text-moss tabular-nums">
                {whatIfHint.toFixed(2)}
              </span>{" "}
              {tr(lang, { en: "GPA on those credits (estimate).", zh: "（估算）。" })}
              {whatIfHint > whatIfCeiling && (
                <>
                  {" "}
                  <strong className="font-medium text-ink">
                    {tr(lang, {
                      en: "That is above the highest grade a single class can earn. Add more future credits or lower the target.",
                      zh: "已超过单科最高绩点上限，建议增加后续修读学分或调低目标。",
                      es: "Supera la nota máxima que da una sola clase. Suma más créditos futuros o baja el objetivo.",
                      ko: "한 과목에서 받을 수 있는 최고 평점을 넘어요. 앞으로 이수할 학점을 늘리거나 목표를 낮춰 보세요.",
                      vi: "Con số này vượt điểm tối đa của một môn. Hãy tăng số tín chỉ sắp tới hoặc hạ mục tiêu.",
                      ja: "1科目で取れる最高評点を超えています。今後の単位を増やすか、目標を下げてください。",
                    })}
                  </strong>
                </>
              )}
            </p>
          ) : (
            <p className="mt-3 text-sm text-muted">
              {tr(lang, {
                en: "Enter a target within your school level’s GPA scale and the number of future credits.",
                zh: "请填写当前学段范围内的目标 GPA 和后续学分，查看所需成绩。",
                es: "Introduce un objetivo dentro de la escala de tu nivel y los créditos futuros.",
                ko: "학교 단계의 GPA 범위 안에서 목표와 앞으로 이수할 학점을 입력하세요.",
                vi: "Nhập GPA mục tiêu trong thang điểm của bậc học và số tín chỉ sắp tới.",
                ja: "学校区分のGPA範囲内で目標値と今後の単位数を入力してください。",
              })}
            </p>
          )}
        </Card>
      )}

      <form onSubmit={submit}>
        <SectionHeader className="mb-3" title={tr(lang, { en: "Add a class", zh: "添加课程" })} />
        <div className="grid grid-cols-2 gap-3">
          <label className="col-span-2 block text-sm font-medium text-ink">
            {tr(lang, {
              en: "Class name (optional)",
              zh: "课程名称（选填）",
              es: "Nombre de la clase, opcional",
              ko: "수업 이름, 비워도 돼요",
              vi: "Tên môn, có thể bỏ trống",
              ja: "授業名、空でもいいです",
            })}
            <Input
              value={title}
              maxLength={80}
              onChange={(event) => setTitle(event.target.value)}
              className="mt-1 font-normal"
            />
          </label>
          {level === "elem" ? (
            <p className="col-span-2 text-sm text-muted">
              {tr(lang, {
                en: "Each class counts as 1.",
                zh: "每门课按 1 个学分算。",
                es: "Cada clase cuenta como 1.",
                ko: "수업 하나당 학점 1로 계산해요.",
                vi: "Mỗi môn tính 1 tín chỉ.",
                ja: "授業ひとつを 1 単位として計算します。",
              })}
            </p>
          ) : (
            <label className="block text-sm font-medium text-ink">
              {tr(lang, {
                en: "Credits",
                zh: "学分",
                es: "Créditos",
                ko: "학점",
                vi: "Tín chỉ",
                ja: "単位",
              })}
              <select
                value={choices.includes(credits) ? credits : choices[0]}
                onChange={(event) => setCredits(event.target.value)}
                className="mt-1 min-h-11 w-full rounded-md border border-line bg-card px-3 font-normal shadow-sm"
              >
                {choices.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
              <span className="mt-1 block font-normal text-muted">
                {level === "uni"
                  ? tr(lang, {
                      en: "A class is often 4 credits.",
                      zh: "一门课常见是 4 个学分。",
                    })
                  : tr(lang, {
                      en: "One semester of a class is usually 0.5.",
                      zh: "一个学期一门课通常是 0.5。",
                    })}
              </span>
            </label>
          )}
          <label
            className={`block text-sm font-medium text-ink${level === "elem" ? " col-span-2" : ""}`}
          >
            {tr(lang, { en: "Grade", zh: "成绩", es: "Nota", ko: "성적", vi: "Điểm", ja: "成績" })}
            <select
              value={grade}
              onChange={(event) => {
                const next = event.target.value;
                if (LETTERS.includes(next as (typeof LETTERS)[number])) {
                  setGrade(next as (typeof LETTERS)[number]);
                }
              }}
              className="mt-1 min-h-11 w-full rounded-md border border-line bg-card px-3 font-normal shadow-sm"
            >
              {LETTERS.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>
        </div>
        {level === "high" ? (
          <button
            type="button"
            aria-pressed={boost}
            onClick={() => setBoost((on) => !on)}
            className="mt-3 min-h-11 rounded-md border border-line bg-card px-3 text-left text-sm text-ink shadow-sm"
          >
            {boost
              ? tr(lang, {
                  en: "Counted as AP, IB, or College Now. Tap to turn off.",
                  zh: "已按 AP、IB 或 College Now 课程加权，点击取消。",
                })
              : tr(lang, {
                  en: "This is AP, IB, or College Now",
                  zh: "这是一门 AP、IB 或 College Now 课程",
                })}
          </button>
        ) : null}
        {error ? (
          <p role="alert" className="mt-3 text-sm text-ink">
            {tr(lang, error)}
          </p>
        ) : null}
        <div className="mt-4 flex flex-wrap gap-2">
          <Button type="submit" disabled={!hydrated} className="gpa-add-submit">
            {tr(lang, { en: "Add", zh: "添加", es: "Agregar", ko: "추가", vi: "Thêm", ja: "追加" })}
          </Button>
          {grades.length > 0 ? (
            // A cross-tab level change remounts this dialog closed: its copy and its
            // action describe the list that was on screen when it opened.
            <AlertDialog.Root key={level}>
              <AlertDialog.Trigger asChild>
                <Button variant="ghost" disabled={!hydrated}>
                  {tr(lang, {
                    en: "Clear list",
                    zh: "清空课程列表",
                    es: "Vaciar la lista",
                    ko: "목록 비우기",
                    vi: "Xóa danh sách",
                    ja: "一覧を消す",
                  })}
                </Button>
              </AlertDialog.Trigger>
              <AlertDialog.Portal>
                <AlertDialog.Overlay className="dialog-overlay" />
                <AlertDialog.Content className="dialog-content">
                  <AlertDialog.Title className="text-xl font-medium">
                    {tr(lang, {
                      en: "Clear these courses?",
                      zh: "清空当前课程？",
                      es: "¿Borrar estos cursos?",
                      ko: "이 과목을 모두 지울까요?",
                      vi: "Xóa các môn này?",
                      ja: "これらの科目を削除しますか？",
                    })}
                  </AlertDialog.Title>
                  <AlertDialog.Description className="mt-3 text-sm text-muted">
                    {tr(lang, {
                      en: "This removes the course list for this school level. Prior GPA and other levels are kept. This cannot be undone.",
                      zh: "将删除当前学段的课程列表，历史绩点和其他学段的数据不受影响。此操作无法撤销。",
                      es: "Se borrará la lista de este nivel. El GPA previo y los otros niveles se conservan. No se puede deshacer.",
                      ko: "이 학교 단계의 과목 목록을 삭제해요. 이전 GPA와 다른 단계는 유지돼요. 되돌릴 수 없어요.",
                      vi: "Xóa danh sách môn của bậc này. GPA trước đây và các bậc khác được giữ lại. Không thể hoàn tác.",
                      ja: "この学校区分の科目一覧を削除します。過去のGPAと他の区分は残ります。元に戻せません。",
                    })}
                  </AlertDialog.Description>
                  <div className="form-actions">
                    <AlertDialog.Cancel asChild>
                      <Button variant="quiet">
                        {tr(lang, {
                          en: "Cancel",
                          zh: "取消",
                          es: "Cancelar",
                          ko: "취소",
                          vi: "Hủy",
                          ja: "キャンセル",
                        })}
                      </Button>
                    </AlertDialog.Cancel>
                    <AlertDialog.Action asChild>
                      <Button
                        onClick={() => {
                          clearGrades();
                          setEditing(null);
                          setMessage(null);
                          setDeleted(null);
                        }}
                      >
                        {tr(lang, {
                          en: "Clear list",
                          zh: "确认清空",
                          es: "Borrar lista",
                          ko: "목록 삭제",
                          vi: "Xóa danh sách",
                          ja: "一覧を削除",
                        })}
                      </Button>
                    </AlertDialog.Action>
                  </div>
                </AlertDialog.Content>
              </AlertDialog.Portal>
            </AlertDialog.Root>
          ) : null}
        </div>
      </form>

      {grades.length > 0 || message || deleted ? (
        <div>
          {grades.length > 0 ? (
            <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-card shadow-paper">
              {grades.map((row) =>
                editing?.key === row.id ? (
                  <li key={row.id} className="px-4 py-3">
                    <GradeEditor
                      lang={lang}
                      level={level}
                      label={row.title || row.grade}
                      draft={editing}
                      onChange={setEditing}
                      onSubmit={saveEdit}
                      onCancel={() => setEditing(null)}
                    />
                  </li>
                ) : (
                  <li key={row.id} className="flex items-center gap-1 px-4 py-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium text-ink">{row.title || row.grade}</p>
                      <p className="text-sm text-muted">
                        {row.title ? `${row.grade} · ` : ""}
                        {formatCredits(Math.round(row.credits * 100))}{" "}
                        {tr(lang, {
                          en: "credits",
                          zh: "学分",
                          es: "créditos",
                          ko: "학점",
                          vi: "tín chỉ",
                          ja: "単位",
                        })}
                        {level === "high" && row.boost
                          ? ` · ${tr(lang, { en: "weighted", zh: "加权", es: "con peso", ko: "가중", vi: "có hệ số", ja: "加重" })}`
                          : ""}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={!hydrated}
                      aria-label={`${c(lang, "edit")}: ${row.title || row.grade}`}
                      onClick={() => startEdit(row)}
                      className="min-h-11 shrink-0 px-2 text-sm text-moss"
                    >
                      {c(lang, "edit")}
                    </button>
                    <button
                      type="button"
                      disabled={!hydrated}
                      aria-label={`${tr(lang, REMOVE)}: ${row.title || row.grade}`}
                      onClick={() => remove(row)}
                      className="min-h-11 shrink-0 px-2 text-sm text-muted"
                    >
                      {tr(lang, REMOVE)}
                    </button>
                  </li>
                ),
              )}
            </ul>
          ) : null}
          <div className="inline-feedback" role="status">
            {message && c(lang, message)}
            {/* Undo belongs to the "deleted" notice only, never beside another message. */}
            {deleted && message === "deleted" && (
              <button
                type="button"
                onClick={() => {
                  if (restoreGrade(deleted.removed, deleted.level)) {
                    // Refs are row keys: an open editor stays on its own row.
                    setDeleted(null);
                    setMessage("restored");
                  } else setMessage("undoFailed");
                }}
              >
                {c(lang, "undo")}
              </button>
            )}
          </div>
        </div>
      ) : null}

      <Card className="border-t-0">
        <SectionHeader
          className="mb-2"
          title={tr(lang, {
            en: "Already on your transcript",
            zh: "历史成绩",
            es: "Lo que ya está en el expediente",
            ko: "성적표에 이미 있는 것",
            vi: "Đã có trên bảng điểm",
            ja: "成績表にすでにある分",
          })}
        />
        <p className="mb-3 max-w-xl text-sm text-muted">
          {tr(lang, {
            en: "Optional. Fill both old GPA and old credits, and this list stacks on top.",
            zh: "选填。填写历史 GPA 和对应学分后，将与当前课程一起计算累计 GPA。",
            es: "Opcional. Llena el GPA viejo y los créditos viejos, y estas clases se suman.",
            ko: "안 써도 돼요. 예전 GPA와 예전 학점을 둘 다 쓰면, 위 수업이 그 위에 더해져요.",
            vi: "Không bắt buộc. Điền cả GPA cũ và tín chỉ cũ, những môn ở trên sẽ được cộng vào.",
            ja: "空でもいいです。前の GPA と前の単位を両方書くと、上の授業が足されます。",
          })}
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm font-medium text-ink">
            {level === "high"
              ? tr(lang, {
                  en: "Unweighted GPA",
                  zh: "未加权 GPA",
                  es: "GPA sin peso",
                  ko: "비가중 GPA",
                  vi: "GPA không hệ số",
                  ja: "加重なし GPA",
                })
              : tr(lang, {
                  en: "GPA already earned",
                  zh: "已有 GPA",
                  es: "GPA que ya tienes",
                  ko: "이미 있는 GPA",
                  vi: "GPA đã có",
                  ja: "すでにある GPA",
                })}
            <Input
              inputMode="decimal"
              value={priorGpa}
              disabled={!hydrated}
              onChange={(event) => setGpaPrior({ gpa: event.target.value })}
              placeholder="3.50"
              className="mt-1 tabular-nums"
            />
          </label>
          {level === "high" ? (
            <label className="block text-sm font-medium text-ink">
              {tr(lang, {
                en: "Weighted GPA",
                zh: "加权 GPA",
                es: "GPA con peso",
                ko: "가중 GPA",
                vi: "GPA có hệ số",
                ja: "加重 GPA",
              })}
              <Input
                inputMode="decimal"
                value={priorWeighted}
                disabled={!hydrated}
                onChange={(event) => setGpaPrior({ weighted: event.target.value })}
                placeholder="3.70"
                className="mt-1 tabular-nums"
              />
            </label>
          ) : null}
          <label className="block text-sm font-medium text-ink">
            {tr(lang, {
              en: "Credits already earned",
              zh: "已有学分",
              es: "Créditos que ya tienes",
              ko: "이미 있는 학점",
              vi: "Tín chỉ đã có",
              ja: "すでにある単位",
            })}
            <Input
              inputMode="decimal"
              value={priorCredits}
              disabled={!hydrated}
              onChange={(event) => setGpaPrior({ credits: event.target.value })}
              placeholder={level === "uni" ? "16" : "12"}
              className="mt-1 tabular-nums"
            />
          </label>
        </div>
        {priorBad ? (
          <p role="alert" className="mt-3 text-sm text-ink">
            {tr(lang, {
              en: "Enter both prior GPA and credits. GPA range: university 0–4.3, unweighted school 0–4, weighted high school 0–5. Credits: 0.5–400, in steps of 0.5.",
              zh: "请同时填写历史 GPA 和对应学分。大学 GPA 为 0–4.3，中小学未加权 GPA 为 0–4，高中加权 GPA 为 0–5。学分范围为 0.5–400，须为 0.5 的倍数。",
              es: "Introduce GPA previo y créditos. GPA: universidad 0–4.3, escolar sin ponderar 0–4, secundaria ponderado 0–5. Créditos: 0.5–400, en pasos de 0.5.",
              ko: "이전 GPA와 학점을 함께 입력하세요. 대학 0–4.3, 학교 비가중 0–4, 고등학교 가중 0–5. 학점은 0.5–400, 0.5 단위예요.",
              vi: "Nhập cả GPA cũ và tín chỉ. Đại học: 0–4.3, phổ thông không trọng số: 0–4, THPT có trọng số: 0–5. Tín chỉ: 0.5–400, bước 0.5.",
              ja: "過去のGPAと単位数を両方入力してください。大学0–4.3、学校の非加重0–4、高校の加重0–5。単位数は0.5–400で0.5刻みです。",
            })}
          </p>
        ) : null}
        {combined || combinedWeighted ? (
          <div className="mt-4">
            <Result
              lang={lang}
              level={level}
              plain={combined}
              weighted={combinedWeighted}
              label={tr(lang, {
                en: "Old GPA plus these",
                zh: "累计 GPA",
                es: "Lo viejo más estas clases",
                ko: "예전 것에 이 수업을 더한 값",
                vi: "Cũ cộng những môn này",
                ja: "前の分にこの授業を足した数",
              })}
            />
          </div>
        ) : null}
      </Card>
    </div>
  );
}

const REMOVE: Copy = {
  en: "Remove",
  zh: "删除",
  es: "Quitar",
  ko: "삭제",
  vi: "Xóa",
  ja: "削除",
};

/** `key` is the edited row's id (see row-ref.ts), never its position. */
type GradeDraft = { key: string; grade: string; credits: string; boost: boolean };

const selectClass =
  "mt-1 min-h-11 w-full rounded-md border border-line bg-card px-3 font-normal shadow-sm";

/** Inline edit of one saved class: grade, credits and (high school) the AP/IB weight. */
function GradeEditor({
  lang,
  level,
  label,
  draft,
  onChange,
  onSubmit,
  onCancel,
}: {
  lang: Lang;
  level: Level;
  label: string;
  draft: GradeDraft;
  onChange: (next: GradeDraft) => void;
  onSubmit: (event: FormEvent) => void;
  onCancel: () => void;
}) {
  // A legacy row may hold credits outside today's menu: offer it so saving never
  // silently changes a number the visitor did not touch.
  const choices = creditChoices(level);
  const creditOptions = choices.includes(draft.credits) ? choices : [draft.credits, ...choices];
  return (
    <form onSubmit={onSubmit} aria-label={`${c(lang, "edit")}: ${label}`}>
      <p className="truncate font-medium text-ink">{label}</p>
      <div className="mt-2 grid gap-3 sm:grid-cols-2">
        <label className="block text-sm font-medium text-ink">
          {tr(lang, { en: "Grade", zh: "成绩", es: "Nota", ko: "성적", vi: "Điểm", ja: "成績" })}
          <select
            value={draft.grade}
            onChange={(event) => onChange({ ...draft, grade: event.target.value })}
            className={selectClass}
          >
            {LETTERS.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </label>
        {level === "elem" ? null : (
          <label className="block text-sm font-medium text-ink">
            {tr(lang, {
              en: "Credits",
              zh: "学分",
              es: "Créditos",
              ko: "학점",
              vi: "Tín chỉ",
              ja: "単位",
            })}
            <select
              value={draft.credits}
              onChange={(event) => onChange({ ...draft, credits: event.target.value })}
              className={selectClass}
            >
              {creditOptions.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {level === "high" ? (
        <label className="mt-3 flex min-h-11 items-center gap-2 text-sm text-ink">
          <input
            type="checkbox"
            checked={draft.boost}
            onChange={(event) => onChange({ ...draft, boost: event.target.checked })}
            className="size-5 accent-moss"
          />
          {tr(lang, {
            en: "AP, IB, or College Now (weighted)",
            zh: "AP、IB 或 College Now（加权）",
            es: "AP, IB o College Now (con peso)",
            ko: "AP, IB, College Now (가중)",
            vi: "AP, IB hoặc College Now (có hệ số)",
            ja: "AP、IB、College Now（加重）",
          })}
        </label>
      ) : null}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button type="submit">{c(lang, "save")}</Button>
        <Button variant="quiet" onClick={onCancel}>
          {c(lang, "cancel")}
        </Button>
      </div>
    </form>
  );
}

function Result({
  lang,
  level,
  plain,
  weighted,
  label,
}: {
  lang: Lang;
  level: Level;
  plain: GpaFigure | null;
  weighted: GpaFigure | null;
  label: string;
}) {
  const shown = plain ?? weighted;
  if (!shown) return null;
  const creditLine = `${formatCredits(shown.creditHundredths)} ${tr(lang, {
    en: "credits",
    zh: "学分",
    es: "créditos",
    ko: "학점",
    vi: "tín chỉ",
    ja: "単位",
  })}`;
  return (
    <Card>
      <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-muted">{label}</p>
      {level === "high" && plain && weighted ? (
        <div className="mt-2 grid grid-cols-2 gap-4">
          <Stat
            value={formatGpa(plain.gpaHundredths)}
            label={tr(lang, {
              en: "Unweighted",
              zh: "未加权",
              es: "Sin peso",
              ko: "비가중",
              vi: "Không hệ số",
              ja: "加重なし",
            })}
          />
          <Stat
            value={formatGpa(weighted.gpaHundredths)}
            label={tr(lang, {
              en: "Weighted",
              zh: "加权",
              es: "Con peso",
              ko: "가중",
              vi: "Có hệ số",
              ja: "加重",
            })}
          />
        </div>
      ) : plain ? (
        <div className="mt-2">
          <Stat
            value={formatGpa(plain.gpaHundredths)}
            label={
              level === "high"
                ? tr(lang, {
                    en: "Unweighted",
                    zh: "未加权",
                    es: "Sin peso",
                    ko: "비가중",
                    vi: "Không hệ số",
                    ja: "加重なし",
                  })
                : "GPA"
            }
          />
        </div>
      ) : weighted ? (
        <div className="mt-2">
          <Stat
            value={formatGpa(weighted.gpaHundredths)}
            label={tr(lang, {
              en: "Weighted",
              zh: "加权",
              es: "Con peso",
              ko: "가중",
              vi: "Có hệ số",
              ja: "加重",
            })}
          />
        </div>
      ) : null}
      <p className="mt-2 text-sm text-muted">{creditLine}</p>
    </Card>
  );
}
