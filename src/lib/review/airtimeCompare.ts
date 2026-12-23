// 실제 방송시간 비교(사용자 지시 2026-12-23: "계획 시각이 아니라 DB의 실제 방송 시작·종료 시각으로 편성 전략을 평가") — 순수 계산만 둔다.
// 원칙
// - 계산은 초 단위로 하고, 화면에 쓸 때만 "5분 7초"처럼 바꾼다(분 단위로 먼저 자르면 겹친 시간이 1분까지 어긋난다).
// - 자정을 넘긴 방송은 끝 시각에 24시간을 더해 계산한다.
// - 한 회가 두 부분으로 나뉘어 편성되면(예: <두번째 시그널> 1회) 시작은 첫 부분, 종료는 마지막 부분, 겹친 시간은 각 부분과 겹친 시간의 합(합집합)이다.

export interface TimeSpan {
  start: string; // HH:MM:SS
  end: string | null;
}

const DAY = 86400;

/** "HH:MM(:SS)" → 초. 25:10 같은 표기도 그대로 더한다 */
export function toSeconds(t: string): number {
  const [h, m, s] = t.split(":").map(Number);
  return h * 3600 + (m || 0) * 60 + (s || 0);
}

/** 방송일 기준 초 구간 — 00~04시에 시작하면 전날 밤 편성의 연장으로 보고, 끝이 시작보다 이르면 자정을 넘긴 것으로 본다 */
export function spanSeconds(x: TimeSpan): [number, number] | null {
  if (!x.end) return null;
  let a = toSeconds(x.start);
  let b = toSeconds(x.end);
  if (a < 4 * 3600) a += DAY;
  while (b < a) b += DAY;
  return [a, b];
}

/** 겹치거나 맞닿은 구간을 합친 목록(중복으로 두 번 세지 않게) */
export function mergeSpans(spans: [number, number][]): [number, number][] {
  const out: [number, number][] = [];
  for (const [a, b] of [...spans].sort((x, y) => x[0] - y[0])) {
    const last = out[out.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

const total = (spans: [number, number][]) => spans.reduce((s, [a, b]) => s + (b - a), 0);
const clip = (spans: [number, number][], from: number, to: number): [number, number][] =>
  spans.map(([a, b]) => [Math.max(a, from), Math.min(b, to)] as [number, number]).filter(([a, b]) => b > a);

export interface AirtimePair {
  /** 우리 시작(초)·종료(초) */
  ourStart: number;
  ourEnd: number;
  /** 경쟁작 첫 부분 시작·마지막 부분 종료(초) */
  rivalStart: number;
  rivalEnd: number;
  /** 선행 시간 = 경쟁작 시작 − 우리 시작(양수면 우리가 먼저) */
  leadSec: number;
  /** 겹친 시간(합집합) */
  overlapSec: number;
  /** 우리 방송시간·경쟁작 방송시간(중간 공백 제외) 중 겹친 비율(%) */
  overlapOfOursPct: number;
  overlapOfRivalPct: number;
  /** 경쟁작 종료 − 우리 종료(양수면 경쟁작이 더 늦게 끝남) */
  endDiffSec: number;
  /** 경쟁작 시작 전 우리 단독 / 경쟁작 종료 후 우리 단독 / 두 부분 사이 우리 단독 / 우리 종료 후 경쟁작 단독 — '단독'은 두 프로그램끼리만의 비교다 */
  oursBeforeSec: number;
  oursAfterSec: number;
  oursGapSec: number;
  rivalAfterSec: number;
  /** 경쟁작 방송시간(중간 공백 제외)과 편성 부분 수 */
  rivalDurationSec: number;
  rivalParts: number;
}

export function compareAirtime(ours: TimeSpan, rivalParts: TimeSpan[]): AirtimePair | null {
  const our = spanSeconds(ours);
  const raw = rivalParts.map(spanSeconds).filter((x): x is [number, number] => x !== null);
  if (!our || raw.length === 0) return null;
  const rival = mergeSpans(raw);
  const [a, b] = our;
  const r0 = rival[0][0];
  const r1 = rival[rival.length - 1][1];
  const overlap = total(clip(rival, a, b));
  const rivalDuration = total(rival);
  const before = Math.max(0, Math.min(b, r0) - a);
  const after = Math.max(0, b - Math.max(a, r1));
  return {
    ourStart: a,
    ourEnd: b,
    rivalStart: r0,
    rivalEnd: r1,
    leadSec: r0 - a,
    overlapSec: overlap,
    overlapOfOursPct: b > a ? (overlap / (b - a)) * 100 : 0,
    overlapOfRivalPct: rivalDuration > 0 ? (overlap / rivalDuration) * 100 : 0,
    endDiffSec: r1 - b,
    oursBeforeSec: before,
    oursAfterSec: after,
    oursGapSec: Math.max(0, b - a - overlap - before - after),
    rivalAfterSec: total(clip(rival, b, Number.POSITIVE_INFINITY)),
    rivalDurationSec: rivalDuration,
    rivalParts: raw.length,
  };
}

export interface NumberStats {
  n: number;
  mean: number;
  median: number;
  min: number;
  max: number;
}

export function statsOf(xs: number[]): NumberStats | null {
  const v = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (v.length === 0) return null;
  const mid = Math.floor(v.length / 2);
  return {
    n: v.length,
    mean: v.reduce((s, x) => s + x, 0) / v.length,
    median: v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2,
    min: v[0],
    max: v[v.length - 1],
  };
}

/** 방송시간으로 가중한 회차 전체 시청률 — 두 부분 편성을 한 회 값으로 볼 때만 쓴다 */
export function durationWeightedRating(parts: (TimeSpan & { rating: number | null })[]): number | null {
  let sum = 0;
  let len = 0;
  for (const p of parts) {
    const s = spanSeconds(p);
    if (!s || p.rating === null) return null;
    sum += p.rating * (s[1] - s[0]);
    len += s[1] - s[0];
  }
  return len > 0 ? sum / len : null;
}

/** 초 → "HH:MM:SS"(24시를 넘기면 00시부터 다시 센다) */
export function clockText(sec: number): string {
  const s = ((Math.round(sec) % DAY) + DAY) % DAY;
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(Math.floor(s / 3600))}:${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}`;
}

/** 초 → "21시 54분 55초"(문장용) */
export function clockTextKo(sec: number): string {
  const [h, m, s] = clockText(sec).split(":").map(Number);
  return `${h}시${m || s ? ` ${m}분` : ""}${s ? ` ${s}초` : ""}`;
}

/** 초 → "5분 7초" / "48초" / "55분"(부호는 떼고 크기만) */
export function durationText(sec: number): string {
  const s = Math.abs(Math.round(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  if (m === 0) return `${r}초`;
  return r === 0 ? `${m}분` : `${m}분 ${r}초`;
}
