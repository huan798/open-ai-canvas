import type { SkinDefinition } from "@/lib/skin-themes";
import definitions from "../../../../backend/internal/app/appearance_theme_packs.json";

export const PRISM_SKIN = definitions.prism as SkinDefinition;
export const PRISM_SKIN_ID = PRISM_SKIN.id;
// 皮肤数据与后端共用同一份 JSON（和 longying-ink / yunhe-xianguan 一样），只写一处。
