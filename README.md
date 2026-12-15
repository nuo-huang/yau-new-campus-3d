# 延安大学新城校区 · Three.js 3D 实景复刻漫游系统

> **在线体验地址 (GitHub Pages)**：https://nuo-huang.github.io/yau-new-campus-3d/

基于 **Three.js + Vite + TypeScript** 构建的**延安大学新城校区（陕西省延安市新区公学北路 1 号）**高精度交互式 3D 校园实景复刻项目。

本项目以 **OpenStreetMap 真实矢量测绘数据**（86 栋建筑轮廓、145 个 OSM Simple 3D 分层分体结构、410 条校园道路/步道/台阶、15 处广场、400m 标准田径场、天桥、景观湖与校园雕塑）和 **Open-Meteo Copernicus DEM 真实高程网格** 为底图，并参照清华大学建筑设计研究院（THAD）规划图纸与实景照片，对全校标志性地标进行了精细化 3D 建模与程序化 PBR 材质还原。

---

## 核心特色

- **真实地理与 3D 建筑测绘还原**
  - 按真实经纬度比例（基准点 `36.638°N, 109.469°E`）复刻 **1.48 km × 1.06 km** 新城校区全貌及周边延安黄土高原沟壑地貌。
  - 结合“削山填沟”台地特征：校内呈现西高东低、北高南低的建筑台地，校外自然衔接真实黄土高原梁峁高程。
- **清华大学建筑设计研究院（THAD）标志性地标精修建模**
  - **东正校门（主入口）**：开敞式礼仪门区，中轴巨型花岗岩红字「延安大学」校名石 + 南北对称黄砂岩拱门与四道竖向窄窗门房 + 红星广场花岗岩仪仗大道 + 动态飘扬五星红旗国旗台。
  - **图书馆 · 博物馆 · 文汇讲堂组团**：一层延安本土黄砂岩连续窑洞拱券长廊、二至六层逐层退台窑洞立面、中央玻璃中庭与阶梯扶壁大台阶。
  - **延安大学体育中心（十四运会场馆）**：南侧乒乓球比赛主场馆屋顶圆形筒状天窗阵列 + 北侧游泳馆条形天窗带 + 连续黄砂岩拱廊与玻璃门厅。
  - **行政楼与致知园景观湖**：轩辕大道北侧 9 层暖黄石材塔楼、对称六柱门廊、跨街双人行天桥与镜面景观水池。
  - **信息大厦 & 明书园**：20 个真实 3D 分体模块构成的 11 层双子塔与玻璃采光中庭，毗邻明书园、侯明书像与六角书亭。
  - **鲁迅艺术学院组团**：音乐楼、百海凝音乐厅、美术楼、鲁迅美术馆与露天台地剧场。
  - **二校门牌坊、公共教学楼群（1#–5#屋顶绿化花园与黄砂岩连廊）、汇苑/文苑宿舍与餐厅群、400m 标准田径场、校园雕塑（延大记忆、开学典礼、陶行知、解放日报）与历史军事展品**。
- **程序化 PBR 材质与电影级昼夜光影**
  - 零外部重型贴图依赖：黄砂岩、陕北劈开砖、红砖、阳台宿舍立面、反光玻璃幕墙、塑胶跑道、条纹草坪与花岗岩广场均由 Canvas 程序化实时生成（含反照率、凹凸贴图与夜景自发光窗格）。
  - 自定义 GLSL 物理大气天空盒 + PMREM 环境反射 + ACES Filmic 色调映射 + UnrealBloom 泛光。
  - 支持 **清晨 / 正午 / 黄土金秋 / 璀璨夜景** 一键切换与 **0:00–24:00 连续时间轴拖动**。
- **多视角沉浸式漫游与交互导览**
  - **自由航拍（Orbit）**：左键旋转、右键平移、滚轮缩放、WASD 自由平飞。
  - **第一人称漫步（Walk）**：WASD / 方向键贴合真实地形坡度行走，`Shift` 加速，鼠标拖拽环顾校园。
  - **电影环绕巡航（Tour）**：自动在 12 个校园经典机位间平滑穿梭。
  - **实时 2D OSM 校园平面小地图**：同步显示镜头朝向与视野扇形，点击小地图任意位置即可瞬间飞达。
  - **建筑信息检视面板**：点击校园内任意建筑即可查看名称、层数、基底面积与建筑介绍，并支持一键飞近观赏或落脚漫步。

---

## 本地运行

需要 Node.js >= 18：

```bash
# 安装依赖
npm install

# 启动本地开发服务器
npm run dev

# 构建生产版本（输出到 dist/）
npm run build

# 本地预览生产构建
npm run preview
```

---

## 在线部署说明

本项目已完成 GitHub Pages 静态发布（`gh-pages` 分支），访问地址：https://nuo-huang.github.io/yau-new-campus-3d/

如需改为 GitHub Actions 自动部署，可将 [docs/github-pages-workflow.yml](./docs/github-pages-workflow.yml) 复制到 `.github/workflows/deploy.yml` 并在仓库 **Settings → Pages** 中将 Source 切换为 **GitHub Actions**。

---

## 目录结构

```text
yau-new-campus-3d/
├── .github/workflows/deploy.yml     # GitHub Pages 自动构建部署
├── index.html                       # 入口页面与玻璃拟态 HUD
├── scripts/
│   ├── fetch-osm.mjs                # OpenStreetMap v0.6 矢量抓取脚本
│   ├── fetch-elevation.mjs          # Open-Meteo DEM 高程抓取脚本
│   └── process-campus-data.mjs      # OSM + DEM 地理坐标投影与3D分体归并脚本
└── src/
    ├── data/campus-data.json        # 离线静态校园矢量与高程数据 (~216 KB)
    ├── scene/
    │   ├── textures.ts              # 程序化 PBR 材质工厂（含夜景自发光）
    │   ├── terrain.ts               # 校内台地 + 校外真实 DEM 黄土高原地形引擎
    │   ├── architecturalBuilders.ts # 86 栋建筑与核心地标精细化 3D 建模器
    │   ├── campusEnvironment.ts     # 路网、天桥、广场、田径场、水体、绿植、小白车
    │   ├── atmosphere.ts            # GLSL 天空盒、太阳/月光、星空与昼夜切换
    │   ├── landmarks.ts             # 12 个经典地标导览机位
    │   └── cameraController.ts      # 航拍 / 漫步 / 巡航多模式相机控制器
    ├── ui/hud.ts                    # 交互面板、建筑检视器、3D名牌与2D小地图
    ├── styles/main.css              # 界面样式
    ├── types/campus.ts              # TypeScript 类型定义
    └── main.ts                      # 渲染管线、后处理泛光与主循环
```

---

## 数据与开源许可

- 校园基础矢量轮廓与道路数据来源于 [OpenStreetMap](https://www.openstreetmap.org/) 贡献者（ODbL 许可）。
- 地形高程数据来源于 [Open-Meteo Elevation API](https://open-meteo.com/)（Copernicus DEM）。
- 本项目源代码采用 [MIT License](./LICENSE) 开源。
