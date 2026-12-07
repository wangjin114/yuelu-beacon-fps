// example:
//   required: [{ id: 'hnu-relay-maze', version: '^5.0.0' }]
//   required: ['hnu-relay-maze@^5.0.0']。
// the version is not limited if it is left blan
globalThis.yueluModCatalog = {
  mods: [
    {
      id: 'hollow-knight-hornet',
      name: '大黄蜂',
      version: '1.14.3',
      description: '隐藏关「岳麓风洞」，支持联机。通过「追查短波」进入，单独启用时也可在主菜单按 Tab。',
      entry: './hornet/main.js',
      enable: false
    },
    {
      id: 'hnu-relay-maze',
      name: '湖大旧信号站',
      version: '5.4.6',
      description: '第四关后续章，支持联机。主菜单按 Tab 直达。',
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
      version: '1.2.0',
      description: '五个新关卡和新的武器。',
      entry: './test/newfive.js',
      enable: false
    },
    {
      id: 'signal-courier',
      name: '信标速递',
      version: '1.0.0',
      description: '单人挑战，仅限前4关。共八条路线，碰金箱取件、找青色签收站。送达赢奖牌、弹药和额外分数。',
      entry: './gpt/signal-courier.js',
      enable: false
    },
    {
      id: 'echo-double',
      name: '回声分身',
      version: '1.1.0',
      description: '单人与联机均可用。按 E 或点击「回声」，让分身重演过去五秒的走位和射击，并吸引敌人。',
      entry: './gpt/echo-double.js',
      enable: false
    },
    {
      id: 'arithmetic-gates',
      name: '算符弹门',
      version: '1.11.1',
      description: '单人与联机均可用。每局随机位置和数字，过门改变弹数并散射。第五关和隐藏关的首领房只出增益门。',
      entry: './gpt/arithmetic-gates.js',
      enable: false
    }
  ]
}
