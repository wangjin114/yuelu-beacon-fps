;(function () {
    'use strict'

    const id = 'echo-double'
    const name = '回声分身'
    const version = '1.1.0'
    const duration = 5
    const poseInterval = 1 / 30
    const shotInterval = .24
    const lureRange = 430
    const ghostChannel = 'echo-double/ghost'
    const chargeChannel = 'echo-double/charge'
    const ghostInterval = .10
    const poseFields = ['yaw', 'targetFace', 'prone', 'gait', 'cycle', 'air', 'falling', 'landing', 'shield']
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
        let detachNet = null
        let removeLure = null
        let button = null
        let section = -1
        let shareClock = 0
        let peerAttack = null
        const ghosts = new Map()

        function canPlay() {
            return game.mode === 'playing' && !game.player.dead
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
            const shot = (game.mirroring ? game.pendingShots : game.shots).at(-1)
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
            if (removeLure || game.mirroring) return
            const nearest = game.nearestTarget
            const pick = game.pickTarget
            const echoTarget = (fromX, actual, range, advantage) => {
                if (game.mode !== 'playing') return actual
                let target = actual
                let nearestDistance = Math.min(range, lureRange, Math.abs(actual.x - fromX) + advantage)
                for (const { target: ghost } of [...ghosts.values(), ...(replay ? [replay] : [])]) {
                    const distance = Math.abs(ghost.x - fromX)
                    if (distance > nearestDistance) continue
                    target = ghost
                    nearestDistance = distance
                }
                return target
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
            sendGhost()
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
            const wasPlaying = Boolean(replay)
            replay = null
            if (wasPlaying) sendGhost()
            if (!ghosts.size) removeLure?.()
        }

        function sendGhost() {
            if (!context.net.connected) return
            const frame = replay && {
                x: replay.target.x, y: replay.target.y, prone: replay.target.prone,
                elapsed: replay.elapsed, pose: replay.pose
            }
            context.net.send(ghostChannel, { owner: game.net.id, level: game.levelIndex, frame })
            shareClock = 0
        }

        function receiveGhost(payload) {
            const { owner, level, frame } = payload ?? {}
            if (!context.net.connected || owner === game.net.id || typeof owner !== 'string' || level !== game.levelIndex) return
            if (frame === null) {
                ghosts.delete(owner)
                if (!replay && !ghosts.size) removeLure?.()
                return
            }
            if (!frame || ![frame.x, frame.y, frame.elapsed].every(Number.isFinite) ||
                frame.x < -40 || frame.x > game.level.end + 40 || Math.abs(frame.y) > 4096 ||
                frame.elapsed < 0 || frame.elapsed > duration || !poseFields.every(key => Number.isFinite(frame.pose?.[key]))) return
            const target = { id: `${id}:${owner}`, x: frame.x, y: frame.y, prone: Boolean(frame.prone), proneTime: 0, dead: false }
            const pose = Object.fromEntries(poseFields.map(key => [key, frame.pose[key]]))
            ghosts.set(owner, { target, pose, elapsed: frame.elapsed, age: 0 })
            enableLure()
        }

        function bindNetwork() {
            if (detachNet || typeof game.net.receive !== 'function') return
            const net = game.net
            const receive = net.receive
            const drainFire = game.drainFire
            const spawnPeerShot = game.spawnPeerShot
            function drainEchoRounds() {
                const echoes = this.pendingShots.map(shot => Boolean(shot.echoDouble))
                const command = drainFire.call(this)
                for (const [index, spec] of command.shots.entries()) {
                    if (echoes[index]) spec.echoDouble = true
                }
                return command
            }
            function spawnEchoRound(spec) {
                const result = spawnPeerShot.call(this, spec)
                if (spec.echoDouble && spec.weapon === 'pulse' && !spec.rocket) {
                    const pulse = this.shots.at(-1)
                    pulse.echoDouble = true
                    pulse.echoOwner = peerAttack?.owner
                }
                return result
            }
            function receiveEcho(message, from) {
                if (!this.isHost) return receive.call(this, message, from)
                const owner = this.fromIds.get(from)
                if (message.t === 'mod' && (message.channel === chargeChannel ||
                    message.channel === ghostChannel && (!owner || owner !== message.data?.owner))) return
                if (message.t === 'player' && owner && message.p?.id === owner && message.p.dead) {
                    ghosts.delete(owner)
                    game.shots = game.shots.filter(shot => shot.echoOwner !== owner)
                }
                if (message.t !== 'fire') return receive.call(this, message, from)
                const index = message.f?.bladeEnemy
                const enemy = index >= 0 && game.enemies.find(item => item.id === index && !item.destroyed &&
                    (item.type === 'walker' || item.type === 'drone'))
                peerAttack = { owner }
                try {
                    const result = receive.call(this, message, from)
                    if (enemy && enemy.destroyed && owner) context.net.send(chargeChannel, { owner, level: game.levelIndex })
                    return result
                } finally {
                    peerAttack = null
                }
            }
            net.receive = receiveEcho
            game.drainFire = drainEchoRounds
            game.spawnPeerShot = spawnEchoRound
            detachNet = () => {
                if (net.receive === receiveEcho) net.receive = receive
                if (game.drainFire === drainEchoRounds) game.drainFire = drainFire
                if (game.spawnPeerShot === spawnEchoRound) game.spawnPeerShot = spawnPeerShot
                detachNet = null
            }
        }

        function tickReplay(delta) {
            replay.elapsed = Math.min(duration, replay.elapsed + delta)
            moveEcho()
            const at = replay.start + replay.elapsed
            while (replay.shotIndex < replay.shots.length && replay.shots[replay.shotIndex].at <= at) {
                const { x, y, dx, dy, Bullet, Vector } = replay.shots[replay.shotIndex++]
                const pulse = new Bullet(x, y, new Vector(dx * 870, dy * 870), .62, false, { weapon: 'pulse' })
                pulse.echoDouble = true
                pulse.echoOwner = game.net.id
                game.fireShot(pulse)
                context.spawnBurst(x, y, violet, 3)
            }
            if (replay.elapsed >= duration) endReplay(true)
            else if ((shareClock += delta) >= ghostInterval) sendGhost()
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
            if (!context.net.connected) ghosts.clear()
            for (const [owner, ghost] of ghosts) {
                ghost.age += delta
                if (ghost.age > .45) ghosts.delete(owner)
            }
            if (!replay && !ghosts.size) removeLure?.()
            if (!canPlay()) {
                if (game.player.dead) endReplay()
                syncButton()
                return
            }
            if (player !== game.player) resetTape()
            if (game.sectionIndex > section) charged = true
            section = game.sectionIndex
            clock += delta
            capturePose()
            const cutoff = clock - duration
            while (frames.length > 1 && frames[1].at <= cutoff) frames.shift()
            while (shots.length && shots[0].at < cutoff) shots.shift()
            if (replay) tickReplay(delta)
            syncButton()
        }

        function drawGhost(ctx, time, cameraLeft, width, ghost) {
            const { target, elapsed, pose } = ghost
            const { x, y } = target
            if (x < cameraLeft - 48 || x > cameraLeft + width + 48) return
            ctx.save()
            ctx.fillStyle = violet
            for (let step = 3; step >= 1; step--) {
                const trail = ghost.frames?.[ghost.frameIndex - step * 3]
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

        function draw({ ctx, cameraLeft, width, time }) {
            if (game.mode !== 'playing') return
            for (const ghost of ghosts.values()) drawGhost(ctx, time, cameraLeft, width, ghost)
            if (replay) drawGhost(ctx, time, cameraLeft, width, replay)
        }

        function bindRun() {
            if (detachRun) return
            const blade = game.bladeEnemy
            function bladeWithCharge(enemy) {
                const wasAlive = !enemy.destroyed
                const result = blade.call(this, enemy)
                if (!peerAttack && wasAlive && enemy.destroyed && canPlay() && (enemy.type === 'walker' || enemy.type === 'drone')) {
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
                game.shots = game.shots.filter(shot => shot.echoOwner !== game.net.id)
                game.pendingShots = game.pendingShots.filter(shot => !shot.echoDouble)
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
        context.on('net:message', (_, channel, payload) => {
            if (channel === ghostChannel) receiveGhost(payload)
            else if (channel === chargeChannel && game.mirroring && payload?.owner === game.net.id && payload.level === game.levelIndex) {
                charged = true
                syncButton()
            }
        })
        context.on('mode:change', (_, mode) => {
            if (mode === 'playing') document.addEventListener('keydown', handleKey)
            else document.removeEventListener('keydown', handleKey)
            if (mode === 'title') {
                ghosts.clear()
                resetTape()
                detachRun?.()
                detachNet?.()
                button?.remove()
                button = null
            }
            syncButton()
        })

        return {
            levelStart() {
                ghosts.clear()
                resetTape()
                section = game.sectionIndex
                charged = true
                bindRun()
                bindNetwork()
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
