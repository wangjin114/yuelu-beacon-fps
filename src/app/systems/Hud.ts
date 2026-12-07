import { SHIELD_DURATION } from '../Constants.js'
import { bound } from '../../../lib/game2d/math.js'
import type { Equipment } from '../Types.js'
import type { Game } from '../Game.js'

/** Heads-up display, equipment switching and the crest shield. */
export class Hud {
    private readonly game: Game

    public constructor(game: Game) {
        this.game = game
    }

    /** Refresh every HUD readout; called once per frame while playing. */
    public update(): void {
        const game = this.game
        const view = game.view
        const player = game.player
        const shields = view.byId('shields')
        shields.setAttribute('aria-label', `${player.hp} 格护盾`)
        Array.from(shields.children).forEach((bar, index) => {
            bar.classList.toggle('empty', index >= player.hp)
        })

        view.byId('stage').textContent = game.sections[game.sectionIndex].name
        view.byId('level-count').textContent = `第 ${game.levelIndex + 1} / ${game.mods.levelCount} 关`
        const start = game.sections[0].spawn
        view.byId<HTMLProgressElement>('progress').value =
            bound((player.x - start) / (game.GOAL - start) * 100, 0, 100)
        view.byId('kills').textContent = String(game.kills).padStart(2, '0')
        view.byId('score').textContent = String(game.score)
        // The current life only counts while the body is still standing.
        const standing = game.mode !== 'lost' && game.mode !== 'failed' && !player.dead
        view.byId('lives').textContent = String(game.revivesRemaining + Number(standing))

        const ammo = view.byId('ammo')
        ammo.textContent = String(player.ammo).padStart(2, '0')
        ammo.classList.toggle('empty-ammo', player.ammo <= 8)

        const special = game.level.special
        const equipment: string[] = []
        if (game.level.rocket) {
            equipment.push(game.rocketState === 'ready'
                ? '火箭筒未拾取'
                : `火箭 ${Number(game.rocketState === 'held')}${game.rocketArmed ? ' ✓' : ''}`)
        }
        if (game.specialAmmo && special) {
            equipment.push(`${special.short} ${game.specialAmmo}${game.specialArmed ? ' ✓' : ''}`)
        }
        if (game.guardTime > 0) equipment.push('举盾中')
        else if (game.guard) equipment.push('校徽盾牌 ×1')
        if (game.slowTime > 0) equipment.push(`缓速 ${Math.ceil(game.slowTime)} 秒`)

        const status = view.byId('rocket-state')
        const equipmentLabel = equipment.join(' · ')
        status.hidden = !equipmentLabel
        if (status.textContent !== equipmentLabel) status.textContent = equipmentLabel

        const touch = view.byId<HTMLButtonElement>('rocket-touch')
        touch.hidden = game.rocketState !== 'held' && !game.specialAmmo
        const buttonLabel = game.rocketArmed ? '火箭筒' : game.specialArmed ? special?.short ?? '切换武器' : '切换武器'
        if (touch.textContent !== buttonLabel) touch.textContent = buttonLabel
        touch.setAttribute('aria-pressed', String(game.rocketArmed || game.specialArmed))

        view.byId('rocket-help').hidden = game.rocketState !== 'held'
        view.byId('special-help').hidden = !game.specialAmmo
        view.byId('guard-help').hidden = !game.guard

        const shieldButton = view.byId<HTMLButtonElement>('guard-touch')
        shieldButton.hidden = !game.guard && game.guardTime <= 0
        shieldButton.disabled = !game.guard || game.guardTime > 0
        shieldButton.classList.toggle('active', game.guardTime > 0)
        const shieldLabel = game.guardTime > 0 ? '举盾中' : '举盾'
        if (shieldButton.textContent !== shieldLabel) shieldButton.textContent = shieldLabel
    }

    /** Raise the crest shield, spending the collected chip. */
    public raiseCrestShield(): void {
        const game = this.game
        if (game.mode !== 'playing' || !game.guard || game.guardTime > 0) return
        game.guard = false
        game.guardTime = SHIELD_DURATION
        game.audio.playCombatCue('shieldRaise')
        this.update()
        ;(document.activeElement as HTMLElement | null)?.blur()
    }

    /** Cycle the rocket launcher on and off. */
    public toggleRocket(): void {
        const game = this.game
        if (game.mode !== 'playing' || game.rocketState !== 'held') return
        this.selectEquipment(game.rocketArmed ? 'rifle' : 'rocket')
    }

    /** Select one weapon slot and announce the change. */
    public selectEquipment(selection: Equipment): void {
        const game = this.game
        if (game.mode !== 'playing') return
        game.rocketArmed = selection === 'rocket'
        game.specialArmed = selection === 'special'
        game.weaponWaitRelease = selection !== 'rifle' && game.input.aim.held
        if (game.rocketArmed) game.director.notice('火箭筒就绪 · 攻击键发射 · 爆炸会伤到自己', 3.2)
        if (game.specialArmed) {
            game.director.notice(`${game.level.special?.label ?? '特殊武器'}就绪 · 剩余 ${game.specialAmmo} 发`, 2)
        }
        if (selection === 'rifle') game.director.notice('已切回步枪', 1.2)
        this.update()
    }

    /** Cycle the touch weapon button: special, then rocket, then rifle. */
    public cycleWeapon(): void {
        const game = this.game
        if (!game.specialArmed && !game.rocketArmed && game.specialAmmo) {
            this.selectEquipment('special')
        } else if (!game.rocketArmed && game.rocketState === 'held') {
            this.selectEquipment('rocket')
        } else {
            this.selectEquipment('rifle')
        }
    }
}
