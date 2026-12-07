// Auto-generated story & mission metadata faithful to original 岳麓信标
export interface StoryChapter {
  title: string;
  codeName: string;
  timestamp: string;
  footage: number;
  duration: number;
  insert: "radio" | "trace" | "terminal" | "bridge" | "campus";
  accent: string;
  locations: [number, string][];
  beats: [number, string, string][];
}

export const STORIES: StoryChapter[] = [
  {
    title: "中南告急",
    codeName: "OP-YUELU // 01",
    timestamp: "18:42 CST · 长沙河西",
    footage: 11,
    duration: 16,
    insert: "radio",
    accent: "#ffbd82",
    locations: [
      [0, "中南大学 · 校本部校门"],
      [1.42, "中南大学 · 中南鸟巢"],
      [2.86, "岳麓山道 · 傍晚"],
      [11, "前锋战术背包 · 短波电台"]
    ],
    beats: [
      [0, "电台里反复播放的广播", "湖南大学攻打了过来，\n中南必将解放湖大"],
      [2.9, "指挥部", "校门没回话。前锋，你过去看看。"],
      [7.1, "前锋", "听见了。我走山道。"],
      [11.45, "前锋", "又是这句。连停顿都一样。"]
    ]
  },
  {
    title: "夜班检修厂",
    codeName: "OP-REFINERY // 02",
    timestamp: "21:15 CST · 检修总厂",
    footage: 11,
    duration: 16,
    insert: "trace",
    accent: "#ffc383",
    locations: [
      [0, "湖南大学 · 大礼堂"],
      [1.5, "检修厂外环"],
      [6.35, "检修厂 · 总装线"],
      [11, "检修厂外 · 线路追踪"]
    ],
    beats: [
      [0.2, "前锋", "信号就在厂里。"],
      [3.45, "指挥部", "跟着电缆走。日志在总装线。"],
      [7.15, "前锋", "门里还有动静。机器没停。"],
      [11.45, "前锋", "我去断总装线。日志我带回来。"]
    ]
  },
  {
    title: "山脊总部",
    codeName: "OP-RIDGE // 03",
    timestamp: "01:08 CST · 岳麓山脊",
    footage: 12,
    duration: 17.5,
    insert: "terminal",
    accent: "#a3d8ff",
    locations: [
      [0, "岳麓山 · 爱晚亭"],
      [1.65, "山脊 · 悬空栈桥"],
      [7.08, "山脊总部"],
      [12, "检修厂日志 · 两份停火回执"]
    ],
    beats: [
      [0.2, "指挥部", "总装线停了。记录指向山脊。"],
      [4.15, "前锋", "下面断了。我从栈桥上去。"],
      [7.95, "指挥部", "信标还离线。得从控制台接上。"],
      [12.85, "前锋", "等一下……这两份都签了停火。"]
    ]
  },
  {
    title: "湘江终局",
    codeName: "OP-RIVER // 04",
    timestamp: "05:36 CST · 湘江两岸",
    footage: 11,
    duration: 16.5,
    insert: "bridge",
    accent: "#abe9e5",
    locations: [
      [0, "湘江 · 晨雾"],
      [4.0, "双层浮桥"],
      [7.5, "停火塔"],
      [11, "湘江两岸 · 短波联络"]
    ],
    beats: [
      [0.2, "湖大值班员", "湖大值班室。前锋，听得到吗？"],
      [4.15, "指挥部", "短波通了。双塔还扣着广播。"],
      [7.85, "前锋", "我去停火塔。你别挂。"],
      [11.55, "湖大值班员", "行，我就在这儿。"]
    ]
  },
  {
    title: "最中幻想",
    codeName: "EPILOGUE // CEASEFIRE",
    timestamp: "07:45 CST · 联合校区",
    footage: 12,
    duration: 18.5,
    insert: "campus",
    accent: "#f9d69a",
    locations: [
      [0, "停火之后 · 湘江两岸"],
      [4.0, "中南与湖大 · 联合校区"],
      [12, "开学日 · 湘江步道"]
    ],
    beats: [
      [0.2, "旁白", "那天一早，两岸都收到了停火广播。"],
      [4.45, "旁白", "再开学时，中南和湖大已经合并。"],
      [8.45, "前锋", "去上课，还是走那条路？"],
      [12.65, "湖大值班员", "走桥上吧。你快迟到了。"]
    ]
  }
];

export const MISSION_RECEIPTS: string[] = [
  "校门的机械封锁已解除。异常信号指向检修厂。",
  "总装线停机。日志取回，记录指向山脊控制台。",
  "山脊信标已接通。停火广播还差湘江这一站。",
  "停火塔已接通。中南、湖大均收到广播。"
];
