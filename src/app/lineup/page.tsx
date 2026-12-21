// 라인업 화면 — 자사 오리지널·사업형 라인업과 경쟁사(지상파·종편·tvN 등) 드라마 라인업(2026-11-24, docs/lineup/LINEUP_DESIGN.md).
// 주소 쿼리: view=own|compare|list, from=YYYY-MM, len=3|6|8|12, ch=ENA,ENA_PLAY, genre=drama,…, dow=1,2, density=comfy|compact, sel=<구간 id>.
// 기본: 자사 라인업, 지난달부터 8개월. 저장(엑셀)·인쇄(PDF)는 화면의 '저장·인쇄'에서 조건을 골라 /lineup/print · /api/lineup/export로 연다.
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { kstToday } from "@/lib/workspace/dates";
import { parseLineupQuery, weekStartOf } from "@/lib/lineup/viewModel";
import LineupView, { CAN_COOKIE } from "./LineupView";

export const metadata: Metadata = { title: "라인업" };
export const dynamic = "force-dynamic";

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function LineupPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  // 기본 시작 = 오늘이 든 주의 월요일(사용자 요청 2026-11-26: 오늘 기준 앞으로의 라인업이 오른쪽으로 보이게), 캘린더 기본 = 이번 달
  const today = kstToday();
  const defaultFrom = weekStartOf(today);
  const defaultMonth = today.slice(0, 7);
  const q = parseLineupQuery((k) => first(sp[k]), defaultFrom, defaultMonth);
  // 밀도는 주소에 없으면 이 브라우저에 기억한 값(쿠키, 2026-11-26 리디자인)
  const jar = await cookies();
  if (!first(sp.density) && jar.get("lineup_density")?.value === "compact") q.density = "compact";
  // 캘린더 '방영 가능' 채널도 주소에 없으면 이 브라우저에서 마지막으로 고른 채널(2026-12-21 — 채널 담당은 대개 자기 채널만 본다). 'none'은 끈 상태를 기억한 값.
  const lastCan = jar.get(CAN_COOKIE)?.value;
  if (!first(sp.can) && lastCan && lastCan !== "none" && /^[A-Z_]{2,12}$/.test(lastCan) && lastCan !== "ENA") q.can = lastCan;
  const sel = first(sp.sel);
  return <LineupView initial={{ ...q, sel: sel && /^[0-9a-f-]{36}$/.test(sel) ? sel : null }} defaultFrom={defaultFrom} defaultMonth={defaultMonth} />;
}
