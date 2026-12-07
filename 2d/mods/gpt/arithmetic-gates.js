; (function () {
    'use strict'

    const id = 'arithmetic-gates'
    const name = '算符弹门'
    const version = '1.11.1'
    const maxCount = 12
    const startingAmmoBonus = 20
    const firstLifeAmmoBonus = 17
    const lateAmmoPackBonus = 3
    const playerShotMultiplier = 1.25
    const entryShieldDuration = 1.5
    const bossBootTime = 3
    const blinkInterval = .18
    const bossGateRange = 500
    const ground = 443
    const ink = '#122332'
    const positive = '#a7ffe0'
    const negative = '#ffae94'
    const regionRadius = 36
    const firstCenterX = 310
    const exitMargin = 330
    const bossLabelClearance = 26
    const lowerCenterY = 393
    const upperCenterY = 320
    const impactRadius = 7
    const projectileHook = Symbol.for('yuelu.arithmetic-gates.projectile-hook')
    const gateMap = Symbol.for('yuelu.arithmetic-gates.map')
    const gateStep = Symbol.for('yuelu.arithmetic-gates.step')

    const signsByLevel = [
        ['+', '÷', '×', '+', '−', '÷', '+', '−'],
        ['+', '+', '×', '−', '÷', '+', '÷', '×'],
        ['×', '+', '+', '÷', '−', '+', '÷', '×'],
        ['+', '×', '÷', '+', '−', '+', '÷', '×']
    ]
    const digitCopies = [7, 6, 5, 4, 4, 3, 2, 1]
    const extraPatrols = [
        [
            ['walker', 1420, 421, 3], ['drone', 3480, 305, 2], ['walker', 2520, 421, 3],
            ['walker', 505, 421, 2], ['walker', 1935, 421, 3], ['walker', 3070, 421, 3],
            ['drone', 735, 324, 2], ['drone', 1600, 300, 2], ['drone', 2250, 286, 3], ['drone', 2780, 298, 2]
        ],
        [
            ['drone', 850, 294, 3], ['walker', 2455, 421, 4], ['drone', 2170, 299, 3],
            ['walker', 480, 421, 3], ['walker', 1418, 421, 4], ['walker', 1850, 421, 3], ['walker', 3390, 421, 4],
            ['drone', 615, 287, 3], ['drone', 1360, 306, 3], ['drone', 2865, 291, 3]
        ],
        [
            ['walker', 1020, 421, 5], ['drone', 3090, 325, 4], ['walker', 2190, 421, 4],
            ['walker', 439, 421, 4], ['walker', 1325, 421, 4], ['walker', 3850, 421, 5],
            ['drone', 795, 304, 3], ['drone', 1640, 302, 4], ['drone', 2320, 310, 4], ['drone', 3505, 305, 4]
        ],
        [
            ['drone', 951, 293, 4], ['walker', 3980, 421, 5], ['walker', 2300, 421, 5],
            ['walker', 480, 421, 4], ['walker', 1300, 421, 5], ['walker', 3360, 421, 5],
            ['drone', 670, 291, 4], ['drone', 1560, 286, 4], ['drone', 2385, 278, 4], ['drone', 3785, 301, 4]
        ]
    ]
    const operations = {
        '+': (count, value) => count + value,
        '−': (count, value) => count - value,
        '×': (count, value) => count * value,
        '÷': (count, value) => Math.floor(count / value)
    }

    function healthMultiplier(type, levelIndex) {
        if (type === 'boss' && (levelIndex === 2 || levelIndex === 3)) return 1.75
        return type === 'walker' || type === 'drone' ? 1.5 : 2
    }

    function impactTime(a, b) {
        const start = Math.max(a.start, b.start)
        const span = Math.min(a.end, b.end) - start
        if (span < 0) return null

        const x = a.x + a.dx * (start - a.start) - b.x - b.dx * (start - b.start)
        const y = a.y + a.dy * (start - a.start) - b.y - b.dy * (start - b.start)
        const dx = a.dx - b.dx
        const dy = a.dy - b.dy
        if (Math.abs(x) > impactRadius + Math.abs(dx) * span || Math.abs(y) > impactRadius + Math.abs(dy) * span) return null
        const separation = x * x + y * y - impactRadius * impactRadius
        if (separation <= 0) return start

        const speed = dx * dx + dy * dy
        const approach = x * dx + y * dy
        const discriminant = approach * approach - speed * separation
        if (!speed || approach >= 0 || discriminant < 0) return null
        const contact = (-approach - Math.sqrt(discriminant)) / speed
        return contact <= span ? start + contact : null
    }

    function seededRandom(seed) {
        return () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32)
    }

    function shuffleDigits(random = Math.random) {
        const deck = digitCopies.flatMap((copies, index) => Array(copies).fill(index + 2))
        for (let i = deck.length - 1; i > 0; i--) {
            const j = Math.floor(random() * (i + 1))
            const value = deck[i]
            deck[i] = deck[j]
            deck[j] = value
        }

        return deck
    }

    function dealGate(operator, value, radius = regionRadius, random = Math.random) {
        const angle = random() * Math.PI * 2
        const distance = radius * Math.sqrt(random())
        return { dx: Math.cos(angle) * distance, dy: Math.sin(angle) * distance, value, operator, radius }
    }

    function dealCampaign(random = Math.random) {
        const deck = shuffleDigits(random)
        return signsByLevel.map(signs => signs.map(operator => dealGate(operator, deck.pop(), regionRadius, random)))
    }

    function setup(context) {
        const game = context.game.game
        const actors = game?.renderer?.actors
        if (!game || typeof game.fireShot !== 'function' || typeof game.spawnEnemy !== 'function' || typeof game.spawnPickup !== 'function'
            || typeof game.damageEnemy !== 'function' || typeof game.hitEnemy !== 'function' || typeof game.detonate !== 'function'
            || typeof game.updateShots !== 'function'
            || typeof actors?.drawEnemy !== 'function' || !Array.isArray(game.shots)) {
            throw new Error('当前游戏版本缺少算符弹门需要的弹道接口')
        }

        let campaign = null
        let campaignSeed = null
        let field = null
        let time = 0
        let detachFire = null
        let detachNet = null
        let detachHostStep = null
        let encounter = null
        let entryShield = null
        let shieldPending = false
        let shieldLevel = -1
        const trackedShots = new WeakMap()

        function solo() {
            return !context.net.connected && context.net.role !== 'host' && context.net.role !== 'guest'
        }

        const ownsShots = () => context.net.role !== 'guest'
        const newSeed = () => Math.floor(Math.random() * 2 ** 32)

        game[gateStep] = (delta, limit) => {
            if (!field?.custom || field.level !== game.level || !game.mods.isActive(id)
                || !ownsShots() || context.game.mode !== 'playing') return false
            resolveProjectiles(delta, limit)
            return true
        }

        function stopEntryShield() {
            if (!entryShield) return
            entryShield.restore()
            entryShield = null
        }

        function startEntryShield() {
            if (!shieldPending || !solo() || context.game.mode !== 'playing') return
            const player = game.player
            const previousDamage = player.damage
            shieldPending = false
            shieldLevel = game.levelIndex
            function guardedDamage(...args) {
                if (entryShield?.player === this && solo() && context.game.mode === 'playing') return
                return previousDamage.apply(this, args)
            }
            player.damage = guardedDamage
            entryShield = {
                player, remaining: entryShieldDuration,
                restore() { if (player.damage === guardedDamage) player.damage = previousDamage }
            }
        }

        function drawEntryShield(ctx) {
            if (!entryShield || entryShield.player !== game.player) return
            const { x, y, prone } = entryShield.player
            ctx.beginPath()
            ctx.ellipse(x, y - (prone ? 10 : 22), prone ? 36 : 29, prone ? 19 : 31, 0, 0, Math.PI * 2)
            ctx.fillStyle = 'rgba(60,151,255,.17)'
            ctx.fill()
            ctx.strokeStyle = '#85d9ff'
            ctx.lineWidth = 2
            ctx.stroke()
        }

        function finishBoot(booting, enemy, announced) {
            const boot = booting.get(enemy)
            if (!boot) return
            booting.delete(enemy)
            if (enemy.update === boot.wait) enemy.update = boot.originalUpdate
            if (enemy.phase === 'reviving') enemy.phase = 'idle'
            if (announced) {
                enemy.hp = enemy.maxHp
                game.director.notice(`首领复活 · 第二条命 ${enemy.maxHp} 血`, 2.7)
                context.spawnBurst(enemy.x, enemy.y - 22, positive, 34)
                game.audio.tone(76, .23, .063, 'triangle')
            }
        }

        function bootBoss(booting, enemy) {
            enemy.hp = enemy.maxHp
            enemy.machine = null
            enemy.phase = 'reviving'
            enemy.clock = 0
            enemy.hit = 0
            enemy.recoil = 0
            enemy.lowAim = null
            enemy.attackTarget = null
            enemy.volley = 0
            enemy.warnedLanes = 0
            enemy.shotLane = ''
            enemy.overload = false

            function wait() { }
            const boot = { remaining: bossBootTime, originalUpdate: enemy.update, wait }
            booting.set(enemy, boot)
            enemy.update = wait
            game.director.notice(`首领满血复活 · 3 秒免伤 · 弹药 +${firstLifeAmmoBonus}`, bossBootTime)
            context.spawnBurst(enemy.x, enemy.y - 16, negative, 26)
            game.audio.tone(36, .28, .07, 'triangle')
        }

        function removeEncounter() {
            if (!encounter) return
            const { base, level, index, ids, scaled, booting, detach } = encounter
            encounter = null
            detach()
            for (const enemy of booting.keys()) finishBoot(booting, enemy, false)
            if (game.level !== level) return

            game.level = base
            game.enemies = game.enemies.filter(enemy => !ids.has(enemy.id))
            for (const enemy of game.enemies) {
                // Native checkpoint enemies were constructed from the doubled table.
                const roomScale = enemy.coopHealthScale ?? 1
                const fromCheckpoint = enemy.id < base.encounter.length && enemy.maxHp / roomScale === level.encounter[enemy.id]?.[3]
                if (!scaled.has(enemy) && !fromCheckpoint) continue
                const multiplier = healthMultiplier(enemy.type, index)
                enemy.maxHp = Math.round(enemy.maxHp / multiplier * 100) / 100
                enemy.hp = Math.ceil(enemy.hp / (multiplier * roomScale)) * roomScale
            }
        }

        function applyEncounter(index) {
            const specs = extraPatrols[index]
            if (!specs) return
            const base = game.level
            const ids = new Set()
            const scaled = new WeakSet()
            const revived = new WeakSet()
            const booting = new Map()
            const boostedPacks = new WeakSet()
            const ammoBonus = index === 2 || index === 3 ? lateAmmoPackBonus : 0
            const roster = [...base.encounter, ...specs].map(([type, x, y, hp]) => [type, x, y, hp * healthMultiplier(type, index)])
            const supplies = ammoBonus ? base.supplies.map(spec => {
                const [x, y, kind, amount = 0] = spec
                return kind === 'ammo' ? [x, y, kind, amount + ammoBonus] : spec
            }) : base.supplies
            const level = { ...base, encounter: roster, supplies }
            const previousSpawn = game.spawnEnemy
            const previousPickup = game.spawnPickup
            const previousDamage = game.damageEnemy
            const previousFire = game.fireShot
            const previousHit = game.hitEnemy
            const previousDetonate = game.detonate
            const previousDraw = actors.drawEnemy
            let projectileDepth = 0

            function ownProjectile(resolve) {
                projectileDepth++
                try {
                    return resolve()
                } finally {
                    projectileDepth--
                }
            }

            function spawn(type, x, y, hp) {
                const boost = this.level === level && solo()
                const enemy = previousSpawn.call(this, type, x, y, boost ? hp * healthMultiplier(type, index) : hp)
                if (boost) scaled.add(enemy)
                return enemy
            }

            function boostAmmoPack(pack) {
                if (pack.kind !== 'ammo') return pack
                pack.amount += ammoBonus
                boostedPacks.add(pack)
                return pack
            }

            function spawnPickup(kind, x, y, amount) {
                const pack = previousPickup.call(this, kind, x, y, amount)
                return this.level === level && solo() ? boostAmmoPack(pack) : pack
            }

            function fireShot(shot) {
                const result = previousFire.call(this, shot)
                if (this.level === level && solo() && context.game.mode === 'playing' && field?.gates.length
                    && shot.echoDouble && !shot.hostile && !shot.rocket && !trackedShots.has(shot)) {
                    trackVolley([shot])
                }
                return result
            }

            // Scope the multiplier to the damage step so copying, splitting,
            // or piercing with the same shot cannot multiply its power again.
            function hitEnemy(shot, enemy) {
                if (this.level !== level || !solo() || shot.hostile) {
                    return previousHit.call(this, shot, enemy)
                }
                return ownProjectile(() => previousHit.call(this, shot, enemy))
            }

            function detonate(x, y) {
                if (this.level !== level || !solo()) return previousDetonate.call(this, x, y)
                return ownProjectile(() => previousDetonate.call(this, x, y))
            }

            function damage(enemy, x, y, amount, blade) {
                const active = this.level === level && solo()
                const adjusted = active && projectileDepth > 0 ? amount * playerShotMultiplier : amount
                const activeBoss = active && enemy.type === 'boss' && !enemy.netRemote && !enemy.destroyed
                if (activeBoss && booting.has(enemy)) return
                if (!activeBoss || revived.has(enemy) || !(adjusted >= enemy.hp)) {
                    return previousDamage.call(this, enemy, x, y, adjusted, blade)
                }
                // The first defeat must not publish the base game's kill, score,
                // or exit unlock. Keep the boss alive for checkpoint capture.
                previousDamage.call(this, enemy, x, y, Math.max(0, enemy.hp - 1), blade)
                revived.add(enemy)
                context.addAmmo(firstLifeAmmoBonus)
                bootBoss(booting, enemy)
            }

            function drawEnemy(enemy, x, frameTime) {
                const boot = booting.get(enemy)
                if (!boot) return previousDraw.call(this, enemy, x, frameTime)
                boot.frameTime ??= frameTime
                const ctx = this.view.ctx
                ctx.save()
                try {
                    const flash = Math.floor((bossBootTime - boot.remaining) / blinkInterval)
                    if (flash % 2) ctx.globalAlpha *= .34
                    return previousDraw.call(this, enemy, x, boot.frameTime)
                } finally {
                    ctx.restore()
                }
            }

            game.level = level
            game.spawnEnemy = spawn
            if (ammoBonus) {
                game.spawnPickup = spawnPickup
                for (const pack of game.supplies) boostAmmoPack(pack)
            }
            game.damageEnemy = damage
            game.fireShot = fireShot
            game.hitEnemy = hitEnemy
            game.detonate = detonate
            actors.drawEnemy = drawEnemy
            const stopProjectileStep = bindProjectileStep(delta => {
                if (game.level === level && solo() && context.game.mode === 'playing') resolveProjectiles(delta)
            })
            const detach = () => {
                stopProjectileStep()
                if (game.spawnEnemy === spawn) game.spawnEnemy = previousSpawn
                if (game.spawnPickup === spawnPickup) game.spawnPickup = previousPickup
                if (game.damageEnemy === damage) game.damageEnemy = previousDamage
                if (game.fireShot === fireShot) game.fireShot = previousFire
                if (game.hitEnemy === hitEnemy) game.hitEnemy = previousHit
                if (game.detonate === detonate) game.detonate = previousDetonate
                if (actors.drawEnemy === drawEnemy) actors.drawEnemy = previousDraw
                if (ammoBonus && game.level === level) {
                    for (const pack of game.supplies) {
                        if (boostedPacks.has(pack) || base.supplies[pack.id]?.[2] === 'ammo') pack.amount -= ammoBonus
                    }
                }
            }
            encounter = { base, level, index, ids, scaled, booting, detach }
            for (const enemy of game.enemies) {
                const multiplier = healthMultiplier(enemy.type, index)
                enemy.maxHp *= multiplier
                enemy.hp *= multiplier
                scaled.add(enemy)
            }
            // resetWorld uses encounter indices as persistent checkpoint IDs.
            // Keep the live additions on those same IDs without resetting other Mods.
            specs.forEach(([type, x, y, hp], index) => {
                const enemy = game.spawnEnemy(type, x, y, hp)
                enemy.id = base.encounter.length + index
                ids.add(enemy.id)
            })
        }

        function buildField(layout) {
            const gaps = Math.max(1, layout.length - 1)
            const previousSpacing = (game.GOAL - exitMargin - firstCenterX) / Math.max(1, layout.length)
            const bossX = game.level.encounter.find(([type]) => type === 'boss')?.[1] ?? game.GOAL
            const lastCenterX = Math.min(firstCenterX + previousSpacing * gaps, bossX - regionRadius - bossLabelClearance)
            const spacing = (lastCenterX - firstCenterX) / gaps
            const bossSites = game.level.encounter.filter(([type]) => type === 'boss' || type === 'warden')
            const gates = layout.map((placement, index) => {
                const regionY = index % 2 === 0 ? lowerCenterY : upperCenterY
                const centerX = firstCenterX + spacing * index
                const x = centerX + placement.dx
                const bossArea = index >= layout.length - 2 || bossSites.some(([, siteX]) => Math.abs(siteX - x) <= bossGateRange)
                const operator = bossArea ? ({ '−': '+', '÷': '×' }[placement.operator] ?? placement.operator) : placement.operator
                return makeGate({ ...placement, operator }, centerX, regionY, ground)
            })
            return { gates, reversed: gates.slice().reverse() }
        }

        function makeGate(placement, centerX, regionY, floorY, halfHeight = 29) {
            const { dx, dy, operator, value } = placement
            const x = centerX + dx
            const y = regionY + dy
            return {
                ...placement, x, y, regionY,
                label: `${operator}${value}`, color: operator === '+' || operator === '×' ? positive : negative,
                top: y - halfHeight, bottom: Math.min(floorY - 2, y + halfHeight),
                result: null, lastCue: -Infinity
            }
        }

        function buildCustomField(anchors, random = Math.random) {
            let digits = []
            const gates = anchors.map(({ x, y, floorY, operator, radius, halfHeight }) => {
                if (!digits.length) digits = shuffleDigits(random)
                return makeGate(dealGate(operator, digits.pop(), radius, random), x, y, floorY, halfHeight)
            }).sort((a, b) => a.x - b.x)
            return { custom: true, level: game.level, gates, reversed: gates.slice().reverse() }
        }

        function buildRoomField(index, seed, layout) {
            const anchors = game.level[gateMap]
            const random = seed === null ? Math.random : seededRandom(seed)
            const live = anchors ? buildCustomField(anchors, random)
                : buildField(layout ?? dealCampaign(random)[index] ?? [])
            return { ...live, seed, index, level: game.level }
        }

        function bindNetwork() {
            if (detachNet) return
            const net = game.net
            const snapshot = net.snapshot
            const applyWorld = game.applyNetWorld
            const peerFire = game.applyPeerFire
            function gateSnapshot(...args) {
                const world = snapshot.apply(this, args)
                if (field && field.seed !== null) {
                    const cues = field.gates.flatMap(({ result }, index) =>
                        result?.until > time ? [[index, result.before, result.count]] : [])
                    world.arithmeticGates = { seed: field.seed, cues }
                }
                return world
            }
            function adoptGates(world) {
                const result = applyWorld.call(this, world)
                if (!this.net.isClient || this.levelIndex !== world.level) return result
                const remote = world.arithmeticGates
                if (!Number.isInteger(remote?.seed) || remote.seed < 0 || remote.seed >= 2 ** 32) {
                    field = null
                    return result
                }
                if (!field || field.index !== world.level || field.seed !== remote.seed || field.level !== this.level) {
                    field = buildRoomField(world.level, remote.seed)
                }
                for (const entry of Array.isArray(remote.cues) ? remote.cues : []) {
                    const [index, before, count] = entry
                    if (field.gates[index]) field.gates[index].result = { before, count, until: time + .18 }
                }
                return result
            }
            function trackPeerRounds(command) {
                const start = this.shots.length
                const result = peerFire.call(this, command)
                if (!ownsShots() || !field?.gates.length || this.mode !== 'playing') return result
                const incoming = this.shots.slice(start, start + command.shots.length)
                for (let i = 0; i < incoming.length;) {
                    const shot = incoming[i]
                    let end = i + 1
                    if (shot.weapon === 'scatter') {
                        while (end < i + 5 && incoming[end]?.weapon === 'scatter') end++
                    }
                    if (!shot.rocket) trackVolley(incoming.slice(i, end))
                    i = end
                }
                return result
            }
            net.snapshot = gateSnapshot
            game.applyNetWorld = adoptGates
            game.applyPeerFire = trackPeerRounds
            detachNet = () => {
                if (net.snapshot === gateSnapshot) net.snapshot = snapshot
                if (game.applyNetWorld === adoptGates) game.applyNetWorld = applyWorld
                if (game.applyPeerFire === trackPeerRounds) game.applyPeerFire = peerFire
                detachNet = null
            }
        }

        function showResult(gate, before, count, y) {
            gate.result = { before, count, until: time + .85 }
            if (time - gate.lastCue < .11) return
            gate.lastCue = time
            context.spawnBurst(gate.x, y, gate.color, count ? 6 : 10)
            game.audio.tone(count > before ? 74 : count === 0 ? 44 : 57, .085, .033, 'triangle')
        }

        function markRemoved(shot) {
            // Game checks for energy-orb collisions before discarding expired
            // shots. A removed pellet must skip that check as well.
            shot.life = 0
            shot.contacts ??= new Set()
        }

        function bindProjectileStep(before) {
            // Reuse this entry if another Mod still wraps it across levels.
            let hook = game[projectileHook]
            if (!hook) {
                const original = game.updateShots
                hook = {
                    before: null,
                    wrapper(delta) {
                        hook.before?.(delta)
                        return original.call(this, delta)
                    },
                    original
                }
                game[projectileHook] = hook
                game.updateShots = hook.wrapper
            }
            hook.before = before
            return () => {
                if (hook.before !== before) return
                hook.before = null
                if (game.updateShots === hook.wrapper) {
                    game.updateShots = hook.original
                    delete game[projectileHook]
                }
            }
        }

        function resolveProjectiles(delta, limit) {
            if (delta <= 0) return
            const shots = game.shots.filter(shot => shot.life > 0 && !shot.mirror)
            for (const shot of shots) {
                if (shot.echoDouble && !shot.hostile && !shot.rocket && !trackedShots.has(shot)) trackVolley([shot])
            }
            if (!shots.some(shot => !shot.hostile) || (!limit && !shots.some(shot => shot.hostile))) return

            const friendly = []
            const hostile = []
            const events = []
            const destroyed = new Set()
            const compare = (a, b) => b.at - a.at || Number(Boolean(b.gate)) - Number(Boolean(a.gate))

            function addTrack(shot, start) {
                const step = shot.hostile && game.slowTime > 0 ? delta * .6 : delta
                const dx = shot.velocity.x * step
                const dy = shot.velocity.y * step
                const stop = limit ? limit(shot, dx, dy) : Infinity
                const span = Math.min(1 - start, shot.life / step, stop)
                const family = trackedShots.get(shot)
                const gateHit = span > 0 && family && family.field === field
                    ? firstGate(family, shot.x, shot.y, shot.x + dx * span, shot.y + dy * span) : null
                const track = { shot, x: shot.x, y: shot.y, dx, dy, start, end: start + span }
                if (gateHit && (!limit || span * gateHit.at < stop) && shot.life - step * span * gateHit.at > 0) {
                    track.end = start + span * gateHit.at
                    events.push({ ...gateHit, at: track.end, family, track })
                }
                // Stage hazards and special projectiles keep their own collision rules.
                if (limit && (shot.rocket || shot.wave || shot.towerLane ||
                    (shot.weapon && shot.weapon !== 'wind-stinger') || shot.contacts)) return
                const opposition = shot.hostile ? friendly : hostile
                for (const other of opposition) {
                    if (other.shot.life <= 0) continue
                    const at = impactTime(track, other)
                    if (at !== null && (!limit || at < track.end && at < other.end)) events.push({ at, track, other })
                }
                const ownSide = shot.hostile ? hostile : friendly
                ownSide.push(track)
            }

            for (const shot of shots) addTrack(shot, 0)
            events.sort(compare)
            while (events.length) {
                const event = events.pop()
                const { track, at } = event
                if (track.shot.life <= 0) continue
                if (event.gate) {
                    if (event.family.used.has(event.gate)) continue
                    const lifetime = track.shot.life - delta * (at - track.start)
                    const pellets = applyGate(track.shot, event.family, event.gate, event.y, delta * (1 - at), lifetime)
                    for (const pellet of pellets) addTrack(pellet, at)
                    events.sort(compare)
                    continue
                }

                const other = event.other
                if (other.shot.life <= 0) continue
                for (const projectile of [track, other]) {
                    destroyed.add(projectile.shot)
                    markRemoved(projectile.shot)
                }
                const x = (track.x + track.dx * (at - track.start) + other.x + other.dx * (at - other.start)) / 2
                const y = (track.y + track.dy * (at - track.start) + other.y + other.dy * (at - other.start)) / 2
                context.spawnBurst(x, y, '#d6fff4', 6)
            }
            // Remove intercepted rockets before the native expiry check, so a
            // projectile clash does not cause their normal impact explosion.
            if (destroyed.size) game.shots = game.shots.filter(shot => !destroyed.has(shot))
        }

        function attach(shot, family, firstStep) {
            trackedShots.set(shot, family)
            family.shots.push(shot)
            const advance = shot.update
            shot.update = function (delta) {
                if (this.life <= 0) return
                const step = firstStep ?? delta
                firstStep = undefined
                const beforeX = this.x
                const beforeY = this.y
                advance.call(this, step)
                if (this.life <= 0 || family.field !== field || !ownsShots() || context.game.mode !== 'playing') return
                if (!family.field.custom) crossGates(this, family, beforeX, beforeY, step)
            }
        }

        function emitFan(shot, family, gate, y, count, remainingStep, lifetime) {
            const { x: vx, y: vy } = shot.velocity
            const speed = Math.hypot(vx, vy)
            const heading = Math.atan2(vy, vx)
            const spread = Math.min(.30, .064 * (count - 1))
            const Bullet = shot.constructor
            const Vector = shot.velocity.constructor
            const pellets = []
            for (let i = 0; i < count; i++) {
                const angle = count === 1 ? heading : heading + spread * (2 * i / (count - 1) - 1)
                const velocity = new Vector(Math.cos(angle) * speed, Math.sin(angle) * speed)
                const pellet = new Bullet(gate.x, y, velocity, lifetime, false, {
                    weapon: shot.weapon, power: shot.power,
                    contacts: shot.contacts ? new Set(shot.contacts) : null
                })
                if (shot.echoDouble) {
                    pellet.echoDouble = true
                    pellet.echoOwner = shot.echoOwner
                }
                // These pellets join the engine's current iteration. Their
                // first update uses only the substep left after crossing.
                attach(pellet, family, remainingStep)
                game.fireShot(pellet)
                pellets.push(pellet)
            }
            return pellets
        }

        function applyGate(shot, family, gate, y, remainingStep, lifetime = shot.life + remainingStep) {
            family.used.add(gate)
            const incoming = family.shots.filter(member => member.life > 0 && game.shots.includes(member))
            const before = incoming.length
            const count = Math.max(0, Math.min(maxCount, operations[gate.operator](before, gate.value)))
            showResult(gate, before, count, y)
            family.shots = []
            const pellets = count ? emitFan(shot, family, gate, y, count, remainingStep, lifetime) : []
            for (const member of incoming) markRemoved(member)
            return pellets
        }

        function firstGate(family, beforeX, beforeY, x, y) {
            const dx = x - beforeX
            if (!dx) return null
            const seenInOrder = dx > 0 ? family.field.gates : family.field.reversed
            for (const gate of seenInOrder) {
                if (family.used.has(gate)) continue
                const at = (gate.x - beforeX) / dx
                if (at < 0 || at > 1) continue
                const hitY = beforeY + (y - beforeY) * at
                if (hitY >= gate.top && hitY <= gate.bottom) return { at, gate, y: hitY }
            }
            return null
        }

        function crossGates(shot, family, beforeX, beforeY, delta) {
            const crossing = firstGate(family, beforeX, beforeY, shot.x, shot.y)
            if (crossing) applyGate(shot, family, crossing.gate, crossing.y, delta * (1 - crossing.at))
        }

        function trackVolley(shots) {
            const family = { field, used: new Set(), shots: [] }
            for (const shot of shots) {
                if (!trackedShots.has(shot)) attach(shot, family)
            }
        }

        function onFire(_, kind) {
            if (!ownsShots() || context.game.mode !== 'playing' || !field?.gates.length || (kind !== 'rifle' && kind !== 'special')) return
            const last = game.shots.at(-1)
            if (!last || last.hostile || last.rocket) return
            const count = kind === 'special' && last.weapon === 'scatter' ? 5 : 1
            trackVolley(game.shots.slice(-count))
        }

        function draw({ ctx, cameraLeft, width, cameraTop = 0, height = 540 }) {
            if (!field || context.game.mode !== 'playing') return
            ctx.save()
            ctx.textAlign = 'center'
            ctx.lineWidth = 1
            for (const gate of field.gates) {
                const { x, y, regionY, radius, top, bottom, color, label, result } = gate
                if (x < cameraLeft - 53 || x > cameraLeft + width + 53) continue
                if (field.custom && (bottom < cameraTop - 24 || top > cameraTop + height + 24)) continue
                const recentlyUsed = result && result.until > time
                ctx.globalAlpha = recentlyUsed ? .25 : .11
                ctx.fillStyle = color
                ctx.fillRect(x - 9, top, 18, bottom - top)
                ctx.globalAlpha = .96
                ctx.fillRect(x - 11, top, 22, 3)
                ctx.fillRect(x - 11, bottom - 3, 22, 3)
                ctx.fillRect(x - 1, top, 2, bottom - top)
                ctx.globalAlpha = 1
                ctx.fillStyle = ink
                ctx.fillRect(x - 24, y - 13, 48, 26)
                ctx.strokeStyle = color
                ctx.strokeRect(x - 23.5, y - 12.5, 47, 25)
                ctx.font = 'bold 22px ui-monospace, "Microsoft YaHei", monospace'
                ctx.fillStyle = color
                ctx.fillText(label, x, y + 7)
                if (recentlyUsed) {
                    const resultY = regionY - radius - 7
                    ctx.fillStyle = ink
                    ctx.fillRect(x - 37, resultY - 15, 74, 20)
                    ctx.fillStyle = color
                    ctx.font = 'bold 14px ui-monospace, monospace'
                    ctx.fillText(`${result.before} → ${result.count}`, x, resultY)
                }
            }
            for (const enemy of encounter?.booting.keys() ?? []) {
                const { x, y } = enemy
                if (x < cameraLeft - 70 || x > cameraLeft + width + 70) continue
                ctx.fillStyle = ink
                ctx.fillRect(x - 43, y - 81, 86, 24)
                ctx.fillStyle = positive
                ctx.font = 'bold 15px "Microsoft YaHei", sans-serif'
                ctx.fillText('复活免伤', x, y - 65)
            }
            drawEntryShield(ctx)
            ctx.restore()
        }

        context.addLayer({ id: `${id}-field`, stage: 'world', order: 39, draw })
        context.on('mode:change', (_, mode) => {
            if (mode === 'title' || !solo()) {
                stopEntryShield()
                shieldPending = false
                removeEncounter()
            } else if (mode === 'playing') startEntryShield()
            if (mode !== 'title') return
            campaign = null
            campaignSeed = null
            field = null
            shieldLevel = -1
            detachFire?.()
            detachFire = null
            detachHostStep?.()
            detachHostStep = null
            detachNet?.()
        })

        return {
            levelStart(_, index) {
                stopEntryShield()
                shieldPending = false
                removeEncounter()
                detachHostStep?.()
                detachHostStep = null
                if (!solo()) bindNetwork()
                if (ownsShots()) {
                    const newRun = index === 0 && ['title', 'won', 'failed'].includes(context.game.mode)
                    if (!campaign || newRun) {
                        campaignSeed = solo() ? null : newSeed()
                        campaign = dealCampaign(campaignSeed === null ? Math.random : seededRandom(campaignSeed))
                    }
                    if (newRun && solo()) {
                        shieldLevel = -1
                        context.addAmmo(startingAmmoBonus)
                        game.checkpoint.ammo += startingAmmoBonus
                    }
                    const seed = game.level[gateMap] && !solo() ? newSeed() : campaignSeed
                    field = buildRoomField(index, seed, campaign[index] ?? [])
                    if (!field.custom) {
                        if (solo()) applyEncounter(index)
                        else if (field.gates.length) detachHostStep = bindProjectileStep(delta => {
                            if (field?.gates.length && context.game.mode === 'playing') resolveProjectiles(delta)
                        })
                    }
                    shieldPending = solo() && shieldLevel !== index
                    startEntryShield()
                } else {
                    campaign = null
                    field = null
                }
                time = 0
                if (field?.gates.length && !detachFire) detachFire = context.on('player:fire', onFire)
            },
            update(_, delta) {
                time += delta
                if (!solo()) {
                    stopEntryShield()
                    shieldPending = false
                    if (encounter) removeEncounter()
                }
                if (entryShield && entryShield.player !== game.player) stopEntryShield()
                if (entryShield && context.game.mode === 'playing') {
                    entryShield.remaining -= delta
                    if (entryShield.remaining <= 1e-8) stopEntryShield()
                }
                for (const [enemy, boot] of encounter?.booting ?? []) {
                    if (!game.enemies.includes(enemy)) finishBoot(encounter.booting, enemy, false)
                    else {
                        boot.remaining -= delta
                        if (boot.remaining <= 1e-8) finishBoot(encounter.booting, enemy, true)
                    }
                }
            },
            levelClear() {
                stopEntryShield()
                shieldPending = false
                field = null
            }
        }
    }

    const module = { setup, default: { id, name, version, hooks: {} } }
    if (globalThis.yueluMods) globalThis.yueluMods.register(id, module)
    else (globalThis.yueluModQueue ??= []).push({ id, module })
})()
