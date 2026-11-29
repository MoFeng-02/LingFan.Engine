/**
 * 组合根（React 形态）：装配适配器 → 加载组装工程 → 建引擎 → 挂载展示层。
 *
 * 与骨架的差别只有「谁渲染页面结构」：这里先把 `App` 挂到 `#app`，再读节点句柄——
 * 引擎要的 18 个节点由 `App.tsx` 渲染出来，挂载前 `must` 只会抛。骨架的 `src/host/`
 * 一行未改：它操作的是 `StageDom` 句柄表，不认识 React。
 *
 * 页面的层结构在 `src/App.tsx`，样式在 `src/styles/stage.css`（两者都来自模板骨架，
 * 本层只替换入口与组合根）。
 */
import { createElement, StrictMode } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { MANIFEST_FILE } from "@lingfan-engine/core";
import { DEFAULT_TEXT_CPS, DEFAULT_TOAST_MS } from "@lingfan-engine/ui";
import {
  bootHost,
  createNativePorts,
  must,
  optional,
  reportBootFailure,
  type StageDom,
} from "./host";
import { STORIES } from "./stories";
import { LANGS } from "./langs";
import { controlsStore } from "./controls";
import { mountStore } from "./mounts";
import { bodyStore, scenes } from "./scenes";
import { App } from "./App.tsx";

/**
 * 工程清单与故事文件：**都在应用资源根 `Resources/` 内**。
 * 宿主把 `Resources` 作为静态根，故逻辑路径就是清单名 / `Stories/**`。
 * 清单名取引擎契约里的 `MANIFEST_FILE`（组装、写回、定位资源根共用同一个声明）；
 * 故事表在 `./stories`（唯一出口，各形态共用），内容由构建期扫描资源根得出。
 */

/** 页面节点句柄表：每个 id 都必须由 `App.tsx` 渲染（缺一个 `must` 当场抛） */
function readDom(): StageDom {
  return {
    viewport: must("#stage-viewport"),
    stageRoot: must("#stage-root"),
    shake: must("#stage-shake"),
    shellUi: must("#shell-ui"),
    stage: must("#stage"),
    dialogue: must("#dialogue"),
    speaker: must("#speaker"),
    text: must("#text"),
    hint: must("#hint"),
    nvl: must("#nvl"),
    choices: must("#choices"),
    notifications: must("#notifications"),
    toolbar: must("#toolbar"),
    slot: must<HTMLSelectElement>("#slot"),
    save: must<HTMLButtonElement>("#save"),
    load: must<HTMLButtonElement>("#load"),
    // 语言选择器（可选）：App 给了就有语言下拉，不给则语言只能由代码切换
    lang: optional<HTMLSelectElement>("#lang"),
    // 工具条「存档」标签（可选）：给了就随语言切换重画
    saveLabel: optional("#save-label"),
    transition: must("#transition"),
    error: must("#error"),
    // 历史面板槽位（可选）：本层 App 没给就 null，回看与回溯不装、游戏照跑
    history: optional("#history"),
    // 偏好面板槽位（可选）：本层 App 没给就 null，面板不装、游戏照跑
    prefs: optional("#prefs"),
    // UI 挂载层槽位（可选）：本层不给就 null，`mount` 命令只改状态、没有组件出现
    mounts: optional("#mounts"),
    // 列身体槽位（可选）：本层不给就 null，`body` 只改状态、没有组件出现
    body: optional("#body"),
    // 小游戏挂载点（可选）：本层不给就 null，引擎让出控制权时挂载分支静默返回
    minigame: optional("#minigame"),
  };
}

/** 挂载页面结构；失败（含节点缺失）写进页面错误条，不留白屏 */
function mountApp(): StageDom | undefined {
  try {
    const container = document.querySelector("#app");
    if (container === null) throw new Error("宿主缺少节点：#app");
    /**
     * 必须同步提交后再读节点。
     *
     * `createRoot().render()` 是并发渲染，只保证「稍后」提交——紧接着 `readDom()`
     * 读到的还是空容器，取节点当场就抛，页面停在白屏。
     * `flushSync` 把这次渲染强制同步落地，读节点时才拿得到 `App` 渲染出的结构。
     * StrictMode 只影响开发期的重复渲染提示，不改变侧建行为：引擎在下面单独启动。
     */
    flushSync(() => {
      createRoot(container).render(
        createElement(StrictMode, null, createElement(App)),
      );
    });
    return readDom();
  } catch (error) {
    console.error(error);
    return undefined;
  }
}

const dom = mountApp();
if (dom !== undefined) {
  void bootHost({
    dom,
    manifestFile: MANIFEST_FILE,
    stories: STORIES,
    // 语言清单：构建期扫描 Resources/Lang/ 的产物（加语言目录不必改名单）
    langs: LANGS,
    defaultCps: DEFAULT_TEXT_CPS,
    toastDurationMs: DEFAULT_TOAST_MS,
    // 直达列 id：由开发脚本经环境变量下发，缺省即从入口列开始
    entry: import.meta.env.VITE_LFEN_ENTRY,
    // 桌面壳里换成原生存档端口；浏览器里返回 undefined，端口走 Web 缺省实现
    ports: createNativePorts(),
    historyContainer: dom.history,
    prefsContainer: dom.prefs,
    // UI 挂载落法由 React 接管：`#mounts` 的子节点归 `UiHost` 渲染，
    // 宿主再往里写节点就会与 React 的渲染树打架（所以不传 mountsContainer）
    onMounts: (raw) => mountStore.set(raw),
    // 列身体落法由 React 接管：`#body` 的子节点归 `BodyHost` 渲染（所以不传 bodyContainer）
    onBody: (view) => bodyStore.set(view),
    // 「名字 → 身体组件」表：来自生成物（经 ./scenes 唯一出口）——不交表身体层查空表，
    // 每个身体都会报「未注册」（落法与表是两件事，缺一即断链）
    scenesTable: scenes,
    // 操作句柄另走一条路：值进 mountStore（随存档），句柄进 controlsStore（不进快照）
    onControls: (controls) => controlsStore.set(controls),
  }).catch((error: unknown) => {
    reportBootFailure(dom, error);
  });
}
