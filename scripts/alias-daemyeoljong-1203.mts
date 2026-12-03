// 대멸종(ENA Story, 2026-12-02~)과 「대멸종: 최후의 생존자들 (서바이빙 어스)」(OLIFE·skyUHD, 2026-09-28~11-02)를 한 작품으로 묶는다
// (사용자 확정 2026-12-03 — 같은 프로그램, 채널마다 제목 표기만 다름). 데이터만 바꾼다(스키마 변경 없음).
// 대표 키는 표시 이름 지정(WORK_DISPLAY_OVERRIDES)이 걸려 있는 '대멸종최후의생존자들'로 두어 화면 이름이 "대멸종: 최후의 생존자들 (서바이빙 어스)"로 나오게 한다.
// '채널A스페셜(기후위기특별기획 대멸종의 시대 숲)'은 타사 채널 별개 특집이라 합치지 않는다.
// 실행: npx tsx --env-file=.env scripts/alias-daemyeoljong-1203.mts [--dry]
import { supabase } from "../src/lib/supabase";

const DRY = process.argv.includes("--dry");
const ALIAS = "대멸종";
const GROUP = "대멸종최후의생존자들";

const { data: have, error } = await supabase.from("program_identity").select("key").in("key", [ALIAS, GROUP]);
if (error) throw new Error(`식별 행 조회 실패: ${error.message}`);
if ((have ?? []).length !== 2) throw new Error(`식별 행이 두 개가 아님: ${JSON.stringify(have)}`);

console.log(`별칭 ${ALIAS} → ${GROUP}`);
if (!DRY) {
  const { error: e1 } = await supabase.from("program_alias").upsert(
    [{ alias_key: ALIAS, group_key: GROUP, rule: "manual", status: "confirmed", source: "MANUAL", note: "사용자 확정 2026-12-03 — ENA Story '대멸종' = OLIFE·skyUHD '대멸종: 최후의 생존자들 (서바이빙 어스)' 같은 프로그램" }],
    { onConflict: "alias_key" }
  );
  if (e1) throw new Error(`별칭 저장 실패: ${e1.message}`);
  const { data: n, error: e2 } = await supabase.rpc("apply_program_aliases");
  if (e2) throw new Error(`별칭 반영 실패: ${e2.message}`);
  console.log(`작품 묶음 반영 ${n}행`);
}
const { data: after } = await supabase.from("program_identity").select("key, group_key, own_channels, airings_total").in("key", [ALIAS, GROUP]);
console.log(JSON.stringify(after));
