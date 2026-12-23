// 주요 콘텐츠 리뷰의 "이 작품이 언제 시작해 몇 회짜리이고 오늘이 최종회인지"와 전작 평균을 DB에서 읽는다(읽기 전용, 2026-12-23).
// - 시작·종료일·총 회차: 주요 콘텐츠 관리(featured_content)에 등록된 값
// - 전작: 같은 채널·같은 분류로 바로 앞에 끝난 등록 작품의 본방 회차 평균(드라마만 — 예능은 '전작' 개념이 분명하지 않다)
// 종영은 등록된 종료일과 회차가 함께 맞을 때만 확정한다. 실패하면 비어 있는 결과라 화면은 일반 회차 요약으로 남는다.
import type { SupabaseClient } from "@supabase/supabase-js";
import { normalizeProgramCanonicalName } from "@/lib/programNameMatch";

export interface ReviewSeriesInfo {
  startDate: string | null;
  endDate: string | null;
  expectedEpisodes: number | null;
  /** 등록된 본방 요일(0=일 … 6=토) — 같은 시각의 다른 요일 재방을 회차 이력에서 뺄 때 쓴다 */
  weekdays: number[];
  predecessor: { label: string; p2049: number | null; household: number | null } | null;
}

interface FeaturedRow {
  category: string | null;
  broadcast_start_date: string | null;
  broadcast_end_date: string | null;
  expected_episode_count: number | null;
  broadcast_time: string | null;
  broadcast_day_of_week: string[] | null;
  display_name: string | null;
  programs: { canonical_name: string; channel_id: string } | { canonical_name: string; channel_id: string }[] | null;
}

const programOf = (r: FeaturedRow) => (Array.isArray(r.programs) ? (r.programs[0] ?? null) : r.programs);
const DOW = "일월화수목금토";
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const minutesOf = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

async function loadAverage(supabase: SupabaseClient, f: FeaturedRow): Promise<{ p2049: number | null; household: number | null } | null> {
  const prog = programOf(f);
  if (!prog || !f.broadcast_start_date || !f.broadcast_end_date || !f.broadcast_time) return null;
  const [{ data: progs }, { data: targets }] = await Promise.all([
    supabase.from("programs").select("id, canonical_name").eq("channel_id", prog.channel_id).ilike("canonical_name", `${prog.canonical_name.slice(0, 2)}%`),
    supabase.from("targets").select("id, label").in("label", ["수도권 2049", "전국 유료가구"]),
  ]);
  const key = normalizeProgramCanonicalName(prog.canonical_name);
  const ids = ((progs ?? []) as { id: string; canonical_name: string }[]).filter((p) => normalizeProgramCanonicalName(p.canonical_name) === key).map((p) => p.id);
  const t2049 = ((targets ?? []) as { id: string; label: string }[]).find((t) => t.label === "수도권 2049")?.id;
  const tHh = ((targets ?? []) as { id: string; label: string }[]).find((t) => t.label === "전국 유료가구")?.id;
  if (ids.length === 0 || !t2049) return null;
  const { data } = await supabase
    .from("ratings")
    .select("broadcast_date, start_time, rating, target_id")
    .in("program_id", ids)
    .in("target_id", tHh ? [t2049, tHh] : [t2049])
    .eq("source_type", "nielsen_daily")
    .gte("broadcast_date", f.broadcast_start_date)
    .lte("broadcast_date", f.broadcast_end_date)
    .limit(1000);
  // 본방만: 등록 요일 + 등록 시각 ±30분, 하루 한 회차
  const slot = minutesOf(f.broadcast_time);
  const days = f.broadcast_day_of_week ?? [];
  const byDate = new Map<string, { p: number | null; h: number | null }>();
  for (const r of (data ?? []) as { broadcast_date: string; start_time: string; rating: number | null; target_id: string }[]) {
    if (r.rating === null || Math.abs(minutesOf(r.start_time) - slot) > 30) continue;
    if (days.length > 0 && !days.includes(DOW[new Date(`${r.broadcast_date}T00:00:00Z`).getUTCDay()])) continue;
    const cur = byDate.get(r.broadcast_date) ?? { p: null, h: null };
    const k = r.target_id === t2049 ? "p" : "h";
    cur[k] = Math.max(cur[k] ?? 0, Number(r.rating));
    byDate.set(r.broadcast_date, cur);
  }
  const rows = [...byDate.values()];
  if (rows.length === 0) return null;
  // 회차가 절반도 안 잡히면(이름 표기 차이 등) 평균을 내세우지 않는다
  if (f.expected_episode_count && rows.length < f.expected_episode_count / 2) return null;
  return { p2049: mean(rows.map((r) => r.p).filter((v): v is number => v !== null)), household: mean(rows.map((r) => r.h).filter((v): v is number => v !== null)) };
}

/** 키: `${채널코드}__${등록 프로그램명}` */
export async function loadReviewSeriesInfo(
  supabase: SupabaseClient,
  rows: { broadcast_channel_code: string; whitelist_program_name: string }[],
  channelIdByCode: Map<string, string>,
  asOfDate: string
): Promise<Map<string, ReviewSeriesInfo>> {
  const out = new Map<string, ReviewSeriesInfo>();
  try {
    const { data } = await supabase
      .from("featured_content")
      .select("category, broadcast_start_date, broadcast_end_date, expected_episode_count, broadcast_time, broadcast_day_of_week, display_name, programs(canonical_name, channel_id)")
      .not("broadcast_start_date", "is", null)
      .lte("broadcast_start_date", asOfDate);
    const all = (data ?? []) as unknown as FeaturedRow[];
    await Promise.all(
      rows.map(async (row) => {
        const channelId = channelIdByCode.get(row.broadcast_channel_code);
        const name = normalizeProgramCanonicalName(row.whitelist_program_name); // 등록명 또는 화면 표시명(display_name)
        const cur = all
          .filter((f) => {
            const p = programOf(f);
            return p && p.channel_id === channelId && [p.canonical_name, f.display_name].some((n) => n && normalizeProgramCanonicalName(n) === name) && (!f.broadcast_end_date || f.broadcast_end_date >= asOfDate);
          })
          .sort((a, b) => b.broadcast_start_date!.localeCompare(a.broadcast_start_date!))[0];
        if (!cur) return;
        let predecessor: ReviewSeriesInfo["predecessor"] = null;
        if (cur.broadcast_end_date === asOfDate && cur.category?.includes("드라마")) {
          const prev = all
            .filter((f) => {
              const p = programOf(f);
              return p && p.channel_id === channelId && f.category === cur.category && f.broadcast_end_date !== null && f.broadcast_end_date < cur.broadcast_start_date!;
            })
            .sort((a, b) => b.broadcast_end_date!.localeCompare(a.broadcast_end_date!))[0];
          const avg = prev ? await loadAverage(supabase, prev) : null;
          if (prev && avg) predecessor = { label: `<${prev.display_name ?? programOf(prev)!.canonical_name}>`, ...avg };
        }
        out.set(`${row.broadcast_channel_code}__${row.whitelist_program_name}`, {
          startDate: cur.broadcast_start_date,
          endDate: cur.broadcast_end_date,
          expectedEpisodes: cur.expected_episode_count,
          weekdays: (cur.broadcast_day_of_week ?? []).map((d) => DOW.indexOf(d)).filter((i) => i >= 0),
          predecessor,
        });
      })
    );
  } catch {
    out.clear();
  }
  return out;
}
