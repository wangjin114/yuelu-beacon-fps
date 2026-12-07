globalThis.yueluModCatalog = {
  mods: [
    {
      id: 'hollow-knight-hornet',
      name: '大黄蜂',
      version: '1.12.1',
      description: '大黄蜂经典Boss复刻',
      entry: './hornet/main.js',
      enable: false
    },
    {
      id: 'hnu-relay-maze',
      name: '湖大旧信号站',
      version: '4.3.0',
      description: '多人续章。',
      entry: './gpt/hnu-relay-maze.js',
      enable: true
    },
    {
      id: 'hard-mode',
      name: '极限难度',
      version: '1.0.0',
      description: '大幅提高敌人速度、射程、射速与弹幕数量，并持续从镜头外增援。',
      entry: './test/hard-mode.js',
      enable: false
    },
    {
      id: 'new-five',
      name: '新五关试炼',
      version: '1.1.0',
      description: '五个新关卡和新的武器。',
      entry: './test/newfive.js',
      enable: false
    },
    {
      id: 'signal-courier',
      name: '信标速递',
      version: '1.0.0',
      description: '单人挑战。四关共八条路线，碰金箱取件、找青色签收站。送达赢奖牌、弹药和额外分数。',
      entry: './gpt/signal-courier.js',
      enable: false
    },
    {
      id: 'echo-double',
      name: '回声分身',
      version: '1.0.0',
      description: '单人游玩。按 E 或点击「回声」，让分身重演过去五秒的走位，以轻型脉冲复现射击并吸引敌人。抵达新检查点或手刃击破巡逻机可充能。',
      entry: './gpt/echo-double.js',
      enable: false
    },
    {
      id: 'arithmetic-gates',
      name: '算符弹门',
      version: '1.9.3',
      description: '单人游玩。每关 9 扇弹门在各自的隐藏圆区内随机换位置，2 到 9 的数字越大越少。每关额外部署 5 台地面巡逻机和 5 台无人机。过门按算式改变弹数，有多发时会扇形散射。除法向下取整，上限 12 发。',
      entry: './gpt/arithmetic-gates.js',
      enable: false
    }
  ]
}
