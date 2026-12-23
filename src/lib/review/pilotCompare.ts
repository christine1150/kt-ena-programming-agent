// 파일럿 → 정규 시즌 비교(사용자 지시 2026-12-21): <니돈내산> 파일럿 1~4회(2026-09-27~10-18)와 정규 시즌(12-20~)의 회차별 값·평균을
// 견주고, 그날 채널 평균 대비와 ENA Play·ENA Drama 결과까지 한 번에 적는다. 계산만(프로그램 성과 엔진의 값을 그대로 읽음, LLM 없음).
import type { SupabaseClient } from "@supabase/supabase-js";
import { loadAllPrograms, loadProgramPerformanceWith, type PerfDb } from "@/lib/programPerformance/sourceCore";
import { normalizeProgramCanonicalName } from "@/lib/programNameMatch";
import { formatRatingValue } from "@/lib/ui/metricFormat";
import type { PerformanceResult, ChannelRow } from "@/lib/programPerformance/types";
import type { SeasonCompareResult } from "./seasonCompare";

type Cfg = { baseName: string; pilotGroup: string; regularGroup: string; pilotLabel: string; regularLabel: string; originChannel: string };
const CONFIGS: Cfg[] = [{ baseName: "니돈내산", pilotGroup: "니돈내산파일럿", regularGroup: "니돈내산", pilotLabel: "파일럿", regularLabel: "정규", originChannel: "ENA" }];

const T2049 = "수도권 2049";
const THH = "전국 유료가구";
const NAMES: Record<string, string> = { ENA: "ENA", ENA_PLAY: "ENA Play", ENA_DRAMA: "ENA Drama" };

type Day = { date: string; programAvg: number | null; channelAvg: number | null };
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const mean = (xs: number[]) => (xs.length ? sum(xs) / xs.length : null);

function rowOf(res: PerformanceResult | null, code: string, target: string): ChannelRow | undefined {
  return res?.groups.flatMap((g) => g.rows).find((r) => r.channelCode === code && r.targetLabel === target && r.airings > 0);
}
const daysOf = (r: ChannelRow | undefined): Day[] => ((r?.daily ?? []) as Day[]).filter((d) => d.programAvg !== null);
/** 평균 ÷ 같은 날 채널 평균의 평균(그날 채널 평균 대비) */
function vsChannel(days: Day[]): number | null {
  const pairs = days.filter((d) => d.channelAvg !== null && d.channelAvg > 0);
  const base = mean(pairs.map((d) => d.channelAvg as number));
  const val = mean(pairs.map((d) => d.programAvg as number));
  return base && val !== null ? val / base : null;
}

export async function loadPilotCompare(db: SupabaseClient, channelCode: string, programName: string, asOfDate: string): Promise<(SeasonCompareResult & { title: string }) | null> {
  const n = normalizeProgramCanonicalName(programName);
  const cfg = CONFIGS.find((c) => c.originChannel === channelCode && n === normalizeProgramCanonicalName(c.baseName));
  if (!cfg) return null;
  try {
    // 아래에서 쓰는 채널의 방영 값만 읽는다(2026-12-23): 본방은 원 채널·ENA Play, 전체 방영은 ENA Drama. 경쟁채널·시간대 비교는 쓰지 않으므로 읽지 않고, 프로그램 목록은 한 번만 읽어 네 조회가 함께 쓴다
    const perfDb = db as unknown as PerfDb;
    const programs = loadAllPrograms(perfDb);
    programs.catch(() => {}); // 실패는 아래 조회가 받아 처리한다(기다리는 곳이 없을 때 서버 오류로 번지지 않게)
    const q = (groupKey: string, airing: "first" | "all", channels: string[]) =>
      loadProgramPerformanceWith(perfDb, { groupKey, channels, from: null, to: asOfDate, airing, targetMode: "both" }, { valuesOnly: true, programsLoader: () => programs });
    const firstChannels = [cfg.originChannel, "ENA_PLAY"];
    const [pFirst, rFirst, pAll, rAll] = await Promise.all([q(cfg.pilotGroup, "first", firstChannels), q(cfg.regularGroup, "first", firstChannels), q(cfg.pilotGroup, "all", ["ENA_DRAMA"]), q(cfg.regularGroup, "all", ["ENA_DRAMA"])]);
    const f = (v: number | null | undefined, code: string) => formatRatingValue(v ?? null, code, { unit: true });
    const x = (v: number | null) => (v === null ? "-" : `${v.toFixed(2)}배`);
    const lines: string[] = [];
    let notable = false;

    // ① 원 방송 채널(ENA) 본방 — 회차별·평균, 파일럿 대비, 채널 평균 대비
    for (const [label, target] of [["수도권 2049", T2049], ["가구", THH]] as const) {
      const p = daysOf(rowOf(pFirst, cfg.originChannel, target));
      const r = daysOf(rowOf(rFirst, cfg.originChannel, target));
      if (!p.length || !r.length) continue;
      const code = cfg.originChannel;
      const pv = p.map((d) => d.programAvg as number);
      const rv = r.map((d) => d.programAvg as number);
      const pAvg = mean(pv) as number;
      const rAvg = mean(rv) as number;
      const pRel = vsChannel(p);
      const rRel = vsChannel(r);
      const same = pv[r.length - 1];
      const ratio = Math.round((rAvg / pAvg) * 100);
      const verdict = rAvg > pAvg ? "파일럿 평균보다 높음" : rAvg < pAvg ? "파일럿 평균에는 못 미침" : "파일럿 평균과 같음";
      const sameTxt = same !== undefined ? `, 같은 회차(파일럿 ${r.length}회 ${f(same, code)}) 대비 ${rv[rv.length - 1] >= same ? "높음" : "낮음"}` : "";
      const chTxt = pRel !== null && rRel !== null ? ` · 그날 ENA 채널 평균 대비 파일럿 ${x(pRel)} → 정규 ${x(rRel)}(${rRel >= 1 ? "채널 평균은 웃돎" : "채널 평균 아래"})` : "";
      lines.push(`ENA ${label}: 파일럿 ${p.length}회 ${pv.map((v) => f(v, code).replace("%", "")).join("·")}%(평균 ${f(pAvg, code)}) → 정규 ${r.map((_, i) => `${i + 1}회`).join("·")} ${rv.map((v) => f(v, code).replace("%", "")).join("·")}%${rv.length > 1 ? `(평균 ${f(rAvg, code)})` : ""}: ${verdict}(파일럿 평균의 ${ratio}%${sameTxt})${chTxt}`);
      if (rAvg > pAvg) notable = true;
    }

    // ② ENA Play(ENA 본방 직후 직재방) — 본방 값끼리
    for (const [label, target] of [["수도권 2049", T2049], ["가구", THH]] as const) {
      const p = daysOf(rowOf(pFirst, "ENA_PLAY", target));
      const r = daysOf(rowOf(rFirst, "ENA_PLAY", target));
      if (!p.length || !r.length) continue;
      const pv = p.map((d) => d.programAvg as number);
      const rv = r.map((d) => d.programAvg as number);
      const pAvg = mean(pv) as number;
      const rAvg = mean(rv) as number;
      const pRel = vsChannel(p);
      const rRel = vsChannel(r);
      lines.push(`ENA Play ${label}(본방 직후): 파일럿 평균 ${f(pAvg, "ENA_PLAY")}(채널 평균 대비 ${x(pRel)}) → 정규 ${r.length > 1 ? `${r.length}회 평균` : "1회"} ${f(rAvg, "ENA_PLAY")}(${x(rRel)}): ${rAvg > pAvg ? "파일럿 평균보다 높음" : "파일럿 평균에는 못 미침"}`);
    }

    // ③ ENA Drama — 본방이 없어 재방 포함 전체 방영 평균으로(정규 방영이 아직 없으면 그 사실만)
    for (const [label, target] of [["수도권 2049", T2049], ["가구", THH]] as const) {
      const p = rowOf(pAll, "ENA_DRAMA", target);
      if (!p) continue;
      const r = rowOf(rAll, "ENA_DRAMA", target);
      const pRel = p.vsChannel?.ratio ?? null;
      const pTxt = `파일럿 ${p.airings}회 방영 평균 ${f(p.programAvg, "ENA_DRAMA")}(채널 평균 대비 ${x(pRel)})`;
      lines.push(`ENA Drama ${label}(재방 위주): ${pTxt} → ${r ? `정규 ${r.airings}회 방영 평균 ${f(r.programAvg, "ENA_DRAMA")}(${x(r.vsChannel?.ratio ?? null)})` : "정규 시즌 방영은 아직 없음"}`);
    }
    if (!lines.length) return null;
    return { title: `${cfg.pilotLabel} → ${cfg.regularLabel} 시즌 비교`, lines, notable };
  } catch (e) {
    // 조회 실패 때 비교 상자가 이유 없이 사라지지 않게 서버 기록에 남긴다(리뷰의 다른 부분에는 영향 없음)
    console.error("[pilotCompare] 파일럿·정규 비교 조회 실패", e instanceof Error ? e.message : e);
    return null;
  }
}
