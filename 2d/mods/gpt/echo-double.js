;(function () {
    'use strict'

    const id = 'echo-double'
    const name = '回声分身'
    const version = '1.0.0'
    const duration = 5
    const poseInterval = 1 / 30
    const shotInterval = .24
    const lureRange = 430
    const violet = '#e4b9ff'
    const ink = '#211731'
    const keys = ['E', 'G', 'X', 'C', 'V', 'B', 'N', 'H', 'J']

    function setup(context) {
        // The shipped ModHost exposes this live Game behind its read-only view.
        // Target selection is extended for the lifetime of a single replay.
        const game = context.game.game
        if (!game?.renderer?.actors || typeof game.pickTarget !== 'function'
            || typeof game.nearestTarget !== 'function' || typeof game.fireShot !== 'function'
            || typeof game.bladeEnemy !== 'function') {
            throw new Error('当前游戏版本缺少回声分身需要的战斗接口')
        }

        let clock = 0
        let frames = []
        let shots = []
        let player = null
        let charged = false
        let replay = null
        let detachRun = null
        let removeLure = null
        let button = null

        function solo() {
            return !context.net.connected && context.net.role !== 'host' && context.net.role !== 'guest'
        }

        function canPlay() {
            return solo() && game.mode === 'playing' && !game.player.dead
        }

        function shortcut() {
            const used = Object.values(game.input.bindings)
            return keys.find(key => !used.includes(`Key${key}`))
        }

        function createButton() {
            const control = document.createElement('button')
            control.type = 'button'
            control.style.borderColor = '#a77bc2'
            control.style.color = violet
            control.style.whiteSpace = 'nowrap'
            control.addEventListener('click', activate)
            const actions = document.querySelector('.masthead .actions') ?? game.view.canvas.parentElement
            actions.append(control)
            return control
        }

        function syncButton() {
            if (!canPlay() || !detachRun) {
                if (button) button.hidden = true
                return
            }
            button ??= createButton()
            button.hidden = false
            const key = shortcut()
            const status = replay ? `${Math.max(1, Math.ceil(duration - replay.elapsed))} 秒`
                : !charged ? '待充能' : clock < duration ? `记录 ${Math.max(1, Math.ceil(duration - clock))} 秒` : '就绪'
            const label = `回声${key ? ` ${key}` : ''} · ${status}`
            if (button.textContent === label) return
            button.textContent = label
            button.disabled = Boolean(replay) || !charged || clock < duration
            button.title = !charged ? '到达新检查点，或用手刃击破巡逻机来充能'
                : '召出分身，重演之前五秒的动作和射击'
            if (key) button.setAttribute('aria-keyshortcuts', key)
            else button.removeAttribute('aria-keyshortcuts')
        }

        function handleKey(event) {
            if (!canPlay() || event.repeat || event.altKey || event.ctrlKey || event.metaKey
                || event.defaultPrevented || event.target?.closest?.('input, textarea, select, [contenteditable]')) return
            const key = shortcut()
            if (!key || event.code !== `Key${key}`) return
            if (activate()) event.preventDefault()
        }

        function capturePose(force = false) {
            const last = frames.at(-1)
            if (!force && last && clock - last.at < poseInterval) return
            const { x, y, prone, animation } = game.player
            const frame = { at: clock, x, y, prone, pose: { ...animation } }
            if (last?.at === clock) frames[frames.length - 1] = frame
            else frames.push(frame)
        }

        function recordShot() {
            if (!canPlay() || player !== game.player) return
            const last = shots.at(-1)
            if (last && clock - last.at < shotInterval) return
            const shot = game.shots.at(-1)
            if (!shot || shot.hostile) return
            const angle = player.fireAngle
            const dx = Math.cos(angle)
            const dy = Math.sin(angle)
            shots.push({
                at: clock, dx, dy, x: player.x + dx * 18, y: player.muzzleY() + dy * 18,
                Bullet: shot.constructor, Vector: shot.velocity.constructor
            })
        }

        function enableLure() {
            const nearest = game.nearestTarget
            const pick = game.pickTarget
            const echoTarget = (fromX, actual, range, advantage) => {
                if (!replay || !canPlay()) return actual
                const ghost = replay.target
                const distance = Math.abs(ghost.x - fromX)
                return distance <= Math.min(range, lureRange) && distance <= Math.abs(actual.x - fromX) + advantage
                    ? ghost : actual
            }
            function nearestWithEcho(fromX) {
                return echoTarget(fromX, nearest.call(this, fromX), Infinity, 0)
            }
            function pickWithEcho(fromX, range = Infinity) {
                return echoTarget(fromX, pick.call(this, fromX, range), range, 95)
            }
            game.nearestTarget = nearestWithEcho
            game.pickTarget = pickWithEcho
            removeLure = () => {
                if (game.nearestTarget === nearestWithEcho) game.nearestTarget = nearest
                if (game.pickTarget === pickWithEcho) game.pickTarget = pick
                removeLure = null
            }
        }

        function activate() {
            if (!canPlay() || !charged || replay || clock < duration || player !== game.player) return false
            capturePose(true)
            const start = clock - duration
            const first = frames[0]
            charged = false
            replay = {
                start, elapsed: 0, frames: frames.slice(),
                shots: shots.filter(shot => shot.at >= start), frameIndex: 0, shotIndex: 0,
                target: { id, x: first.x, y: first.y, prone: first.prone, proneTime: 0, dead: false },
                pose: first.pose
            }
            moveEcho()
            enableLure()
            context.spawnBurst(replay.target.x, replay.target.y - 24, violet, 14)
            syncButton()
            return true
        }

        function moveEcho() {
            const { start, elapsed, frames: tape, target } = replay
            const at = start + elapsed
            while (replay.frameIndex + 1 < tape.length && tape[replay.frameIndex + 1].at <= at) {
                replay.frameIndex++
            }
            const before = tape[replay.frameIndex]
            const after = tape[replay.frameIndex + 1] ?? before
            const phase = after.at > before.at ? Math.max(0, Math.min(1, (at - before.at) / (after.at - before.at))) : 0
            target.x = before.x + (after.x - before.x) * phase
            target.y = before.y + (after.y - before.y) * phase
            target.prone = before.prone
            replay.pose = before.pose
        }

        function endReplay(burst = false) {
            if (burst && replay) context.spawnBurst(replay.target.x, replay.target.y - 22, violet, 10)
            replay = null
            removeLure?.()
        }

        function tickReplay(delta) {
            replay.elapsed = Math.min(duration, replay.elapsed + delta)
            moveEcho()
            const at = replay.start + replay.elapsed
            while (replay.shotIndex < replay.shots.length && replay.shots[replay.shotIndex].at <= at) {
                const { x, y, dx, dy, Bullet, Vector } = replay.shots[replay.shotIndex++]
                const pulse = new Bullet(x, y, new Vector(dx * 870, dy * 870), .62, false, { weapon: 'pulse' })
                pulse.echoDouble = true
                game.fireShot(pulse)
                context.spawnBurst(x, y, violet, 3)
            }
            if (replay.elapsed >= duration) endReplay(true)
        }

        function resetTape() {
            endReplay()
            player = game.player
            clock = 0
            frames = []
            shots = []
            if (player && !player.dead) capturePose()
        }

        function update(_, delta) {
            if (!canPlay()) {
                if (!solo() || game.player.dead) endReplay()
                syncButton()
                return
            }
            if (player !== game.player) resetTape()
            clock += delta
            capturePose()
            const cutoff = clock - duration
            while (frames.length > 1 && frames[1].at <= cutoff) frames.shift()
            while (shots.length && shots[0].at < cutoff) shots.shift()
            if (replay) tickReplay(delta)
            syncButton()
        }

        function draw({ ctx, cameraLeft, width, time }) {
            if (!replay || !canPlay()) return
            const { target, elapsed, pose } = replay
            const { x, y } = target
            if (x < cameraLeft - 48 || x > cameraLeft + width + 48) return
            ctx.save()
            ctx.fillStyle = violet
            for (let step = 3; step >= 1; step--) {
                const trail = replay.frames[replay.frameIndex - step * 3]
                if (!trail || Math.abs(trail.x - x) + Math.abs(trail.y - y) < 10) continue
                ctx.globalAlpha = .46 - step * .10
                ctx.fillRect(Math.round(trail.x) - 5, Math.round(trail.y) - 26, 10, 25)
            }
            ctx.globalAlpha = .60
            game.renderer.actors.drawPlayer(x, y, time, false, pose)
            ctx.globalAlpha = 1
            const top = Math.round(y) - (target.prone ? 40 : 65)
            ctx.fillStyle = ink
            ctx.fillRect(Math.round(x) - 24, top, 48, 23)
            ctx.fillStyle = violet
            ctx.font = 'bold 14px "Microsoft YaHei", sans-serif'
            ctx.textAlign = 'center'
            ctx.fillText('回声', Math.round(x), top + 15)
            ctx.fillRect(Math.round(x) - 24, top + 20, Math.ceil(48 * (1 - elapsed / duration)), 3)
            ctx.restore()
        }

        function bindRun() {
            if (detachRun) return
            const blade = game.bladeEnemy
            function bladeWithCharge(enemy) {
                const wasAlive = !enemy.destroyed
                const result = blade.call(this, enemy)
                if (wasAlive && enemy.destroyed && canPlay() && (enemy.type === 'walker' || enemy.type === 'drone')) {
                    charged = true
                    syncButton()
                }
                return result
            }
            game.bladeEnemy = bladeWithCharge
            const stopRecording = context.on('player:fire', recordShot)
            const stopCheckpoint = context.on('checkpoint', () => {
                if (!canPlay()) return
                charged = true
                syncButton()
            })
            const stopDeath = context.on('player:died', () => {
                resetTape()
                game.shots = game.shots.filter(shot => !shot.echoDouble)
                syncButton()
            })
            detachRun = () => {
                stopRecording()
                stopCheckpoint()
                stopDeath()
                if (game.bladeEnemy === bladeWithCharge) game.bladeEnemy = blade
                detachRun = null
            }
        }

        context.addLayer({ id: `${id}-ghost`, stage: 'world', order: 44, draw })
        context.on('mode:change', (_, mode) => {
            if (mode === 'playing' && solo()) document.addEventListener('keydown', handleKey)
            else document.removeEventListener('keydown', handleKey)
            if (mode === 'title') {
                resetTape()
                detachRun?.()
                button?.remove()
                button = null
            }
            syncButton()
        })

        return {
            levelStart() {
                resetTape()
                charged = solo()
                if (charged) bindRun()
                else detachRun?.()
                syncButton()
            },
            levelClear: () => endReplay(),
            update
        }
    }

    const module = { setup, default: { id, name, version, hooks: {} } }
    if (globalThis.yueluMods) globalThis.yueluMods.register(id, module)
    else (globalThis.yueluModQueue ??= []).push({ id, module })
})()
