import type { LandmarkStop } from '../types/campus';

/**
 * Curated iconic landmarks of Yan'an University New Campus (calibrated to the >30m multi-tier terraced elevation!)
 */
export const LANDMARK_STOPS: LandmarkStop[] = [
  {
    id: 'overview',
    name: '全景俯瞰',
    subtitle: '绿十字轴 · 30米级差黄土台地',
    zone: '全校',
    cameraPos: [720, 295, 420],
    targetPos: [100, 18, 20],
    desc: '延安大学新城校区由清华大学建筑设计研究院规划设计，占地约1271亩，东西高差达30余米，自东门公学北路逐级台地攀升至西南汇苑高台与北侧鲁艺园区。'
  },
  {
    id: 'main_gate',
    name: '正校门 · 红星广场',
    subtitle: '公学北路1号 · 校名石与阶梯台地',
    zone: '东校前区',
    cameraPos: [588, 34, 92],
    targetPos: [445, 9, 32],
    walkPos: [528, 36],
    desc: '延安大学新城校区正校门（东门），中轴矗立巨型红字「延安大学」花岗岩校名石，南北对称黄砂岩真圆拱门房，沿红星广场大台阶逐级登临图书馆。'
  },
  {
    id: 'library',
    name: '图书馆 · 博物馆组团',
    subtitle: '真3D窑洞拱券 · 退台双翼地标',
    zone: '核心文化区',
    cameraPos: [448, 72, 92],
    targetPos: [294, 24, 15],
    walkPos: [388, 30],
    desc: '坐落于第二级台地（高出东门约10米）：一层延安本土黄砂岩真圆拱长廊配十字花格女儿墙，上层逐级退台如现代窑洞聚落。'
  },
  {
    id: 'skybridge',
    name: '轩辕大道 · 跨街天桥',
    subtitle: '南北校区立体连桥 · 车行下穿',
    zone: '南北枢纽',
    cameraPos: [448, 36, -150],
    targetPos: [358, 14, -203],
    walkPos: [358, -162],
    desc: '横跨下沉式轩辕大道的双幅宽阔景观连桥，高悬路面约6.5米，无缝平接南区文化台地与北区行政楼、体育中心及致知园，实现校园人车立体分流。'
  },
  {
    id: 'sports_center',
    name: '延安大学体育中心',
    subtitle: '十四运会乒乓球主馆 · 游泳馆',
    zone: '东北运动区',
    cameraPos: [580, 76, -195],
    targetPos: [436, 24, -328],
    walkPos: [436, -228],
    desc: '第十四届全国运动会乒乓球比赛主场馆与标准游泳馆，一层黄砂岩圆拱柱廊，南馆屋顶设圆形筒状天窗阵列，北馆设平行条形天窗带。'
  },
  {
    id: 'admin',
    name: '行政楼与致知园',
    subtitle: '9层石材塔楼 · 碧水九曲栈桥',
    zone: '北区中轴',
    cameraPos: [388, 66, -420],
    targetPos: [286, 22, -326],
    walkPos: [305, -238],
    desc: '新校区行政中枢，9层暖黄石材塔楼配六柱门廊与立面肋柱，南接跨轩辕大道双天桥，北依致知园碧绿景观湖与九曲木栈桥。'
  },
  {
    id: 'info_tower',
    name: '信息大厦 · 明书园',
    subtitle: '11层双子塔 · 玻璃中庭 · 书亭',
    zone: '东南科研区',
    cameraPos: [478, 86, 392],
    targetPos: [360, 34, 272],
    walkPos: [350, 322],
    desc: '新校区最高标志性科研实验楼之一，由对称11层双塔、黄砂岩圆拱基座与玻璃采光中庭构成；南邻明书园、侯明书纪念雕像与六角书亭。'
  },
  {
    id: 'student_center',
    name: '大学生活动中心',
    subtitle: '退台玻璃中庭 · 学生活动枢纽',
    zone: '东区南侧',
    cameraPos: [535, 56, 185],
    targetPos: [426, 18, 110],
    walkPos: [385, 125],
    desc: '集思政教育、文艺排练、学生社团与学工办公于一体的现代化退台式综合场馆。'
  },
  {
    id: 'luxun_art',
    name: '鲁迅艺术学院',
    subtitle: '音乐楼 · 美术楼 · 露天台地剧场',
    zone: '北区高台',
    cameraPos: [565, 86, -555],
    targetPos: [432, 34, -658],
    walkPos: [382, -648],
    desc: '雄踞校园最北端高台（高出轩辕大道近20米），包含音乐楼、百海凝音乐厅、美术楼、鲁迅美术馆及依坡而建的半圆形台地剧场。'
  },
  {
    id: 'teaching_zone',
    name: '公共教学楼群 · 二校门',
    subtitle: '1#–5#教学楼 · 屋顶花园 · 砂岩连廊',
    zone: '中心教学区',
    cameraPos: [148, 96, 255],
    targetPos: [-22, 26, 175],
    walkPos: [45, 195],
    desc: '沿阶梯台地逐级抬升的1#–5#公共教学楼及各学院楼群，通过黄砂岩圆拱基座与风雨连廊贯通，屋顶覆土绿化形成空中花园。'
  },
  {
    id: 'stadium',
    name: '体育学院 · 田径场',
    subtitle: '400m塑胶跑道 · 东看台体育学院 · 防护围栏',
    zone: '中北运动区',
    cameraPos: [165, 92, 65],
    targetPos: [162, 20, -76],
    walkPos: [160, 12],
    desc: '坐落于17.5米高台的400米标准塑胶田径场与足球场，东侧大型看台兼体育学院教学办公楼（下设多级台阶衔接博物馆与图书馆），西侧为主席台看台，外围设一圈运动防护围栏。'
  },
  {
    id: 'huiyuan',
    name: '汇苑生活区',
    subtitle: '汇苑5–18号公寓 · 32米高台社区',
    zone: '西南高台',
    cameraPos: [-125, 118, 695],
    targetPos: [-355, 42, 475],
    walkPos: [-225, 425],
    desc: '坐落于校园最高台地（高出东校门约30米）的汇苑5#–18#学生公寓群，配备3D立体阳台、汇苑/西/风味餐厅与商业步行街，俯瞰全校风貌。'
  },
  {
    id: 'wenyuan',
    name: '文苑生活区 · 文学院',
    subtitle: '文苑1–4号 · 文苑餐厅 · 文学院',
    zone: '北区西侧',
    cameraPos: [120, 86, -415],
    targetPos: [275, 34, -580],
    walkPos: [255, -555],
    desc: '位于校园北区二层高台的文苑学生公寓组团、文苑餐厅与文学与新闻传播学院。'
  }
];
