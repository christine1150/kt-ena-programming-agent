// 형식 공통 렌더 보조(단계 14) — 캡션 문구·열 너비·숫자 판별. 순수 함수라 Word·PPT·인쇄 화면이 같은 문구를 쓴다.
import type { BlockMeta, ChartTone, DocBlock } from "@/lib/audienceReport/reportFlatten";

/** "단위 … · 기간 … · 타깃 … · 출처 …" — 모든 표·KPI·차트 아래에 같은 형식으로 붙는다. */
export function metaCaption(meta: BlockMeta | undefined): string {
  if (!meta) return "";
  const parts: string[] = [];
  if (meta.unit && meta.unit !== "—") parts.push(`단위: ${meta.unit}`);
  if (meta.period) parts.push(`기간: ${meta.period}`);
  if (meta.target) parts.push(`타깃: ${meta.target}`);
  if (meta.source) parts.push(`출처: ${meta.source}`);
  return parts.join(" · ");
}

/** 잠정·수신 미완료 같은 표시 — 캡션과 별도 줄에 강조해 그린다(색에만 의존하지 않도록 "※"로 시작). */
export function metaFlags(meta: BlockMeta | undefined): string[] {
  return (meta?.flags ?? []).map((f) => `※ ${f}`);
}

/** 화면 폭 근사 — 한글·전각은 2칸, 그 외 1칸. 표 열 너비 비례 배분에 쓴다. */
export function displayWidth(text: string): number {
  let w = 0;
  for (const ch of text) {
    const c = ch.codePointAt(0) ?? 0;
    w += c >= 0x1100 && (c <= 0x11ff || (c >= 0x2e80 && c <= 0xd7a3) || (c >= 0xf900 && c <= 0xfaff) || (c >= 0xff00 && c <= 0xff60)) ? 2 : 1;
  }
  return w;
}

/** 열 너비 비율(합 1). 가장 긴 셀의 폭을 기준으로 하되 지나치게 좁거나 넓어지지 않게 한다. */
export function columnShares(headers: string[], rows: string[][], opts?: { min?: number; max?: number }): number[] {
  const min = opts?.min ?? 10;
  const max = opts?.max ?? 44;
  const weights = headers.map((h, i) => {
    let m = displayWidth(h);
    for (const r of rows) m = Math.max(m, displayWidth(r[i] ?? ""));
    return Math.min(max, Math.max(min, m));
  });
  const total = weights.reduce((a, b) => a + b, 0) || 1;
  return weights.map((w) => w / total);
}

/** 숫자·등락 표기로 보이는 셀(오른쪽 맞춤 대상) — "0.512", "▲ 12.3%", "41위", "3회", "0.8배" */
export function isNumericText(t: string): boolean {
  return /^[\s▲▼+\-−~]*\d[\d.,\s]*(%|위|회|건|배|일|초|시|편)?(\s*\(.*\))?$/.test(t.trim());
}

export function formatChartValue(v: number | null, decimals: number): string {
  return v === null ? "—" : v.toFixed(decimals);
}

/** 차트 블록에서 값이 없는 범주는 그리지 않는다(0으로 그리지 않음). 빠진 범주 이름을 함께 돌려줘 캡션에 밝힌다. */
export function chartSeries(b: Extract<DocBlock, { kind: "chart" }>): { categories: string[]; values: number[]; tones: (ChartTone | null)[]; missing: string[] } {
  const categories: string[] = [];
  const values: number[] = [];
  const tones: (ChartTone | null)[] = [];
  const missing: string[] = [];
  b.categories.forEach((c, i) => {
    const v = b.values[i];
    if (v === null || v === undefined || Number.isNaN(v)) missing.push(c);
    else {
      categories.push(c);
      values.push(v);
      tones.push(b.tones?.[i] ?? null);
    }
  });
  return { categories, values, tones, missing };
}

/** 기준선 캡션 — "기준: 채널 평균 0.044" */
export function referenceCaption(b: Extract<DocBlock, { kind: "chart" }>): string {
  return b.reference ? `기준: ${b.reference.label} ${b.reference.value.toFixed(b.decimals)}` : "";
}

// ───────────── PPT 본문 강조(2026-11-29 사용자 지시) ─────────────
// 상승은 파랑, 하락은 빨강으로, 주요 상승 콘텐츠·평균 이상 주력 콘텐츠 이름은 굵게. 글자는 한 자도 바꾸지 않고
// 구간만 나눠 표시 속성을 붙인다(구간을 이어 붙이면 원문과 같다 — 형식 간 문구 일치 검사가 그대로 통한다).

export interface EmphasisRun {
  text: string;
  tone?: "up" | "down";
  bold?: boolean;
}

const NUM = String.raw`[+\-]?\d[\d.,]*\s?(?:%p|%|배|p|위|점)?`;
const UP_RE = new RegExp(String.raw`▲\s?${NUM}|(?:${NUM}\s?)?(?:상승|증가|강세|올랐|높아졌)`, "g");
const DOWN_RE = new RegExp(String.raw`▼\s?${NUM}|(?:${NUM}\s?)?(?:하락|감소|약세|부진|떨어졌|떨어진|낮아졌)`, "g");

/** 문장을 강조 구간으로 나눈다. boldTerms는 굵게 할 프로그램 이름(긴 이름 우선으로 맞춘다). */
export function emphasisRuns(text: string, boldTerms: readonly string[] = []): EmphasisRun[] {
  if (!text) return [{ text }];
  const n = text.length;
  const tone: ("up" | "down" | null)[] = new Array(n).fill(null);
  const bold: boolean[] = new Array(n).fill(false);
  for (const [re, t] of [[UP_RE, "up"], [DOWN_RE, "down"]] as const) {
    re.lastIndex = 0;
    for (let m = re.exec(text); m; m = re.exec(text)) {
      if (m[0].length === 0) {
        re.lastIndex++;
        continue;
      }
      for (let i = m.index; i < m.index + m[0].length; i++) if (tone[i] === null) tone[i] = t;
    }
  }
  const terms = [...new Set(boldTerms.filter((t) => t.length >= 2))].sort((a, b) => b.length - a.length);
  for (const term of terms) {
    for (let at = text.indexOf(term); at >= 0; at = text.indexOf(term, at + term.length)) {
      if (bold.slice(at, at + term.length).some(Boolean)) continue;
      for (let i = at; i < at + term.length; i++) bold[i] = true;
    }
  }
  const runs: EmphasisRun[] = [];
  let start = 0;
  for (let i = 1; i <= n; i++) {
    if (i === n || tone[i] !== tone[start] || bold[i] !== bold[start]) {
      const r: EmphasisRun = { text: text.slice(start, i) };
      if (tone[start]) r.tone = tone[start] as "up" | "down";
      if (bold[start]) r.bold = true;
      runs.push(r);
      start = i;
    }
  }
  return runs;
}

/** 표 칸 하나의 강조 — 짧은 칸만 칸 전체에 색·굵기를 준다(긴 설명 칸은 그대로). */
export function cellEmphasis(text: string, boldTerms: readonly string[] = []): { tone?: "up" | "down"; bold?: boolean } {
  const t = text.trim();
  if (t.length === 0 || t.length > 40) return {};
  const out: { tone?: "up" | "down"; bold?: boolean } = {};
  if (/^▲/.test(t) || /^상승$/.test(t)) out.tone = "up";
  else if (/^▼/.test(t) || /^하락$/.test(t)) out.tone = "down";
  const name = t.replace(/\s*\(표본 쏠림\)$/, "");
  if (boldTerms.includes(name)) out.bold = true;
  return out;
}

/** 막대 길이(0~1) — 음수 값이 있으면 가장 큰 절댓값 기준으로 정규화한다. */
export function barRatio(v: number, values: number[]): number {
  const maxAbs = Math.max(...values.map((x) => Math.abs(x)), 0);
  return maxAbs === 0 ? 0 : Math.abs(v) / maxAbs;
}
