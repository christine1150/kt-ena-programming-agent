// skyUHD 하루치 IPTV 셋톱 시청률 — 일일 시청률 표·일간 세부 내역이 같이 쓴다.
// 사용자가 준 셋톱 시청률 자료(2024-08~)는 TV INDEX 적재 표(iptv_tvindex_airings, 가구 단위)에 있고, 값·분 단위 구간은 iptv_stb_ratings 와 같다.
// 그래서 그 날 iptv_stb_ratings 행이 있으면 그걸(바닥값 표시 포함) 쓰고, 없으면 TV INDEX 행으로 채운다(사용자 지시 2026-11-11: 2026-01-01부터 반영 가능한 날은 모두).
import { supabase } from "@/lib/supabase";

export interface IptvDayRow {
  start_minute: number;
  end_minute: number;
  rating: number | null;
  below_floor: boolean;
}

/** 닐슨 일일 표에 IPTV 셋톱 열을 붙이는 채널 — skyUHD 는 가구(전국 IPTV STB), ENA Play 는 개인 2049(수도권 셋톱 기반)로 닐슨 첫 열과 같은 단위로 맞춘다(사용자 지시 2026-11-23: ENA Play도 skyUHD와 같은 형식) */
export const IPTV_DAY_CHANNELS: Record<string, { tvIndexName: string; kind: "household" | "p2049"; head: string }> = {
  SKYUHD: { tvIndexName: "skyUHD", kind: "household", head: "IPTV 셋톱" },
  ENA_PLAY: { tvIndexName: "ENA Play", kind: "p2049", head: "IPTV 셋톱 2049" },
  // 나머지 자사 채널(사용자 지시 2026-11-23): 2049 핵심 채널은 2049, 가구 핵심 채널은 가구 — 닐슨 첫 열(채널 KPI)과 단위를 맞춘다
  ENA: { tvIndexName: "ENA", kind: "p2049", head: "IPTV 셋톱 2049" },
  ENA_DRAMA: { tvIndexName: "ENA Drama", kind: "p2049", head: "IPTV 셋톱 2049" },
  ENA_STORY: { tvIndexName: "ENA Story", kind: "household", head: "IPTV 셋톱 가구" },
  OLIFE: { tvIndexName: "OLIFE", kind: "household", head: "IPTV 셋톱 가구" },
  ONCE: { tvIndexName: "ONCE", kind: "household", head: "IPTV 셋톱 가구" },
};

/** 시청률 표 전용: 채널 기본 단위(2049/가구) 행이 그날 아직 없으면 다른 단위 행으로 대신 보여 준다 — 머리글도 그 단위로 바꾼다
 *  (2026-12-24 사용자 요청 "ENA도 IPTV 나오게": 12/23 ENA는 가구 행만 적재되고 2049는 12/22까지라 열이 통째로 숨었다) */
export async function loadIptvDayRowsWithFallback(channelCode: string, date: string): Promise<{ rows: IptvDayRow[]; head: string | null }> {
  const cfg = IPTV_DAY_CHANNELS[channelCode];
  if (!cfg) return { rows: [], head: null };
  const rows = await loadIptvDayRows(channelCode, date);
  if (rows.length > 0 || channelCode === "SKYUHD") return { rows, head: cfg.head };
  const alt = cfg.kind === "p2049" ? "household" : "p2049";
  const { data: tv } = await supabase.from("iptv_tvindex_airings").select("start_minute, end_minute, rating").eq("channel_name", cfg.tvIndexName).eq("target_kind", alt).eq("broadcast_date", date);
  const altRows = ((tv ?? []) as { start_minute: number; end_minute: number; rating: number | null }[]).map((r) => ({ ...r, below_floor: false }));
  return { rows: altRows, head: altRows.length > 0 ? (alt === "household" ? "IPTV 셋톱 가구" : "IPTV 셋톱 2049") : null };
}

export async function loadIptvDayRows(channelCode: string, date: string): Promise<IptvDayRow[]> {
  const cfg = IPTV_DAY_CHANNELS[channelCode];
  if (!cfg) return [];
  if (channelCode !== "SKYUHD") {
    const { data: tv } = await supabase.from("iptv_tvindex_airings").select("start_minute, end_minute, rating").eq("channel_name", cfg.tvIndexName).eq("target_kind", cfg.kind).eq("broadcast_date", date);
    return ((tv ?? []) as { start_minute: number; end_minute: number; rating: number | null }[]).map((r) => ({ ...r, below_floor: false }));
  }
  const { data: stb } = await supabase.from("iptv_stb_ratings").select("start_minute, end_minute, rating, below_floor").eq("channel_code", channelCode).eq("broadcast_date", date);
  if (stb && stb.length > 0) return stb as IptvDayRow[];
  // TV INDEX 는 skyUHD 만 이 화면에 쓴다(채널명 대응은 iptv_channel_map 과 같다)
  if (channelCode !== "SKYUHD") return [];
  const { data: tv } = await supabase
    .from("iptv_tvindex_airings")
    .select("start_minute, end_minute, rating")
    .eq("channel_name", "skyUHD")
    .eq("target_kind", "household")
    .eq("broadcast_date", date);
  return ((tv ?? []) as { start_minute: number; end_minute: number; rating: number | null }[]).map((r) => ({ ...r, below_floor: false }));
}
