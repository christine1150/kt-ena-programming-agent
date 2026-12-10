// 편성 비교(주간 비교) 화면의 "IPTV 셋톱 기준" 조회(서버 전용, 2026-12-10 사용자 지시).
// UHD 채널(UXN·UMAX·UHD Dream·SBS NEX·Asia UHD·skyUHD)과 닐슨 자료가 없는 CMC TV·하이라이트 TV는
// 닐슨 값이 비거나 없어, TV INDEX IPTV 셋톱 방영 성과(iptv_tvindex_airings, 가구 기본·수도권 2049는 선택)로
// 그 주 편성표·칸별 시청률·일별/주간 값을 직접 구성한다. 읽기만 하며 새 지표를 만들지 않는다
// (일별·주간 값은 방영 시간 가중 평균 — 순위는 없다).
import { supabase } from "@/lib/supabase";
import { addDaysStr, mondayOf, type ScheduleGridSourceRow } from "@/lib/scheduleGridSource";

export type IptvKind = "household" | "p2049";

/** 화면 채널(우리 채널 코드 또는 경쟁채널명) → IPTV(TV INDEX) 채널명 */
const IPTV_BY_NAME: Record<string, string> = {
  UXN: "UXN",
  UMAX: "UMAX",
  "UHD Dream TV": "UHD Dream",
  "SBS NEX": "SBS NEX",
  "ASIA UHD": "Asia UHD",
  CMCTV: "CMC TV",
  "하이라이트TV": "하이라이트 TV",
};
/** 닐슨 자료가 없어 IPTV 만 있는 채널 — 처음부터 IPTV 기준으로 연다 */
const IPTV_ONLY = new Set(["CMC TV", "하이라이트 TV"]);
/** 경쟁채널 목록에 없지만 IPTV 로 볼 수 있는 채널 — 드롭다운에 보태 준다 */
export const IPTV_ONLY_COMPETITOR_NAMES = ["하이라이트TV"];

/** 당사 7개 채널 코드 → IPTV 채널명(2026-12-10: 당사 채널도 주간 비교에서 IPTV 셋톱 자료를 볼 수 있다. 닐슨이 기본) */
const IPTV_BY_OWN_CODE: Record<string, string> = { ENA: "ENA", ENA_DRAMA: "ENA Drama", ENA_PLAY: "ENA Play", ENA_STORY: "ENA Story", OLIFE: "OLIFE", ONCE: "ONCE", SKYUHD: "skyUHD" };

export function iptvChannelOf(screenChannel: string): string | null {
  if (!screenChannel.startsWith("COMPETITOR::")) return IPTV_BY_OWN_CODE[screenChannel] ?? null;
  return IPTV_BY_NAME[decodeURIComponent(screenChannel.slice("COMPETITOR::".length))] ?? null;
}
export const isIptvOnly = (iptvName: string) => IPTV_ONLY.has(iptvName);

type Airing = { broadcast_date: string; start_minute: number; end_minute: number; program_name: string; is_rerun_tag: boolean; rating: number | null };

async function loadAirings(iptvName: string, kind: IptvKind, from: string, to: string): Promise<Airing[]> {
  const out: Airing[] = [];
  for (let off = 0; ; off += 1000) {
    const { data, error } = await supabase
      .from("iptv_tvindex_airings")
      .select("broadcast_date, start_minute, end_minute, program_name, is_rerun_tag, rating")
      .eq("channel_name", iptvName)
      .eq("target_kind", kind)
      .gte("broadcast_date", from)
      .lte("broadcast_date", to)
      .order("broadcast_date")
      .order("start_minute")
      .range(off, off + 999);
    if (error) throw new Error(error.message);
    out.push(...((data ?? []) as Airing[]));
    if (!data || data.length < 1000) break;
  }
  return out;
}

const hhmmss = (min: number) => `${String(Math.floor(min / 60) % 24).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}:00`;
const dowOf = (d: string) => ((new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;
/** 방영 시간(분) 가중 평균 — 값 없는 방영은 뺀다 */
function weighted(list: Airing[]): number | null {
  let s = 0;
  let w = 0;
  for (const a of list) {
    if (a.rating === null) continue;
    const len = Math.max(1, a.end_minute - a.start_minute);
    s += a.rating * len;
    w += len;
  }
  return w > 0 ? s / w : null;
}

export async function getIptvWeekRows(iptvName: string, kind: IptvKind, week: string): Promise<ScheduleGridSourceRow[]> {
  const list = await loadAirings(iptvName, kind, week, addDaysStr(week, 6));
  return list.map((a) => ({
    dow: dowOf(a.broadcast_date),
    broadcast_date: a.broadcast_date,
    start_time: hhmmss(a.start_minute),
    end_time: hhmmss(a.end_minute),
    program_name_raw: a.program_name.replace(/\s*<재>\s*/g, "").trim(),
    tags: a.is_rerun_tag ? "재" : null,
    matched_rating: a.rating,
  }));
}

/** 일별 값(시간 가중 평균, 순위 없음)·주간 값·최근 13주 평균(색 기준선) */
export async function getIptvStats(iptvName: string, kind: IptvKind, week: string) {
  const weekList = await loadAirings(iptvName, kind, week, addDaysStr(week, 6));
  const dailyStats = [...new Set(weekList.map((a) => a.broadcast_date))].sort().map((date) => ({
    date,
    rating: weighted(weekList.filter((a) => a.broadcast_date === date)),
    rank: null as number | null,
  }));
  const baseList = await loadAirings(iptvName, kind, addDaysStr(week, -7 * 12), addDaysStr(week, 6));
  return { dailyStats, weeklyRating: weighted(weekList), baseRating: weighted(baseList), airings: weekList.length };
}

/** IPTV 자료가 있는 첫 날~마지막 날 사이의 주(월요일 시작) 목록, 최근 순 */
export async function getIptvWeeks(iptvName: string): Promise<{ weekStart: string; weekEnd: string; hasUpload: false }[]> {
  const q = (asc: boolean) => supabase.from("iptv_tvindex_airings").select("broadcast_date").eq("channel_name", iptvName).eq("target_kind", "household").order("broadcast_date", { ascending: asc }).limit(1);
  const [first, last] = await Promise.all([q(true), q(false)]);
  const f = first.data?.[0]?.broadcast_date as string | undefined;
  const l = last.data?.[0]?.broadcast_date as string | undefined;
  if (!f || !l) return [];
  const out: { weekStart: string; weekEnd: string; hasUpload: false }[] = [];
  for (let m = mondayOf(l); m >= mondayOf(f); m = addDaysStr(m, -7)) out.push({ weekStart: m, weekEnd: addDaysStr(m, 6), hasUpload: false });
  return out;
}

/** 수도권 2049 자료가 있는 채널인지(없으면 화면의 2049 선택을 숨긴다) */
export async function hasIptvP2049(iptvName: string): Promise<boolean> {
  const { count } = await supabase.from("iptv_tvindex_airings").select("*", { count: "exact", head: true }).eq("channel_name", iptvName).eq("target_kind", "p2049").limit(1);
  return (count ?? 0) > 0;
}
