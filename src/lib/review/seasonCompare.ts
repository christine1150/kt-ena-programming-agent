// 시즌 비교(사용자 지시 2026-11-25): "<크래시2: 분노의 도로> 설명 시 <크래시1> 성과도 함께 고려해 코멘트. 2049나 가구에서
// 지난 시즌보다 더 좋은 성과이거나 최고 성과면 반드시 코멘트." — 주요 콘텐츠 리뷰에 붙는 순수 계산(DB·LLM 없음).
// 지난 시즌 값은 DB 자료 첫날(2025-01-01) 이전 방영이라 DB에 없어, 사용자가 제공한 값을 아래 기준표에 둔다(출처 명시).
// 기준표에 없는 값(회차별·가구 등)은 만들거나 추정하지 않고, 그 비교는 생략한다.
import { normalizeProgramCanonicalName } from "@/lib/programNameMatch";
import { formatRatingValue } from "@/lib/ui/metricFormat";

export interface SeasonStats {
  avg: number;
  max: number;
  maxEp: number;
  min?: number;
  minEp?: number;
  /** 1~6회 평균·7~12회 평균처럼 구간 평균(전체 회차를 반으로 나눈 값) */
  firstHalfAvg?: number;
  lastHalfAvg?: number;
  /** 알려진 회차별 값(전부 있을 필요 없음) */
  byEpisode?: Record<number, number>;
  /** 기준 차이 등 문구 끝에 붙일 주의 */
  note?: string;
}

export interface SeasonReference {
  channelCode: string;
  /** 이번 시즌 제목의 앞부분(부제 제외, 정규화해서 비교) */
  currentBase: string;
  prevLabel: string;
  /** 문장 안에서 쓰는 짧은 이름 — 지난 시즌 / 이번 시즌 */
  prevShort: string;
  curShort: string;
  aired: string;
  episodes: number;
  source: string;
  p2049: SeasonStats;
  /** 전국 유료가구 기준(없으면 가구 비교는 하지 않는다) */
  household?: SeasonStats;
}

/** 회차별 값(1회부터 순서대로)에서 평균·최고·최저·전후반 평균을 계산한다 — 값을 손으로 옮겨 적다 틀리지 않게 */
function statsFrom(eps: number[]): SeasonStats {
  const m = (xs: number[]) => xs.reduce((x, y) => x + y, 0) / xs.length;
  const h = Math.floor(eps.length / 2);
  const max = Math.max(...eps);
  const min = Math.min(...eps);
  return {
    avg: m(eps),
    max,
    maxEp: eps.indexOf(max) + 1,
    min,
    minEp: eps.indexOf(min) + 1,
    firstHalfAvg: m(eps.slice(0, h)),
    lastHalfAvg: m(eps.slice(h)),
    byEpisode: Object.fromEntries(eps.map((v, i) => [i + 1, v])),
  };
}

export const SEASON_REFERENCES: SeasonReference[] = [
  {
    channelCode: "ENA",
    currentBase: "크래시2",
    prevLabel: "크래시 시즌1",
    prevShort: "시즌1",
    curShort: "시즌2",
    aired: "2024-05-13~2024-06-18",
    episodes: 12,
    // 사용자 제공 엑셀 "회차별 데이터"(2026-11-25) — 수도권·개인(2049) / 전국·가구. 전국·가구의 크래시2 4회 4.412가 DB 전국 유료가구 값과 같아 같은 기준이다.
    source: "사용자 제공 엑셀(회차별 데이터, 2026-11-25)",
    p2049: statsFrom([0.683, 0.739, 1.224, 1.144, 1.011, 1.026, 1.146, 1.488, 1.625, 1.526, 1.439, 1.88]),
    household: statsFrom([2.232, 3.039, 3.801, 4.084, 4.116, 5.035, 5.076, 5.87, 5.427, 6.3, 5.454, 6.619]),
  },
];

export function findSeasonReference(channelCode: string, programName: string): SeasonReference | null {
  const n = normalizeProgramCanonicalName(programName);
  for (const r of SEASON_REFERENCES) {
    if (r.channelCode !== channelCode) continue;
    const b = normalizeProgramCanonicalName(r.currentBase);
    if (n === b || (n.startsWith(b) && !/\d/.test(n.charAt(b.length)))) return r;
  }
  return null;
}

/** 이번 시즌 회차별 값(방송 순서, 오늘 회차가 마지막) */
export interface SeasonCurrent {
  p2049: number[];
  household: number[];
}

export interface SeasonCompareResult {
  /** 화면에 그대로 보이는 문장(여러 줄이면 줄바꿈) */
  lines: string[];
  /** 지난 시즌보다 높거나 최고 기록이면 true — 반드시 코멘트해야 하는 경우 */
  notable: boolean;
  /** 상자 제목(없으면 '지난 시즌 대비') */
  title?: string;
  /** 이번 시즌이 끝까지 방영됐을 때만 — 지난 시즌 대비 비율(%). 종영 핵심 요약이 쓴다 */
  finaleRatios?: { label: string; p2049Pct: number | null; householdPct: number | null; finaleP2049Pct: number | null; finaleHouseholdPct: number | null };
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** '2024-05-13~2024-06-18' → '2024.05.13.~06.18.' (같은 해면 끝 날짜의 연도는 생략) */
function periodText(aired: string): string {
  const [from, to] = aired.split("~");
  const dot = (d: string) => d.replace(/-/g, ".") + ".";
  const [fy] = from.split("-");
  const [ty, ...rest] = to.split("-");
  return `${dot(from)}~${ty === fy ? dot(rest.join("-")) : dot(to)}`;
}

interface MetricCompare {
  /** 화면 문장(굵게 표시할 곳은 **…**) */
  bullet: string;
  /** 이번 시즌이 지난 시즌보다 높으면 1, 낮으면 -1, 같으면 0 — 평균 비교, 같은 회차 비교 순서 */
  dirs: number[];
  /** 같은 회차 비교가 함께 있었는지 */
  hasEp: boolean;
  flags: string[];
}

/** 표시 규칙(사용자 지시 2026-12-23): 평균 비교와 같은 회차 비교를 한 줄에 쓰고, 평균 시청률 값과 '약 N% 수준'은 굵게 */
function compareOne(label: string, code: string, ref: SeasonReference, s: SeasonStats, cur: number[], prefix: string): MetricCompare | null {
  const f = (v: number | null | undefined) => formatRatingValue(v ?? null, code, { unit: true });
  const k = cur.length;
  if (k === 0) return null;
  const flags: string[] = [];
  const today = cur[k - 1];
  const curAvg = mean(cur) as number;
  const curMaxBefore = k >= 2 ? Math.max(...cur.slice(0, k - 1)) : null;

  // ① 같은 회차 값이 기준표에 있으면 그 회차끼리 — 없으면 구간 평균·전체 평균 중 비교 가능한 것
  const sameEp = s.byEpisode?.[k];
  let basisName = "";
  let basisAvg: number | null = null;
  const firstK = Array.from({ length: k }, (_, i) => s.byEpisode?.[i + 1]);
  if (k === 1 && sameEp !== undefined) {
    basisAvg = sameEp;
    basisName = `${prefix}1회`;
  } else if (k <= ref.episodes && firstK.every((v) => v !== undefined)) {
    basisAvg = mean(firstK as number[]) as number;
    basisName = k === ref.episodes ? `${prefix}평균` : `${prefix}1~${k}회 평균`;
  } else if (k <= Math.floor(ref.episodes / 2) && s.firstHalfAvg !== undefined) {
    basisAvg = s.firstHalfAvg;
    basisName = `${prefix}1~${Math.floor(ref.episodes / 2)}회 평균`;
  } else {
    basisAvg = s.avg;
    basisName = `${prefix}전체 평균`;
  }
  const ratio = basisAvg > 0 ? Math.round((curAvg / basisAvg) * 100) : null;
  const dirs: number[] = [Math.sign(curAvg - basisAvg)];
  const ratioText = ratio !== null ? `약 ${ratio}% 수준` : "";
  let text: string;
  if (k === 1) {
    text = `1회 시청률은 ${f(today)}로, ${basisName} ${f(basisAvg)}${curAvg > basisAvg ? "보다 높음" : curAvg < basisAvg ? `의 **${ratioText}**임` : "와 같음"}.`;
  } else {
    text = `${k}회까지 평균 시청률은 **${f(curAvg)}**로, ${basisName} ${f(basisAvg)}${curAvg > basisAvg ? `보다 높음(**${ratioText}**)` : curAvg < basisAvg ? `의 **${ratioText}**임` : "와 같음"}.`;
  }
  if (curAvg > basisAvg) flags.push(`${label} ${k === 1 ? `1회 ${f(today)}` : `${k}회까지 평균 ${f(curAvg)}`}로 ${basisName} ${f(basisAvg)}를 웃돌아 지난 시즌보다 좋은 성과`);

  // ② 같은 회차 값이 있는 회차(2회 이상 비교)는 같은 줄에 이어서
  let hasEp = false;
  if (k >= 2 && sameEp !== undefined) {
    hasEp = true;
    dirs.push(Math.sign(today - sameEp));
    text += ` ${k}회 시청률은 ${f(today)}로, ${prefix}${k}회 시청률 ${f(sameEp)}${today > sameEp ? "보다 높음" : today < sameEp ? "보다 낮음" : "와 같음"}.`;
    if (today > sameEp) flags.push(`${label} ${k}회 ${f(today)}가 ${prefix}${k}회 ${f(sameEp)}보다 높음`);
  }

  // ③ 최고 기록 — 시리즈(지난 시즌 포함) 최고 / 이번 시즌 자체 최고
  if (today > s.max) flags.push(`${label} ${f(today)}로 ${prefix}최고(${f(s.max)}, ${s.maxEp}회)를 넘어선 시리즈 최고 시청률`);
  else if (curMaxBefore !== null && today > curMaxBefore) flags.push(`${label} ${f(today)}로 이번 시즌 자체 최고(${prefix}최고는 ${f(s.max)})`);
  if (s.note) {
    text = text.replace(/\.$/, `(${s.note}).`);
    for (let i = 0; i < flags.length; i++) flags[i] += `(${s.note})`;
  }
  return { bullet: `${label}: ${text}`, dirs, hasEp, flags };
}

/** 기준표 + 이번 시즌 값 → 코멘트. 이번 시즌 값이 없으면 null. */
export function buildSeasonCompare(ref: SeasonReference, channelCode: string, cur: SeasonCurrent): SeasonCompareResult | null {
  if (cur.p2049.length === 0 && cur.household.length === 0) return null;
  const prefix = `${ref.prevShort} `;
  const metrics = [compareOne("수도권 2049", channelCode, ref, ref.p2049, cur.p2049, prefix), ref.household ? compareOne("가구", channelCode, ref, ref.household, cur.household, prefix) : null].filter((m): m is MetricCompare => m !== null);
  if (metrics.length === 0) return null;
  const k = Math.max(cur.p2049.length, cur.household.length);
  const dirs = metrics.flatMap((m) => m.dirs);
  const allEp = metrics.every((m) => m.hasEp);
  const word = (d: number) => (d > 0 ? "높은" : "낮은");
  let verdict: string;
  if (dirs.every((d) => d < 0) || dirs.every((d) => d > 0)) {
    verdict = allEp ? `${ref.curShort}는 ${k}회까지의 평균 시청률과 ${k}회 시청률 모두 ${ref.prevShort}보다 ${word(dirs[0])} 수준.` : `${ref.curShort}는 ${ref.prevShort}보다 ${word(dirs[0])} 수준.`;
  } else {
    verdict = `${ref.curShort}는 지표에 따라 ${ref.prevShort}보다 높거나 낮음.`;
  }
  const lines = [`<${ref.prevLabel}>(${periodText(ref.aired)}, 총 ${ref.episodes}회)과 비교하면, ${verdict}`, ...metrics.map((m) => `* ${m.bullet}`)];
  const flags = metrics.flatMap((m) => m.flags);
  if (flags.length > 0) lines.push(`${flags.map((x) => `▲ ${x}`).join(" · ")}.`);
  return { lines, notable: flags.length > 0, ...(k === ref.episodes ? { finaleRatios: finaleRatiosOf(ref, cur) } : {}) };
}

/** 전체 평균끼리, 최종회끼리의 비율(%) — 같은 회차 수를 다 방영했을 때만 부른다 */
function finaleRatiosOf(ref: SeasonReference, cur: SeasonCurrent): NonNullable<SeasonCompareResult["finaleRatios"]> {
  const ratio = (a: number | null | undefined, b: number | null | undefined) => (a === null || a === undefined || !b ? null : (a / b) * 100);
  const last = (xs: number[]) => (xs.length === ref.episodes ? xs[xs.length - 1] : null);
  const full = (xs: number[]) => (xs.length === ref.episodes ? mean(xs) : null);
  return {
    label: ref.prevShort,
    p2049Pct: ratio(full(cur.p2049), ref.p2049.avg),
    householdPct: ratio(full(cur.household), ref.household?.avg),
    finaleP2049Pct: ratio(last(cur.p2049), ref.p2049.byEpisode?.[ref.episodes]),
    finaleHouseholdPct: ratio(last(cur.household), ref.household?.byEpisode?.[ref.episodes]),
  };
}
