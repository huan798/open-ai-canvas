import { registerThemePack } from "../registry";
import type { ThemePack } from "../types";

import { PRISM_CANVAS_THEMES } from "./canvas";
import { PRISM_SKIN, PRISM_SKIN_ID } from "./skin";

// 导入顺序 = 级联顺序：令牌 → 排版/材质 → 外壳 → 页面修正 → 具体页面
import "./tokens.css";
import "./theme.css";
import "./shell.css";
import "./pages.css";
import "./create.css";
import "./library.css";
import "./drama.css";
import "./canvas.css";

/** 幕棱镜：柔暖白 × 墨蓝黑，毛玻璃面 + 靛蓝紫光谱渐变。样式全部挂在 :root[data-skin="prism"] 下。 */
export const prismTheme: ThemePack = {
    id: PRISM_SKIN_ID,
    name: "幕棱镜",
    skin: PRISM_SKIN,
    canvas: { themes: PRISM_CANVAS_THEMES },
    copy: { homeHeading: "一个故事千种色彩" },
};

registerThemePack(prismTheme);

export default prismTheme;
// 故意不提供 agentOrb / signalArt / creditMark / notFound：
// 缺失的能力自动回落到上游组件，少一处就少一处视觉回归面。不要顺手补它们。
