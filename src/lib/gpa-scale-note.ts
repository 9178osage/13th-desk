import { tr, type Lang } from "./text.ts";

/** Why the target estimator is on the 0–5 scale, for the hint under Target GPA. */
export type WeightedScaleHint =
  "courses" | "prior-no-credits" | "prior-with-credits" | "both-no-credits" | "both-with-credits";

/**
 * The 0–5 scale can come from current AP/IB/College Now courses, from a prior
 * weighted GPA (credits optional; they only decide whether history is counted),
 * or from both. The hint must name the reason that actually applies.
 */
export function weightedScaleHint(input: {
  hasBoost: boolean;
  priorWeighted: boolean;
  priorCredits: boolean;
}): WeightedScaleHint | null {
  const { hasBoost, priorWeighted, priorCredits } = input;
  if (hasBoost && priorWeighted) return priorCredits ? "both-with-credits" : "both-no-credits";
  if (hasBoost) return "courses";
  if (priorWeighted) return priorCredits ? "prior-with-credits" : "prior-no-credits";
  return null;
}

const NOTES = {
  unweighted: {
    en: "Estimate uses unweighted GPA (0–4). Prior weighted GPA is not mixed into this scale.",
    zh: "按未加权 GPA（0–4）估算，不混用历史加权 GPA。",
    es: "Estimación con GPA no ponderado (0–4), sin mezclar el GPA ponderado previo.",
    ko: "비가중 GPA(0–4)로 계산하며 이전 가중 GPA를 섞지 않아요.",
    vi: "Ước tính theo GPA không hệ số (0–4), không trộn GPA có hệ số trước đây.",
    ja: "非加重GPA（0–4）で計算し、過去の加重GPAは混在させません。",
  },
  courses: {
    en: "Estimate uses weighted GPA (0–5) because this list includes AP, IB, or College Now courses.",
    zh: "按加权 GPA（0–5）估算，因为当前课程含 AP、IB 或 College Now。",
    es: "Estimación con GPA ponderado (0–5), porque esta lista incluye cursos AP, IB o College Now.",
    ko: "이 목록에 AP, IB 또는 College Now 과목이 있어 가중 GPA(0–5)로 계산해요.",
    vi: "Ước tính theo GPA có hệ số (0–5) vì danh sách này có môn AP, IB hoặc College Now.",
    ja: "この一覧にAP、IB、またはCollege Nowの科目があるため、加重GPA（0–5）で計算します。",
  },
  "prior-no-credits": {
    en: "Estimate uses weighted GPA (0–5). Add the credits behind your prior weighted GPA to count it.",
    zh: "按加权 GPA（0–5）估算。填写历史加权 GPA 对应的学分后，才会计入。",
    es: "Estimación con GPA ponderado (0–5). Añade los créditos de tu GPA ponderado previo para incluirlo.",
    ko: "가중 GPA(0–5)로 계산해요. 이전 가중 GPA에 해당하는 학점을 적으면 반영돼요.",
    vi: "Ước tính theo GPA có hệ số (0–5). Hãy điền tín chỉ của GPA có hệ số trước đây để tính vào.",
    ja: "加重GPA（0–5）で計算します。過去の加重GPAに対応する単位を入力すると反映されます。",
  },
  "prior-with-credits": {
    en: "Estimate uses weighted GPA (0–5), including your prior weighted GPA and credits.",
    zh: "按加权 GPA（0–5）估算，包含已填的历史加权 GPA 和学分。",
    es: "Estimación con GPA ponderado (0–5), incluidos el GPA previo y sus créditos.",
    ko: "이전 가중 GPA와 학점을 포함해 가중 GPA(0–5)로 계산해요.",
    vi: "Ước tính theo GPA có hệ số (0–5), gồm GPA và tín chỉ trước đây.",
    ja: "過去の加重GPAと単位を含め、加重GPA（0–5）で計算します。",
  },
  "both-no-credits": {
    en: "Estimate uses weighted GPA (0–5) because this list includes AP, IB, or College Now courses. Add the credits behind your prior weighted GPA to count it.",
    zh: "按加权 GPA（0–5）估算，因为当前课程含 AP、IB 或 College Now。填写历史加权 GPA 对应的学分后，才会计入。",
    es: "Estimación con GPA ponderado (0–5), porque esta lista incluye cursos AP, IB o College Now. Añade los créditos de tu GPA ponderado previo para incluirlo.",
    ko: "이 목록에 AP, IB 또는 College Now 과목이 있어 가중 GPA(0–5)로 계산해요. 이전 가중 GPA에 해당하는 학점을 적으면 반영돼요.",
    vi: "Ước tính theo GPA có hệ số (0–5) vì danh sách này có môn AP, IB hoặc College Now. Hãy điền tín chỉ của GPA có hệ số trước đây để tính vào.",
    ja: "この一覧にAP、IB、またはCollege Nowの科目があるため、加重GPA（0–5）で計算します。過去の加重GPAに対応する単位を入力すると反映されます。",
  },
  "both-with-credits": {
    en: "Estimate uses weighted GPA (0–5) because this list includes AP, IB, or College Now courses. Your prior weighted GPA and credits are included.",
    zh: "按加权 GPA（0–5）估算，因为当前课程含 AP、IB 或 College Now，并已计入历史加权 GPA 和学分。",
    es: "Estimación con GPA ponderado (0–5), porque esta lista incluye cursos AP, IB o College Now. Se incluyen el GPA ponderado previo y sus créditos.",
    ko: "이 목록에 AP, IB 또는 College Now 과목이 있어 가중 GPA(0–5)로 계산해요. 이전 가중 GPA와 학점도 포함돼요.",
    vi: "Ước tính theo GPA có hệ số (0–5) vì danh sách này có môn AP, IB hoặc College Now, và đã gồm GPA có hệ số cùng tín chỉ trước đây.",
    ja: "この一覧にAP、IB、またはCollege Nowの科目があるため、加重GPA（0–5）で計算します。過去の加重GPAと単位も含まれます。",
  },
} as const;

export function targetGpaScaleNote(
  lang: Lang,
  input: {
    weighted: boolean;
    hasBoost: boolean;
    priorWeighted: boolean;
    priorCredits: boolean;
  },
): string {
  if (!input.weighted) return tr(lang, NOTES.unweighted);
  const hint = weightedScaleHint(input);
  return tr(lang, NOTES[hint ?? "prior-no-credits"]);
}
