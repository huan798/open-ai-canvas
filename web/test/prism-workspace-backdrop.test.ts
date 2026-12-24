import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const read = (path: string) => readFileSync(resolve(import.meta.dir, "..", path), "utf8");

test("prism backdrop only paints on the workspace root, not the nested settings workspace", () => {
    const layout = read("src/layouts/user-layout.tsx");
    const shell = read("src/themes/prism/shell.css");
    const settings = read("src/pages/settings/index.tsx");

    // 设置页复用 app-user-workspace 作为局部 token 作用域，外层布局必须带独立根标记。
    expect(settings).toContain("settings-page app-workspace-page app-user-workspace");
    expect(layout).toContain('"app-user-workspace app-workspace-root h-dvh');
    expect(shell).toContain(':root[data-skin="prism"] .app-user-workspace.app-workspace-root::before');
    expect(shell).toContain(':root[data-skin="prism"] .app-user-workspace.app-workspace-root:not(.app-spatial-workspace)::before');
    expect(shell).not.toContain(':root[data-skin="prism"] .app-user-workspace::before');
    // 设置页自身不再铺不透明底，避免挡住外层背景与粒子层。
    expect(shell).toContain(':root[data-skin="prism"] .app-user-workspace .settings-page,');
});
