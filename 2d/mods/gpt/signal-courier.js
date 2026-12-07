;(function () {
    'use strict'

    const id = 'signal-courier'
    const name = '信标速递 · 金牌冲刺'
    const version = '1.0.0'
    const ground = 443
    const hitPenalty = 3
    const interceptBonus = 2
    const ink = '#0b1924'
    const amber = '#ffcd78'
    const teal = '#9ef6e3'
    const red = '#ff9585'
    const medals = {
        gold: { name: '金牌', mark: '金', color: '#ffd27d', score: 300, ammo: 16 },
        silver: { name: '银牌', mark: '银', color: '#cce7ff', score: 180, ammo: 12 },
        bronze: { name: '铜牌', mark: '铜', color: '#f4ab85', score: 100, ammo: 8 }
    }

    // Points are player-foot coordinates on the ground or a fixed platform.
    const routes = [
        [
            { name: '山道头班', from: [205, ground], to: [880, 353], limit: 12, gold: 6 },
            { name: '栈道加急', from: [1555, ground], to: [2920, 374], limit: 18, gold: 8 }
        ],
        [
            { name: '跨沟零件单', from: [205, ground], to: [1008, 362], limit: 15, gold: 7 },
            { name: '总装线急件', from: [1410, ground], to: [2995, 373], limit: 21, gold: 9 }
        ],
        [
            { name: '山腰发车', from: [210, ground], to: [902, 350], limit: 16, gold: 8 },
            { name: '西风渡台', from: [2240, ground], to: [2840, 365], limit: 17, gold: 7 }
        ],
        [
            { name: '晨雾邮袋', from: [236, ground], to: [1040, 365], limit: 16, gold: 8 },
            { name: '最后一班渡江件', from: [2770, ground], to: [3900, 365], limit: 23, gold: 9 }
        ]
    ]

    function canPlay(context) {
        return !context.net.connected && context.net.role !== 'host' && context.net.role !== 'guest'
    }

    function near(game, [x, y]) {
        return Math.abs(game.playerX - x) <= 27 && Math.abs(game.playerY - y) <= 27
    }

    function setup(context) {
        let jobs = []
        let active = null
        let points = 0
        let previousTime = 0
        let feedback = null
        let detachEvents = null

        function show(text, color, seconds = 2.8) {
            feedback = { text, color, seconds }
        }

        function start(job) {
            active = { job, time: job.limit, intercepted: false }
            context.spawnBurst(job.from[0], job.from[1] - 25, amber, 12)
            show('已取件 · 送到青色签收站', amber, 1.8)
        }

        function expire(text) {
            if (!active) return
            active = null
            show(text, red)
        }

        function deliver() {
            const { job, time } = active
            const medal = time >= job.gold ? medals.gold : time >= 3 ? medals.silver : medals.bronze
            job.medal = medal
            points += medal.score
            active = null
            context.addAmmo(medal.ammo)
            const shieldBefore = context.game.playerHp
            if (medal === medals.gold) context.addShield(1)
            const heal = context.game.playerHp > shieldBefore
            context.spawnBurst(job.to[0], job.to[1] - 28, medal.color, 24)
            show(`${medal.name}签收 · 结算 +${medal.score} 分 · 弹药 +${medal.ammo}${heal ? ' · 护盾 +1' : ''}`, medal.color, 4)
        }

        function update(_, delta) {
            const game = context.game
            if (!canPlay(context) || game.mode !== 'playing' || game.playerHp <= 0) return
            if (game.levelTime < previousTime) {
                expire('已回到检查点 · 可重新取件')
                for (const job of jobs) job.nearBox = false
            }
            previousTime = game.levelTime
            if (feedback) {
                feedback.seconds -= delta
                if (feedback.seconds <= 0) feedback = null
            }

            let entered = null
            for (const job of jobs) {
                if (job.medal) continue
                const atBox = near(game, job.from)
                if (atBox && !job.nearBox) entered = job
                job.nearBox = atBox
            }

            if (!active) {
                if (entered) start(entered)
                return
            }

            active.time -= delta
            if (active.time <= 0) {
                expire('配送超时 · 回取件箱可重试')
            } else if (near(game, active.job.to)) {
                deliver()
            }
        }

        function currentTarget() {
            if (active) return { point: active.job.to, job: active.job }
            const { playerX } = context.game
            let closest = null
            for (const job of jobs) {
                if (job.medal) continue
                if (!closest || Math.abs(job.from[0] - playerX) < Math.abs(closest.from[0] - playerX)) {
                    closest = job
                }
            }
            return closest ? { point: closest.from, job: closest } : null
        }

        function visible() {
            return canPlay(context) && context.game.mode === 'playing' && jobs.length > 0
        }

        function drawWorld({ ctx, cameraLeft, width, time }) {
            if (!visible()) return
            ctx.save()
            for (const job of jobs) {
                if (job.medal || (active && active.job !== job)) continue
                const [x, y] = active ? job.to : job.from
                if (x < cameraLeft - 100 || x > cameraLeft + width + 100) continue
                const label = active ? '签收站' : '取件箱'
                const color = active ? teal : amber
                const bob = Math.round(Math.sin(time * 4) * 2)
                ctx.fillStyle = 'rgba(11,25,36,.94)'
                ctx.fillRect(x - 37, y - 83, 74, 23)
                ctx.fillStyle = color
                ctx.fillRect(x - 37, y - 61, 74, 2)
                ctx.font = 'bold 16px "Microsoft YaHei", sans-serif'
                ctx.textAlign = 'center'
                ctx.fillText(label, x, y - 66)
                ctx.fillRect(x - 1, y - 59, 2, 9)
                if (active) drawReceiver(ctx, x, y, bob)
                else drawParcel(ctx, x, y - 28 + bob)
            }
            if (active && context.game.playerHp > 0) {
                drawParcel(ctx, context.game.playerX, context.game.playerY - 70)
            }
            ctx.restore()
        }

        function drawOverlay({ ctx, width, height }) {
            if (!visible()) return
            const target = currentTarget()
            const left = Math.round((width - 342) / 2)
            const top = height - 87
            const color = active ? (active.time <= 3 ? red : teal) : amber

            ctx.save()
            ctx.fillStyle = 'rgba(11,25,36,.95)'
            ctx.fillRect(left, top, 342, 66)
            ctx.strokeStyle = '#496674'
            ctx.strokeRect(left + .5, top + .5, 341, 65)
            ctx.fillStyle = color
            ctx.fillRect(left, top, 4, 66)

            ctx.textAlign = 'left'
            ctx.font = 'bold 17px "Microsoft YaHei", sans-serif'
            ctx.fillText(target?.job.name ?? '本站配送完成', left + 14, top + 23)
            jobs.forEach((job, index) => {
                const x = left + 212 + index * 23
                ctx.fillStyle = job.medal?.color ?? '#3a5964'
                ctx.fillRect(x, top + 8, 20, 20)
                ctx.fillStyle = job.medal ? ink : '#d1e7ed'
                ctx.textAlign = 'center'
                ctx.font = 'bold 13px "Microsoft YaHei", sans-serif'
                ctx.fillText(job.medal?.mark ?? String(index + 1), x + 10, top + 23)
            })
            ctx.textAlign = 'right'
            ctx.fillStyle = color
            ctx.font = 'bold 17px ui-monospace, monospace'
            if (active) ctx.fillText(`${Math.ceil(active.time)} s`, left + 328, top + 23)
            else if (points) ctx.fillText(`+${points}`, left + 328, top + 23)

            ctx.textAlign = 'left'
            ctx.font = '15px "Microsoft YaHei", sans-serif'
            ctx.fillStyle = '#e4efe9'
            if (target) {
                const distance = target.point[0] - context.game.playerX
                const direction = Math.abs(distance) <= 27 ? '' : distance > 0 ? ' →' : ' ←'
                const heightHint = context.game.playerY > target.point[1] + 27 ? ' ↑' : ''
                ctx.fillText(`${active ? '签收站' : '取件箱'}${direction}${heightHint}　${Math.round(Math.abs(distance))}`, left + 14, top + 48)
            } else {
                ctx.fillText(`通关时结算速递奖励 +${points} 分`, left + 14, top + 48)
            }

            if (active) {
                const barX = left + 197
                const barY = top + 43
                ctx.fillStyle = '#304754'
                ctx.fillRect(barX, barY, 131, 6)
                ctx.fillStyle = color
                ctx.fillRect(barX, barY, 131 * Math.min(1, active.time / active.job.limit), 6)
                ctx.fillStyle = amber
                ctx.fillRect(barX + Math.round(131 * active.job.gold / active.job.limit), barY - 2, 2, 10)
            }

            if (feedback) {
                ctx.font = 'bold 16px "Microsoft YaHei", sans-serif'
                const toastWidth = Math.ceil(ctx.measureText(feedback.text).width) + 24
                ctx.fillStyle = ink
                ctx.fillRect((width - toastWidth) / 2, top - 35, toastWidth, 28)
                ctx.textAlign = 'center'
                ctx.fillStyle = feedback.color
                ctx.fillText(feedback.text, width / 2, top - 15)
            }
            ctx.restore()
        }

        context.addLayer({ id: `${id}-world`, stage: 'world', order: 45, draw: drawWorld })
        context.addLayer({ id: `${id}-hud`, stage: 'overlay', order: 45, draw: drawOverlay })
        context.on('mode:change', (_, mode) => {
            if (mode !== 'title') return
            detachEvents?.()
            detachEvents = null
            active = null
        })

        function listenForRun() {
            if (detachEvents) return
            const removeKill = context.on('enemy:killed', (_, kind, x) => {
                if (!active || active.intercepted || !canPlay(context)) return
                if ((kind !== 'walker' && kind !== 'drone') || x < active.job.from[0] - 40 || x > active.job.to[0] + 36) return
                active.intercepted = true
                active.time += interceptBonus
                show(`清除巡逻机 · 加时 ${interceptBonus} 秒`, teal)
            })
            const removeHit = context.on('player:damaged', () => {
                if (!active || !canPlay(context)) return
                active.time -= hitPenalty
                if (active.time <= 0) expire('受损超时 · 回取件箱可重试')
                else show(`包裹受损 · 扣除 ${hitPenalty} 秒`, red)
            })
            const removeDeath = context.on('player:died', () => expire('包裹遗失 · 可重新取件'))
            detachEvents = () => {
                removeKill()
                removeHit()
                removeDeath()
            }
        }

        return {
            levelStart(_, index) {
                if (canPlay(context)) listenForRun()
                jobs = (routes[index] ?? []).map(route => ({ ...route, medal: null, nearBox: false }))
                points = 0
                previousTime = 0
                active = null
                feedback = index === 0 && canPlay(context)
                    ? { text: '碰金色箱取件 · 送到青色签收站', color: amber, seconds: 5 }
                    : null
            },
            update,
            levelClear() {
                if (points && canPlay(context)) context.addScore(points)
                points = 0
                active = null
            }
        }
    }

    function drawParcel(ctx, x, y) {
        x = Math.round(x)
        y = Math.round(y)
        ctx.fillStyle = ink
        ctx.fillRect(x - 16, y - 12, 32, 24)
        ctx.fillStyle = '#a66037'
        ctx.fillRect(x - 13, y - 9, 26, 18)
        ctx.fillStyle = amber
        ctx.fillRect(x - 13, y - 9, 26, 4)
        ctx.fillRect(x - 3, y - 9, 6, 18)
        ctx.fillStyle = '#fff0c6'
        ctx.fillRect(x + 5, y - 2, 5, 4)
    }

    function drawReceiver(ctx, x, y, bob) {
        ctx.fillStyle = ink
        ctx.fillRect(x - 18, y - 48, 36, 45)
        ctx.fillStyle = '#36786f'
        ctx.fillRect(x - 14, y - 44, 28, 37)
        ctx.fillStyle = teal
        ctx.fillRect(x - 10, y - 33 + bob, 20, 6)
        ctx.fillRect(x - 15, y - 11, 30, 4)
    }

    const module = { setup, default: { id, name, version, hooks: {} } }
    if (globalThis.yueluMods) globalThis.yueluMods.register(id, module)
    else (globalThis.yueluModQueue ??= []).push({ id, module })
})()
